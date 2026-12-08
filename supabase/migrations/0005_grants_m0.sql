-- GLACIAL M0 — Data API grants for the new authorization substrate. RLS (0004) filters
-- WHICH ROWS are visible; these GRANTs make the tables reachable at all. Without both, a
-- table is either invisible (no grant) or unfiltered (no RLS) — we require both.
--
-- Privilege-bearing tables (entitlements, trading authorizations, service authorizations)
-- are READ-ONLY to `authenticated`: granting those rights is a backend/service-role-only
-- operation that passes through the AAL-aware authorization boundary. Only the two
-- non-privilege-bearing preference tables accept self-scoped writes.

-- Read-only to authenticated (RLS already restricts to the caller's own tenants/rows).
grant select on public.subscription_entitlements to authenticated;
grant select on public.trading_authorizations    to authenticated;
grant select on public.service_authorizations     to authenticated;

-- Self-scoped read/write (RLS pins every row to auth.uid()).
grant select, insert, update on public.security_preferences to authenticated;
grant select, insert, update on public.onboarding_state      to authenticated;

-- Helper functions callable by the app. ONLY the self-scoped ones are exposed to authenticated:
--   • current_user_requires_mfa() wraps auth.uid()           → safe (reveals only the caller)
--   • live_trading_enabled(tenant,account) is is_tenant_member-gated → safe (members only)
-- user_requires_mfa(uuid) takes an ARBITRARY user id and is SECURITY DEFINER (bypasses RLS), so
-- exposing it would let any authenticated caller probe another user's live-trading/MFA posture
-- (information disclosure). It is a backend-only primitive → service_role only.
grant execute on function public.current_user_requires_mfa()         to authenticated;
grant execute on function public.live_trading_enabled(uuid, uuid)    to authenticated;
revoke execute on function public.user_requires_mfa(uuid)            from public;
grant  execute on function public.user_requires_mfa(uuid)            to service_role;

-- Self-provisioning: authenticated may provision ONLY themselves (provision_me → auth.uid()).
-- provision_user(uuid) is a privileged backend operation — service_role only; EXECUTE is
-- revoked from PUBLIC so it is not callable by anon/authenticated (it is SECURITY DEFINER).
grant execute on function public.provision_me() to authenticated;
revoke execute on function public.provision_user(uuid) from public;
grant execute on function public.provision_user(uuid) to service_role;

-- service_role bypasses RLS and performs all privileged writes (provisioning, billing,
-- enabling live trading, issuing/revoking engine authorizations).
grant all on public.subscription_entitlements to service_role;
grant all on public.trading_authorizations    to service_role;
grant all on public.security_preferences       to service_role;
grant all on public.onboarding_state           to service_role;
grant all on public.service_authorizations     to service_role;
