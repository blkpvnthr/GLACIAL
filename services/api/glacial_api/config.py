"""Backend settings, resolved from the environment (own GLACIAL project only)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Optional


def _csv(v: Optional[str]) -> list[str]:
    return [x.strip() for x in (v or "").split(",") if x.strip()]


@dataclass(frozen=True, slots=True)
class Settings:
    # Supabase (GLACIAL's OWN project — never BLKPVNTHR.OS).
    supabase_url: str = ""
    supabase_issuer: str = ""          # e.g. https://<proj>.supabase.co/auth/v1
    supabase_audience: str = "authenticated"
    supabase_jwks_url: str = ""        # e.g. {supabase_url}/auth/v1/.well-known/jwks.json
    supabase_hs256_secret: str = ""    # legacy shared-secret path (optional)
    # CORS — locked to GLACIAL's own origins.
    allowed_origins: tuple[str, ...] = field(default_factory=tuple)
    # C-Engine gateway (server-side only; NEVER exposed to the browser).
    cengine_gateway_base_url: str = ""
    # ATLAS Quantum-Observatory (server-side only; the base URL and bearer token are
    # NEVER exposed to the browser — the browser drives experiments through this backend).
    atlas_base_url: str = "http://127.0.0.1:8099"
    atlas_api_token: str = "dev"
    # Durable, owner-scoped persistence for saved Observatory experiments (server-side only).
    # ATLAS's run store is in-memory; GLACIAL persists the authoritative RunRecord here so a
    # user's saved experiments survive a browser reload AND an ATLAS restart.
    observatory_db_path: str = "./state/observatory.sqlite"
    # M7.3 trading-universe persistence. Service-role Postgres DSN for GLACIAL's OWN Supabase
    # project (universes/snapshots). Server-side only; NEVER exposed to the browser. When empty,
    # the app falls back to the in-memory universe repository so it boots without a live DB.
    universe_db_dsn: str = ""
    # M1 safety rails.
    read_only: bool = True             # M1 is strictly read-only (no writes)
    fixture_mode: bool = False         # serve recorded gateway fixtures (M1 verification)
    dev_allow_anon: bool = False       # local dev only
    # Observatory resource-admission caps (CP7). Bound the workloads forwarded to ATLAS so a
    # resource-constrained host (e.g. a small OCI ARM64 box) is never asked to allocate an unsafe
    # 2^n statevector or hold a worker too long. Defaults match ATLAS's own limits; tighten via env
    # on constrained hosts (see docs/observatory/DEPLOYMENT_CP7.md). 0 = unbounded.
    obs_max_qubits: int = 20                 # ATLAS hard cap; recommend 14 on small OCI hosts
    obs_record_layers_max_qubits: int = 20   # refuse record_layers above this (per-layer 2^n snapshots)
    obs_max_shots: int = 1_000_000
    obs_max_stream_pacing_ms: int = 250
    # M0 authorization.
    reauth_max_age_seconds: int = 300  # recent-reauth window for sensitive live operations
    # Live-trading activation remains DISABLED in M0 (directive §7). Even when every gate
    # passes, the API refuses to flip the live bit while this is false. Server-side only.
    allow_live_activation: bool = False

    @property
    def auth_configured(self) -> bool:
        return bool(self.supabase_issuer and (self.supabase_jwks_url or self.supabase_hs256_secret))


def load_settings(env: Optional[dict] = None) -> Settings:
    e = os.environ if env is None else env
    url = e.get("GLACIAL_SUPABASE_URL", "").rstrip("/")
    issuer = e.get("GLACIAL_SUPABASE_ISSUER") or (f"{url}/auth/v1" if url else "")
    jwks = e.get("GLACIAL_SUPABASE_JWKS_URL") or (f"{url}/auth/v1/.well-known/jwks.json" if url else "")
    return Settings(
        supabase_url=url,
        supabase_issuer=issuer,
        supabase_audience=e.get("GLACIAL_SUPABASE_AUDIENCE", "authenticated"),
        supabase_jwks_url=jwks,
        supabase_hs256_secret=e.get("GLACIAL_SUPABASE_HS256_SECRET", ""),
        allowed_origins=tuple(_csv(e.get("GLACIAL_ALLOWED_ORIGINS"))),
        cengine_gateway_base_url=e.get("GLACIAL_CENGINE_GATEWAY_URL", ""),
        atlas_base_url=e.get("ATLAS_BASE_URL", "http://127.0.0.1:8099"),
        atlas_api_token=e.get("ATLAS_API_TOKEN", "dev"),
        observatory_db_path=e.get("GLACIAL_OBSERVATORY_DB", "./state/observatory.sqlite"),
        universe_db_dsn=e.get("GLACIAL_UNIVERSE_DB_DSN", "") or e.get("GLACIAL_DATABASE_URL", ""),
        obs_max_qubits=int(e.get("GLACIAL_OBS_MAX_QUBITS", "20") or "20"),
        obs_record_layers_max_qubits=int(e.get("GLACIAL_OBS_RECORD_LAYERS_MAX_QUBITS", "20") or "20"),
        obs_max_shots=int(e.get("GLACIAL_OBS_MAX_SHOTS", "1000000") or "1000000"),
        obs_max_stream_pacing_ms=int(e.get("GLACIAL_OBS_MAX_STREAM_PACING_MS", "250") or "250"),
        read_only=e.get("GLACIAL_READ_ONLY", "1").lower() not in {"0", "false", "no"},
        fixture_mode=e.get("GLACIAL_FIXTURE_MODE", "").lower() in {"1", "true", "yes"},
        dev_allow_anon=e.get("GLACIAL_DEV_ALLOW_ANON", "").lower() in {"1", "true", "yes"},
        reauth_max_age_seconds=int(e.get("GLACIAL_REAUTH_MAX_AGE_SECONDS", "300") or "300"),
        allow_live_activation=e.get("GLACIAL_ALLOW_LIVE_ACTIVATION", "").lower() in {"1", "true", "yes"},
    )
