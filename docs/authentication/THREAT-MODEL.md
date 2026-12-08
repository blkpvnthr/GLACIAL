# GLACIAL M0 — Authentication Threat Model

Assets, trust boundaries, threats, and the mitigation **in code** for each. Scope: identity,
session, authorization, tenant isolation, and engine grants.

## Assets

- Live-trading capability (the highest-value asset — moves real money).
- Tenant data (portfolios, positions, orders) and cross-tenant confidentiality.
- Owner production accounts (`account01`/`account02`) — must never be reachable by any customer.
- Identity/session integrity (JWTs, refresh tokens, MFA factors).
- Brokerage + engine credentials (referenced by opaque handle, never plaintext).

## Trust boundaries

1. Browser ↔ GoTrue (identity, PKCE code exchange).
2. Browser ↔ GLACIAL backend (Bearer JWT) — **the authoritative boundary**.
3. Backend ↔ Postgres (service role, after JWT verification; RLS as defense in depth).
4. Backend ↔ engines (scoped `service_authorizations`, not browser sessions).

Everything the client sends — tokens, path/body tenant ids, `aal` expectations — is untrusted
until verified server-side.

## Threats and mitigations

| Threat | Vector | Mitigation (code) |
|---|---|---|
| **Account takeover via identity linking** | Attacker links/merges onto a victim via an unverified matching email | Manual linking requires an **already-authenticated session** (`enable_manual_linking=true`, `supabase.auth.linkIdentity()`); linking is initiated by the signed-in user, never by an inbound OAuth claim. Email verification required (`enable_confirmations=true`). No GLACIAL-side email-merge logic. |
| **MFA bypass — new session / recovery** | Password reset or fresh login yields an AAL1 session for a live-enabled user | `session_assurance` + `authorize_live_operation` require AAL2 for any user with an active live authorization; AAL1 is denied `mfa_required` regardless of how the session was obtained (`test_api_live_order_aal1_rejected_mfa_required`). `secure_password_change=true` requires recent login to change password. |
| **MFA bypass — direct API** | Client calls the trading API skipping the frontend MFA modal | Enforcement is at the **backend boundary** (`app.py` live routes), not the UI. Frontend guards are supplementary (directive §6/§8). |
| **AAL spoofing** | Client asserts AAL2 via metadata/provider/body | AAL is read **only** from the verified JWT `aal` claim; only the exact string `"aal2"` counts; everything else is AAL1 (fail-closed, `security/assurance.py`). |
| **Privilege escalation via self-write** | User writes their own entitlement / trading authorization | Privilege-bearing tables are **service-role-write-only** (RLS: members read; grants `select` only in `0005`). Only non-privilege preference tables accept self-write. |
| **Cross-tenant access** | Path/`X-Tenant-Id` substitution, account IDOR | Tenant resolved from the user's own memberships (`may_access_tenant`), account checked against `accounts_for_tenant`; RLS `is_tenant_member()` backs every SELECT. 403 `cross_tenant_denied`. |
| **Owner-account exposure** | Customer tries to read `account01`/`account02` | Owner accounts are never rows in any tenant's account set (`repo.py`, `0001` comment); unreachable by construction. |
| **Token replay / forgery / downgrade** | Forged, expired, wrong-iss/aud, or `alg:none` token | `JwtVerifier`: explicit algorithm allow-list, signature, `iss`/`aud`/`exp` required; expired token → 401 even for an otherwise-authorized live op (`test_api_expired_token_cannot_authorize_live_operation`); `test_rejects_alg_none_downgrade`. |
| **Stale-session abuse of sensitive ops** | Long-lived AAL2 session used to arm live trading | Recent-reauth window (`reauth_max_age_seconds`, default 300s) required for arming + sensitive live ops (`authorize_enable_live_trading`, `require_recent_reauth`). Session timebox 24h / inactivity 8h (`config.toml`). |
| **Secret exposure** | Brokerage/engine keys leaked to browser, logs, or AI agent | Credentials stored by **opaque reference** only (`credential_reference`, `billing_reference`); service-role key is server-side only; `public_view` omits secrets (ADR-0010). |
| **Live trading enabled by accident** | A stray write or default flips the live bit | Live defaults **disabled** (no authorization row on provision); `live_requires_active` check constraint; `allow_live_activation=False` in M0 — the API refuses to flip the bit even when every gate passes (directive §7). |
| **Provisioning races / duplicate workspaces** | Two retried OAuth callbacks provision at once | `provision_user` takes a transaction advisory lock keyed on the user id; every insert is `ON CONFLICT DO NOTHING`; linking a 2nd provider reuses the same `auth.users` id → no forked workspace. |
| **IdP outage mistaken for auth failure** | JWKS unreachable → clients told "unauthenticated" | IdP/JWKS outage → 503, never 401 (`errors.py`, directive). |

## Residual / out of scope (M0)

- Real Google/GitHub provider sign-in is not provider-verified (credentials not provisioned).
- The real-TOTP → real-AAL2 end-to-end harness exists (`infrastructure/verify/real_auth_mfa.py`) but
  needs a healthy live Supabase; the local Docker stack was intermittently saturated this session, so
  it is run-ready, not green-captured here (environment limit, not a code defect).
- The engine service-authorization validator exists (`service_authz.py`) but is not yet wired to an
  HTTP route or consumed by a live engine (no runtime binding in M0).
- Rate-limit tuning, captcha, SMTP sender, and WebAuthn/passkey are configured-off or defaulted;
  harden before go-live.
