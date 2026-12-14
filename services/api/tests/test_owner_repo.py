from glacial_api.repo import OwnerMembershipRepository


def _repo():
    return OwnerMembershipRepository("Op@Example.com", "operator", ["account01", "account02"])


def test_owner_by_email_gets_tenant_and_accounts():
    r = _repo()
    ms = r.memberships_for("any-sub", email="op@example.com")  # case-insensitive
    assert len(ms) == 1 and ms[0].tenant_id == "operator"
    assert r.accounts_for_tenant("operator") == ["account01", "account02"]


def test_non_owner_gets_nothing():
    r = _repo()
    assert r.memberships_for("sub", email="someone@else.com") == []
    assert r.memberships_for("sub", email=None) == []
    assert r.accounts_for_tenant("operator") == ["account01", "account02"]
    assert r.accounts_for_tenant("other") == []


def test_no_live_authorization():
    r = _repo()
    assert r.trading_authorization_for("operator", "account01") is None
    assert r.user_requires_mfa("sub") is False
    ent = r.entitlement_for("operator")
    assert ent is not None and ent.live_trading_capable is False
