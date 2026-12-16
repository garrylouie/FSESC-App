create table if not exists public.app_tblver (tbl text primary key, ver bigint not null default 0);
alter table public.app_tblver enable row level security;
revoke all on public.app_tblver from anon, authenticated;
create or replace function public.fsesc_bump_ver() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.app_tblver (tbl, ver) values (tg_table_name, 1)
  on conflict (tbl) do update set ver = public.app_tblver.ver + 1;
  return null;
end $$;
revoke all on function public.fsesc_bump_ver() from public, anon, authenticated;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('audit_log', 'app_seq', 'app_private', 'app_tblver') loop
    execute format('drop trigger if exists fsesc_ver on public.%I', t);
    execute format('create trigger fsesc_ver after insert or update or delete or truncate on public.%I for each statement execute function public.fsesc_bump_ver()', t);
    execute format('insert into public.app_tblver (tbl, ver) values (%L, 1) on conflict do nothing', t);
  end loop;
end $$;
