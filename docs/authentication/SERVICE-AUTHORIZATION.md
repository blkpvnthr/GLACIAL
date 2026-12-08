# GLACIAL M0 — Service (Engine) Authorization

Engines (C-Engine / ATLAS / STRIX) execute a tenant's workload under a **scoped, expiring,
revocable** `service_authorizations` row — **not** a browser session (directive §I, §11).
Autonomous engine execution therefore survives user logout and is independently revocable.

## `service_authorizations` (`0004_glacial_m0_auth.sql`)

| Column | Purpose |
|---|---|
| `authorization_id` | identity of the grant |
| `tenant_id` | the tenant whose workload runs under this grant |
| `engine` | `cengine` \| `atlas` \| `strix` (allow-list check) |
| `scope` (jsonb) | engine-specific permissions — least privilege, not a blanket grant |
| `credential_reference` | **opaque handle** into a server-side secret store; NEVER plaintext |
| `correlation_id` | audit correlation / request provenance |
| `issued_at` / `expires_at` | lifetime bound — supports **expiration / rotation** |
| `revoked` / `revoked_at` | explicit revocation |
| `created_by` | issuing user (provenance) |

RLS: admins/owners of the tenant may **read**; issuing/revoking is **service-role only**
(`0005`). The secret itself is never in this table and never reaches the frontend or AI agent
(ADR-0010).

## Scope, expiration/rotation, revocation

- **Scope** — `scope` jsonb carries engine-specific permissions; a grant authorizes only the
  workload it names, not arbitrary engine access.
- **Expiration / rotation** — `expires_at` bounds lifetime; rotation re-issues a new row (new
  `credential_reference`) rather than mutating a secret in place.
- **Revocation** — set `revoked=true` / `revoked_at`; a revoked or expired grant is not honored.
  Revocation is independent of the user's session.

## Provenance / correlation

`correlation_id` (and `created_by`) tie each grant — and the engine actions taken under it — back
to the issuing request, for the audit trail (`audit_events`, correlation id propagated by the
backend middleware, `app.py`).

## Four distinct expiry/stop concepts (directive §11)

These are **separate** and must not be conflated:

| Concept | Mechanism | Effect |
|---|---|---|
| **Session expiry** | GoTrue session timebox 24h / inactivity 8h (`config.toml`); JWT `exp` | the *user's* browser session ends; does **not** stop an engine running under a service authorization |
| **Credential expiry** | `service_authorizations.expires_at` / rotation | the engine's *grant* lapses; re-issue to continue |
| **Trading revocation** | `trading_authorizations.status` → `revoked`/`suspended` | live execution for an account is withdrawn (distinct from the engine grant) |
| **Emergency suspension** | `trading_authorizations.status` → `suspended` (and/or revoke service authz) | halt new live activity fast; reversible |

## Validation (`services/api/glacial_api/service_authz.py`)

`ServiceAuthorizationValidator.validate(authorization_id, *, tenant_id, engine, now, required_scope)`
checks a presented grant, fail-closed, in order:

| Check | Reason code if it fails |
|---|---|
| exists | `service_auth_not_found` |
| not revoked | `service_auth_revoked` |
| not expired (`expires_at > now`; unknown/≤now denies) | `service_auth_expired` |
| tenant matches | `service_auth_wrong_tenant` |
| engine matches | `service_auth_wrong_engine` |
| scope covers the request | `service_auth_scope_denied` |

A service authorization authorizes a **scoped engine workload only** — it is **not** a user
principal and carries no workspace membership/role, so it can never reach user routes or escalate
user privileges. That separation is structural: user routes require a verified **user JWT** (the
authentication dependency), which a service-authorization id can never satisfy. The validator is
deterministic (caller injects `now`) and covered by `services/api/tests/test_service_authz.py`.

## No auto-liquidation

Revoking or suspending an authorization **stops new authorized activity; it does not liquidate or
auto-close open positions**. There is no code path that closes positions as a side effect of an
authorization change — position handling is an **explicit, separately authorized** operation. See
`ACCOUNT-RECOVERY.md`.

## Status

Schema, scoping, RLS, grants (`0004`/`0005`), the `ServiceAuthorization` domain type (`repo.py`),
and the `ServiceAuthorizationValidator` + its unit tests all exist. What is **not** yet present is a
runtime consumer: no HTTP route invokes the validator and no engine presents a grant at runtime
(ATLAS integration is gated off pending its service layer; `M0_REPOSITORY_ASSESSMENT.md` §E/§H).
M0 ships the **authorization substrate and its validator**, not a live engine-to-grant binding.
