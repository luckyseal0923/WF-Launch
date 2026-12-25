-- One-time install on supabase-learning ONLY. Deliberately abort on collisions.
begin;
do $$ begin
  if to_regnamespace('wf_launch') is not null then
    raise exception 'Refusing to install into the WF Launch control database';
  end if;
end $$;
create schema wf_data_private;
revoke all on schema wf_data_private from public, anon, authenticated;
grant usage on schema wf_data_private to authenticated;

create function wf_data_private.is_active_developer()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from auth.users where id = (select auth.uid())
      and raw_app_meta_data ->> 'wf_data_role' = 'developer'
      and deleted_at is null and email_confirmed_at is not null
      and coalesce(banned_until <= now(),true)
  );
$$;
revoke all on function wf_data_private.is_active_developer() from public, anon, authenticated;
grant execute on function wf_data_private.is_active_developer() to authenticated;

create table public.wf_data_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  notes text not null default '' check (char_length(notes)<=1000),
  status text not null default 'todo' check(status in ('todo','doing','done')),
  created_at timestamptz not null default now()
);
create index wf_data_items_idx on public.wf_data_items(owner_id,created_at desc);
alter table public.wf_data_items enable row level security;
revoke all on public.wf_data_items from public,anon,authenticated,service_role;
grant select,delete on public.wf_data_items to authenticated;
grant insert(title,notes,status),update(title,notes,status) on public.wf_data_items to authenticated;
create policy wf_items on public.wf_data_items for all to authenticated
  using (owner_id=(select auth.uid()) and (select wf_data_private.is_active_developer()))
  with check (owner_id=(select auth.uid()) and (select wf_data_private.is_active_developer()));

create table public.wf_data_tables (
  id uuid primary key, owner_id uuid references auth.users(id) on delete set null,
  name text not null, api_name text not null unique, columns jsonb not null,
  created_at timestamptz not null default now(), unique(owner_id,name)
);
alter table public.wf_data_tables enable row level security;
revoke all on public.wf_data_tables from public,anon,authenticated,service_role;
grant select(id,name,api_name,columns,created_at) on public.wf_data_tables to authenticated;
create policy wf_registry on public.wf_data_tables for select to authenticated
  using (owner_id=(select auth.uid()) and (select wf_data_private.is_active_developer()));

create function public.wf_data_create_table(p_owner uuid,p_name text,p_columns jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  table_id uuid := gen_random_uuid();
  physical text := 'wf_rows_'||replace(table_id::text,'-','');
  col jsonb;
  n text;
  field_type text;
  names text[] := '{}';
  defs text[] := '{}';
  quoted text;
  predicate text;
  result public.wf_data_tables;
begin
  if p_name is null or p_name !~ '^[a-z][a-z0-9_]{0,39}$'
    or jsonb_typeof(p_columns) is distinct from 'array' then
    raise exception using errcode='22023',message='Invalid table definition';
  end if;
  if jsonb_array_length(p_columns) not between 1 and 12 then
    raise exception using errcode='22023',message='Invalid column count';
  end if;
  perform 1 from auth.users where id=p_owner and raw_app_meta_data->>'wf_data_role'='developer'
    and deleted_at is null and email_confirmed_at is not null and coalesce(banned_until<=now(),true)
    for update;
  if not found then raise exception using errcode='42501',message='Developer not active'; end if;
  if exists(select from public.wf_data_tables where owner_id=p_owner and name=p_name) then
    raise exception using errcode='23505',message='Duplicate table';
  end if;
  if (select count(*) from public.wf_data_tables where owner_id=p_owner)>=10 then
    raise exception using errcode='P0001',message='Table limit reached';
  end if;
  for col in select * from jsonb_array_elements(p_columns) loop
    n:=col->>'name';
    if jsonb_typeof(col->'name') is distinct from 'string'
      or n !~ '^[a-z][a-z0-9_]{0,39}$'
      or n in ('id','created_at','owner_id','tableoid','xmin','xmax','cmin','cmax','ctid','oid','constructor','prototype')
      or n=any(names) then
      raise exception using errcode='22023',message='Invalid or duplicate column';
    end if;
    case col->>'type'
      when 'text' then field_type:=format('text check(char_length(%I)<=2000)',n);
      when 'integer' then field_type:='integer';
      when 'number' then field_type:=format('double precision check (%1$I > ''-Infinity'' and %1$I < ''Infinity'')',n);
      when 'date' then field_type:=format('date check(%I between date ''0001-01-01'' and date ''9999-12-31'')',n);
      when 'boolean' then field_type:='boolean';
      else raise exception using errcode='22023',message='Invalid type';
    end case;
    names:=array_append(names,n);
    defs:=array_append(defs,format('%I %s',n,field_type));
  end loop;
  select string_agg(format('%I',column_name),', ') into quoted from unnest(names) as cols(column_name);
  predicate:=format('(select auth.uid())=%L::uuid and (select wf_data_private.is_active_developer())',p_owner);
  execute format('create table public.%I(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), %s)',physical,array_to_string(defs,', '));
  execute format('alter table public.%I enable row level security',physical);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',physical);
  execute format('grant select,delete on public.%I to authenticated',physical);
  execute format('grant insert (%s),update (%s) on public.%I to authenticated',quoted,quoted,physical);
  execute format('create policy wf_rows_owner on public.%I for all to authenticated using (%s) with check (%s)',physical,predicate,predicate);
  insert into public.wf_data_tables(id,owner_id,name,api_name,columns)
    values(table_id,p_owner,p_name,physical,p_columns) returning * into result;
  perform pg_notify('pgrst','reload schema');
  return to_jsonb(result)-'owner_id';
end;
$$;
revoke all on function public.wf_data_create_table(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.wf_data_create_table(uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
