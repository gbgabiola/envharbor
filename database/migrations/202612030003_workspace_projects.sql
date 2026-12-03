alter table public.projects add column sort_order integer not null default 0 check(sort_order >= 0);
with ranked as (
  select id,(row_number() over(partition by vault_id order by created_at,id)-1)::integer as position from public.projects
)
update public.projects p set sort_order=r.position from ranked r where p.id=r.id;
alter table public.projects alter column sort_order set default null;
create index projects_vault_order on public.projects(vault_id,sort_order,created_at,id);
create or replace function private.lock_project_vault() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.vaults where id=new.vault_id and owner_id=(select private.actor_id()) for update;
  if new.sort_order is null then
    select coalesce(max(sort_order)+1,0) into new.sort_order from public.projects where vault_id=new.vault_id;
  end if;
  return new;
end;
$$;
create or replace function public.restore_vault(target_vault uuid, content jsonb) returns void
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
  insert into public.projects(id, owner_id, vault_id, name, sort_order)
    select (p->>'id')::uuid, (select private.actor_id()), target_vault, p->>'name', (ordinality-1)::integer from jsonb_array_elements(content->'projects') with ordinality as entries(p,ordinality);
  insert into public.services(id, owner_id, project_id, name)
    select (s->>'id')::uuid, (select private.actor_id()), (s->>'project_id')::uuid, s->>'name' from jsonb_array_elements(content->'services') s;
  insert into public.environments(id, owner_id, service_id, name, payload, sort_order)
    select (e->>'id')::uuid, (select private.actor_id()), (e->>'service_id')::uuid, e->>'name', e->'payload', (ordinality-1)::integer from jsonb_array_elements(content->'environments') with ordinality as entries(e,ordinality);
end;
$$;
revoke all on function public.restore_vault(uuid, jsonb) from public;
grant execute on function public.restore_vault(uuid, jsonb) to envharbor_app;


create or replace function public.vault_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.vault_access() then raise exception 'Vault access denied'; end if;
  return jsonb_build_object(
    'profile', (select profile from public.vaults limit 1),
    'vaultRevision', coalesce((select revision from public.vaults limit 1), 0),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id',id,'vault_id',vault_id,'name',name) order by sort_order,created_at,id) from public.projects), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id',id,'project_id',project_id,'name',name) order by created_at) from public.services), '[]'::jsonb),
    'environments', coalesce((select jsonb_agg(jsonb_build_object('id',id,'service_id',service_id,'name',name,'payload',payload,'revision',revision,'updated_at',updated_at) order by sort_order,created_at,id) from public.environments), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.vault_snapshot() from public;
grant execute on function public.vault_snapshot() to envharbor_app;
