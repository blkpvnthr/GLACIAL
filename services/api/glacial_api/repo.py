"""Membership + tenant-account repository.

Abstracts tenant membership resolution and the (tenant → readable brokerage accounts)
mapping, so the DB layer and tests share one contract. The Postgres implementation
(backed by the RLS-protected tables in supabase/migrations) lands in M2; M1 ships an
in-memory implementation used by the backend tests and the fixture-mode server.

CRITICAL: the owner's production accounts (account01/account02) are NEVER placed in any
customer tenant's account set here — customer tenants map only to test/sandbox accounts.
"""

from __future__ import annotations

from typing import Protocol

from .security.principal import TenantMembership


class MembershipRepository(Protocol):
    def memberships_for(self, user_id: str) -> list[TenantMembership]: ...
    def accounts_for_tenant(self, tenant_id: str) -> list[str]: ...


class InMemoryMembershipRepository:
    def __init__(
        self,
        memberships: dict[str, list[TenantMembership]],
        tenant_accounts: dict[str, list[str]],
    ) -> None:
        self._memberships = memberships
        self._tenant_accounts = tenant_accounts

    def memberships_for(self, user_id: str) -> list[TenantMembership]:
        return list(self._memberships.get(user_id, []))

    def accounts_for_tenant(self, tenant_id: str) -> list[str]:
        return list(self._tenant_accounts.get(tenant_id, []))
