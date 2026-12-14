"""ATLAS Quantum-Observatory live-telemetry WebSocket PROXY (feature/quantum-observatory).

The browser subscribes to run events ONLY through this backend. It never learns the ATLAS
base URL and never holds the ATLAS bearer token: this module mints a single-use ws-ticket
server-side (via the sync ``AtlasObservatoryAdapter.ws_ticket`` run in a threadpool), opens the
UPSTREAM ATLAS WebSocket itself, and relays each upstream text frame to the browser verbatim.

Design (mirrors the trading terminal socket discipline):

* Auth: ``dev_allow_anon`` accepts; otherwise an ``?access_token=<supabase_jwt>`` query param
  is verified with the SAME ``JwtVerifier`` used by the REST routes (browsers cannot set a WS
  ``Authorization`` header, so the token travels as a query param). An invalid/missing token
  closes with code 1008 during the handshake — nothing is ever sent.
* Resume/dedup: an optional browser ``?after_seq=<n>`` forwards only frames whose ``seq > n``
  (edge dedup on reconnect; the client also dedups by ``seq``).
* Heartbeat: a clearly-labelled ``{"kind":"heartbeat","ts_ms":...}`` frame is emitted ~every
  ``HEARTBEAT_SECONDS`` of upstream idleness. It is NOT computational data.
* Honest failure: if the adapter is unconfigured, or minting the ticket / connecting upstream
  fails, a single ``{"kind":"error",...,"payload":{"code":"upstream_unavailable",...}}`` frame
  is sent (never fabricated results) and the browser socket is closed cleanly.
* Isolation: a dropped browser or dropped upstream never raises out of the handler.

The pure helpers (``atlas_ws_url``, ``parse_after_seq``, ``frame_after_seq_ok``, ``error_frame``,
``heartbeat_frame``) are unit-tested without a live socket.
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any, Optional
from urllib.parse import quote, urlsplit

from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocket, WebSocketDisconnect, WebSocketState

# Upstream ATLAS WS path (server-side only). The run events stream is mounted here.
_ATLAS_WS_PATH = "/api/v1/runs/{run_id}/events"

HEARTBEAT_SECONDS = 15.0
_UPSTREAM_OPEN_TIMEOUT = 10.0
# Policy code 1008 = policy violation (used for auth-failed handshake rejection).
WS_POLICY_VIOLATION = 1008


# ─────────────────────────── pure helpers (unit-tested) ───────────────────────────
def atlas_ws_url(base_url: str, run_id: str, ticket: str) -> str:
    """Derive the upstream ATLAS WebSocket URL from the REST ``atlas_base_url``.

    ``http`` → ``ws`` and ``https`` → ``wss``; host+port are preserved. ``run_id`` is
    path-escaped and ``ticket`` is query-escaped. This URL (and the ticket) NEVER reach the
    browser — it is opened server-side only.
    """
    parts = urlsplit(base_url)
    scheme = "wss" if parts.scheme == "https" else "ws"
    host = parts.netloc or parts.path  # tolerate a bare "host:port" with no scheme
    path = _ATLAS_WS_PATH.format(run_id=quote(str(run_id), safe=""))
    return f"{scheme}://{host}{path}?ticket={quote(str(ticket), safe='')}"


def parse_after_seq(raw: Optional[str]) -> Optional[int]:
    """Parse the optional ``after_seq`` query param → int, or None when absent/invalid."""
    if raw is None or raw == "":
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def frame_after_seq_ok(raw: str, after_seq: Optional[int]) -> bool:
    """True when a raw upstream text frame should be forwarded under an ``after_seq`` filter.

    No filter (``after_seq is None``) → always forward. An unparseable frame or a frame with no
    numeric ``seq`` is forwarded verbatim (we never silently drop a frame we cannot classify).
    """
    if after_seq is None:
        return True
    try:
        seq = json.loads(raw).get("seq")
    except (ValueError, TypeError, AttributeError):
        return True
    if not isinstance(seq, (int, float)) or isinstance(seq, bool):
        return True
    return seq > after_seq


def error_frame(run_id: str, code: str, message: str) -> dict[str, Any]:
    """The single honest error frame sent to the browser when upstream is unavailable."""
    return {"kind": "error", "run_id": run_id, "payload": {"code": code, "message": message}}


def heartbeat_frame() -> dict[str, Any]:
    """A clearly-labelled keepalive (NOT computational data)."""
    return {"kind": "heartbeat", "ts_ms": int(time.time() * 1000)}


# ─────────────────────────── SSE transport helpers (unit-tested) ───────────────────────────
# The SSE endpoint re-emits the SAME relayed ATLAS frames as the WS proxy, for hosts where a
# long-lived server WebSocket is unavailable (e.g. Vercel Functions). The frame's ``seq`` travels
# as the SSE ``id:`` line so a reconnect resumes natively via the browser's ``Last-Event-ID``.
def sse_pack(data: str, *, event_id: Optional[int] = None) -> str:
    """Format a payload as one SSE event. Each line of ``data`` gets its own ``data:`` prefix
    (per the SSE spec); an ``id:`` line is emitted only when ``event_id`` is given."""
    lines = []
    if event_id is not None:
        lines.append(f"id: {event_id}")
    lines.extend(f"data: {line}" for line in data.split("\n"))
    return "\n".join(lines) + "\n\n"


def sse_seq_from_frame(raw: str) -> Optional[int]:
    """Extract a numeric ``seq`` from a raw JSON frame for the SSE ``id:`` line, else None.
    Non-numeric (incl. bool), seq-less, and unparseable frames yield None (no id emitted)."""
    try:
        seq = json.loads(raw).get("seq")
    except (ValueError, TypeError, AttributeError):
        return None
    if isinstance(seq, bool) or not isinstance(seq, int):
        return None
    return seq


def sse_event(raw: str) -> str:
    """Relay a raw upstream frame verbatim as an SSE event, using its ``seq`` as the resume id."""
    return sse_pack(raw, event_id=sse_seq_from_frame(raw))


def resume_from(last_event_id: Optional[str], after_seq_raw: Optional[str]) -> Optional[int]:
    """Resolve the resume cursor: the ``Last-Event-ID`` header (native EventSource resume) wins
    when valid, else the ``?after_seq`` query param; neither → None (full replay)."""
    from_header = parse_after_seq(last_event_id)
    return from_header if from_header is not None else parse_after_seq(after_seq_raw)


# ─────────────────────────── socket helpers ───────────────────────────
async def _safe_send_json(ws: WebSocket, payload: dict[str, Any]) -> bool:
    try:
        if ws.application_state == WebSocketState.CONNECTED:
            await ws.send_text(json.dumps(payload))
            return True
    except Exception:  # noqa: BLE001 — browser may have vanished
        pass
    return False


async def _safe_send_text(ws: WebSocket, text: str) -> bool:
    try:
        if ws.application_state == WebSocketState.CONNECTED:
            await ws.send_text(text)
            return True
    except Exception:  # noqa: BLE001
        pass
    return False


async def _safe_close(ws: WebSocket, code: int = 1000) -> None:
    try:
        if ws.application_state != WebSocketState.DISCONNECTED:
            await ws.close(code=code)
    except Exception:  # noqa: BLE001
        pass


# ─────────────────────────── relay ───────────────────────────
async def _watch_browser(browser: WebSocket) -> None:
    """Resolve when the browser disconnects (or sends anything). Content is ignored."""
    try:
        while True:
            await browser.receive()
    except Exception:  # noqa: BLE001 — WebSocketDisconnect and friends end the watch
        return


async def _pump_upstream(upstream: Any, browser: WebSocket, after_seq: Optional[int]) -> None:
    """Relay upstream text frames to the browser verbatim; heartbeat on idleness.

    Ends when the upstream closes (terminal) or raises — the caller then closes the browser.
    """
    while True:
        try:
            raw = await asyncio.wait_for(upstream.recv(), timeout=HEARTBEAT_SECONDS)
        except asyncio.TimeoutError:
            # Upstream idle → keepalive so intermediaries/clients don't drop the socket.
            if not await _safe_send_json(browser, heartbeat_frame()):
                return  # browser gone
            continue
        # upstream.recv() raises ConnectionClosed* when the upstream ends → propagate to caller.
        if isinstance(raw, (bytes, bytearray)):
            try:
                raw = raw.decode("utf-8")
            except Exception:  # noqa: BLE001
                continue
        if not isinstance(raw, str):
            continue
        if not frame_after_seq_ok(raw, after_seq):
            continue  # already-seen frame on a resume reconnect
        if not await _safe_send_text(browser, raw):  # verbatim relay
            return  # browser gone


async def relay(browser: WebSocket, upstream_url: str, run_id: str, after_seq: Optional[int]) -> None:
    """Open the upstream ATLAS WS and bridge it to the (already-accepted) browser socket.

    Guarded end-to-end: an upstream connect failure yields the honest error frame; a dropped
    browser or dropped upstream simply ends the bridge. The browser socket is always closed.
    """
    import websockets

    upstream = None
    try:
        upstream = await asyncio.wait_for(
            websockets.connect(upstream_url, open_timeout=_UPSTREAM_OPEN_TIMEOUT),
            timeout=_UPSTREAM_OPEN_TIMEOUT + 2.0,
        )
    except Exception:  # noqa: BLE001 — connect/timeout/handshake failure
        await _safe_send_json(
            browser, error_frame(run_id, "upstream_unavailable", "ATLAS stream unavailable")
        )
        await _safe_close(browser)
        return

    try:
        pump = asyncio.ensure_future(_pump_upstream(upstream, browser, after_seq))
        watch = asyncio.ensure_future(_watch_browser(browser))
        done, pending = await asyncio.wait({pump, watch}, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        for task in done:
            try:
                task.result()
            except Exception:  # noqa: BLE001 — swallow task errors; never raise out of handler
                pass
    except Exception:  # noqa: BLE001
        pass
    finally:
        try:
            await upstream.close()
        except Exception:  # noqa: BLE001
            pass
        await _safe_close(browser)


# ─────────────────────────── entry point (wired from app.py) ───────────────────────────
async def handle(
    websocket: WebSocket,
    run_id: str,
    *,
    dev_allow_anon: bool,
    verifier: Any,
    atlas: Any,
    atlas_base_url: str,
) -> None:
    """Authenticate, mint a ticket, and bridge the browser to the upstream ATLAS run stream.

    Never raises: every failure path closes the browser socket cleanly (1008 for auth, a single
    honest error frame for an unavailable upstream).
    """
    # ── auth (handshake rejection before accept; browsers can't set WS auth headers) ──
    if not dev_allow_anon:
        token = websocket.query_params.get("access_token")
        if verifier is None:
            await _safe_close(websocket, code=WS_POLICY_VIOLATION)
            return
        try:
            verifier.verify(token)
        except Exception:  # noqa: BLE001 — JwtError (or anything) → reject
            await _safe_close(websocket, code=WS_POLICY_VIOLATION)
            return

    await websocket.accept()

    after_seq = parse_after_seq(websocket.query_params.get("after_seq"))

    # ── adapter unconfigured (fixture_mode / no ATLAS) → honest error frame, then close ──
    if atlas is None:
        await _safe_send_json(
            websocket, error_frame(run_id, "upstream_unavailable", "ATLAS not configured")
        )
        await _safe_close(websocket)
        return

    # ── mint a single-use ws-ticket server-side (sync httpx → threadpool) ──
    try:
        ticket_resp = await run_in_threadpool(atlas.ws_ticket)
        ticket = ticket_resp.get("ticket") if isinstance(ticket_resp, dict) else None
    except Exception:  # noqa: BLE001 — UpstreamUnavailable and friends
        ticket = None
    if not ticket:
        await _safe_send_json(
            websocket, error_frame(run_id, "upstream_unavailable", "ATLAS ticket unavailable")
        )
        await _safe_close(websocket)
        return

    upstream_url = atlas_ws_url(atlas_base_url, run_id, ticket)
    await relay(websocket, upstream_url, run_id, after_seq)


# ─────────────────────── SSE transport (wired from app.py; Vercel-compatible) ───────────────────────
async def sse_stream(
    run_id: str,
    *,
    after_seq: Optional[int],
    atlas: Any,
    atlas_base_url: str,
):
    """Yield the run's live telemetry as an SSE ``text/event-stream``.

    Same server-side ATLAS mediation as :func:`handle` — the browser never holds the ATLAS URL
    or token — but emitted as SSE events so it works on hosts without long-lived server
    WebSockets (e.g. Vercel Functions). Authentication/authorization is enforced by the route's
    dependency BEFORE this generator runs. Never raises: every failure path yields a single
    honest ``error`` event (never fabricated data) and ends the stream.
    """
    import websockets

    # ── adapter unconfigured (fixture_mode / no ATLAS) → single honest error event ──
    if atlas is None:
        yield sse_event(json.dumps(error_frame(run_id, "upstream_unavailable", "ATLAS not configured")))
        return

    # ── mint a single-use ws-ticket server-side (sync httpx → threadpool) ──
    try:
        ticket_resp = await run_in_threadpool(atlas.ws_ticket)
        ticket = ticket_resp.get("ticket") if isinstance(ticket_resp, dict) else None
    except Exception:  # noqa: BLE001 — UpstreamUnavailable and friends
        ticket = None
    if not ticket:
        yield sse_event(json.dumps(error_frame(run_id, "upstream_unavailable", "ATLAS ticket unavailable")))
        return

    # ── open the upstream ATLAS WS server-side ──
    upstream = None
    try:
        upstream = await asyncio.wait_for(
            websockets.connect(atlas_ws_url(atlas_base_url, run_id, ticket),
                               open_timeout=_UPSTREAM_OPEN_TIMEOUT),
            timeout=_UPSTREAM_OPEN_TIMEOUT + 2.0,
        )
    except Exception:  # noqa: BLE001 — connect/timeout/handshake failure
        yield sse_event(json.dumps(error_frame(run_id, "upstream_unavailable", "ATLAS stream unavailable")))
        return

    # ── relay upstream frames as SSE events; heartbeat on idleness; end when upstream closes ──
    try:
        while True:
            try:
                raw = await asyncio.wait_for(upstream.recv(), timeout=HEARTBEAT_SECONDS)
            except asyncio.TimeoutError:
                yield sse_pack(json.dumps(heartbeat_frame()))  # keepalive (not a run event)
                continue
            except Exception:  # noqa: BLE001 — ConnectionClosed* → upstream ended (terminal)
                return
            if isinstance(raw, (bytes, bytearray)):
                try:
                    raw = raw.decode("utf-8")
                except Exception:  # noqa: BLE001
                    continue
            if not isinstance(raw, str):
                continue
            if not frame_after_seq_ok(raw, after_seq):
                continue  # already-seen frame on a resume reconnect
            yield sse_event(raw)  # verbatim relay, with seq as the resume id
    finally:
        try:
            await upstream.close()
        except Exception:  # noqa: BLE001
            pass
