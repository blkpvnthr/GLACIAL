"""M7.3 — GLACIAL backend trading-universe persistence routes.

The browser calls THESE routes on the GLACIAL backend to persist its trading universes to
Supabase. A `universe` is a mutable, owner-scoped container; saving appends an IMMUTABLE,
versioned snapshot carrying a deterministic content hash. The Strategy Lab consumes a snapshot
via `UniverseHandoffV1` (never the mutable universe).

Every route authenticates the principal and resolves tenant context via `current_tenant`
(identical to the existing /api/trading proxy routes), then enforces OWNERSHIP in the repository
(owner == principal.user_id — a caller can only ever touch its OWN universes; a cross-owner id
returns 404). Entitlement limits are enforced SERVER-SIDE and TRANSACTIONALLY in the repository
via the centralized policy — the saved-universe COUNT cap (403 `universe_limit_exceeded`) and the
uniform per-universe SYMBOL cap (422 `universe_symbol_limit_exceeded`). Limit numbers live only in
``entitlements/policy.py``; they are never hardcoded here.

IMPORTANT — write-rail distinction: these endpoints WRITE user data to GLACIAL's OWN Supabase
(universes/snapshots), exactly like user preferences. They are NOT trading writes, so they are
governed by NEITHER the M1 `read_only` order-submission rail NOR the M0 live-trading authorization
boundary (which gate broker order flow). Universe persistence is always available to an
authenticated, entitled member.

Declared via a single `app.include_router(build_universe_router(...))` in ``app.py``.
"""

from __future__ import annotations

from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, Query

from ..contracts.universe import (
    DuplicateRequest,
    SnapshotCreateRequest,
    UniverseCreateRequest,
    UniverseDetail,
    UniverseHandoffV1,
    UniverseListResponse,
    UniversePatchRequest,
    UniverseRepository,
    UniverseSnapshotModel,
    UniverseSummary,
)
from ..entitlements.policy import load_universe_limits
from ..errors import NotFound

# Dependency/closure types supplied by app.create_app (kept loose to avoid import cycles).
CurrentTenantDep = Callable[..., Any]       # FastAPI dependency → (tenant_id, principal)
PlanForTenant = Callable[[str], Optional[str]]  # tenant_id → subscription plan (None → fallback)


def build_universe_router(
    *,
    universe_repo: UniverseRepository,
    current_tenant: CurrentTenantDep,
    plan_for: PlanForTenant,
) -> APIRouter:
    """Build the universe-persistence APIRouter, bound to the app's repo + auth closures.

    `plan_for(tenant_id)` resolves the tenant's subscription plan from the membership repo so the
    repository can enforce the count limit against the correct allowance; `None` falls back to the
    most restrictive tier inside the policy.
    """
    router = APIRouter()

    def _plan(tenant_id: str) -> Optional[str]:
        try:
            return plan_for(tenant_id)
        except Exception:  # noqa: BLE001 — a missing entitlement is simply the fallback tier
            return None

    @router.get("/api/universes", response_model=UniverseListResponse)
    async def list_universes(ctx: tuple = Depends(current_tenant)) -> UniverseListResponse:
        tenant_id, principal = ctx
        items = universe_repo.list_for_owner(tenant_id, principal.user_id)
        plan = (_plan(tenant_id) or "free")
        limits = load_universe_limits()
        pl = limits.get(plan.lower(), limits["free"])
        return UniverseListResponse(
            items=items, plan=plan,
            max_universes=pl["max_universes"],
            max_symbols_per_universe=pl["max_symbols_per_universe"] or 30,
        )

    @router.post("/api/universes", response_model=UniverseDetail, status_code=201)
    async def create_universe(
        req: UniverseCreateRequest, ctx: tuple = Depends(current_tenant)
    ) -> UniverseDetail:
        tenant_id, principal = ctx
        # Repo enforces the symbol cap (→422) and the count limit (→403) transactionally.
        return universe_repo.create(tenant_id, principal.user_id, req, plan=_plan(tenant_id))

    @router.get("/api/universes/{universe_id}", response_model=UniverseDetail)
    async def get_universe(universe_id: str, ctx: tuple = Depends(current_tenant)) -> UniverseDetail:
        tenant_id, principal = ctx
        detail = universe_repo.get(tenant_id, principal.user_id, universe_id)
        if detail is None:  # not owned / missing — never reveal another user's universe
            raise NotFound(f"no universe {universe_id!r}")
        return detail

    @router.patch("/api/universes/{universe_id}", response_model=UniverseSummary)
    async def patch_universe(
        universe_id: str, req: UniversePatchRequest, ctx: tuple = Depends(current_tenant)
    ) -> UniverseSummary:
        tenant_id, principal = ctx
        summary = universe_repo.patch(tenant_id, principal.user_id, universe_id, req)
        if summary is None:
            raise NotFound(f"no universe {universe_id!r}")
        return summary

    @router.delete("/api/universes/{universe_id}")
    async def delete_universe(universe_id: str, ctx: tuple = Depends(current_tenant)) -> dict:
        tenant_id, principal = ctx
        if not universe_repo.delete(tenant_id, principal.user_id, universe_id):
            raise NotFound(f"no universe {universe_id!r}")
        return {"id": universe_id, "deleted": True}

    @router.post(
        "/api/universes/{universe_id}/snapshots",
        response_model=UniverseSnapshotModel, status_code=201,
    )
    async def save_snapshot(
        universe_id: str, req: SnapshotCreateRequest, ctx: tuple = Depends(current_tenant)
    ) -> UniverseSnapshotModel:
        tenant_id, principal = ctx
        # New immutable version; existing snapshots are never mutated. Symbol cap → 422.
        snap = universe_repo.save_snapshot(
            tenant_id, principal.user_id, universe_id, req, plan=_plan(tenant_id)
        )
        if snap is None:
            raise NotFound(f"no universe {universe_id!r}")
        return snap

    @router.get(
        "/api/universes/{universe_id}/snapshots/{version}",
        response_model=UniverseSnapshotModel,
    )
    async def get_snapshot(
        universe_id: str, version: int, ctx: tuple = Depends(current_tenant)
    ) -> UniverseSnapshotModel:
        tenant_id, principal = ctx
        snap = universe_repo.get_snapshot(tenant_id, principal.user_id, universe_id, version)
        if snap is None:
            raise NotFound(f"no snapshot v{version} for universe {universe_id!r}")
        return snap

    @router.post(
        "/api/universes/{universe_id}/duplicate",
        response_model=UniverseDetail, status_code=201,
    )
    async def duplicate_universe(
        universe_id: str, req: DuplicateRequest, ctx: tuple = Depends(current_tenant)
    ) -> UniverseDetail:
        tenant_id, principal = ctx
        # Clones the latest immutable snapshot into a NEW universe; count limit → 403.
        detail = universe_repo.duplicate(
            tenant_id, principal.user_id, universe_id, req, plan=_plan(tenant_id)
        )
        if detail is None:
            raise NotFound(f"no universe {universe_id!r}")
        return detail

    @router.get("/api/universes/{universe_id}/handoff", response_model=UniverseHandoffV1)
    async def universe_handoff(
        universe_id: str,
        version: Optional[int] = Query(default=None),
        ctx: tuple = Depends(current_tenant),
    ) -> UniverseHandoffV1:
        """Immutable Strategy-Lab handoff: the EXACT snapshot by (id, version). `version` omitted
        → the universe's current version. The Strategy Lab consumes this, never the mutable
        universe."""
        tenant_id, principal = ctx
        detail = universe_repo.get(tenant_id, principal.user_id, universe_id)
        if detail is None:
            raise NotFound(f"no universe {universe_id!r}")
        v = version if version is not None else detail.current_version
        snap = universe_repo.get_snapshot(tenant_id, principal.user_id, universe_id, v)
        if snap is None:
            raise NotFound(f"no snapshot v{v} for universe {universe_id!r}")
        return UniverseHandoffV1(
            universe_id=universe_id, snapshot_version=snap.version, content_hash=snap.content_hash,
            name=detail.name, symbols=snap.symbols,
            asset_class_distribution=snap.asset_class_distribution,
            snapshot_created_at=snap.created_at, tenant_id=tenant_id, owner_id=principal.user_id,
        )

    return router
