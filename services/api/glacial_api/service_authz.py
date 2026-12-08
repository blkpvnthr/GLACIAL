"""Engine service-authorization validation (directive §11).

C-Engine / ATLAS / STRIX consume centrally-issued GLACIAL identities through SCOPED,
expiring, revocable service authorizations — NOT a user browser session. A workload request
presents an authorization id + the (tenant, engine) it claims to act for; this validates it:

  • exists                       → else NOT_FOUND
  • not revoked                  → else REVOKED
  • not expired                  → else EXPIRED (fail-closed: unknown/≤now expiry denies)
  • tenant matches               → else WRONG_TENANT (cross-tenant workload rejected)
  • engine matches               → else WRONG_ENGINE
  • scope covers the request     → else SCOPE_DENIED

A service authorization authorizes a SCOPED ENGINE WORKLOAD only. It is NOT a user principal
and carries no workspace membership/role — so it can never be used to access user routes or
escalate user privileges (that separation is structural: user routes require a verified user
JWT via the authentication dependency, which a service authorization id can never satisfy).

Deterministic: the caller injects `now` (epoch seconds).
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional

from .repo import MembershipRepository, ServiceAuthorization


class ServiceAuthzReason(str, Enum):
    VALID = "valid"
    NOT_FOUND = "service_auth_not_found"
    REVOKED = "service_auth_revoked"
    EXPIRED = "service_auth_expired"
    WRONG_TENANT = "service_auth_wrong_tenant"
    WRONG_ENGINE = "service_auth_wrong_engine"
    SCOPE_DENIED = "service_auth_scope_denied"


@dataclass(frozen=True, slots=True)
class ServiceAuthzDecision:
    allowed: bool
    reason: ServiceAuthzReason


_VALID = ServiceAuthzDecision(True, ServiceAuthzReason.VALID)


class ServiceAuthorizationValidator:
    def __init__(self, repo: MembershipRepository) -> None:
        self._repo = repo

    def validate(
        self,
        authorization_id: str,
        *,
        tenant_id: str,
        engine: str,
        now: int,
        required_scope: Optional[str] = None,
    ) -> ServiceAuthzDecision:
        auth: Optional[ServiceAuthorization] = self._repo.service_authorization(authorization_id)
        if auth is None:
            return ServiceAuthzDecision(False, ServiceAuthzReason.NOT_FOUND)
        if auth.revoked:
            return ServiceAuthzDecision(False, ServiceAuthzReason.REVOKED)
        if auth.expires_at is not None and auth.expires_at <= now:
            return ServiceAuthzDecision(False, ServiceAuthzReason.EXPIRED)
        if auth.tenant_id != tenant_id:
            return ServiceAuthzDecision(False, ServiceAuthzReason.WRONG_TENANT)
        if auth.engine != engine:
            return ServiceAuthzDecision(False, ServiceAuthzReason.WRONG_ENGINE)
        if required_scope is not None and not auth.scope.get(required_scope, False):
            return ServiceAuthzDecision(False, ServiceAuthzReason.SCOPE_DENIED)
        return _VALID
