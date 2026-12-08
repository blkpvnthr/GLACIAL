-- M2.3 generalized account registry. Extends tenant_accounts (does NOT duplicate it) and adds
-- brokerage_connections. Distinguishes: user / tenant / internal-account / brokerage-account /
-- brokerage-connection / environment / engine-runtime / strategy-deployment identities.
-- Credentials are referenced, NEVER stored in plaintext in application tables.

-- ── brokerage connections (per-tenant; one credential set) ──
create table if not exists public.brokerage_connections (
  connection_id        uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants (id) on delete cascade,
  provider             text not null check (provider in ('alpaca')),           -- extensible allow-list
  environment          text not null check (environment in ('paper','live')),
  -- Opaque handle into a secure server-side secret store (e.g. Supabase Vault / cloud KMS).
  -- NEVER a plaintext API key/secret. The reference is useless without server-side store access.
  credential_reference text not null,
  connection_status    text not null default 'pending'
                         check (connection_status in ('pending','active','revoked','error')),
  display_name         text,
  capabilities         jsonb not null default '{}'::jsonb,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists idx_conn_tenant on public.brokerage_connections (tenant_id);

-- ── extend tenant_accounts into the registry (id = internal account_id) ──
alter table public.tenant_accounts
  add column if not exists brokerage_provider text,
  add column if not exists provider_account_id text,
  add column if not exists connection_id uuid references public.brokerage_connections (connection_id) on delete set null,
  add column if not exists runtime_id text,                                     -- engine runtime handle
  add column if not exists account_status text not null default 'inactive'
     check (account_status in ('inactive','connecting','active','suspended','error')),
  add column if not exists capabilities jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

-- One registry row per REAL brokerage account (prevents two tenants/records claiming the same
-- brokerage account) and at most one engine runtime per brokerage account (no competing runtimes).
create unique index if not exists uq_account_provider
  on public.tenant_accounts (brokerage_provider, provider_account_id)
  where provider_account_id is not null;
create unique index if not exists uq_account_runtime
  on public.tenant_accounts (runtime_id) where runtime_id is not null;

-- ── RLS + grants ──
alter table public.brokerage_connections enable row level security;
-- Connections are readable by tenant members; the credential_reference is an opaque handle, and
-- the secret itself is never in this table — but only admins/owners should see connection rows.
create policy connections_admin_read on public.brokerage_connections
  for select using (public.tenant_role(tenant_id) in ('admin','owner'));

grant select on public.brokerage_connections to authenticated;
grant all on public.brokerage_connections to service_role;
