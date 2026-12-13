"""Trading-universe + immutable-snapshot contracts (M7, directives §5/§6).

A `universe` is a mutable container owned by a user within a tenant. Saving produces an
immutable, versioned `universe_snapshot` carrying a deterministic content hash — the unit
of reproducible downstream analysis. The Strategy Lab consumes a snapshot via
`UniverseHandoffV1` (never the mutable universe).
"""

from __future__ import annotations

from typing import Optional, Protocol

from pydantic import BaseModel, Field


class SymbolRef(BaseModel):
    """A canonical security reference. `canonical_id` (Alpaca asset UUID when known) guards
    against symbol collisions and asset-class differences; `symbol` is the human handle."""

    symbol: str
    asset_class: str = "us_equity"  # us_equity | crypto
    canonical_id: Optional[str] = None


# ── requests ────────────────────────────────────────────────────────────────────────
class UniverseCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=1000)
    symbols: list[SymbolRef] = Field(default_factory=list)


class UniversePatchRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=1000)


class SnapshotCreateRequest(BaseModel):
    """Save a new immutable version from the current draft symbol set."""

    symbols: list[SymbolRef] = Field(..., min_length=1)


class DuplicateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)


# ── responses ───────────────────────────────────────────────────────────────────────
class UniverseSummary(BaseModel):
    id: str
    tenant_id: str
    owner_id: str
    name: str
    description: Optional[str] = None
    current_version: int
    schema_version: int = 1
    symbol_count: int = 0
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class UniverseSnapshotModel(BaseModel):
    id: str
    universe_id: str
    version: int
    schema_version: int = 1
    tenant_id: str
    owner_id: str
    created_by: str
    created_at: Optional[str] = None
    symbols: list[SymbolRef] = Field(default_factory=list)
    asset_class_distribution: dict[str, int] = Field(default_factory=dict)
    content_hash: str


class UniverseDetail(UniverseSummary):
    latest_snapshot: Optional[UniverseSnapshotModel] = None


class UniverseListResponse(BaseModel):
    items: list[UniverseSummary] = Field(default_factory=list)
    # entitlement context so the UI can show "2 / 10 universes" honestly (server-authoritative)
    plan: str = "free"
    max_universes: Optional[int] = None  # None = unlimited
    max_symbols_per_universe: int = 30


# ── Strategy Lab handoff (versioned, forward-compatible) ─────────────────────────────
class UniverseHandoffV1(BaseModel):
    """Immutable handoff the Strategy Lab consumes. Reserved slots are DECLARED but left
    absent in M7 so later milestones extend the contract without rebuilding M7 subsystems."""

    contract_version: str = "1"
    universe_id: str
    snapshot_version: int
    content_hash: str
    name: str
    symbols: list[SymbolRef] = Field(default_factory=list)
    asset_class_distribution: dict[str, int] = Field(default_factory=dict)
    snapshot_created_at: Optional[str] = None
    tenant_id: str
    owner_id: str
    data_availability: dict[str, str] = Field(
        default_factory=lambda: {
            "bars": "available",
            "snapshots": "available",
            "market_cap": "unavailable",
            "sector": "unavailable",
        }
    )
    # Reserved, forward-compatible — ABSENT in M7 (not implemented / not fabricated):
    #   strategy_selection, risk_config, backtest, atlas_optimization,
    #   strix_verification, paper_promotion, live_execution


# ── repository contract (implemented over Supabase in M7.3; in-memory for tests) ─────
class UniverseRepository(Protocol):
    """All methods are tenant- and owner-scoped by the caller's verified principal.
    Count/create/duplicate MUST enforce the universe-count limit transactionally."""

    def list_for_owner(self, tenant_id: str, owner_id: str) -> list[UniverseSummary]: ...

    def count_for_tenant(self, tenant_id: str) -> int: ...

    def get(self, tenant_id: str, owner_id: str, universe_id: str) -> Optional[UniverseDetail]: ...

    def create(
        self, tenant_id: str, owner_id: str, req: UniverseCreateRequest, *, plan: str
    ) -> UniverseDetail:
        """Create a universe + its first immutable snapshot, enforcing the count limit under
        a transaction (row lock) and the 30-symbol cap. Raises on limit breach."""
        ...

    def patch(
        self, tenant_id: str, owner_id: str, universe_id: str, req: UniversePatchRequest
    ) -> Optional[UniverseSummary]: ...

    def delete(self, tenant_id: str, owner_id: str, universe_id: str) -> bool: ...

    def save_snapshot(
        self, tenant_id: str, owner_id: str, universe_id: str, req: SnapshotCreateRequest, *, plan: str
    ) -> Optional[UniverseSnapshotModel]:
        """Append a new immutable version. Existing snapshots are never mutated."""
        ...

    def get_snapshot(
        self, tenant_id: str, owner_id: str, universe_id: str, version: int
    ) -> Optional[UniverseSnapshotModel]: ...

    def duplicate(
        self, tenant_id: str, owner_id: str, universe_id: str, req: DuplicateRequest, *, plan: str
    ) -> Optional[UniverseDetail]:
        """Clone the latest snapshot into a new universe, enforcing the count limit."""
        ...
