"""Membership + authorization repository.

Abstracts resolution of everything the authorization layer evaluates INDEPENDENTLY
(directive §8): tenant membership, subscription entitlement, trading authorization, the
conditional-MFA determinant, and onboarding state. One Protocol so the DB layer, the
fixture server, and the tests share a single contract.

The Postgres implementation is backed by the RLS-protected tables in supabase/migrations
(resolved server-side with the service role AFTER the JWT is verified). M0 ships the
in-memory implementation used by the backend tests and fixture-mode server; the real
database path is exercised end-to-end by infrastructure/verify/real_auth_mfa.py against a
live Supabase (real GoTrue JWTs, real RLS, real TOTP AAL2).

CRITICAL: the owner's production accounts (account01/account02) are NEVER placed in any
customer tenant's account set here — customer tenants map only to test/sandbox accounts.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Protocol

from .security.principal import TenantMembership
from .security.roles import Role


# ───────────────────────────── authorization domain types ──────────────────────────
@dataclass(frozen=True, slots=True)
class Entitlement:
    """Subscription entitlement — INDEPENDENT of authentication assurance (directive §19)."""
    plan: str                    # 'free' | 'pro' | 'premium'
    status: str                  # 'active' | 'trialing' | 'past_due' | 'canceled'
    live_trading_capable: bool   # plan PERMITS live trading — NOT authorization to trade


@dataclass(frozen=True, slots=True)
class TradingAuthorization:
    """Live-execution authorization for one (tenant, account). Default: disabled."""
    live_trading_enabled: bool
    status: str                  # 'disabled' | 'pending' | 'active' | 'suspended' | 'revoked'

    @property
    def is_active(self) -> bool:
        return self.live_trading_enabled and self.status == "active"


@dataclass(frozen=True, slots=True)
class OnboardingState:
    status: str                  # 'not_started' | 'in_progress' | 'skipped' | 'completed'
    current_step: int
    last_completed_step: int


@dataclass(frozen=True, slots=True)
class ServiceAuthorization:
    """Scoped, revocable, expiring authorization under which an engine runs a tenant's workload."""
    authorization_id: str
    tenant_id: str
    engine: str                  # 'cengine' | 'atlas' | 'strix'
    scope: dict
    expires_at: Optional[int]    # epoch seconds; None = non-expiring
    revoked: bool


class MembershipRepository(Protocol):
    def memberships_for(self, user_id: str, *, email: Optional[str] = None) -> list[TenantMembership]: ...
    def accounts_for_tenant(self, tenant_id: str) -> list[str]: ...
    # ── authorization lookups (M0) ──
    def entitlement_for(self, tenant_id: str) -> Optional[Entitlement]: ...
    def trading_authorization_for(self, tenant_id: str, account: str) -> Optional[TradingAuthorization]: ...
    def user_requires_mfa(self, user_id: str) -> bool: ...
    def onboarding_for(self, user_id: str, tenant_id: str) -> Optional[OnboardingState]: ...
    def service_authorization(self, authorization_id: str) -> Optional[ServiceAuthorization]: ...


class InMemoryMembershipRepository:
    """In-memory repository used by tests and the fixture server.

    `trading_authorizations` is keyed by (tenant_id, account) using the SAME account handle
    the trading routes use. `user_requires_mfa` is derived from the active live-trading
    authorizations the user can reach through their memberships — mirroring the SQL
    `public.user_requires_mfa` determinant exactly.
    """

    def __init__(
        self,
        memberships: dict[str, list[TenantMembership]],
        tenant_accounts: dict[str, list[str]],
        *,
        entitlements: Optional[dict[str, Entitlement]] = None,
        trading_authorizations: Optional[dict[tuple[str, str], TradingAuthorization]] = None,
        onboarding: Optional[dict[tuple[str, str], OnboardingState]] = None,
        service_authorizations: Optional[dict[str, ServiceAuthorization]] = None,
    ) -> None:
        self._memberships = memberships
        self._tenant_accounts = tenant_accounts
        self._entitlements = entitlements or {}
        self._trading = trading_authorizations or {}
        self._onboarding = onboarding or {}
        self._service_authz = service_authorizations or {}

    def memberships_for(self, user_id: str, *, email: Optional[str] = None) -> list[TenantMembership]:
        return list(self._memberships.get(user_id, []))

    def accounts_for_tenant(self, tenant_id: str) -> list[str]:
        return list(self._tenant_accounts.get(tenant_id, []))

    def entitlement_for(self, tenant_id: str) -> Optional[Entitlement]:
        return self._entitlements.get(tenant_id)

    def trading_authorization_for(self, tenant_id: str, account: str) -> Optional[TradingAuthorization]:
        return self._trading.get((tenant_id, account))

    def user_requires_mfa(self, user_id: str) -> bool:
        tenants = {m.tenant_id for m in self._memberships.get(user_id, [])}
        return any(
            ta.is_active for (tid, _account), ta in self._trading.items() if tid in tenants
        )

    def onboarding_for(self, user_id: str, tenant_id: str) -> Optional[OnboardingState]:
        return self._onboarding.get((user_id, tenant_id))

    def service_authorization(self, authorization_id: str) -> Optional[ServiceAuthorization]:
        return self._service_authz.get(authorization_id)


class OwnerMembershipRepository:
    """Single-operator membership repo: the configured owner email maps to one tenant
    owning the configured accounts. READ-only; no live-trading authorization.

    # FUTURE: replace with a PostgresMembershipRepository (service-role psycopg3, like
    # PostgresUniverseRepository) keyed on tenant_memberships + tenant_accounts +
    # brokerage_connections, so each user sees their own connected Alpaca accounts.
    """

    def __init__(self, owner_email: str, tenant_id: str, accounts: list[str]) -> None:
        self._owner_email = owner_email.strip().lower()
        self._tenant_id = tenant_id
        self._accounts = list(accounts)

    def memberships_for(self, user_id: str, *, email: Optional[str] = None) -> list[TenantMembership]:
        if email and email.strip().lower() == self._owner_email:
            return [TenantMembership(tenant_id=self._tenant_id, role=Role.OWNER)]
        return []

    def accounts_for_tenant(self, tenant_id: str) -> list[str]:
        return list(self._accounts) if tenant_id == self._tenant_id else []

    def entitlement_for(self, tenant_id: str) -> Optional[Entitlement]:
        if tenant_id == self._tenant_id:
            return Entitlement(plan="premium", status="active", live_trading_capable=False)
        return None

    def trading_authorization_for(self, tenant_id: str, account: str) -> Optional[TradingAuthorization]:
        return None  # read-only product: no live-trading authorization exists

    def user_requires_mfa(self, user_id: str) -> bool:
        return False  # no active live-trading authorization → no mandatory MFA

    def onboarding_for(self, user_id: str, tenant_id: str) -> Optional[OnboardingState]:
        return None

    def service_authorization(self, authorization_id: str) -> Optional[ServiceAuthorization]:
        return None
