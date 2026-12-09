"""Unit tests for the owner-scoped durable ObservatoryStore (stdlib sqlite3).

These exercise the store directly (no HTTP) against a real on-disk tmp database so the
persistence/replay/integrity semantics are pinned independent of the routes. Ownership
isolation is a hard invariant: no method ever reads or mutates across owners.
"""

from __future__ import annotations

from glacial_api.observatory_store import ObservatoryStore


def _record(run_id: str, *, algorithm: str = "grover", qubits: int = 3,
            evidence: str | None = "sha256:abc", created_ms: float = 100.0) -> dict:
    return {
        "run_id": run_id, "kind": "experiment", "status": "completed",
        "request": {"algorithm": algorithm, "qubits": qubits, "seed": 7},
        "created_ms": created_ms, "updated_ms": created_ms + 1,
        "started_ms": created_ms, "completed_ms": created_ms + 1, "error": None,
        "result": {"n_qubits": qubits, "counts": {"000": 10}, "evidence_hash": evidence},
    }


def _store(tmp_path) -> ObservatoryStore:
    return ObservatoryStore(str(tmp_path / "obs.sqlite"))


def test_save_extracts_summary_fields(tmp_path):
    s = _store(tmp_path)
    summary = s.save("owner-A", _record("run-1"))
    assert summary["run_id"] == "run-1"
    assert summary["algorithm"] == "grover"
    assert summary["qubits"] == 3
    assert summary["evidence_hash"] == "sha256:abc"
    assert summary["status"] == "completed"
    assert summary["kind"] == "experiment"


def test_save_is_upsert(tmp_path):
    s = _store(tmp_path)
    s.save("owner-A", _record("run-1", algorithm="grover"))
    s.save("owner-A", _record("run-1", algorithm="qaoa"))  # same (owner, run_id) → updates
    rows = s.list("owner-A")
    assert len(rows) == 1
    assert rows[0]["algorithm"] == "qaoa"


def test_save_rejects_record_without_run_id(tmp_path):
    s = _store(tmp_path)
    for bad in ({}, {"run_id": ""}, {"run_id": None}, "not-a-dict"):
        try:
            s.save("owner-A", bad)  # type: ignore[arg-type]
            raised = False
        except ValueError:
            raised = True
        assert raised


def test_list_newest_first_and_filter(tmp_path):
    s = _store(tmp_path)
    s.save("owner-A", _record("run-old", algorithm="grover", created_ms=100.0))
    s.save("owner-A", _record("run-new", algorithm="qaoa", created_ms=200.0))
    ids = [r["run_id"] for r in s.list("owner-A")]
    assert ids == ["run-new", "run-old"]  # newest (created_ms DESC) first
    # Case-insensitive substring on algorithm OR run_id.
    assert [r["run_id"] for r in s.list("owner-A", q="QAOA")] == ["run-new"]
    assert [r["run_id"] for r in s.list("owner-A", q="run-old")] == ["run-old"]
    assert s.list("owner-A", q="nomatch") == []
    # limit is honored.
    assert len(s.list("owner-A", limit=1)) == 1


def test_get_returns_full_record_or_none(tmp_path):
    s = _store(tmp_path)
    s.save("owner-A", _record("run-1"))
    rec = s.get("owner-A", "run-1")
    assert rec is not None and rec["run_id"] == "run-1"
    assert rec["result"]["counts"]["000"] == 10  # full record round-trips verbatim
    assert s.get("owner-A", "missing") is None


def test_delete_is_owner_scoped(tmp_path):
    s = _store(tmp_path)
    s.save("owner-A", _record("run-1"))
    assert s.delete("owner-A", "run-1") is True
    assert s.delete("owner-A", "run-1") is False  # already gone
    assert s.get("owner-A", "run-1") is None


def test_verify_integrity(tmp_path):
    s = _store(tmp_path)
    s.save("owner-A", _record("run-1", evidence="sha256:abc"))
    integ = s.verify_integrity("owner-A", "run-1")
    assert integ is not None
    assert integ["ok"] is True
    assert integ["evidence_hash"] == "sha256:abc"
    assert integ["evidence_hash_matches"] is True
    assert integ["well_formed"] is True
    assert isinstance(integ["content_sha256"], str) and len(integ["content_sha256"]) == 64
    # A record with no evidence_hash is still intact (hash None == stored None).
    s.save("owner-A", _record("run-2", evidence=None))
    assert s.verify_integrity("owner-A", "run-2")["ok"] is True
    # Missing / not-owned → None (so the route can 404).
    assert s.verify_integrity("owner-A", "missing") is None


def test_ownership_isolation(tmp_path):
    s = _store(tmp_path)
    s.save("owner-A", _record("run-A"))
    s.save("owner-B", _record("run-B"))
    # Each owner sees only its own rows.
    assert [r["run_id"] for r in s.list("owner-A")] == ["run-A"]
    assert [r["run_id"] for r in s.list("owner-B")] == ["run-B"]
    # No cross-owner read.
    assert s.get("owner-B", "run-A") is None
    assert s.get("owner-A", "run-B") is None
    assert s.verify_integrity("owner-B", "run-A") is None
    # No cross-owner delete (owner-B cannot remove owner-A's row).
    assert s.delete("owner-B", "run-A") is False
    assert s.get("owner-A", "run-A") is not None


def test_persistence_survives_reopen(tmp_path):
    # The whole point: data survives a process/connection restart (and an ATLAS restart).
    path = str(tmp_path / "obs.sqlite")
    s1 = ObservatoryStore(path)
    s1.save("owner-A", _record("run-1", algorithm="vqe"))
    s1.close()
    s2 = ObservatoryStore(path)  # reopen a fresh connection on the same file
    rows = s2.list("owner-A")
    assert [r["run_id"] for r in rows] == ["run-1"]
    assert s2.get("owner-A", "run-1")["request"]["algorithm"] == "vqe"


def test_qubits_coercion_and_bool_guard(tmp_path):
    s = _store(tmp_path)
    # bool must NOT become a qubit count (bool is an int subclass).
    rec = _record("run-1")
    rec["request"]["qubits"] = True
    assert s.save("owner-A", rec)["qubits"] is None
    # float whole numbers coerce to int; non-numeric → None.
    rec2 = _record("run-2")
    rec2["request"]["qubits"] = 5.0
    assert s.save("owner-A", rec2)["qubits"] == 5
