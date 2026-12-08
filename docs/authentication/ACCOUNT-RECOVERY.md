# GLACIAL M0 — Account Recovery & Sensitive-Change Flows

The governing rule for every flow below:

> **No recovery, change, or unlink flow bypasses mandatory MFA or an active live-trading
> authorization.** A fresh or recovered session is just a session — it must still clear the
> backend's AAL2 gate before any live operation (directive §13/§15).

Because enforcement is at the backend boundary (not the UI), a password reset or new login cannot
"log past" the live-trading gate.

## Flows

### Password reset / change
- Email-based reset via GoTrue (`auth.ts` `resetPasswordForEmail` → `${origin}/reset-password`;
  `updatePassword`). A reset yields a **new session that starts at AAL1**.
- For a live-authorized user, that AAL1 session is denied `mfa_required` on any protected operation
  until a second factor is verified this session (`test_api_live_order_aal1_rejected_mfa_required`
  models exactly the just-after-reset case).
- Changing a password requires a recent login (`secure_password_change=true`, `config.toml`).

### Email change / verification
- `double_confirm_changes=true`: both the old and new addresses must confirm, so an attacker who
  gains a momentary session cannot silently move the recovery address.
- Email-confirmation / recovery token verification: `auth.ts` `verifyEmailToken`
  (signup/email/recovery/email_change), `resendVerification`.

### MFA factor removal
- Removing a TOTP factor is a GoTrue `auth.mfa` operation (`auth.ts` `mfaUnenroll`; enroll/verify via
  `mfaEnrollTotp` / `mfaChallengeAndVerify`). Removing factors **does not** clear the backend
  requirement: a user who still has an active live-trading authorization still computes
  `requires_mfa = true` and is blocked at the boundary until AAL2 is satisfied — so removing the only
  factor does not unlock live trading, it locks the user out of live ops until re-enrolled.
- **Last-factor-removal protection:** a user with an active live authorization must retain at least
  one usable factor; otherwise they strand their own live access. (GoTrue allows up to
  `max_enrolled_factors=10`; the backend requirement is the enforcement point.)

### Identity unlink
- Unlinking a provider is initiated by the **authenticated** user against their **own** account
  (`auth.ts` `unlinkIdentity` / `listIdentities`; mirror of `linkIdentity` + `enable_manual_linking=true`).
  It never merges or detaches another user's identity.
- Unlinking does not change entitlements or trading authorizations and does not bypass MFA.

## Compromise handling

On suspected compromise:
1. **Revoke sessions** — GoTrue session/refresh-token revocation (refresh-token rotation is on;
   `enable_refresh_token_rotation=true`), forcing re-authentication.
2. **Suspend authorization** — set the account's `trading_authorizations.status` to `suspended`
   (or `revoked`) via the service role, and/or revoke any `service_authorizations`. This withdraws
   live-execution rights immediately and independently of the user's session.
3. Both are service-role operations through the AAL-aware boundary; neither is a client-writable
   action.

## Open positions

- **Positions are never auto-liquidated as a side effect of a recovery, revocation, or suspension.**
  There is no code path that closes positions when an authorization changes.
- Suspending/revoking an authorization stops **new** authorized live activity; closing existing
  positions is an **explicit, separately authorized** operation (and in M0 all live writes are
  disabled anyway — `write_disabled`). This is a deliberate safety stance: an auth change must not
  trigger unintended market activity.

## Status

Backend gate behavior (AAL1 recovered session denied; expired token → 401; AAL2 required) is
token/unit-verified (`test_authorization.py`). The recovery/MFA/unlink flows are **implemented** in
the frontend wrapper (`auth.ts`) and **configured** in GoTrue (`config.toml`); the real-TOTP →
real-AAL2 path (including the just-after-grant AAL1-rejection) is exercised by
`infrastructure/verify/real_auth_mfa.py` against a live Supabase. The email-link flows (reset,
double-confirm, verification) are configured but not captured end-to-end here — real provider +
live Supabase are external blockers (see `DEPLOYMENT-RUNBOOK.md`).
