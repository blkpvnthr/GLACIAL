-- GLACIAL M7 — Trading universes + immutable, versioned snapshots (directive §5).
--
-- A `universe` is a MUTABLE container owned by a user within a tenant. Saving a universe
-- appends an IMMUTABLE `universe_snapshot` (append-only; no update/delete policy) carrying a
-- deterministic content hash — the unit of reproducible downstream analysis. A saved snapshot
-- therefore NEVER changes when its parent universe is later modified.
--
-- Isolation model: universes are STRICTLY owner-scoped for visibility (directive §11 — saved
-- universes isolated between users); tenant_id is retained for subscription scope (count limit)
-- and the Strategy Lab handoff, and writes additionally require tenant membership.
--
-- Runs against GLACIAL's OWN Supabase project (never BLKPVNTHR.OS). RLS is the isolation;
-- grants (0007) make the tables reachable. We require BOTH.

create extension if not exists "pgcrypto";

-- ───────────────────────────── universes (mutable container) ─────────────────────────────
create table if not exists public.universes (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  owner_id        uuid not null references auth.users (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 120),
  description     text,
  current_version int  not null default 0,  -- 0 = no snapshot yet; bumped per saved snapshot
  schema_version  int  not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_universes_tenant on public.universes (tenant_id);
create index if not exists idx_universes_owner  on public.universes (owner_id);

-- ───────────────────────────── universe_snapshots (immutable) ────────────────────────────
-- The 30-symbol cap is a HARD DATABASE CEILING (defence in depth). The centralized policy
-- (entitlements/policy.py) is the authoritative limit and may configure a LOWER cap, but can
-- never exceed this ceiling without a migration.
create table if not exists public.universe_snapshots (
  id             uuid primary key default gen_random_uuid(),
  universe_id    uuid not null references public.universes (id) on delete cascade,
  version        int  not null,
  schema_version int  not null default 1,
  tenant_id      uuid not null references public.tenants (id) on delete cascade,
  owner_id       uuid not null references auth.users (id) on delete cascade,
  created_by     uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  symbols        jsonb not null,
  asset_class_distribution jsonb not null default '{}'::jsonb,
  content_hash   text not null,
  unique (universe_id, version),
  constraint snapshot_symbol_cap check (
    jsonb_typeof(symbols) = 'array'
    and jsonb_array_length(symbols) between 1 and 30
  )
);
create index if not exists idx_snapshots_universe on public.universe_snapshots (universe_id, version desc);

-- Touch updated_at on universe mutation.
create or replace function public.touch_universe_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_touch_universe on public.universes;
create trigger trg_touch_universe before update on public.universes
  for each row execute function public.touch_universe_updated_at();

-- Member-gated per-tenant universe count (subscription-scope limit). SECURITY DEFINER so it
-- counts across owners within a tenant, but returns a count ONLY to members of that tenant
-- (others get 0) — no cross-tenant information disclosure.
create or replace function public.universe_count(p_tenant uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select case
    when public.is_tenant_member(p_tenant)
      then (select count(*)::int from public.universes where tenant_id = p_tenant)
    else 0
  end;
$$;

-- ───────────────────────────────────── RLS ───────────────────────────────────────────────
alter table public.universes          enable row level security;
alter table public.universe_snapshots enable row level security;

-- universes: strictly the owning user may read; writes also require tenant membership.
drop policy if exists universes_owner_read on public.universes;
create policy universes_owner_read on public.universes
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists universes_owner_ins on public.universes;
create policy universes_owner_ins on public.universes
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.is_tenant_member(tenant_id));

drop policy if exists universes_owner_upd on public.universes;
create policy universes_owner_upd on public.universes
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and public.is_tenant_member(tenant_id));

drop policy if exists universes_owner_del on public.universes;
create policy universes_owner_del on public.universes
  for delete to authenticated using (owner_id = (select auth.uid()));

-- snapshots: owner read; owner insert (also membership). NO update/delete policy → immutable
-- from every client. (The backend service role inserts within the create/save transaction.)
drop policy if exists snapshots_owner_read on public.universe_snapshots;
create policy snapshots_owner_read on public.universe_snapshots
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists snapshots_owner_ins on public.universe_snapshots;
create policy snapshots_owner_ins on public.universe_snapshots
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.is_tenant_member(tenant_id));
