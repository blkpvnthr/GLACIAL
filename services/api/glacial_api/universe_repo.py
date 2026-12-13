"""M7.3 — Trading-universe persistence (two `UniverseRepository` implementations).

A `universe` is a MUTABLE container owned by a user within a tenant. Saving a universe appends
an IMMUTABLE, versioned `universe_snapshot` carrying a deterministic content hash — the unit of
reproducible downstream analysis. A saved snapshot NEVER changes when its parent universe is
later edited.

Two implementations satisfy the `UniverseRepository` Protocol (contracts/universe.py):

* :class:`InMemoryUniverseRepository` — used by the backend tests and fixture-mode server.
  Full CRUD + immutable snapshots + per-tenant count + duplicate. A process-wide lock simulates
  the transactional serialization the SQL path gets from a row/advisory lock, so a concurrent
  create/duplicate cannot race past `max_universes`.

* :class:`PostgresUniverseRepository` — the real Supabase path (service role, psycopg3).
  create/save/duplicate run in ONE transaction that first takes a PER-TENANT advisory lock
  (`pg_advisory_xact_lock`, auto-released at commit), THEN counts, THEN inserts — so concurrent
  create/duplicate can never exceed `max_universes`. Snapshots are INSERT-only (immutable);
  `current_version` is bumped atomically in the same transaction. Ownership + tenant scoping are
  enforced in SQL predicates even though the service role bypasses RLS (defense in depth).

LIMITS come from exactly ONE place — ``entitlements/policy.py`` — via `universe_create_check`
(count, 403) and `symbol_count_check` (per-universe symbol cap, 422). No limit numbers are
duplicated here. Content hashing + asset-class distribution come from ``universe_hash.py``.

The app falls back to the in-memory repo when no DB DSN is configured (see ``config.py`` /
``app.py``), so a live database is NOT required for the app to boot. Live Supabase/RLS and
two-user isolation verification of the Postgres path is deferred to the verification phase.
"""

from __future__ import annotations

import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from .contracts.universe import (
    DuplicateRequest,
    SnapshotCreateRequest,
    SymbolRef,
    UniverseCreateRequest,
    UniverseDetail,
    UniversePatchRequest,
    UniverseSnapshotModel,
    UniverseSummary,
)
from .entitlements.policy import symbol_count_check, universe_create_check
from .errors import UniverseLimitExceeded, UniverseSymbolLimitExceeded
from .universe_hash import asset_class_distribution, canonical_symbols, content_hash


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _canon_refs(symbols: list[SymbolRef]) -> list[SymbolRef]:
    """Normalize → de-duplicate → sort the symbol set (what we persist + hash over)."""
    raw = [s.model_dump() for s in symbols]
    return [SymbolRef(**s) for s in canonical_symbols(raw)]


def _hash_and_dist(symbols: list[SymbolRef]) -> tuple[str, dict[str, int]]:
    raw = [s.model_dump() for s in symbols]
    return content_hash(raw), asset_class_distribution(raw)


def _enforce_symbol_cap(plan: Optional[str], symbols: list[SymbolRef]) -> list[SymbolRef]:
    """Canonicalize + enforce the uniform per-universe symbol cap (422 on breach / empty)."""
    canon = _canon_refs(symbols)
    check = symbol_count_check(plan, len(canon))
    if not check.allowed:
        raise UniverseSymbolLimitExceeded(check.detail)
    return canon


# ════════════════════════════════════════════════════════════════════════════════════════
# In-memory implementation (tests + fixture mode)
# ════════════════════════════════════════════════════════════════════════════════════════
class InMemoryUniverseRepository:
    """Owner- and tenant-scoped in-memory repository satisfying the `UniverseRepository`
    Protocol. A single re-entrant lock serializes create/save/duplicate so the count limit is
    enforced transactionally (mirrors the SQL advisory lock)."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        # universe_id -> mutable container dict
        self._universes: dict[str, dict[str, Any]] = {}
        # universe_id -> {version: UniverseSnapshotModel}
        self._snapshots: dict[str, dict[int, UniverseSnapshotModel]] = {}

    # ── internals ────────────────────────────────────────────────────────────────────
    def _owned(self, tenant_id: str, owner_id: str, universe_id: str) -> Optional[dict[str, Any]]:
        u = self._universes.get(universe_id)
        if u is None or u["owner_id"] != owner_id or u["tenant_id"] != tenant_id:
            return None
        return u

    def _summary(self, u: dict[str, Any]) -> UniverseSummary:
        latest = self._snapshots.get(u["id"], {}).get(u["current_version"])
        return UniverseSummary(
            id=u["id"], tenant_id=u["tenant_id"], owner_id=u["owner_id"], name=u["name"],
            description=u["description"], current_version=u["current_version"],
            schema_version=u["schema_version"],
            symbol_count=len(latest.symbols) if latest else 0,
            created_at=u["created_at"], updated_at=u["updated_at"],
        )

    def _detail(self, u: dict[str, Any]) -> UniverseDetail:
        latest = self._snapshots.get(u["id"], {}).get(u["current_version"])
        return UniverseDetail(**self._summary(u).model_dump(), latest_snapshot=latest)

    def _insert_snapshot(
        self, u: dict[str, Any], owner_id: str, version: int, symbols: list[SymbolRef]
    ) -> UniverseSnapshotModel:
        chash, dist = _hash_and_dist(symbols)
        snap = UniverseSnapshotModel(
            id=str(uuid.uuid4()), universe_id=u["id"], version=version, schema_version=1,
            tenant_id=u["tenant_id"], owner_id=owner_id, created_by=owner_id,
            created_at=_now_iso(), symbols=list(symbols),
            asset_class_distribution=dist, content_hash=chash,
        )
        self._snapshots.setdefault(u["id"], {})[version] = snap
        return snap

    def _new_universe(
        self, tenant_id: str, owner_id: str, name: str, description: Optional[str],
        symbols: list[SymbolRef], plan: Optional[str],
    ) -> UniverseDetail:
        """Count-limit-checked create of a universe + its first immutable snapshot. Caller holds
        the lock. Symbols are already canonicalized + symbol-cap-checked."""
        count = self._count_locked(tenant_id)
        ck = universe_create_check(plan, count)
        if not ck.allowed:
            raise UniverseLimitExceeded(ck.detail)
        now = _now_iso()
        uid = str(uuid.uuid4())
        u = {
            "id": uid, "tenant_id": tenant_id, "owner_id": owner_id, "name": name,
            "description": description, "current_version": 1, "schema_version": 1,
            "created_at": now, "updated_at": now,
        }
        self._universes[uid] = u
        self._insert_snapshot(u, owner_id, 1, symbols)
        return self._detail(u)

    def _count_locked(self, tenant_id: str) -> int:
        return sum(1 for u in self._universes.values() if u["tenant_id"] == tenant_id)

    # ── protocol methods ───────────────────────────────────────────────────────────────
    def list_for_owner(self, tenant_id: str, owner_id: str) -> list[UniverseSummary]:
        with self._lock:
            return [
                self._summary(u) for u in self._universes.values()
                if u["owner_id"] == owner_id and u["tenant_id"] == tenant_id
            ]

    def count_for_tenant(self, tenant_id: str) -> int:
        with self._lock:
            return self._count_locked(tenant_id)

    def get(self, tenant_id: str, owner_id: str, universe_id: str) -> Optional[UniverseDetail]:
        with self._lock:
            u = self._owned(tenant_id, owner_id, universe_id)
            return self._detail(u) if u else None

    def create(
        self, tenant_id: str, owner_id: str, req: UniverseCreateRequest, *, plan: str
    ) -> UniverseDetail:
        symbols = _enforce_symbol_cap(plan, req.symbols)  # 422 before taking the lock
        with self._lock:
            return self._new_universe(tenant_id, owner_id, req.name, req.description, symbols, plan)

    def patch(
        self, tenant_id: str, owner_id: str, universe_id: str, req: UniversePatchRequest
    ) -> Optional[UniverseSummary]:
        with self._lock:
            u = self._owned(tenant_id, owner_id, universe_id)
            if u is None:
                return None
            if req.name is not None:
                u["name"] = req.name
            if req.description is not None:
                u["description"] = req.description
            u["updated_at"] = _now_iso()
            return self._summary(u)

    def delete(self, tenant_id: str, owner_id: str, universe_id: str) -> bool:
        with self._lock:
            u = self._owned(tenant_id, owner_id, universe_id)
            if u is None:
                return False
            self._universes.pop(universe_id, None)
            self._snapshots.pop(universe_id, None)  # cascade (matches ON DELETE CASCADE)
            return True

    def save_snapshot(
        self, tenant_id: str, owner_id: str, universe_id: str, req: SnapshotCreateRequest, *, plan: str
    ) -> Optional[UniverseSnapshotModel]:
        symbols = _enforce_symbol_cap(plan, req.symbols)
        with self._lock:
            u = self._owned(tenant_id, owner_id, universe_id)
            if u is None:
                return None
            version = u["current_version"] + 1
            snap = self._insert_snapshot(u, owner_id, version, symbols)  # append-only
            u["current_version"] = version  # bump atomically; old snapshots untouched
            u["updated_at"] = _now_iso()
            return snap

    def get_snapshot(
        self, tenant_id: str, owner_id: str, universe_id: str, version: int
    ) -> Optional[UniverseSnapshotModel]:
        with self._lock:
            u = self._owned(tenant_id, owner_id, universe_id)
            if u is None:
                return None
            return self._snapshots.get(universe_id, {}).get(version)

    def duplicate(
        self, tenant_id: str, owner_id: str, universe_id: str, req: DuplicateRequest, *, plan: str
    ) -> Optional[UniverseDetail]:
        with self._lock:
            src = self._owned(tenant_id, owner_id, universe_id)
            if src is None:
                return None
            latest = self._snapshots.get(universe_id, {}).get(src["current_version"])
            if latest is None:
                return None
            # The copied symbols are already canonical + within the cap; re-validate defensively.
            symbols = _enforce_symbol_cap(plan, list(latest.symbols))
            name = req.name or f"{src['name']} (copy)"
            return self._new_universe(tenant_id, owner_id, name, src["description"], symbols, plan)


# ════════════════════════════════════════════════════════════════════════════════════════
# Postgres implementation (Supabase, service role, psycopg3)
# ════════════════════════════════════════════════════════════════════════════════════════
class PostgresUniverseRepository:
    """Service-role psycopg3 repository against the RLS-protected tables in
    ``supabase/migrations/0006_universes.sql`` / ``0007_grants_universes.sql``.

    Transactional count-limit enforcement: create/save/duplicate open ONE transaction and FIRST
    take a per-tenant advisory lock (``pg_advisory_xact_lock(hashtextextended(tenant, 0))``,
    released automatically at commit), THEN ``count(*)`` the tenant's universes, THEN insert — so
    two concurrent create/duplicate calls serialize on the tenant and cannot both pass the count
    check. Snapshots are INSERT-only (immutable); ``current_version`` is bumped in the SAME
    transaction. Every statement additionally scopes by ``owner_id`` + ``tenant_id`` (defense in
    depth — the service role bypasses RLS, so we re-assert ownership in SQL).

    content_hash + asset_class_distribution are computed SERVER-SIDE here (never trusting a
    client-supplied value). The 30-symbol cap is enforced by the policy AND the DB CHECK.

    NOTE: live Supabase/RLS integration (including two-user isolation + concurrent-create races)
    is verified in the verification phase against a running stack; it is not exercised by the
    unit tests (which use the in-memory repo).
    """

    def __init__(self, dsn: str) -> None:
        self._dsn = dsn
        # Imported lazily so the app boots without psycopg when no DSN is configured.
        import psycopg  # noqa: F401  (import-time availability check)

        self._psycopg = psycopg
        from psycopg.rows import dict_row
        from psycopg.types.json import Jsonb

        self._dict_row = dict_row
        self._Jsonb = Jsonb

    # ── connection helpers ──────────────────────────────────────────────────────────────
    def _connect(self):
        return self._psycopg.connect(self._dsn, row_factory=self._dict_row)

    def _lock_tenant(self, cur, tenant_id: str) -> None:
        # Advisory xact lock keyed on the tenant; auto-released at commit/rollback. Serializes
        # concurrent create/duplicate for the SAME tenant without locking the tenants table.
        cur.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (tenant_id,))

    def _count(self, cur, tenant_id: str) -> int:
        cur.execute(
            "SELECT count(*)::int AS n FROM public.universes WHERE tenant_id = %s::uuid",
            (tenant_id,),
        )
        return int(cur.fetchone()["n"])

    # ── row → contract mappers ───────────────────────────────────────────────────────────
    @staticmethod
    def _iso(value: Any) -> Optional[str]:
        if value is None:
            return None
        return value.isoformat() if isinstance(value, datetime) else str(value)

    def _summary_from_row(self, row: dict[str, Any], symbol_count: int) -> UniverseSummary:
        return UniverseSummary(
            id=str(row["id"]), tenant_id=str(row["tenant_id"]), owner_id=str(row["owner_id"]),
            name=row["name"], description=row.get("description"),
            current_version=int(row["current_version"]), schema_version=int(row["schema_version"]),
            symbol_count=symbol_count,
            created_at=self._iso(row.get("created_at")), updated_at=self._iso(row.get("updated_at")),
        )

    def _snapshot_from_row(self, row: dict[str, Any]) -> UniverseSnapshotModel:
        symbols = [SymbolRef(**s) for s in (row["symbols"] or [])]
        return UniverseSnapshotModel(
            id=str(row["id"]), universe_id=str(row["universe_id"]), version=int(row["version"]),
            schema_version=int(row["schema_version"]), tenant_id=str(row["tenant_id"]),
            owner_id=str(row["owner_id"]), created_by=str(row["created_by"]),
            created_at=self._iso(row.get("created_at")), symbols=symbols,
            asset_class_distribution=dict(row.get("asset_class_distribution") or {}),
            content_hash=row["content_hash"],
        )

    def _latest_snapshot(self, cur, universe_id: str, version: int) -> Optional[dict[str, Any]]:
        cur.execute(
            "SELECT * FROM public.universe_snapshots WHERE universe_id = %s::uuid AND version = %s",
            (universe_id, version),
        )
        return cur.fetchone()

    def _insert_snapshot(
        self, cur, universe_id: str, version: int, tenant_id: str, owner_id: str,
        symbols: list[SymbolRef],
    ) -> dict[str, Any]:
        canon = _canon_refs(symbols)
        chash, dist = _hash_and_dist(canon)
        cur.execute(
            """
            INSERT INTO public.universe_snapshots
                (universe_id, version, schema_version, tenant_id, owner_id, created_by,
                 symbols, asset_class_distribution, content_hash)
            VALUES (%s::uuid, %s, 1, %s::uuid, %s::uuid, %s::uuid, %s, %s, %s)
            RETURNING *
            """,
            (universe_id, version, tenant_id, owner_id, owner_id,
             self._Jsonb([s.model_dump() for s in canon]), self._Jsonb(dist), chash),
        )
        return cur.fetchone()

    # ── protocol methods ───────────────────────────────────────────────────────────────
    def list_for_owner(self, tenant_id: str, owner_id: str) -> list[UniverseSummary]:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.*,
                       coalesce(jsonb_array_length(s.symbols), 0) AS symbol_count
                FROM public.universes u
                LEFT JOIN public.universe_snapshots s
                       ON s.universe_id = u.id AND s.version = u.current_version
                WHERE u.owner_id = %s::uuid AND u.tenant_id = %s::uuid
                ORDER BY u.created_at
                """,
                (owner_id, tenant_id),
            )
            return [self._summary_from_row(r, int(r.get("symbol_count") or 0)) for r in cur.fetchall()]

    def count_for_tenant(self, tenant_id: str) -> int:
        with self._connect() as conn, conn.cursor() as cur:
            return self._count(cur, tenant_id)

    def get(self, tenant_id: str, owner_id: str, universe_id: str) -> Optional[UniverseDetail]:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM public.universes WHERE id = %s::uuid "
                "AND owner_id = %s::uuid AND tenant_id = %s::uuid",
                (universe_id, owner_id, tenant_id),
            )
            u = cur.fetchone()
            if u is None:
                return None
            snap_row = self._latest_snapshot(cur, universe_id, int(u["current_version"]))
            latest = self._snapshot_from_row(snap_row) if snap_row else None
            summary = self._summary_from_row(u, len(latest.symbols) if latest else 0)
            return UniverseDetail(**summary.model_dump(), latest_snapshot=latest)

    def create(
        self, tenant_id: str, owner_id: str, req: UniverseCreateRequest, *, plan: str
    ) -> UniverseDetail:
        symbols = _enforce_symbol_cap(plan, req.symbols)  # 422 before any DB work
        with self._connect() as conn:
            with conn.transaction():
                cur = conn.cursor()
                self._lock_tenant(cur, tenant_id)
                ck = universe_create_check(plan, self._count(cur, tenant_id))
                if not ck.allowed:
                    raise UniverseLimitExceeded(ck.detail)
                cur.execute(
                    """
                    INSERT INTO public.universes
                        (tenant_id, owner_id, name, description, current_version, schema_version)
                    VALUES (%s::uuid, %s::uuid, %s, %s, 1, 1)
                    RETURNING *
                    """,
                    (tenant_id, owner_id, req.name, req.description),
                )
                u = cur.fetchone()
                snap_row = self._insert_snapshot(cur, str(u["id"]), 1, tenant_id, owner_id, symbols)
            latest = self._snapshot_from_row(snap_row)
            summary = self._summary_from_row(u, len(latest.symbols))
            return UniverseDetail(**summary.model_dump(), latest_snapshot=latest)

    def patch(
        self, tenant_id: str, owner_id: str, universe_id: str, req: UniversePatchRequest
    ) -> Optional[UniverseSummary]:
        with self._connect() as conn:
            with conn.transaction():
                cur = conn.cursor()
                cur.execute(
                    """
                    UPDATE public.universes
                       SET name        = coalesce(%s, name),
                           description = coalesce(%s, description)
                     WHERE id = %s::uuid AND owner_id = %s::uuid AND tenant_id = %s::uuid
                    RETURNING *
                    """,
                    (req.name, req.description, universe_id, owner_id, tenant_id),
                )
                u = cur.fetchone()
                if u is None:
                    return None
                snap_row = self._latest_snapshot(cur, universe_id, int(u["current_version"]))
            count = len(snap_row["symbols"]) if snap_row and snap_row.get("symbols") else 0
            return self._summary_from_row(u, count)

    def delete(self, tenant_id: str, owner_id: str, universe_id: str) -> bool:
        with self._connect() as conn:
            with conn.transaction():
                cur = conn.cursor()
                cur.execute(
                    "DELETE FROM public.universes WHERE id = %s::uuid "
                    "AND owner_id = %s::uuid AND tenant_id = %s::uuid",
                    (universe_id, owner_id, tenant_id),
                )
                return cur.rowcount > 0

    def save_snapshot(
        self, tenant_id: str, owner_id: str, universe_id: str, req: SnapshotCreateRequest, *, plan: str
    ) -> Optional[UniverseSnapshotModel]:
        symbols = _enforce_symbol_cap(plan, req.symbols)
        with self._connect() as conn:
            with conn.transaction():
                cur = conn.cursor()
                # Lock the universe row so the version bump + append serialize (no gap/dup version).
                cur.execute(
                    "SELECT * FROM public.universes WHERE id = %s::uuid "
                    "AND owner_id = %s::uuid AND tenant_id = %s::uuid FOR UPDATE",
                    (universe_id, owner_id, tenant_id),
                )
                u = cur.fetchone()
                if u is None:
                    return None
                version = int(u["current_version"]) + 1
                snap_row = self._insert_snapshot(cur, universe_id, version, tenant_id, owner_id, symbols)
                cur.execute(
                    "UPDATE public.universes SET current_version = %s WHERE id = %s::uuid",
                    (version, universe_id),
                )
            return self._snapshot_from_row(snap_row)

    def get_snapshot(
        self, tenant_id: str, owner_id: str, universe_id: str, version: int
    ) -> Optional[UniverseSnapshotModel]:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT s.* FROM public.universe_snapshots s
                JOIN public.universes u ON u.id = s.universe_id
                WHERE s.universe_id = %s::uuid AND s.version = %s
                  AND u.owner_id = %s::uuid AND u.tenant_id = %s::uuid
                """,
                (universe_id, version, owner_id, tenant_id),
            )
            row = cur.fetchone()
            return self._snapshot_from_row(row) if row else None

    def duplicate(
        self, tenant_id: str, owner_id: str, universe_id: str, req: DuplicateRequest, *, plan: str
    ) -> Optional[UniverseDetail]:
        with self._connect() as conn:
            with conn.transaction():
                cur = conn.cursor()
                self._lock_tenant(cur, tenant_id)
                cur.execute(
                    "SELECT * FROM public.universes WHERE id = %s::uuid "
                    "AND owner_id = %s::uuid AND tenant_id = %s::uuid",
                    (universe_id, owner_id, tenant_id),
                )
                src = cur.fetchone()
                if src is None:
                    return None
                snap_row = self._latest_snapshot(cur, universe_id, int(src["current_version"]))
                if snap_row is None:
                    return None
                symbols = _enforce_symbol_cap(plan, [SymbolRef(**s) for s in snap_row["symbols"]])
                ck = universe_create_check(plan, self._count(cur, tenant_id))
                if not ck.allowed:
                    raise UniverseLimitExceeded(ck.detail)
                name = req.name or f"{src['name']} (copy)"
                cur.execute(
                    """
                    INSERT INTO public.universes
                        (tenant_id, owner_id, name, description, current_version, schema_version)
                    VALUES (%s::uuid, %s::uuid, %s, %s, 1, 1)
                    RETURNING *
                    """,
                    (tenant_id, owner_id, name, src.get("description")),
                )
                u = cur.fetchone()
                new_snap = self._insert_snapshot(cur, str(u["id"]), 1, tenant_id, owner_id, symbols)
            latest = self._snapshot_from_row(new_snap)
            summary = self._summary_from_row(u, len(latest.symbols))
            return UniverseDetail(**summary.model_dump(), latest_snapshot=latest)
