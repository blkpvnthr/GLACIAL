"""Centralized authorization layer (directive §8).

Evaluates — INDEPENDENTLY, never collapsed into one role/boolean — the concepts that gate a
request: identity, workspace membership + role, subscription entitlement, authentication
assurance (AAL), and trading authorization. This is the PRIMARY security boundary
(directive §6): frontend route guards and modals are supplementary and never authoritative.

Binding rules enforced here:
  • Conditional MFA: mandatory ONLY for users with an ACTIVE live-trading authorization
    (directive §6) — `requires_mfa`. Determined by authorization state, NOT subscription tier.
  • A live operation requires ALL of: tenant membership, a live-capable entitlement, an
    ACTIVE trading authorization, AND AAL2 — each checked independently. AAL2 alone never
    grants live trading (directive §6); an active authorization alone never bypasses MFA.
  • Fail-closed: missing/unknown entitlement or authorization denies.
  • Recent-reauthentication may be required for sensitive live operations (directive §6/§11).

The service is pure/deterministic: callers inject `now` (epoch seconds) so decisions are
testable without wall-clock access.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from .repo import MembershipRepository
from .security.assurance import AAL
from .security.principal import Principal
from .security.roles import Role


class AuthzReason(str, Enum):
    ALLOWED = "allowed"
    CROSS_TENANT_DENIED = "cross_tenant_denied"
    ROLE_INSUFFICIENT = "role_insufficient"
    ENTITLEMENT_INSUFFICIENT = "entitlement_insufficient"
    TRADING_NOT_AUTHORIZED = "trading_not_authorized"
    MFA_REQUIRED = "mfa_required"
    REAUTH_REQUIRED = "reauth_required"
    # M7 universe construction (entitlement-scoped; see entitlements/policy.py)
    UNIVERSE_LIMIT_EXCEEDED = "universe_limit_exceeded"
    UNIVERSE_SYMBOL_LIMIT_EXCEEDED = "universe_symbol_limit_exceeded"


# Reason → HTTP status. 401 is reserved for authentication (handled before authorization);
# every authorization denial is 403, with the stable reason code in the body.
_DENY_STATUS = 403


@dataclass(frozen=True, slots=True)
class Decision:
    allowed: bool
    reason: AuthzReason
    detail: str = ""

    @property
    def status(self) -> int:
        return 200 if self.allowed else _DENY_STATUS


_ALLOW = Decision(True, AuthzReason.ALLOWED)


class AuthorizationService:
    def __init__(self, repo: MembershipRepository, *, reauth_max_age_seconds: int = 300) -> None:
        self._repo = repo
        self._reauth_max_age = reauth_max_age_seconds

    # ── conditional-MFA determinant ──────────────────────────────────────────────────
    def requires_mfa(self, principal: Principal) -> bool:
        """True iff the user has an ACTIVE live-trading authorization (directive §6).

        This — not subscription tier, not OAuth provider — is what makes MFA mandatory.
        """
        return bool(self._repo.user_requires_mfa(principal.user_id))

    def session_assurance(self, principal: Principal) -> Decision:
        """Gate for an authenticated session: a user who requires MFA must present AAL2.

        Enforces "users with active live-trading authorization must complete MFA when
        establishing a new authenticated session" (directive §6). AAL1 sessions of such
        users are blocked from protected operations.
        """
        if self.requires_mfa(principal) and not principal.assurance.satisfies(AAL.AAL2):
            return Decision(False, AuthzReason.MFA_REQUIRED,
                            "account has live-trading authorization; AAL2 required")
        return _ALLOW

    # ── the live-operation gate chain (independent concepts) ─────────────────────────
    def authorize_live_operation(
        self,
        principal: Principal,
        tenant_id: str,
        account: str,
        *,
        now: int,
        require_recent_reauth: bool = False,
    ) -> Decision:
        if not principal.may_access_tenant(tenant_id):
            return Decision(False, AuthzReason.CROSS_TENANT_DENIED,
                            f"not a member of tenant {tenant_id!r}")

        ent = self._repo.entitlement_for(tenant_id)
        if ent is None or not ent.live_trading_capable or ent.status != "active":
            return Decision(False, AuthzReason.ENTITLEMENT_INSUFFICIENT,
                            "subscription does not permit live trading")

        ta = self._repo.trading_authorization_for(tenant_id, account)
        if ta is None or not ta.is_active:
            return Decision(False, AuthzReason.TRADING_NOT_AUTHORIZED,
                            "no active live-trading authorization for this account")

        # Assurance is checked independently and AFTER authorization: AAL2 alone never
        # authorizes trading (above), and an active authorization never bypasses MFA (here).
        if not principal.assurance.satisfies(AAL.AAL2):
            return Decision(False, AuthzReason.MFA_REQUIRED,
                            "AAL2 (verified MFA) required for live operations")

        if require_recent_reauth and not principal.assurance.recently_authenticated(
            now=now, max_age_seconds=self._reauth_max_age
        ):
            return Decision(False, AuthzReason.REAUTH_REQUIRED,
                            "recent re-authentication required for this operation")

        return _ALLOW

    # ── enabling live trading (the §7 activation prerequisite gate) ──────────────────
    def authorize_enable_live_trading(
        self, principal: Principal, tenant_id: str, account: str, *, now: int
    ) -> Decision:
        """Gate for the sensitive mutation that would ARM live trading.

        Requires workspace admin/owner, a live-capable entitlement, AAL2, and recent
        re-authentication. Does NOT require a pre-existing active authorization (this is the
        operation that creates it). Activation itself remains disabled in M0 (directive §7);
        the API enforces these gates and stops short of flipping the live bit.
        """
        if not principal.may_access_tenant(tenant_id):
            return Decision(False, AuthzReason.CROSS_TENANT_DENIED,
                            f"not a member of tenant {tenant_id!r}")
        if not principal.has_role(tenant_id, Role.ADMIN):
            return Decision(False, AuthzReason.ROLE_INSUFFICIENT,
                            "workspace admin or owner required to arm live trading")

        ent = self._repo.entitlement_for(tenant_id)
        if ent is None or not ent.live_trading_capable or ent.status != "active":
            return Decision(False, AuthzReason.ENTITLEMENT_INSUFFICIENT,
                            "subscription does not permit live trading")

        if not principal.assurance.satisfies(AAL.AAL2):
            return Decision(False, AuthzReason.MFA_REQUIRED,
                            "AAL2 (verified MFA) required to arm live trading")

        if not principal.assurance.recently_authenticated(
            now=now, max_age_seconds=self._reauth_max_age
        ):
            return Decision(False, AuthzReason.REAUTH_REQUIRED,
                            "recent re-authentication required to arm live trading")

        return _ALLOW
