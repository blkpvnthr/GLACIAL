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

from dataclasses import dataclass
from typing import Any, Optional, Protocol

from ..errors import InvalidRequest, UpstreamUnavailable

# The ATLAS REST API is served under this prefix on the service origin.
_API_PREFIX = "/api/v1"

# The versioned Observatory contract this backend speaks (mirrors the frontend's
# ``OBSERVATORY_CONTRACT_VERSION`` in api/types.ts). Surfaced via ``/api/observatory/version`` so a
# client can detect a mismatch.
OBSERVATORY_CONTRACT_VERSION = "glacial-atlas-observatory-1.0.0"


@dataclass(frozen=True)
class AdmissionCaps:
    """Resource-admission bounds enforced BEFORE a workload is forwarded to ATLAS (CP7).

    These protect a resource-constrained host (e.g. a small OCI box) from being asked to allocate an
    unsafe ``2^n`` statevector or to hold a worker for an unbounded time. Defaults match ATLAS's own
    limits (so they never reject a workload ATLAS itself would accept); a deployment tightens them
    via env on constrained hosts. ``0`` disables a given cap. Violations raise ``InvalidRequest`` →
    a typed 400, exactly like the zero-cost/forbidden-field guards.
    """

    max_qubits: int = 20
    record_layers_max_qubits: int = 20
    max_shots: int = 1_000_000
    max_stream_pacing_ms: int = 250

    def check_experiment(self, body: dict[str, Any]) -> None:
        q = body.get("qubits")
        if self.max_qubits and isinstance(q, int) and q > self.max_qubits:
            raise InvalidRequest(
                f"qubits={q} exceeds the admission cap ({self.max_qubits}); this host will not "
                f"allocate a 2^{q} statevector"
            )
        shots = body.get("shots")
        if self.max_shots and isinstance(shots, int) and shots > self.max_shots:
            raise InvalidRequest(f"shots={shots} exceeds the admission cap ({self.max_shots})")
        # Per-layer snapshots allocate a 2^n state per recorded layer — bound it separately.
        if body.get("record_layers") and self.record_layers_max_qubits and isinstance(q, int) \
                and q > self.record_layers_max_qubits:
            raise InvalidRequest(
                f"record_layers is not permitted above {self.record_layers_max_qubits} qubits on "
                f"this host (got {q}); per-layer 2^n snapshots are too large"
            )

    def check_optimization(self, body: dict[str, Any]) -> None:
        meta = body.get("partition_metadata")
        if not isinstance(meta, dict):
            return
        stream = meta.get("observatory_stream")
        if isinstance(stream, dict):
            pacing = stream.get("pacing_ms")
            if self.max_stream_pacing_ms and isinstance(pacing, (int, float)) \
                    and pacing > self.max_stream_pacing_ms:
                raise InvalidRequest(
                    f"stream pacing_ms={pacing} exceeds the admission cap "
                    f"({self.max_stream_pacing_ms}ms)"
                )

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

# Whitelisted optimization-request fields (the ONLY fields forwarded to ATLAS `/optimize`).
# Mirrors the ATLAS `atlas.optimize.v1` ``OptimizationRequest`` contract. Unlike an experiment,
# an optimization request MAY legitimately carry a ``budgets`` object — but its ``external_spend_usd``
# is forced to 0.0 below (zero-cost policy), so a nonzero spend can never be forwarded.
_OPTIMIZE_FIELDS: tuple[str, ...] = (
    "contract", "workload", "experiment_id", "objective", "permitted_algorithms",
    "input_fingerprint", "dataset_fingerprint", "partition_metadata", "budgets",
    "seed", "reproducibility", "idempotency_key",
)

# Required optimization fields.
_OPTIMIZE_REQUIRED: tuple[str, ...] = ("workload", "objective")

# Forbidden on an optimization request: the physical/brokerage set, plus the *loose* spend keys
# that must never live at the top level. ``budgets`` itself is allowed (it is the ONLY legitimate
# carrier of budget metadata) but its spend field is pinned to 0.0.
_OPTIMIZE_FORBIDDEN: frozenset[str] = _FORBIDDEN_FIELDS - {"budgets"}

# Legitimate keys inside an optimization ``budgets`` object (anything else is dropped).
_BUDGET_FIELDS: tuple[str, ...] = ("runtime_ms", "memory_bytes", "external_spend_usd")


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


def _reject_optimize_forbidden(obj: Any, *, where: str) -> None:
    """Raise InvalidRequest if a dict carries any physical/brokerage/loose-spend key.

    ``budgets`` is permitted (it is sanitized separately); everything else in the forbidden
    set is an outright rejection — defense in depth against a physical/hardware or nonzero-spend
    request slipping through the zero-cost optimization proxy.
    """
    if not isinstance(obj, dict):
        return
    present = sorted(k for k in obj if k in _OPTIMIZE_FORBIDDEN)
    if present:
        raise InvalidRequest(
            f"forbidden field(s) not permitted on the zero-cost optimization proxy "
            f"({where}): {present}"
        )


def _sanitize_budgets(budgets: Any) -> dict[str, Any]:
    """Keep only the three contract budget fields and PIN ``external_spend_usd`` to 0.0.

    A nonzero external spend is rejected outright (it can never be forwarded); a missing spend
    defaults to 0.0. This is the client-side half of ATLAS's own 400 ``nonzero_budget`` guard.
    """
    if not isinstance(budgets, dict):
        raise InvalidRequest("budgets must be a JSON object")
    spend = budgets.get("external_spend_usd", 0.0)
    try:
        spend_val = float(spend)
    except (TypeError, ValueError) as exc:
        raise InvalidRequest("budgets.external_spend_usd must be a number") from exc
    if spend_val != 0.0:
        raise InvalidRequest("budgets.external_spend_usd must be 0.0 (zero-cost policy)")
    out = {k: budgets[k] for k in _BUDGET_FIELDS if k in budgets}
    out["external_spend_usd"] = 0.0  # pin, regardless of what was supplied
    return out


def _sanitize_optimization(req: Any) -> dict[str, Any]:
    """Enforce zero-cost + read-only on an optimization request before forwarding to ATLAS.

    Rejects a non-object body, any forbidden (physical/brokerage/loose-spend) field, and a
    missing required field. Keeps only the whitelisted ``OptimizationRequest`` fields, pins the
    budget spend to 0.0, and defaults ``cost``-bearing metadata out. Unknown benign keys are
    dropped. The ``objective`` sub-object is passed through (ATLAS deserializes it strictly into
    its ``Objective`` enum, dropping anything unknown) but is scanned for forbidden keys too.
    """
    if not isinstance(req, dict):
        raise InvalidRequest("optimization request must be a JSON object")
    _reject_optimize_forbidden(req, where="request")
    _reject_optimize_forbidden(req.get("objective"), where="objective")
    _reject_optimize_forbidden(req.get("reproducibility"), where="reproducibility")
    body = {k: req[k] for k in _OPTIMIZE_FIELDS if k in req}
    missing = [k for k in _OPTIMIZE_REQUIRED if body.get(k) is None]
    if missing:
        raise InvalidRequest(f"missing required optimization field(s): {missing}")
    if not isinstance(body.get("workload"), str) or not body["workload"]:
        raise InvalidRequest("optimization 'workload' must be a non-empty string")
    if not isinstance(body.get("objective"), dict):
        raise InvalidRequest("optimization 'objective' must be a JSON object")
    # budgets is optional; when present, sanitize + pin spend to 0. When absent, send an explicit
    # zero-spend budget so the forwarded request is unambiguous.
    body["budgets"] = _sanitize_budgets(body["budgets"]) if "budgets" in body else {"external_spend_usd": 0.0}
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

    def __init__(self, transport: AtlasTransport, admission: Optional[AdmissionCaps] = None) -> None:
        self._t = transport
        # Default caps match ATLAS's own limits (never reject what ATLAS would accept); a
        # constrained deployment passes a tighter AdmissionCaps (CP7 / OCI).
        self._admission = admission or AdmissionCaps()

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
        """Validate an experiment request (sanitized + admission-checked) → {valid, n_qubits, gate_count}."""
        body = _sanitize_experiment(req)
        self._admission.check_experiment(body)
        return self._t.post_json("/experiments/validate", body)

    def submit_experiment(self, req: Any) -> Any:
        """Submit a $0 simulation experiment (sanitized + admission-checked) → {run_id, status}."""
        body = _sanitize_experiment(req)
        self._admission.check_experiment(body)
        return self._t.post_json("/experiments", body)

    def optimize_capabilities(self) -> Any:
        """ATLAS-discovered optimization capabilities (algorithms/kinds/objectives/compute).

        Passed through verbatim from ATLAS ``GET /optimize/capabilities`` so the browser can
        DISCOVER the supported algorithms/workload-kinds/objectives rather than hardcoding a
        (possibly unsupported) set. The shape is ``{algorithms, kinds, objectives,
        compute_endpoints, contract, data_access}``.
        """
        return self._t.get_json("/optimize/capabilities")

    def submit_optimization(self, req: Any) -> Any:
        """Submit a $0 mathematical-optimization workload (sanitized) → {run_id, status}.

        Routes a user-supplied mathematical problem (QUBO / Ising / feature-selection /
        continuous / multi-objective / registered benchmark) to ATLAS ``POST /optimize``. The
        request is zero-cost sanitized (budgets pinned to $0; physical/brokerage fields
        rejected) exactly like an experiment. The returned ``run_id`` flows through the SAME
        run/WS/persistence machinery as experiments.
        """
        body = _sanitize_optimization(req)
        self._admission.check_optimization(body)
        return self._t.post_json("/optimize", body)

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
