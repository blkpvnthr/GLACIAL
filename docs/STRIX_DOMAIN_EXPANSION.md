# STRIX Domain Expansion Roadmap (scientific verification is mandatory)

Owner decision: scientific verification is **not descoped**. Financial/market verification is
the first supported domain; scientific publications/claims are a mandatory product deliverable.
STRIX remains independently maintained and independently testable (not duplicated in GLACIAL).

## Current reality (M0)
STRIX verifies financial claims (one end-to-end verifier: `PROFITABILITY_CHANGE`). The generic
evidence-admission engine (`evidence_graph`, `tdec`), temporal/reproducibility/contradiction
machinery, and verdict contracts are real and well-tested. Gaps: scholarly connectors are
stubs; 6/11 admission predicates unwired; the outbox is tested but not wired (no event plane).

## Expansion track (STRIX-side work; GLACIAL consumes via `/v1`)
1. Scholarly document ingestion (real Crossref/OpenAlex/arXiv/PubMed connectors — today `fake`).
2. Scientific publication metadata + source provenance.
3. Scientific claim extraction.
4. Mathematical evidence representation.
5. Scientific evidence relationships (extend the evidence graph to a publications/authors KG).
6. Contradiction detection over scientific evidence.
7. Reproducibility assessment (reuse `replay.py`).
8. Independent implementation verification (reuse `engineering/` fidelity machinery).
9. Scientific knowledge graph construction.
10. Verification event streaming (wire the tested SQLite outbox → emit
    `MonitoredEventType`/`AdmissionDecision`; add a relay).
11. Scientific Observatory integration (GLACIAL consumes the event stream + artifacts).
12. Bronze/Silver/Gold evidence governance.

## GLACIAL integration milestones
S1 financial verification · S2 scholarly ingestion + domain expansion · S3 verification event
plane · S4 STRIX Scientific Observatory · S5 Silver evidence lakehouse qualification.

Until the event plane + scientific connectors exist, the GLACIAL STRIX Observatory route stays
gated (no fabricated verdicts/citations/graphs). Pin a real STRIX tag; never modify the
canonical STRIX repo from GLACIAL.
