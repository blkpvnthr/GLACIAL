-- Supabase role grants so PostgREST/`authenticated` can reach the tables; RLS then filters.
-- (RLS without a grant yields permission-denied, not tenant-filtered access — grant + RLS together.)
grant usage on schema public to anon, authenticated, service_role;

grant select on public.tenants, public.tenant_memberships, public.tenant_invitations,
  public.tenant_accounts, public.audit_events, public.profiles to authenticated;
grant select, insert, update, delete on public.app_preferences to authenticated;

-- service_role bypasses RLS (used only server-side for seeding/admin).
grant all on all tables in schema public to service_role;
