-- GLACIAL M0 — Commercial Authentication, Identity & Conditional MFA.
--
-- Extends the M1/M2 foundation (profiles/tenants/memberships/accounts/brokerage_connections)
-- with the CENTRALIZED AUTHORIZATION substrate: subscription entitlements, trading
-- authorizations, security preferences, onboarding state, and scoped engine service
-- authorizations — each an INDEPENDENT concept (never collapsed into one role/boolean).
--
-- Design invariants (see docs/authentication/AUTHORIZATION-MATRIX.md):
--   • External identities are Supabase's canonical `auth.identities` — NOT duplicated here.
--   • Live trading DEFAULTS DISABLED for every new account (directive §7).
--   • Subscription entitlement is INDEPENDENT of authentication assurance (directive §19).
--   • Brokerage connection is INDEPENDENT of execution authorization (directive §19).
--   • Conditional MFA: mandatory ONLY when a live-trading authorization is active
--     (directive §6) — determined by `public.user_requires_mfa`, enforced at the backend
--     authorization boundary (NOT only by RLS/frontend).
--   • Authorization-granting tables are SERVICE-ROLE-WRITE-ONLY; `authenticated` gets
--     SELECT (RLS-filtered) plus self-write ONLY on non-privilege-bearing preference rows.
--   • Credentials are referenced by opaque handle, NEVER stored in plaintext.
--
-- Runs against GLACIAL's OWN Supabase project (never BLKPVNTHR.OS).

create extension if not exists "pgcrypto";

-- ════════════════════════════ subscription entitlements ════════════════════════════
-- One entitlement per workspace (tenant). `live_trading_capable` means the PLAN permits
-- live trading as a capability — it is NOT authorization to trade (that is a separate,
-- explicit, MFA-gated grant in trading_authorizations). Default Free → not capable.
create table if not exists public.subscription_entitlements (
  tenant_id             uuid primary key references public.tenants (id) on delete cascade,
  plan                  text not null default 'free'
                           check (plan in ('free','pro','premium')),
  status                text not null default 'active'
                           check (status in ('active','trialing','past_due','canceled')),
  live_trading_capable  boolean not null default false,  -- plan permits live trading at all
  billing_reference     text,                            -- opaque handle (Stripe cust/sub), never a secret
  updated_at            timestamptz not null default now()
);

-- ════════════════════════════ trading authorizations ═══════════════════════════════
-- THE live-execution gate. Independent of subscription, brokerage connection, and MFA
-- enrollment. Every new account row defaults to live trading DISABLED. Transitioning to
-- active is a backend-only (service-role) operation that requires AAL2 + entitlement +
-- brokerage verification + risk constraints + explicit user authorization (directive §7).
create table if not exists public.trading_authorizations (
  tenant_id             uuid not null references public.tenants (id) on delete cascade,
  account_id            uuid not null references public.tenant_accounts (id) on delete cascade,
  live_trading_enabled  boolean not null default false,  -- DEFAULT DISABLED (directive §7)
  status                text not null default 'disabled'
                           check (status in ('disabled','pending','active','suspended','revoked')),
  scope                 jsonb not null default '{}'::jsonb,  -- scoped execution authorization
  authorized_by         uuid references auth.users (id),
  authorized_at         timestamptz,
  revoked_at            timestamptz,
  updated_at            timestamptz not null default now(),
  primary key (tenant_id, account_id),
  -- An authorization can be marked live only when it is also active (belt + suspenders so a
  -- stray UPDATE can never leave live_trading_enabled=true with a non-active status).
  constraint live_requires_active check (not live_trading_enabled or status = 'active')
);
create index if not exists idx_trading_authz_tenant on public.trading_authorizations (tenant_id);

-- ════════════════════════════ security preferences ═════════════════════════════════
-- Per-user security preferences. Holds only NON-privilege-bearing state (voluntary MFA
-- opt-in, preferred factor) — enabling actual MFA happens through GoTrue factors
-- (auth.mfa), not this flag, so self-write is safe.
create table if not exists public.security_preferences (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  mfa_opt_in       boolean not null default false,   -- user voluntarily wants MFA
  preferred_factor text check (preferred_factor in ('totp','phone','webauthn')),
  updated_at       timestamptz not null default now()
);

-- ════════════════════════════ onboarding state ═════════════════════════════════════
-- Resumable onboarding state machine (directive §14). Carries no authorization power.
create table if not exists public.onboarding_state (
  user_id             uuid not null references auth.users (id) on delete cascade,
  tenant_id           uuid not null references public.tenants (id) on delete cascade,
  status              text not null default 'not_started'
                         check (status in ('not_started','in_progress','skipped','completed')),
  current_step        int  not null default 0,
  last_completed_step int  not null default 0,
  updated_at          timestamptz not null default now(),
  primary key (user_id, tenant_id)
);

-- ════════════════════════════ service authorizations ═══════════════════════════════
-- Scoped, revocable, expiring authorizations under which an engine (C-Engine / ATLAS /
-- STRIX) executes a tenant's workload (directive §I). Autonomous engine execution does
-- NOT depend on a browser session; it operates under one of these, independently
-- revocable. credential_reference is an opaque handle into a server-side secret store.
create table if not exists public.service_authorizations (
  authorization_id     uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants (id) on delete cascade,
  engine               text not null check (engine in ('cengine','atlas','strix')),
  scope                jsonb not null default '{}'::jsonb,   -- engine-specific permissions
  credential_reference text,                                 -- opaque handle; NEVER plaintext
  correlation_id       text,                                 -- audit correlation / request provenance
  issued_at            timestamptz not null default now(),
  expires_at           timestamptz,                          -- expiration / rotation
  revoked              boolean not null default false,
  revoked_at           timestamptz,
  created_by           uuid references auth.users (id)
);
create index if not exists idx_service_authz_tenant on public.service_authorizations (tenant_id, engine);

-- ════════════════════════ conditional-MFA determinants (helpers) ═══════════════════
-- SECURITY DEFINER + fixed search_path, and SELF-SCOPED (each only reveals the caller's own
-- authorization state) so they are safe to expose and safe to use inside RLS without
-- recursion. These are the single source of truth for "does this user require MFA?".

-- True iff the user has at least one ACTIVE live-trading authorization in a tenant they
-- belong to. This — not subscription tier — is what makes MFA mandatory (directive §6).
create or replace function public.user_requires_mfa(p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.trading_authorizations ta
    join public.tenant_memberships m
      on m.tenant_id = ta.tenant_id and m.user_id = p_user
    where ta.live_trading_enabled = true and ta.status = 'active'
  );
$$;

-- Convenience wrapper for the current caller (used by the frontend via RPC and by RLS).
create or replace function public.current_user_requires_mfa()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.user_requires_mfa(auth.uid());
$$;

-- Live-trading status for a specific (tenant, account) — members only; others get false.
create or replace function public.live_trading_enabled(p_tenant uuid, p_account uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((
    select ta.live_trading_enabled and ta.status = 'active'
    from public.trading_authorizations ta
    where ta.tenant_id = p_tenant and ta.account_id = p_account
      and public.is_tenant_member(p_tenant)
  ), false);
$$;

-- ════════════════════ transactional, idempotent account provisioning ═══════════════
-- GLACIAL provisions accounts via a BACKEND-INVOKED function rather than an `auth.users`
-- INSERT trigger. Rationale: a trigger on auth.users takes an ACCESS EXCLUSIVE lock that
-- contends with GoTrue, and a trigger error aborts the whole sign-up (opaque 500). A
-- backend-invoked, idempotent function is lock-friendly, testable, and controllable — and
-- still satisfies "transactional and idempotent" + "no duplicate workspaces on OAuth
-- retry" (directive §9).
--
-- Idempotency + race-safety: a transaction-scoped advisory lock keyed on the user id
-- serializes concurrent first-requests (e.g. two retried OAuth callbacks landing at once),
-- and every insert is ON CONFLICT DO NOTHING. Linking a SECOND provider to an existing
-- user reuses the same auth.users id, so provisioning is a no-op → never forks a second
-- workspace. New accounts create NO trading_authorizations row → live trading disabled by
-- default (directive §7).
create or replace function public.provision_user(p_user uuid)
returns uuid                       -- the user's personal workspace (tenant) id
language plpgsql security definer set search_path = public
as $$
declare
  v_tenant uuid;
  v_email  text;
  v_meta   jsonb;
  -- Full user-id hex (not truncated) so the slug is collision-free — two users can never map to
  -- the same workspace slug and thus never inject an owner membership into each other's workspace.
  v_slug   text := 'ws-' || replace(p_user::text, '-', '');
  v_name   text;
begin
  if p_user is null then
    raise exception 'provision_user: null user id';
  end if;
  -- Serialize concurrent provisioning of the SAME user (race-safe idempotency).
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));

  select email, raw_user_meta_data into v_email, v_meta from auth.users where id = p_user;
  if not found then
    raise exception 'provision_user: unknown user %', p_user;  -- fail closed
  end if;
  v_name := coalesce(nullif(v_meta->>'full_name', ''), nullif(v_meta->>'name', ''),
                     split_part(coalesce(v_email, 'user'), '@', 1));

  insert into public.profiles (id, email, display_name)
  values (p_user, v_email, v_name)
  on conflict (id) do nothing;

  insert into public.tenants (id, name, slug, created_by)
  values (gen_random_uuid(), v_name || '''s Workspace', v_slug, p_user)
  on conflict (slug) do nothing;
  select id into v_tenant from public.tenants where slug = v_slug;

  insert into public.tenant_memberships (tenant_id, user_id, role)
  values (v_tenant, p_user, 'owner')
  on conflict (tenant_id, user_id) do nothing;

  -- default FREE entitlement — INDEPENDENT of assurance; not live-capable (directive §19)
  insert into public.subscription_entitlements (tenant_id, plan, status, live_trading_capable)
  values (v_tenant, 'free', 'active', false)
  on conflict (tenant_id) do nothing;

  -- onboarding starts un-begun; resumable (directive §14)
  insert into public.onboarding_state (user_id, tenant_id, status)
  values (p_user, v_tenant, 'not_started')
  on conflict (user_id, tenant_id) do nothing;

  insert into public.security_preferences (user_id, mfa_opt_in)
  values (p_user, false)
  on conflict (user_id) do nothing;

  return v_tenant;
end;
$$;

-- Self-provisioning for the current caller — provisions ONLY auth.uid(), so it is safe to
-- expose to `authenticated` (a user can only ever provision their own account). The
-- frontend may call this via RPC immediately after sign-up / OAuth callback; the backend
-- calls provision_user() with the service role. Both are idempotent and converge.
create or replace function public.provision_me()
returns uuid
language sql security definer set search_path = public
as $$
  select public.provision_user(auth.uid());
$$;

-- ════════════════════════════════════ RLS ══════════════════════════════════════════
alter table public.subscription_entitlements enable row level security;
alter table public.trading_authorizations    enable row level security;
alter table public.security_preferences       enable row level security;
alter table public.onboarding_state           enable row level security;
alter table public.service_authorizations     enable row level security;

-- Policies are declared drop-then-create so the migration is safely re-runnable (e.g. after
-- a partial apply) without CREATE POLICY's non-idempotency erroring on a second run.

-- subscription_entitlements: members read their workspace's entitlement; NO client writes
-- (changing a plan is a billing-server/service-role operation).
drop policy if exists entitlements_member_read on public.subscription_entitlements;
create policy entitlements_member_read on public.subscription_entitlements
  for select to authenticated using (public.is_tenant_member(tenant_id));

-- trading_authorizations: members read their workspace's authorizations; NO client writes
-- (enabling live trading is a backend-only, AAL2-gated, service-role operation).
drop policy if exists trading_authz_member_read on public.trading_authorizations;
create policy trading_authz_member_read on public.trading_authorizations
  for select to authenticated using (public.is_tenant_member(tenant_id));

-- security_preferences: strictly the owning user; self-write is safe (no privilege power).
drop policy if exists sec_prefs_self_read on public.security_preferences;
create policy sec_prefs_self_read on public.security_preferences
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists sec_prefs_self_ins on public.security_preferences;
create policy sec_prefs_self_ins on public.security_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists sec_prefs_self_upd on public.security_preferences;
create policy sec_prefs_self_upd on public.security_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- onboarding_state: strictly the owning user AND only for a workspace they belong to — the
-- membership predicate on write prevents inserting/advancing onboarding rows for an arbitrary
-- (foreign) tenant id.
drop policy if exists onboarding_self_read on public.onboarding_state;
create policy onboarding_self_read on public.onboarding_state
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists onboarding_self_ins on public.onboarding_state;
create policy onboarding_self_ins on public.onboarding_state
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_tenant_member(tenant_id));
drop policy if exists onboarding_self_upd on public.onboarding_state;
create policy onboarding_self_upd on public.onboarding_state
  for update to authenticated
  using (user_id = (select auth.uid()) and public.is_tenant_member(tenant_id))
  with check (user_id = (select auth.uid()) and public.is_tenant_member(tenant_id));

-- service_authorizations: only workspace admins/owners may read; NO client writes
-- (issuing/revoking engine authorizations is a backend-only, service-role operation).
drop policy if exists service_authz_admin_read on public.service_authorizations;
create policy service_authz_admin_read on public.service_authorizations
  for select to authenticated using (public.tenant_role(tenant_id) in ('admin','owner'));
