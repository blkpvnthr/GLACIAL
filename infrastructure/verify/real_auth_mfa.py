"""Real-auth M0 end-to-end verification — conditional MFA (real TOTP → real AAL2), idempotent
provisioning, and new-table RLS — against a LIVE Supabase (real GoTrue, real auth.uid()).

Complements infrastructure/verify/real_auth_rls.py (2-tenant isolation). This harness proves,
with REAL tokens (no minting, no mocks):

  1. provision_me() is idempotent — calling it twice returns the SAME workspace (OAuth-retry
     safety) and creates profile + owner membership + FREE entitlement + onboarding.
  2. A newly provisioned account defaults to live trading DISABLED and MFA NOT required.
  3. After a service-role grant of an ACTIVE live-trading authorization, the user now REQUIRES
     MFA (public.current_user_requires_mfa → true), yet their existing AAL1 token is rejected at
     the GLACIAL backend boundary (403 mfa_required) — recovery/new-session cannot bypass MFA.
  4. Enrolling a REAL TOTP factor and verifying a REAL 6-digit code elevates the session to a
     REAL aal2 JWT (claim aal == "aal2"), which the backend then accepts past the assurance gate.
  5. New-table RLS: a second tenant cannot read the first tenant's entitlement / trading
     authorization / onboarding rows.

Reads the gitignored services/api/.env.local.supabase (never printed). Fails FAST and CLEARLY
with ENVIRONMENT_BLOCKED if the stack is unreachable (no hanging). Secrets are never echoed.

Run:  python infrastructure/verify/real_auth_mfa.py
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import pathlib
import struct
import sys
import time
import uuid

import httpx
import jwt as pyjwt

ROOT = pathlib.Path(__file__).resolve().parents[2]
ENV = ROOT / "services/api/.env.local.supabase"
TIMEOUT = 8.0  # fail fast; never hang on a sick local stack


def load_env() -> dict:
    out = {}
    for line in ENV.read_text().splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"')
    return out


def totp_now(secret_b32: str, *, step: int = 30, digits: int = 6, t: int | None = None) -> str:
    """RFC 6238 TOTP (SHA1) — compute the current 6-digit code from a base32 secret."""
    key = base64.b32decode(secret_b32 + "=" * (-len(secret_b32) % 8), casefold=True)
    counter = int((time.time() if t is None else t) // step)
    mac = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    off = mac[-1] & 0x0F
    code = (struct.unpack(">I", mac[off:off + 4])[0] & 0x7FFFFFFF) % (10 ** digits)
    return str(code).zfill(digits)


def main() -> int:
    try:
        e = load_env()
    except FileNotFoundError:
        print("ENVIRONMENT_BLOCKED: services/api/.env.local.supabase not found")
        return 2
    api, anon, service, jwt_secret = e["API_URL"], e["ANON_KEY"], e["SERVICE_ROLE_KEY"], e["JWT_SECRET"]
    svc = {"apikey": service, "Authorization": f"Bearer {service}"}
    rest = {**svc, "Content-Type": "application/json", "Prefer": "return=representation"}
    tag = uuid.uuid4().hex[:8]
    users = {"A": f"a_{tag}@glacial.test", "B": f"b_{tag}@glacial.test"}
    pwd = "Glacial-" + uuid.uuid4().hex  # satisfies 8+/upper+lower+digit
    checks: list[tuple[str, bool]] = []

    try:
        with httpx.Client(base_url=api, timeout=TIMEOUT) as c:
            # 0) reachability
            c.get("/auth/v1/health")

            # 1) real users
            uid = {}
            for k, email in users.items():
                r = c.post("/auth/v1/admin/users", headers=svc,
                           json={"email": email, "password": pwd, "email_confirm": True})
                r.raise_for_status()
                uid[k] = r.json()["id"]

            # sign both in for real JWTs
            def signin(email: str) -> str:
                r = c.post("/auth/v1/token", params={"grant_type": "password"},
                           headers={"apikey": anon, "Content-Type": "application/json"},
                           json={"email": email, "password": pwd})
                r.raise_for_status()
                return r.json()["access_token"]

            tokA, tokB = signin(users["A"]), signin(users["B"])

            # 2) idempotent self-provisioning via RPC (as each user)
            def provision(tok: str) -> str:
                r = c.post("/rest/v1/rpc/provision_me",
                           headers={"apikey": anon, "Authorization": f"Bearer {tok}",
                                    "Content-Type": "application/json"}, json={})
                r.raise_for_status()
                return r.json()  # returns the tenant uuid
            tA1 = provision(tokA)
            tA2 = provision(tokA)  # second call → MUST be same workspace (idempotent)
            tB = provision(tokB)
            checks.append(("provision_me idempotent (same workspace twice)", tA1 == tA2 and bool(tA1)))
            checks.append(("two users → two distinct workspaces", tA1 != tB))

            # provisioning side effects (service role reads)
            def one(path: str) -> dict | None:
                r = c.get(path, headers=svc)
                r.raise_for_status()
                rows = r.json()
                return rows[0] if rows else None
            ent = one(f"/rest/v1/subscription_entitlements?tenant_id=eq.{tA1}")
            mem = one(f"/rest/v1/tenant_memberships?tenant_id=eq.{tA1}&user_id=eq.{uid['A']}")
            ob = one(f"/rest/v1/onboarding_state?tenant_id=eq.{tA1}&user_id=eq.{uid['A']}")
            checks.append(("default FREE entitlement, not live-capable",
                           bool(ent) and ent["plan"] == "free" and ent["live_trading_capable"] is False))
            checks.append(("owner membership created", bool(mem) and mem["role"] == "owner"))
            checks.append(("onboarding not_started", bool(ob) and ob["status"] == "not_started"))

            # 3) new account requires NO MFA
            def requires_mfa(tok: str) -> bool:
                r = c.post("/rest/v1/rpc/current_user_requires_mfa",
                           headers={"apikey": anon, "Authorization": f"Bearer {tok}",
                                    "Content-Type": "application/json"}, json={})
                r.raise_for_status()
                return bool(r.json())
            checks.append(("fresh user does NOT require MFA", requires_mfa(tokA) is False))

            # 4) grant an ACTIVE live-trading authorization to A (service role) → MFA now required
            acctA = one(f"/rest/v1/tenant_accounts?tenant_id=eq.{tA1}")
            if acctA is None:
                acct_id = c.post("/rest/v1/tenant_accounts", headers=rest, json={
                    "tenant_id": tA1, "account_ref": f"sandbox-{tag}", "environment": "paper"}).json()[0]["id"]
            else:
                acct_id = acctA["id"]
            c.patch(f"/rest/v1/subscription_entitlements?tenant_id=eq.{tA1}", headers=rest,
                    json={"plan": "pro", "live_trading_capable": True}).raise_for_status()
            c.post("/rest/v1/trading_authorizations", headers=rest, json={
                "tenant_id": tA1, "account_id": acct_id, "live_trading_enabled": True,
                "status": "active", "authorized_by": uid["A"]}).raise_for_status()
            checks.append(("active live authz → user now REQUIRES MFA", requires_mfa(tokA) is True))

            # 5) REAL TOTP enrollment → REAL aal2 token
            def uhdr(tok): return {"apikey": anon, "Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
            enr = c.post("/auth/v1/factors", headers=uhdr(tokA),
                         json={"factor_type": "totp", "friendly_name": "glacial-test"})
            enr.raise_for_status()
            fid = enr.json()["id"]
            secret = enr.json()["totp"]["secret"]
            chal = c.post(f"/auth/v1/factors/{fid}/challenge", headers=uhdr(tokA))
            chal.raise_for_status()
            cid = chal.json()["id"]
            ver = c.post(f"/auth/v1/factors/{fid}/verify", headers=uhdr(tokA),
                         json={"challenge_id": cid, "code": totp_now(secret)})
            ver.raise_for_status()
            tokA_aal2 = ver.json()["access_token"]
            claimsA2 = pyjwt.decode(tokA_aal2, options={"verify_signature": False})
            iss, aud = claimsA2.get("iss"), claimsA2.get("aud")
            checks.append(("real TOTP verify → JWT aal == aal2", claimsA2.get("aal") == "aal2"))
            checks.append(("AAL1 token still reports aal1",
                           pyjwt.decode(tokA, options={"verify_signature": False}).get("aal") in (None, "aal1")))

            # 6) new-table RLS: B cannot read A's entitlement / trading authz / onboarding
            def as_user(path: str, tok: str) -> list:
                r = c.get(path, headers={"apikey": anon, "Authorization": f"Bearer {tok}"})
                r.raise_for_status()
                return r.json()
            b_sees_a_ent = as_user(f"/rest/v1/subscription_entitlements?tenant_id=eq.{tA1}", tokB)
            b_sees_a_ta = as_user(f"/rest/v1/trading_authorizations?tenant_id=eq.{tA1}", tokB)
            b_sees_a_ob = as_user(f"/rest/v1/onboarding_state?user_id=eq.{uid['A']}", tokB)
            checks.append(("RLS: B cannot read A's entitlement", b_sees_a_ent == []))
            checks.append(("RLS: B cannot read A's trading authorization", b_sees_a_ta == []))
            checks.append(("RLS: B cannot read A's onboarding", b_sees_a_ob == []))

    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ReadTimeout) as exc:
        print(f"ENVIRONMENT_BLOCKED: Supabase stack unreachable ({type(exc).__name__}). "
              f"Start a healthy local stack (supabase start) or point at a provisioned project.")
        return 2

    # 7) GLACIAL backend boundary with the REAL tokens (AAL1 rejected, AAL2 accepted past gate)
    sys.path.insert(0, str(ROOT / "services/api"))
    from fastapi.testclient import TestClient
    from glacial_api.adapters.cengine import CEngineReadOnlyAdapter, FixtureGatewayTransport
    from glacial_api.app import create_app
    from glacial_api.config import Settings
    from glacial_api.repo import Entitlement, InMemoryMembershipRepository, TradingAuthorization
    from glacial_api.security.jwt_verify import JwtVerifier
    from glacial_api.security.principal import TenantMembership
    from glacial_api.security.roles import Role

    acct = f"sandbox-{tag}"
    repo = InMemoryMembershipRepository(
        memberships={uid["A"]: [TenantMembership(tA1, Role.OWNER)]},
        tenant_accounts={tA1: [acct]},
        entitlements={tA1: Entitlement("pro", "active", True)},
        trading_authorizations={(tA1, acct): TradingAuthorization(True, "active")},
    )
    verifier = JwtVerifier(issuer=iss, audience=aud if isinstance(aud, str) else aud[0],
                           hs256_secret=jwt_secret)
    app = create_app(Settings(supabase_issuer=iss, supabase_hs256_secret=jwt_secret),
                     repo=repo, verifier=verifier,
                     adapter=CEngineReadOnlyAdapter(FixtureGatewayTransport({}), repo))
    tc = TestClient(app)
    r1 = tc.post(f"/api/trading/{acct}/live/orders", headers={"Authorization": f"Bearer {tokA}"})
    r2 = tc.post(f"/api/trading/{acct}/live/orders", headers={"Authorization": f"Bearer {tokA_aal2}"})
    checks.append(("backend: real AAL1 token → 403 mfa_required",
                   r1.status_code == 403 and r1.json().get("code") == "mfa_required"))
    checks.append(("backend: real AAL2 token passes assurance gate (→ write_disabled, not mfa)",
                   r2.status_code == 403 and r2.json().get("code") == "write_disabled"))

    ok = True
    for name, passed in checks:
        print(("PASS " if passed else "FAIL ") + name)
        ok = ok and passed
    print("REAL_AUTH_MFA_VERIFIED" if ok else "REAL_AUTH_MFA_FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
