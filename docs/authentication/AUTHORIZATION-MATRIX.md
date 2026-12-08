# GLACIAL M0 — Authorization Matrix

The authorization boundary (`services/api/glacial_api/authorization.py`) evaluates five
**independent** concepts — never collapsed into one role or boolean (directive §8):

| Concept | Meaning | Source |
|---|---|---|
| Identity | who the user is | verified JWT `sub` |
| Membership + role | belongs to the tenant, at what role | `tenant_memberships` → `Principal` |
| Entitlement | plan **permits** live trading (capability) | `subscription_entitlements.live_trading_capable` + `status='active'` |
| Assurance (AAL) | second factor verified this session | JWT `aal` only (fail-closed AAL1) |
| Trading authorization | live execution **armed** for this account | `trading_authorizations` active |

Role order: `viewer < analyst < admin < owner` (`security/roles.py`).

## Operation × requirement

| Operation | Membership | Role | Entitlement | AAL | Trading authz | Recent re-auth |
|---|---|---|---|---|---|---|
| Sign in / `/api/me` | — (auth only) | — | — | AAL1 | — | — |
| Read accounts/portfolio/positions/orders | ✓ | viewer | — | AAL1 | — | — |
| Paper trading | ✓ | analyst+ | — | AAL1 | — | — |
| Establish session as a live-authorized user | ✓ | — | — | **AAL2** | active | — |
| Arm live trading (`/live/authorize`) | ✓ | **admin/owner** | live-capable + active | **AAL2** | — (this creates it) | **✓** |
| Submit live order (`/live/orders`) | ✓ | — | live-capable + active | **AAL2** | **active** | ✓ (sensitive) |

Notes:
- **AAL2 alone never authorizes trading** — AAL2 without an active authorization →
  `trading_not_authorized` (`test_live_op_aal2_without_authorization_cannot_trade`).
- **An active authorization never bypasses MFA** — AAL1 with an active authorization →
  `mfa_required` (`test_live_op_aal1_cannot_perform_protected_operation`).
- Checks are **fail-closed**: missing/unknown entitlement or authorization denies.
- In M0 live activation is disabled (`allow_live_activation=False`): `/live/authorize` returns
  `prerequisites_satisfied / activated:false` when gates pass; `/live/orders` reaches a
  `write_disabled` safety stop after the gates open (proves the gate opened, not that we traded —
  `test_api_live_order_authorized_aal2_reaches_m0_safety_stop`).

## Denial reason codes

All authorization denials are **403** with a stable code (`errors.py`, mirroring
`AuthzReason`). **401** is reserved for authentication failure (missing/invalid/expired token);
**503** for an IdP/JWKS outage.

| Code | HTTP | Raised when |
|---|---|---|
| `cross_tenant_denied` | 403 | not a member of the target tenant / account not owned by tenant |
| `role_insufficient` | 403 | role below the minimum (e.g. arming live trading needs admin/owner) |
| `entitlement_insufficient` | 403 | plan does not permit live trading, or entitlement not active |
| `trading_not_authorized` | 403 | no active live-trading authorization for the account |
| `mfa_required` | 403 | AAL2 required but the session is AAL1 |
| `reauth_required` | 403 | recent re-authentication required and the session is stale |
| `unauthenticated` | 401 | missing/invalid/expired bearer token |
| `upstream_unavailable` | 503 | identity provider / JWKS outage |

## Evaluation order (live operation)

```
may_access_tenant  → cross_tenant_denied
entitlement_for    → entitlement_insufficient     (live-capable + active)
trading_authz_for  → trading_not_authorized        (live_trading_enabled ∧ status=active)
assurance.AAL2     → mfa_required                   (checked AFTER authz, on purpose)
recent re-auth?    → reauth_required                (sensitive ops)
→ ALLOWED
```
