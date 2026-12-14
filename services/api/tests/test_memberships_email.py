from glacial_api.repo import InMemoryMembershipRepository
from glacial_api.security.principal import TenantMembership
from glacial_api.security.roles import Role


def test_inmemory_memberships_accepts_email_kwarg():
    repo = InMemoryMembershipRepository(
        {"u1": [TenantMembership(tenant_id="t1", role=Role.OWNER)]}, {"t1": ["account01"]})
    # email kwarg is accepted and ignored by the in-memory repo
    assert repo.memberships_for("u1", email="whatever@x.com")[0].tenant_id == "t1"
    assert repo.memberships_for("u1") [0].tenant_id == "t1"
