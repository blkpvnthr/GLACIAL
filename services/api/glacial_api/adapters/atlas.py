"""Read-only ATLAS Quantum-Observatory adapter (feature/quantum-observatory).

Backend-mediated: the browser never holds the ATLAS base URL and never holds the ATLAS
bearer token. It drives quantum experiments and reads results ONLY through this backend.
The ATLAS token lives ONLY in ``HttpAtlasTransport`` (server-side).

Zero-cost & read-only by construction:

* Experiments are $0 simulation-only. ``submit_experiment``/``validate`` accept ONLY the
  whitelisted experiment fields and NEVER forward a ``budgets``, ``allow_physical``,
  ``max_budget_usd``, or brokerage/order field — a nonzero external spend can never be
  sent. ATLAS itself independently rejects any nonzero spend (400 ``nonzero_budget``);
  this adapter is the client-side half of that defense in depth.
* This adapter exposes NO order/trading/modify methods.

Transport is pluggable — a live HTTP transport to the ATLAS Rust service, or a fixture
transport (recorded responses) used for tests so no live ATLAS process is touched. The
ATLAS REST API is mounted under ``/api/v1``; adapter methods deal in API-relative paths
(e.g. ``/algorithms``) and the HTTP transport applies the ``/api/v1`` prefix.
"""

from __future__ import annotations

from typing import Any, Optional, Protocol

from ..errors import InvalidRequest, UpstreamUnavailable

# The ATLAS REST API is served under this prefix on the service origin.
_API_PREFIX = "/api/v1"

# Whitelisted experiment-request fields (the ONLY fields forwarded to ATLAS). Anything else
# (including unknown keys) is dropped; the forbidden fields below are rejected outright.
_EXPERIMENT_FIELDS: tuple[str, ...] = (
    "algorithm", "qubits", "representation", "params", "backend",
    "seed", "shots", "record_layers",
)

# Required experiment fields (contract: everything else is optional).
_REQUIRED_FIELDS: tuple[str, ...] = ("algorithm", "qubits")

# Fields that must NEVER appear on a request routed through this read-only, zero-cost proxy.
# Presence is an explicit rejection (defense in depth; ATLAS also rejects nonzero spend).
_FORBIDDEN_FIELDS: frozenset[str] = frozenset({
    "budgets", "budget", "external_spend_usd", "max_budget_usd", "spend",
    "allow_physical", "physical", "hardware_execution",
    "broker", "brokerage", "order", "orders", "account", "credentials", "api_key",
})


def _reject_forbidden(obj: Any, *, where: str) -> None:
    """Raise InvalidRequest if a dict carries any forbidden (budget/physical/brokerage) key."""
    if not isinstance(obj, dict):
        return
    present = sorted(k for k in obj if k in _FORBIDDEN_FIELDS)
    if present:
        raise InvalidRequest(
            f"forbidden field(s) not permitted on the zero-cost read-only observatory "
            f"proxy ({where}): {present}"
        )


def _sanitize_experiment(req: Any) -> dict[str, Any]:
    """Enforce zero-cost + read-only: reject forbidden fields, keep only the whitelist.

    Raises ``InvalidRequest`` (400) for a non-object body, a forbidden field (top level or
    nested in ``params``), or a missing required field. Unknown benign fields are dropped.
    """
    if not isinstance(req, dict):
        raise InvalidRequest("experiment request must be a JSON object")
    _reject_forbidden(req, where="request")
    _reject_forbidden(req.get("params"), where="params")
    body = {k: req[k] for k in _EXPERIMENT_FIELDS if k in req}
    missing = [k for k in _REQUIRED_FIELDS if body.get(k) is None]
    if missing:
        raise InvalidRequest(f"missing required experiment field(s): {missing}")
    return body


class AtlasTransport(Protocol):
    def get_json(self, path: str) -> Any: ...
    def post_json(self, path: str, body: Any) -> Any: ...


class FixtureAtlasTransport:
    """Serves recorded ATLAS responses keyed by ``"METHOD path"`` (tests; no network).

    Keys are API-relative, e.g. ``"GET /algorithms"`` or ``"POST /experiments"``. A miss
    raises ``UpstreamUnavailable`` so routes exercise the honest 'unavailable' envelope.
    """

    def __init__(self, fixtures: dict[str, Any]) -> None:
        self._fixtures = fixtures

    def get_json(self, path: str) -> Any:
        return self._lookup("GET", path)

    def post_json(self, path: str, body: Any) -> Any:  # noqa: ARG002 — body is not keyed on
        return self._lookup("POST", path)

    def _lookup(self, method: str, path: str) -> Any:
        key = f"{method} {path}"
        if key not in self._fixtures:
            raise UpstreamUnavailable(f"no fixture for {key}")
        return self._fixtures[key]


class HttpAtlasTransport:
    """Live, server-side HTTP transport to the ATLAS quantum service.

    The ATLAS bearer token lives ONLY here and is never exposed to the browser. Every
    request attaches ``Authorization: Bearer <token>``. ``httpx`` is imported locally
    (mirrors the C-Engine transport) so this module imports without httpx installed.
    """

    def __init__(self, base_url: str, token: str, timeout: float = 15.0) -> None:
        self._base = base_url.rstrip("/")
        self._token = token
        self._timeout = timeout

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token}"}

    def _url(self, path: str) -> str:
        return f"{self._base}{_API_PREFIX}{path}"

    def get_json(self, path: str) -> Any:
        import httpx

        try:
            resp = httpx.get(self._url(path), headers=self._headers(), timeout=self._timeout)
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:  # noqa: BLE001
            raise UpstreamUnavailable(f"atlas read failed: {type(exc).__name__}") from exc

    def post_json(self, path: str, body: Any) -> Any:
        import httpx

        try:
            resp = httpx.post(self._url(path), json=body, headers=self._headers(), timeout=self._timeout)
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:  # noqa: BLE001
            raise UpstreamUnavailable(f"atlas read failed: {type(exc).__name__}") from exc


class AtlasObservatoryAdapter:
    """Read-only, zero-cost proxy over the ATLAS quantum observatory.

    Exposes only observe/drive-simulation operations (capabilities, validate, submit,
    runs, cancel, ws-ticket, telemetry). No order/trading/modify path exists here.
    """

    def __init__(self, transport: AtlasTransport) -> None:
        self._t = transport

    def capabilities(self) -> dict[str, Any]:
        """Merge ATLAS's advertised capabilities into the versioned flat-array contract.

        ATLAS serves ``/algorithms`` as ``{"entries":[...]}`` and ``/backends`` as
        ``{"catalog":[...], "authorized":[...], "native_always_available":..., "policy":...}``;
        the Observatory contract (types.ts ``Capabilities``) is flat arrays, so we unwrap them
        here rather than leaking ATLAS's envelope shape to the browser. Defensive to either a
        wrapped dict or a bare list.
        """
        algos = self._t.get_json("/algorithms")
        backends = self._t.get_json("/backends")
        reps = self._t.get_json("/representations")
        hardware = self._t.get_json("/hardware")

        algorithms = algos.get("entries", []) if isinstance(algos, dict) else (algos or [])
        backend_list = backends.get("catalog", []) if isinstance(backends, dict) else (backends or [])
        representations = reps.get("entries", []) if isinstance(reps, dict) else (reps or [])
        native = (backends.get("native_always_available") if isinstance(backends, dict) else None) \
            or "rust.statevector"
        upstream_policy = backends.get("policy") if isinstance(backends, dict) else None

        return {
            "algorithms": algorithms,
            "backends": backend_list,
            "representations": representations,
            "hardware": hardware,
            "native_always_available": native,
            # Proxy-declared posture (not upstream data): read-only, simulation-only, $0 spend.
            # The upstream engine policy is echoed under `upstream` for transparency.
            "policy": {
                "read_only": True,
                "simulation_only": True,
                "physical_hardware": False,
                "external_spend_usd": 0.0,
                "upstream": upstream_policy,
            },
        }

    def validate(self, req: Any) -> Any:
        """Validate an experiment request (sanitized) → {valid, n_qubits, gate_count}."""
        return self._t.post_json("/experiments/validate", _sanitize_experiment(req))

    def submit_experiment(self, req: Any) -> Any:
        """Submit a $0 simulation experiment (sanitized) → {run_id, status:'submitted'}."""
        return self._t.post_json("/experiments", _sanitize_experiment(req))

    def get_run(self, run_id: str) -> Any:
        return self._t.get_json(f"/runs/{run_id}")

    def list_runs(self, limit: Optional[int] = None) -> list:
        """Recent runs as a flat ``RunRecord[]`` (ATLAS serves ``{"runs":[...]}``; unwrap it to
        the versioned contract shape rather than leaking ATLAS's envelope to the browser)."""
        path = "/runs" if limit is None else f"/runs?limit={int(limit)}"
        resp = self._t.get_json(path)
        if isinstance(resp, dict):
            return resp.get("runs", [])
        return resp or []

    def cancel(self, run_id: str) -> Any:
        return self._t.post_json(f"/runs/{run_id}/cancel", {})

    def ws_ticket(self) -> Any:
        """Mint a single-use (30s) browser WS auth ticket. The token itself never leaves here."""
        return self._t.post_json("/ws-ticket", {})

    def telemetry(self) -> Any:
        return self._t.get_json("/telemetry")
