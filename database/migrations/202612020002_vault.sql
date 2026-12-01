create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to envharbor_app;
create table private.owner_allowlist (
 singleton boolean primary key default true check(singleton),
 github_id text not null unique check(github_id ~ '^[1-9][0-9]+$')
);
create table private.mfa_sessions (
 session_id text primary key references public.auth_session(id) on delete cascade,
 verified_at timestamptz not null default now()
);
grant select on private.owner_allowlist to envharbor_app;
grant select, insert, delete on private.mfa_sessions to envharbor_app;
create function private.actor_id() returns text language sql stable as $$
 select nullif(current_setting('app.user_id',true),'');
$$;
revoke all on function private.actor_id() from public;
grant execute on function private.actor_id() to envharbor_app;
create function public.vault_access() returns boolean language sql stable security definer set search_path = '' as $$
 select exists(
  select 1 from public.auth_session s
  join public.auth_user u on u.id=s."userId" and u."twoFactorEnabled"=true
  join private.mfa_sessions m on m.session_id=s.id
  join public.auth_account a on a."userId"=u.id and a."providerId"='github'
  join private.owner_allowlist o on o.github_id=a."accountId"
  where s.id=nullif(current_setting('app.session_id',true),'')
  and s."userId"=private.actor_id() and s."expiresAt">now()
 );
$$;
revoke all on function public.vault_access() from public;
grant execute on function public.vault_access() to envharbor_app;
create table public.vaults (
  id uuid primary key,
  owner_id text not null unique references public.auth_user(id),
  profile jsonb not null check (profile->>'id' = id::text and profile->>'formatVersion' = '1'),
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, id)
);
create table public.projects (
  id uuid primary key,
  owner_id text not null references public.auth_user(id),
  vault_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique(owner_id, id), unique(vault_id, name),
  foreign key(owner_id, vault_id) references public.vaults(owner_id, id) on delete cascade
);
create table public.services (
  id uuid primary key,
  owner_id text not null references public.auth_user(id),
  project_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique(owner_id, id), unique(project_id, name),
  foreign key(owner_id, project_id) references public.projects(owner_id, id) on delete cascade
);
create table public.environments (
  id uuid primary key,
  owner_id text not null references public.auth_user(id),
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
  perform 1 from public.vaults where id = new.vault_id and owner_id = (select private.actor_id()) for update;
  return new;
end;
$$;
revoke all on function private.lock_project_vault() from public;
create trigger project_vault_lock before insert on public.projects for each row execute function private.lock_project_vault();

alter table public.vaults enable row level security;
alter table public.projects enable row level security;
alter table public.services enable row level security;
alter table public.environments enable row level security;
revoke all on public.vaults, public.projects, public.services, public.environments from public;
grant select, insert, update, delete on public.vaults, public.projects, public.services, public.environments to envharbor_app;
create policy vault_owner on public.vaults for all to envharbor_app
  using (owner_id = (select private.actor_id()) and (select public.vault_access()))
  with check (owner_id = (select private.actor_id()) and (select public.vault_access()));
create policy project_owner on public.projects for all to envharbor_app
  using (owner_id = (select private.actor_id()) and (select public.vault_access()))
  with check (owner_id = (select private.actor_id()) and (select public.vault_access()));
create policy service_owner on public.services for all to envharbor_app
  using (owner_id = (select private.actor_id()) and (select public.vault_access()))
  with check (owner_id = (select private.actor_id()) and (select public.vault_access()));
create policy environment_owner on public.environments for all to envharbor_app
  using (owner_id = (select private.actor_id()) and (select public.vault_access()))
  with check (owner_id = (select private.actor_id()) and (select public.vault_access()));

-- Receives ciphertext only. Invoker permissions and RLS apply to every inserted row.
create function public.restore_vault(target_vault uuid, content jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.vault_access() then raise exception 'Vault access denied'; end if;
  perform 1 from public.vaults where id = target_vault and owner_id = (select private.actor_id()) for update;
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
    select (p->>'id')::uuid, (select private.actor_id()), target_vault, p->>'name' from jsonb_array_elements(content->'projects') p;
  insert into public.services(id, owner_id, project_id, name)
    select (s->>'id')::uuid, (select private.actor_id()), (s->>'project_id')::uuid, s->>'name' from jsonb_array_elements(content->'services') s;
  insert into public.environments(id, owner_id, service_id, name, payload)
    select (e->>'id')::uuid, (select private.actor_id()), (e->>'service_id')::uuid, e->>'name', e->'payload' from jsonb_array_elements(content->'environments') e;
end;
$$;
revoke all on function public.restore_vault(uuid, jsonb) from public;
grant execute on function public.restore_vault(uuid, jsonb) to envharbor_app;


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
revoke all on function public.vault_snapshot() from public;
grant execute on function public.vault_snapshot() to envharbor_app;
