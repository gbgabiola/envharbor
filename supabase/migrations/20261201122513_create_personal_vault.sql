-- Personal vault. Privileged provisioning is deliberately outside the browser.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
create table private.owner_allowlist (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table private.owner_allowlist enable row level security;
grant select on private.owner_allowlist to authenticated;
create policy owner_can_check_access on private.owner_allowlist for select to authenticated
  using (user_id = (select auth.uid()));
create function public.vault_access() returns boolean language sql stable security invoker
set search_path = '' as $$
  select (select auth.jwt()->>'aal') = 'aal2'
    and exists(select 1 from private.owner_allowlist where user_id = (select auth.uid()));
$$;
revoke all on function public.vault_access() from public, anon;
grant execute on function public.vault_access() to authenticated;

create table public.vaults (
  id uuid primary key,
  owner_id uuid not null unique references auth.users(id),
  profile jsonb not null check (profile->>'id' = id::text and profile->>'formatVersion' = '1'),
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, id)
);
create table public.projects (
  id uuid primary key,
  owner_id uuid not null references auth.users(id),
  vault_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique(owner_id, id), unique(vault_id, name),
  foreign key(owner_id, vault_id) references public.vaults(owner_id, id) on delete cascade
);
create table public.services (
  id uuid primary key,
  owner_id uuid not null references auth.users(id),
  project_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique(owner_id, id), unique(project_id, name),
  foreign key(owner_id, project_id) references public.projects(owner_id, id) on delete cascade
);
create table public.environments (
  id uuid primary key,
  owner_id uuid not null references auth.users(id),
  service_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 100),
  payload jsonb not null check (payload->>'version' = '1' and jsonb_typeof(payload->'data') = 'string' and jsonb_typeof(payload->'iv') = 'string'),
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(service_id, name),
  foreign key(owner_id, service_id) references public.services(owner_id, id) on delete cascade
);
create index projects_owner on public.projects(owner_id);
create index services_owner on public.services(owner_id);
create index environments_owner on public.environments(owner_id);
create index environments_service on public.environments(service_id);
create function private.bump_revision() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function private.bump_revision() from public;
create trigger vault_revision before update on public.vaults for each row execute function private.bump_revision();
create trigger environment_revision before update on public.environments for each row execute function private.bump_revision();

-- Project insertion and restore take the same lock so an empty-vault restore is race safe.
create function private.lock_project_vault() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.vaults where id = new.vault_id and owner_id = (select auth.uid()) for update;
  return new;
end;
$$;
revoke all on function private.lock_project_vault() from public;
create trigger project_vault_lock before insert on public.projects for each row execute function private.lock_project_vault();

alter table public.vaults enable row level security;
alter table public.projects enable row level security;
alter table public.services enable row level security;
alter table public.environments enable row level security;
revoke all on public.vaults, public.projects, public.services, public.environments from anon;
grant select, insert, update, delete on public.vaults, public.projects, public.services, public.environments to authenticated;
create policy vault_owner on public.vaults for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.vault_access()))
  with check (owner_id = (select auth.uid()) and (select public.vault_access()));
create policy project_owner on public.projects for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.vault_access()))
  with check (owner_id = (select auth.uid()) and (select public.vault_access()));
create policy service_owner on public.services for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.vault_access()))
  with check (owner_id = (select auth.uid()) and (select public.vault_access()));
create policy environment_owner on public.environments for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.vault_access()))
  with check (owner_id = (select auth.uid()) and (select public.vault_access()));

-- Receives ciphertext only. Invoker permissions and RLS apply to every inserted row.
create function public.restore_vault(target_vault uuid, content jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.vault_access() then raise exception 'Vault access denied'; end if;
  perform 1 from public.vaults where id = target_vault and owner_id = (select auth.uid()) for update;
  if not found then raise exception 'Vault access denied'; end if;
  if exists(select 1 from public.projects where vault_id = target_vault) then
    raise exception 'Restore requires an empty vault';
  end if;
  if jsonb_typeof(content->'projects') is distinct from 'array'
    or jsonb_typeof(content->'services') is distinct from 'array'
    or jsonb_typeof(content->'environments') is distinct from 'array' then
    raise exception 'Invalid restore';
  end if;
  if jsonb_array_length(content->'projects') > 1000
    or jsonb_array_length(content->'services') > 5000
    or jsonb_array_length(content->'environments') > 10000 then raise exception 'Restore too large'; end if;
  if exists(select 1 from jsonb_array_elements(content->'projects') p where p->>'vault_id' is distinct from target_vault::text) then
    raise exception 'Invalid restore vault';
  end if;
  insert into public.projects(id, owner_id, vault_id, name)
    select (p->>'id')::uuid, (select auth.uid()), target_vault, p->>'name' from jsonb_array_elements(content->'projects') p;
  insert into public.services(id, owner_id, project_id, name)
    select (s->>'id')::uuid, (select auth.uid()), (s->>'project_id')::uuid, s->>'name' from jsonb_array_elements(content->'services') s;
  insert into public.environments(id, owner_id, service_id, name, payload)
    select (e->>'id')::uuid, (select auth.uid()), (e->>'service_id')::uuid, e->>'name', e->'payload' from jsonb_array_elements(content->'environments') e;
end;
$$;
revoke all on function public.restore_vault(uuid, jsonb) from public, anon;
grant execute on function public.restore_vault(uuid, jsonb) to authenticated;


-- One SQL snapshot for navigation, ciphertext, and backups; never return decrypted content.
create function public.vault_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.vault_access() then raise exception 'Vault access denied'; end if;
  return jsonb_build_object(
    'profile', (select profile from public.vaults limit 1),
    'vaultRevision', coalesce((select revision from public.vaults limit 1), 0),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id',id,'vault_id',vault_id,'name',name) order by created_at) from public.projects), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id',id,'project_id',project_id,'name',name) order by created_at) from public.services), '[]'::jsonb),
    'environments', coalesce((select jsonb_agg(jsonb_build_object('id',id,'service_id',service_id,'name',name,'payload',payload,'revision',revision,'updated_at',updated_at) order by created_at) from public.environments), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.vault_snapshot() from public, anon;
grant execute on function public.vault_snapshot() to authenticated;
