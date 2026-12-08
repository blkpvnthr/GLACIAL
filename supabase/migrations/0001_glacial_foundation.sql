-- GLACIAL M1 foundation schema — tenants, memberships, invitations, per-tenant accounts,
-- audit, preferences — with DATABASE-ENFORCED tenant isolation (RLS). Adding a tenant_id
-- column is NOT isolation; the RLS policies below are. Runs against GLACIAL's OWN Supabase
-- project (never BLKPVNTHR.OS).
--
-- Assumes Supabase's `auth` schema (auth.users, auth.uid()). The local verification
-- harness stubs these so the policy logic can be tested without the full stack.

create extension if not exists "pgcrypto";

-- ───────────────────────────── profiles ─────────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  display_name text,
  created_at  timestamptz not null default now()
);

-- ───────────────────────────── tenants ──────────────────────────────
create table if not exists public.tenants (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text unique not null,
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now()
);

create table if not exists public.tenant_memberships (
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null check (role in ('viewer','analyst','admin','owner')),
  created_at  timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index if not exists idx_memberships_user on public.tenant_memberships (user_id);

create table if not exists public.tenant_invitations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  email       text not null,
  role        text not null check (role in ('viewer','analyst','admin','owner')),
  invited_by  uuid references auth.users (id),
  token_hash  text not null,
  status      text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days'
);

-- Per-tenant brokerage/trading account references. account_ref is a GLACIAL-side handle;
-- the owner's production accounts (account01/account02) are NEVER rows here.
create table if not exists public.tenant_accounts (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  account_ref text not null,
  environment text not null default 'paper' check (environment in ('paper','live')),
  label       text,
  created_at  timestamptz not null default now(),
  unique (tenant_id, account_ref)
);

create table if not exists public.audit_events (
  id             bigint generated always as identity primary key,
  tenant_id      uuid references public.tenants (id) on delete set null,
  user_id        uuid references auth.users (id) on delete set null,
  action         text not null,
  resource       text,
  correlation_id text,
  metadata       jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists idx_audit_tenant on public.audit_events (tenant_id, created_at desc);

create table if not exists public.app_preferences (
  user_id    uuid not null references auth.users (id) on delete cascade,
  tenant_id  uuid references public.tenants (id) on delete cascade,
  key        text not null,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
-- One preference per (user, tenant-or-global, key). Expression unique index because a
-- table-level UNIQUE constraint may not contain an expression.
create unique index if not exists uq_app_preferences
  on public.app_preferences (user_id, coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

-- ───────────────── membership predicate (no RLS recursion) ──────────────
-- SECURITY DEFINER so it reads memberships without re-triggering RLS on that table.
create or replace function public.is_tenant_member(p_tenant uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant and m.user_id = auth.uid()
  );
$$;

create or replace function public.tenant_role(p_tenant uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select m.role from public.tenant_memberships m
  where m.tenant_id = p_tenant and m.user_id = auth.uid();
$$;

-- ───────────────────────────── RLS ──────────────────────────────────
alter table public.profiles            enable row level security;
alter table public.tenants             enable row level security;
alter table public.tenant_memberships  enable row level security;
alter table public.tenant_invitations  enable row level security;
alter table public.tenant_accounts     enable row level security;
alter table public.audit_events        enable row level security;
alter table public.app_preferences     enable row level security;

-- profiles: a user sees/edits only their own profile.
create policy profiles_self on public.profiles
  for select using (id = auth.uid());
create policy profiles_self_upd on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- tenants: visible only to members.
create policy tenants_member_read on public.tenants
  for select using (public.is_tenant_member(id));

-- memberships: a user sees memberships of tenants they belong to.
create policy memberships_member_read on public.tenant_memberships
  for select using (public.is_tenant_member(tenant_id));

-- invitations: only tenant admins/owners may read.
create policy invitations_admin_read on public.tenant_invitations
  for select using (public.tenant_role(tenant_id) in ('admin','owner'));

-- tenant_accounts: members read ONLY their tenant's accounts (core trading isolation).
create policy accounts_member_read on public.tenant_accounts
  for select using (public.is_tenant_member(tenant_id));

-- audit: members read their tenant's audit trail.
create policy audit_member_read on public.audit_events
  for select using (tenant_id is not null and public.is_tenant_member(tenant_id));

-- preferences: strictly the owning user's rows.
create policy prefs_self on public.app_preferences
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
