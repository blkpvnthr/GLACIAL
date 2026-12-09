"""Durable, owner-scoped persistence for ATLAS Quantum-Observatory experiments.

ATLAS owns COMPUTE and keeps its run store IN-MEMORY (lost on restart). GLACIAL owns the
user-facing saved-experiment history: the authoritative ``RunRecord`` a user chose to keep,
persisted here so it survives a browser reload AND an ATLAS restart. Reproducibility is via
re-running the stored request (``request_json``) on ATLAS — never by fabricating results.

Security posture (mirrors the rest of the backend):

* EVERY method is OWNER-SCOPED. ``owner`` is always the authenticated ``principal.user_id``;
  a caller can only ever touch its own rows. There is no method that reads across owners.
* The persisted record is whatever the backend FETCHED from ATLAS (never a client-supplied
  body). ``verify_integrity`` recomputes nothing it cannot — it asserts the stored record is
  well-formed and still carries the evidence_hash we stored, and fingerprints the bytes.

Backed by stdlib :mod:`sqlite3` (no new dependency). A single connection is held and guarded
by a lock (``check_same_thread=False``) so it is thread-safe enough for the dev server's
threadpool AND so a ``:memory:`` database stays shareable across requests in tests.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Optional

_SCHEMA = """
CREATE TABLE IF NOT EXISTS saved_experiments (
    owner         TEXT    NOT NULL,
    run_id        TEXT    NOT NULL,
    algorithm     TEXT,
    qubits        INTEGER,
    request_json  TEXT    NOT NULL,
    record_json   TEXT    NOT NULL,
    evidence_hash TEXT,
    created_ms    REAL,
    PRIMARY KEY (owner, run_id)
);
"""


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_int(value: Any) -> Optional[int]:
    # bool is an int subclass — exclude it so True/False never become 1/0 qubit counts.
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return None


def _as_opt_str(value: Any) -> Optional[str]:
    return value if isinstance(value, str) else (None if value is None else str(value))


class ObservatoryStore:
    """Owner-scoped SQLite store of saved ATLAS ``RunRecord`` experiments."""

    def __init__(self, db_path: str) -> None:
        self._db_path = str(db_path)
        self._lock = threading.Lock()
        # Create the parent directory for a real file path (not :memory: / URIs).
        if self._db_path not in (":memory:", "") and not self._db_path.startswith("file:"):
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self._db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            # WAL for concurrent readers; harmless (no-op) on an in-memory database.
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA synchronous=NORMAL")
            self._conn.executescript(_SCHEMA)
            self._conn.commit()

    # ── summaries ───────────────────────────────────────────────────────────────────
    @staticmethod
    def _summary(row: sqlite3.Row) -> dict[str, Any]:
        """A list/row summary. ``status``/``kind`` are read back from the stored record so the
        UI can label rows honestly — they are the genuine ATLAS values we persisted, not
        fabricated."""
        status: Optional[str] = None
        kind: Optional[str] = None
        try:
            rec = json.loads(row["record_json"])
            if isinstance(rec, dict):
                status = _as_opt_str(rec.get("status"))
                kind = _as_opt_str(rec.get("kind"))
        except (ValueError, TypeError):  # pragma: no cover — stored JSON is always well-formed
            pass
        return {
            "run_id": row["run_id"],
            "algorithm": row["algorithm"],
            "qubits": row["qubits"],
            "evidence_hash": row["evidence_hash"],
            "created_ms": row["created_ms"],
            "status": status,
            "kind": kind,
        }

    # ── writes ──────────────────────────────────────────────────────────────────────
    def save(self, owner: str, record: dict) -> dict[str, Any]:
        """Persist (upsert) ``record`` for ``owner``; returns the saved summary.

        ``record`` is the RunRecord the backend fetched from ATLAS. run_id / algorithm /
        qubits / evidence_hash / created_ms are extracted from it (never trusted from a
        client body). Raises ``ValueError`` if the record carries no run_id.
        """
        if not isinstance(record, dict):
            raise ValueError("record must be a JSON object")
        run_id = record.get("run_id")
        if not isinstance(run_id, str) or not run_id:
            raise ValueError("record has no run_id")
        request = _as_dict(record.get("request"))
        result = _as_dict(record.get("result"))
        algorithm = _as_opt_str(request.get("algorithm"))
        qubits = _as_int(request.get("qubits"))
        evidence_hash = _as_opt_str(result.get("evidence_hash"))
        created_ms = record.get("created_ms")
        created_ms = float(created_ms) if isinstance(created_ms, (int, float)) and not isinstance(created_ms, bool) \
            else float(int(time.time() * 1000))
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO saved_experiments
                    (owner, run_id, algorithm, qubits, request_json, record_json, evidence_hash, created_ms)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(owner, run_id) DO UPDATE SET
                    algorithm=excluded.algorithm, qubits=excluded.qubits,
                    request_json=excluded.request_json, record_json=excluded.record_json,
                    evidence_hash=excluded.evidence_hash, created_ms=excluded.created_ms
                """,
                (owner, run_id, algorithm, qubits,
                 json.dumps(request, separators=(",", ":"), sort_keys=True),
                 json.dumps(record, separators=(",", ":"), sort_keys=True),
                 evidence_hash, created_ms),
            )
            self._conn.commit()
            row = self._conn.execute(
                "SELECT * FROM saved_experiments WHERE owner=? AND run_id=?", (owner, run_id)
            ).fetchone()
        return self._summary(row)

    def delete(self, owner: str, run_id: str) -> bool:
        """Delete the owner's saved run. Returns True iff a row was removed (owner-scoped)."""
        with self._lock:
            cur = self._conn.execute(
                "DELETE FROM saved_experiments WHERE owner=? AND run_id=?", (owner, run_id)
            )
            self._conn.commit()
            return cur.rowcount > 0

    # ── reads ───────────────────────────────────────────────────────────────────────
    def list(self, owner: str, *, q: Optional[str] = None, limit: int = 100) -> list[dict[str, Any]]:
        """The owner's saved experiments as summaries, newest first (by created_ms).

        ``q`` is an optional case-insensitive substring filtered against algorithm/run_id.
        """
        limit = max(1, min(int(limit), 1000))
        sql = "SELECT * FROM saved_experiments WHERE owner=?"
        params: list[Any] = [owner]
        if q:
            sql += " AND (LOWER(algorithm) LIKE ? OR LOWER(run_id) LIKE ?)"
            like = f"%{q.lower()}%"
            params += [like, like]
        sql += " ORDER BY created_ms DESC, run_id DESC LIMIT ?"
        params.append(limit)
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
        return [self._summary(r) for r in rows]

    def get(self, owner: str, run_id: str) -> Optional[dict[str, Any]]:
        """The owner's full saved RunRecord (the replay source), or None if not owned/missing."""
        with self._lock:
            row = self._conn.execute(
                "SELECT record_json FROM saved_experiments WHERE owner=? AND run_id=?",
                (owner, run_id),
            ).fetchone()
        if row is None:
            return None
        try:
            rec = json.loads(row["record_json"])
        except (ValueError, TypeError):  # pragma: no cover
            return None
        return rec if isinstance(rec, dict) else None

    def verify_integrity(self, owner: str, run_id: str) -> Optional[dict[str, Any]]:
        """Verify the owner's stored record is intact, or None if not owned/missing.

        Recomputes nothing it cannot: it asserts the stored record is well-formed (a dict whose
        run_id matches) and still carries the evidence_hash we stored at save time, and returns a
        content fingerprint of the stored bytes. ``ok`` is True only when both hold.
        """
        with self._lock:
            row = self._conn.execute(
                "SELECT record_json, evidence_hash FROM saved_experiments WHERE owner=? AND run_id=?",
                (owner, run_id),
            ).fetchone()
        if row is None:
            return None
        record_json: str = row["record_json"]
        stored_hash: Optional[str] = row["evidence_hash"]
        content_sha256 = hashlib.sha256(record_json.encode("utf-8")).hexdigest()
        try:
            rec = json.loads(record_json)
        except (ValueError, TypeError):  # pragma: no cover
            return {"ok": False, "run_id": run_id, "evidence_hash": stored_hash,
                    "well_formed": False, "evidence_hash_matches": False,
                    "content_sha256": content_sha256, "detail": "stored record is not valid JSON"}
        well_formed = isinstance(rec, dict) and rec.get("run_id") == run_id
        embedded = _as_dict(rec.get("result")).get("evidence_hash") if isinstance(rec, dict) else None
        embedded = _as_opt_str(embedded)
        hash_matches = embedded == stored_hash
        return {
            "ok": bool(well_formed and hash_matches),
            "run_id": run_id,
            "evidence_hash": stored_hash,
            "embedded_evidence_hash": embedded,
            "well_formed": bool(well_formed),
            "evidence_hash_matches": bool(hash_matches),
            "content_sha256": content_sha256,
        }

    def close(self) -> None:  # pragma: no cover — lifecycle convenience
        with self._lock:
            self._conn.close()
