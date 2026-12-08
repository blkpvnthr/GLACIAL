# GLACIAL M0 — Conditional-MFA Policy

## The binding rule (directive §6)

> **MFA is OPTIONAL for ordinary users and MANDATORY only for accounts with an ACTIVE
> live-trading authorization.**

Determination is by **authorization state**, never subscription tier:
`public.user_requires_mfa(uuid)` / `AuthorizationService.requires_mfa` return true iff the user has
at least one `trading_authorizations` row with `live_trading_enabled = true AND status = 'active'`
in a tenant they belong to. TOTP is the MFA factor (`config.toml [auth.mfa.totp]`, optional for
everyone; the *requirement* is applied at the backend boundary, not in GoTrue).

## Capability → MFA (directive §6)

| User capability / state | MFA required? |
|---|---|
| Ordinary / free | No |
| Pro / Premium (no active live authorization) | No |
| Paper trading | No |
| Read-only / viewer | No |
| Live-capable plan but live **not** armed | No |
| **Active live-trading authorization** | **Yes (AAL2)** |

Subscription tier does **not** determine MFA: a Premium user with no armed live authorization is
not forced to MFA, and arming live trading requires AAL2 irrespective of tier. Tests:
`test_requires_mfa_false_without_active_live_authorization`,
`test_requires_mfa_true_with_active_live_authorization`,
`test_api_me_reports_assurance_and_mfa_requirement`.

## AAL1 vs AAL2 operations

AAL is read **only** from the verified JWT `aal` claim; only the exact string `"aal2"` is AAL2,
everything else is AAL1 (fail-closed — `security/assurance.py`).

**Allowed at AAL1** (ordinary authenticated use):
- Sign in, browse the dashboard, read portfolios/positions/orders.
- Paper trading, research, onboarding, managing preferences.
- Any operation for a user with no active live-trading authorization.

**Require AAL2** (verified second factor in *this* session):
- `POST /api/trading/{account}/live/orders` — live order submission.
- `POST /api/trading/{account}/live/authorize` — arming live trading (also admin/owner role +
  recent re-auth).
- Establishing a protected session as a live-authorized user (`session_assurance`): such a user's
  AAL1 session is blocked `mfa_required`.

## How determination + enforcement work

1. **Determination** — `requires_mfa(principal)` consults the repo determinant
   (SQL `user_requires_mfa`, mirrored in-memory for tests). `/api/me` surfaces
   `assurance.mfa_required` / `mfa_satisfied` **for UX only**.
2. **Enforcement** — every protected operation is **re-checked server-side**
   (`authorize_live_operation`): membership → entitlement → active authorization → AAL2 → optional
   recent-reauth. The order matters: AAL2 is checked **after** authorization, so AAL2 alone never
   trades, and an active authorization never bypasses the AAL2 check.

```
requires_mfa = ACTIVE live-trading authorization exists   (NOT plan, NOT provider)
live op allowed = membership ∧ live-capable entitlement ∧ active authz ∧ AAL2 (∧ recent re-auth?)
```

## Why tier does not determine MFA

Entitlement (what the plan *permits*) and assurance (how strongly the session is authenticated)
are **independent concepts** (directive §19). Collapsing MFA onto tier would either over-burden
paying users who never trade live, or under-protect the one operation that moves real money.
MFA tracks the **risk of the operation** (live execution), which is captured precisely by the
active trading authorization — nothing else.

## Verification status

- **Token/unit verified:** the full rule and AAL1/AAL2 enforcement are covered by
  `test_authorization.py` (locally-minted JWTs with real `aal`/`amr` claims, no network).
- **Real-TOTP harness present:** `infrastructure/verify/real_auth_mfa.py` enrolls a real TOTP factor,
  verifies a real 6-digit code to obtain a real `aal == "aal2"` JWT, confirms a fresh account requires
  no MFA, grants an active live authorization (service role) so the user then **requires** MFA, and
  asserts the backend rejects the still-AAL1 token (`403 mfa_required`) while accepting the AAL2 token
  past the assurance gate.
- **Frontend path:** `auth.ts` exposes `mfaEnrollTotp` / `mfaChallengeAndVerify` /
  `getAssuranceLevel` (all delegate to `supabase.auth.mfa`).
- **Environment limit:** the real harness needs a healthy live Supabase; the local stack was
  intermittently saturated this session, so it is run-ready but not green-captured here.
