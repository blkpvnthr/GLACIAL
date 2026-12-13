-- GLACIAL M7 — Data API grants for universes + snapshots. RLS (0006) filters WHICH ROWS are
-- visible; these GRANTs make the tables reachable at all. We require BOTH.
--
-- Universes are USER DATA (like preferences), so `authenticated` gets self-scoped CRUD
-- (RLS pins every row to the owner). Snapshots are append-only: select + insert only — no
-- update/delete grant, reinforcing the no-update/delete RLS (immutability, directive §5).

grant select, insert, update, delete on public.universes          to authenticated;
grant select, insert                 on public.universe_snapshots to authenticated;

-- Member-gated per-tenant count helper (safe: returns 0 to non-members).
grant execute on function public.universe_count(uuid) to authenticated, service_role;

-- service_role bypasses RLS and performs the transactional create/save/duplicate writes
-- (count enforced under a per-tenant row lock) + snapshot inserts.
grant all on public.universes          to service_role;
grant all on public.universe_snapshots to service_role;
