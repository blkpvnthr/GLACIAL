"""M0 engine service-authorization tests (directive §11/§15).

Covers: invalid/unknown credentials rejected, expired rejected, revoked rejected,
cross-tenant workload rejected, wrong-engine rejected, scope enforcement, and the structural
fact that a service authorization is not a user principal (cannot escalate user privileges).
"""

from __future__ import annotations

import pytest

from glacial_api.repo import InMemoryMembershipRepository, ServiceAuthorization
from glacial_api.security.principal import TenantMembership
from glacial_api.security.roles import Role
from glacial_api.service_authz import ServiceAuthorizationValidator, ServiceAuthzReason

NOW = 1_700_000_000


def _repo(auth: ServiceAuthorization | None) -> InMemoryMembershipRepository:
    return InMemoryMembershipRepository(
        memberships={}, tenant_accounts={},
        service_authorizations={auth.authorization_id: auth} if auth else {})


def _auth(**kw) -> ServiceAuthorization:
    base = dict(authorization_id="sa-1", tenant_id="tA", engine="cengine",
                scope={"backtest": True}, expires_at=NOW + 3600, revoked=False)
    base.update(kw)
    return ServiceAuthorization(**base)


def _validator(auth=None) -> ServiceAuthorizationValidator:
    return ServiceAuthorizationValidator(_repo(auth if auth is not None else _auth()))


def test_valid_service_authorization():
    d = _validator().validate("sa-1", tenant_id="tA", engine="cengine", now=NOW)
    assert d.allowed and d.reason is ServiceAuthzReason.VALID


def test_unknown_credential_rejected():
    d = _validator(_auth()).validate("sa-UNKNOWN", tenant_id="tA", engine="cengine", now=NOW)
    assert not d.allowed and d.reason is ServiceAuthzReason.NOT_FOUND


def test_expired_credential_rejected():
    d = _validator(_auth(expires_at=NOW - 1)).validate("sa-1", tenant_id="tA", engine="cengine", now=NOW)
    assert d.reason is ServiceAuthzReason.EXPIRED


def test_revoked_authorization_rejected():
    d = _validator(_auth(revoked=True)).validate("sa-1", tenant_id="tA", engine="cengine", now=NOW)
    assert d.reason is ServiceAuthzReason.REVOKED


def test_cross_tenant_workload_rejected():
    # A credential issued for tenant tA cannot act for tenant tB.
    d = _validator(_auth(tenant_id="tA")).validate("sa-1", tenant_id="tB", engine="cengine", now=NOW)
    assert d.reason is ServiceAuthzReason.WRONG_TENANT


def test_wrong_engine_rejected():
    d = _validator(_auth(engine="cengine")).validate("sa-1", tenant_id="tA", engine="atlas", now=NOW)
    assert d.reason is ServiceAuthzReason.WRONG_ENGINE


def test_scope_enforced():
    v = _validator(_auth(scope={"backtest": True}))
    assert v.validate("sa-1", tenant_id="tA", engine="cengine", now=NOW, required_scope="backtest").allowed
    assert v.validate("sa-1", tenant_id="tA", engine="cengine", now=NOW,
                      required_scope="live_execute").reason is ServiceAuthzReason.SCOPE_DENIED


def test_non_expiring_authorization_allowed():
    d = _validator(_auth(expires_at=None)).validate("sa-1", tenant_id="tA", engine="cengine", now=NOW)
    assert d.allowed


def test_service_authorization_is_not_a_user_principal():
    # Structural separation: a ServiceAuthorization carries no membership/role; it can never be
    # turned into a user Principal. User routes require a verified user JWT, which a service
    # authorization id cannot produce — so an engine credential cannot escalate to user access.
    auth = _auth()
    assert not hasattr(auth, "memberships")
    assert not hasattr(auth, "role")
    # And the repo never maps a service authorization id to any membership.
    repo = _repo(auth)
    assert repo.memberships_for(auth.authorization_id) == []
