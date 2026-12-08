"""Generalized account registry (M2.3).

Distinguishes the identities the directive requires: user, tenant, internal account
(`account_id`), brokerage account (`provider` + `provider_account_id`), brokerage
connection (`connection_id`), environment, engine runtime (`runtime_id`), and strategy
deployment. Enforces: a tenant may own many accounts; a real brokerage account maps to
one registry row; an account has at most one engine runtime (no competing runtimes).

Credentials are referenced only — `credential_reference` is an opaque handle into a
secure server-side store. The secret itself is never in a registry row and is never
returned to the frontend or the AI agent.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional, Protocol


@dataclass(frozen=True, slots=True)
class BrokerageConnection:
    connection_id: str
    tenant_id: str
    provider: str
    environment: str
    credential_reference: str  # opaque; resolve only via a server-side CredentialStore
    connection_status: str = "pending"
    display_name: Optional[str] = None


@dataclass(frozen=True, slots=True)
class AccountRecord:
    account_id: str
    tenant_id: str
    environment: str
    account_status: str = "inactive"
    display_name: Optional[str] = None
    brokerage_provider: Optional[str] = None
    provider_account_id: Optional[str] = None
    connection_id: Optional[str] = None
    runtime_id: Optional[str] = None
    capabilities: dict = field(default_factory=dict)

    def public_view(self) -> dict:
        """Frontend-safe projection — NEVER includes credential references or secrets."""
        return {
            "account_id": self.account_id,
            "tenant_id": self.tenant_id,
            "environment": self.environment,
            "account_status": self.account_status,
            "display_name": self.display_name,
            "brokerage_provider": self.brokerage_provider,
            "provider_account_id": self.provider_account_id,
            "capabilities": self.capabilities,
        }


class CredentialStore(Protocol):
    """Server-side only. Resolves a credential_reference to usable credentials for the
    C-Engine execution path. The resolved secret is NEVER serialized to the frontend."""
    def resolve(self, credential_reference: str) -> Optional[dict]: ...


class NullCredentialStore:
    """M2 default — no real credentials are configured or collected."""
    def resolve(self, credential_reference: str) -> Optional[dict]:
        return None


class RegistryInvariantError(ValueError):
    pass


class InMemoryAccountRegistry:
    """In-memory registry enforcing the M2.3 invariants (the Postgres-backed impl, over the
    RLS-protected tables, lands with the DB wiring)."""

    def __init__(self) -> None:
        self._accounts: dict[str, AccountRecord] = {}
        self._connections: dict[str, BrokerageConnection] = {}

    def add_connection(self, conn: BrokerageConnection) -> None:
        if "key" in conn.credential_reference.lower() and len(conn.credential_reference) > 60:
            raise RegistryInvariantError("credential_reference looks like a raw secret; store a handle")
        self._connections[conn.connection_id] = conn

    def add_account(self, acct: AccountRecord) -> None:
        # one registry row per real brokerage account
        if acct.provider_account_id is not None:
            for a in self._accounts.values():
                if (a.brokerage_provider, a.provider_account_id) == (acct.brokerage_provider, acct.provider_account_id):
                    raise RegistryInvariantError(
                        f"brokerage account {acct.brokerage_provider}:{acct.provider_account_id} already registered")
        # at most one engine runtime per account (no competing runtimes)
        if acct.runtime_id is not None:
            for a in self._accounts.values():
                if a.runtime_id == acct.runtime_id and a.account_id != acct.account_id:
                    raise RegistryInvariantError(f"runtime {acct.runtime_id} already bound to another account")
        self._accounts[acct.account_id] = acct

    def accounts_for_tenant(self, tenant_id: str) -> list[str]:
        """Account ids owned by a tenant (adapter authorization surface)."""
        return [a.account_id for a in self._accounts.values() if a.tenant_id == tenant_id]

    def records_for_tenant(self, tenant_id: str) -> list[AccountRecord]:
        return [a for a in self._accounts.values() if a.tenant_id == tenant_id]
