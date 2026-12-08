-- DB-level tenant-isolation verification (M1.4/M1.7). Seeds two tenants/users, then
-- queries as a non-privileged role (RLS applies) impersonating each user via the JWT-sub
-- GUC, asserting each tenant sees ONLY its own accounts. Raises on any leak.

-- restricted application role (RLS applies; not a superuser, no BYPASSRLS)
drop role if exists glacial_app;
create role glacial_app nologin;
grant usage on schema public, auth to glacial_app;
grant select on all tables in schema public to glacial_app;
grant execute on function public.is_tenant_member(uuid) to glacial_app;
grant execute on function public.tenant_role(uuid) to glacial_app;
grant execute on function auth.uid() to glacial_app;

-- seed (as superuser — RLS not enforced for seeding)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a','a@t.co'),
  ('00000000-0000-0000-0000-00000000000b','b@t.co');
insert into public.tenants (id, name, slug, created_by) values
  ('00000000-0000-0000-0000-0000000000a0','Tenant A','tenant-a','00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000b0','Tenant B','tenant-b','00000000-0000-0000-0000-00000000000b');
insert into public.tenant_memberships (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000a0','00000000-0000-0000-0000-00000000000a','admin'),
  ('00000000-0000-0000-0000-0000000000b0','00000000-0000-0000-0000-00000000000b','viewer');
insert into public.tenant_accounts (tenant_id, account_ref, environment, label) values
  ('00000000-0000-0000-0000-0000000000a0','sandbox-A1','paper','A sandbox'),
  ('00000000-0000-0000-0000-0000000000b0','sandbox-B1','paper','B sandbox');

-- ── as user-A ──
set role glacial_app;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  if (select count(*) from public.tenant_accounts) <> 1 then
    raise exception 'FAIL: user-A sees % account rows (expected 1)', (select count(*) from public.tenant_accounts);
  end if;
  if exists (select 1 from public.tenant_accounts where account_ref = 'sandbox-B1') then
    raise exception 'FAIL: user-A can read tenant-B account (cross-tenant leak)';
  end if;
  if (select count(*) from public.tenants) <> 1 then
    raise exception 'FAIL: user-A sees % tenants (expected 1)', (select count(*) from public.tenants);
  end if;
end $$;
reset role;

-- ── as user-B ──
set role glacial_app;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
begin
  if exists (select 1 from public.tenant_accounts where account_ref = 'sandbox-A1') then
    raise exception 'FAIL: user-B can read tenant-A account (cross-tenant leak)';
  end if;
  if (select count(*) from public.tenant_accounts) <> 1 then
    raise exception 'FAIL: user-B sees % account rows (expected 1)', (select count(*) from public.tenant_accounts);
  end if;
end $$;
reset role;

-- ── anonymous (no JWT sub) sees nothing ──
set role glacial_app;
set request.jwt.claim.sub = '';
do $$
begin
  if (select count(*) from public.tenant_accounts) <> 0 then
    raise exception 'FAIL: anonymous sees % account rows (expected 0)', (select count(*) from public.tenant_accounts);
  end if;
end $$;
reset role;

select 'RLS_ISOLATION_VERIFIED' as result;
