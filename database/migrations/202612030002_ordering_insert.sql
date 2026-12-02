alter table public.environments alter column sort_order set default null;
create function private.assign_environment_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.services where id=new.service_id for update;
  if new.sort_order is null then
    select coalesce(max(sort_order)+1,0) into new.sort_order from public.environments where service_id=new.service_id;
  end if;
  return new;
end;
$$;
revoke all on function private.assign_environment_order() from public;
create trigger environment_insert_order before insert on public.environments for each row execute function private.assign_environment_order();
