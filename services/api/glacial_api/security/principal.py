"""The authenticated principal and its tenant authorization.

A principal may only access tenants it is a member of (cross-tenant access is denied by
construction), and only with a sufficient role. Tenant memberships come from the
database (``tenant_memberships``), resolved AFTER token verification — never from a
client-supplied tenant id.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from .assurance import AAL, Assurance
from .roles import Role, role_at_least


@dataclass(frozen=True, slots=True)
class TenantMembership:
    tenant_id: str
    role: Role


@dataclass(frozen=True, slots=True)
class Principal:
    user_id: str
    email: Optional[str]
    memberships: tuple[TenantMembership, ...]
    # Assurance is derived ONLY from the verified JWT (see security.assurance). Defaults to
    # AAL1 so any principal constructed without explicit assurance is treated as the lower
    # assurance level — fail-closed.
    assurance: Assurance = field(
        default_factory=lambda: Assurance(aal=AAL.AAL1, authenticated_at=None, session_id=None)
    )

    @property
    def aal(self) -> AAL:
        return self.assurance.aal

    def _membership(self, tenant_id: str) -> Optional[TenantMembership]:
        for m in self.memberships:
            if m.tenant_id == tenant_id:
                return m
        return None

    def is_member(self, tenant_id: str) -> bool:
        return self._membership(tenant_id) is not None

    def may_access_tenant(self, tenant_id: str) -> bool:
        """Cross-tenant access control: access requires membership. No exceptions."""
        return self.is_member(tenant_id)

    def role_in(self, tenant_id: str) -> Optional[Role]:
        m = self._membership(tenant_id)
        return m.role if m else None

    def has_role(self, tenant_id: str, minimum: Role) -> bool:
        m = self._membership(tenant_id)
        return m is not None and role_at_least(m.role, minimum)
