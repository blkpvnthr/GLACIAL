import index


def test_build_owner_repo_from_env():
    r = index.build_owner_repo({
        "GLACIAL_OWNER_EMAIL": "op@example.com",
        "GLACIAL_OWNER_ACCOUNTS": "account01, account02",
    })
    assert r is not None
    assert r.accounts_for_tenant("operator") == ["account01", "account02"]
    assert r.memberships_for("x", email="op@example.com")[0].tenant_id == "operator"


def test_build_owner_repo_none_without_email():
    assert index.build_owner_repo({}) is None
