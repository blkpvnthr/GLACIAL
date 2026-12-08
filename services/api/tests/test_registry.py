"""M2.3 account registry invariants — multi-account per tenant, no competing runtimes,
no brokerage-account duplication, and no credential leakage into frontend projections."""

from __future__ import annotations

import pytest

from glacial_api.registry import (
    AccountRecord, BrokerageConnection, InMemoryAccountRegistry, NullCredentialStore,
    RegistryInvariantError,
)


def _reg() -> InMemoryAccountRegistry:
    return InMemoryAccountRegistry()


def test_tenant_can_own_multiple_accounts():
    r = _reg()
    r.add_account(AccountRecord("acc1", "t1", "paper", brokerage_provider="alpaca", provider_account_id="A1"))
    r.add_account(AccountRecord("acc2", "t1", "live", brokerage_provider="alpaca", provider_account_id="A2"))
    assert set(r.accounts_for_tenant("t1")) == {"acc1", "acc2"}


def test_accounts_isolated_per_tenant():
    r = _reg()
    r.add_account(AccountRecord("acc1", "t1", "paper", provider_account_id="A1", brokerage_provider="alpaca"))
    r.add_account(AccountRecord("acc2", "t2", "paper", provider_account_id="A2", brokerage_provider="alpaca"))
    assert r.accounts_for_tenant("t1") == ["acc1"]
    assert r.accounts_for_tenant("t2") == ["acc2"]


def test_duplicate_brokerage_account_rejected():
    r = _reg()
    r.add_account(AccountRecord("acc1", "t1", "paper", brokerage_provider="alpaca", provider_account_id="SAME"))
    with pytest.raises(RegistryInvariantError):
        r.add_account(AccountRecord("acc2", "t2", "paper", brokerage_provider="alpaca", provider_account_id="SAME"))


def test_competing_runtime_rejected():
    r = _reg()
    r.add_account(AccountRecord("acc1", "t1", "paper", provider_account_id="A1", brokerage_provider="alpaca", runtime_id="rt-1"))
    with pytest.raises(RegistryInvariantError):
        r.add_account(AccountRecord("acc2", "t1", "paper", provider_account_id="A2", brokerage_provider="alpaca", runtime_id="rt-1"))


def test_public_view_never_exposes_credentials():
    rec = AccountRecord("acc1", "t1", "paper", connection_id="conn-1", runtime_id="rt-1")
    view = rec.public_view()
    assert "credential_reference" not in view
    assert "connection_id" not in view  # connection internals not surfaced to the FE account view
    assert "runtime_id" not in view


def test_credential_reference_must_be_a_handle_not_a_secret():
    r = _reg()
    with pytest.raises(RegistryInvariantError):
        r.add_connection(BrokerageConnection(
            "conn-1", "t1", "alpaca", "paper",
            credential_reference="AKREALLIVESECRETKEY" + "x" * 60))  # looks like a raw key


def test_null_credential_store_returns_nothing():
    assert NullCredentialStore().resolve("vault://whatever") is None
