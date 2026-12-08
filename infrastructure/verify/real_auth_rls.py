"""Real-auth 2-tenant RLS verification (M2.1) — upgrades the M1 stub/minted-token checks to
real GoTrue identity + real auth.uid() RLS, exercised through PostgREST AND the GLACIAL
backend. Creates two real users, two tenants, memberships + sandbox accounts (service role),
signs each user in for a REAL JWT, then asserts each tenant sees only its own account — at the
database (PostgREST RLS) and at the GLACIAL backend (JWT verify + tenant authz).

Reads connection details from the gitignored services/api/.env.local.supabase (never printed).
Idempotent-ish: tolerates pre-existing users. Secrets are never echoed.
"""

from __future__ import annotations

import pathlib
import sys
import uuid

import httpx
import jwt as pyjwt

ROOT = pathlib.Path(__file__).resolve().parents[2]
ENV = ROOT / "services/api/.env.local.supabase"


def load_env() -> dict:
    out = {}
    for line in ENV.read_text().splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"')
    return out


def main() -> int:
    e = load_env()
    api = e["API_URL"]
    anon = e["ANON_KEY"]
    service = e["SERVICE_ROLE_KEY"]
    jwt_secret = e["JWT_SECRET"]
    svc = {"apikey": service, "Authorization": f"Bearer {service}"}
    tag = uuid.uuid4().hex[:8]
    users = {"A": f"a_{tag}@glacial.test", "B": f"b_{tag}@glacial.test"}
    pwd = "Test-" + uuid.uuid4().hex

    with httpx.Client(base_url=api, timeout=20) as c:
        # 1) real users via GoTrue admin
        uid = {}
        for k, email in users.items():
            r = c.post("/auth/v1/admin/users", headers=svc,
                       json={"email": email, "password": pwd, "email_confirm": True})
            r.raise_for_status()
            uid[k] = r.json()["id"]
        print(f"created real users: A={uid['A'][:8]}… B={uid['B'][:8]}…")

        # 2) tenants + memberships + accounts (service role bypasses RLS)
        rest = {**svc, "Content-Type": "application/json", "Prefer": "return=representation"}
        tid = {}
        for k in ("A", "B"):
            r = c.post("/rest/v1/tenants", headers=rest,
                       json={"name": f"Tenant {k} {tag}", "slug": f"t-{k.lower()}-{tag}", "created_by": uid[k]})
            r.raise_for_status()
            tid[k] = r.json()[0]["id"]
        c.post("/rest/v1/tenant_memberships", headers=rest, json=[
            {"tenant_id": tid["A"], "user_id": uid["A"], "role": "admin"},
            {"tenant_id": tid["B"], "user_id": uid["B"], "role": "viewer"},
        ]).raise_for_status()
        c.post("/rest/v1/tenant_accounts", headers=rest, json=[
            {"tenant_id": tid["A"], "account_ref": f"sandbox-A-{tag}", "environment": "paper"},
            {"tenant_id": tid["B"], "account_ref": f"sandbox-B-{tag}", "environment": "paper"},
        ]).raise_for_status()
        print(f"seeded tenants A={tid['A'][:8]}… B={tid['B'][:8]}… + memberships + accounts")

        # 3) real sign-in → real JWTs
        tok = {}
        for k, email in users.items():
            r = c.post("/auth/v1/token", params={"grant_type": "password"},
                       headers={"apikey": anon, "Content-Type": "application/json"},
                       json={"email": email, "password": pwd})
            r.raise_for_status()
            tok[k] = r.json()["access_token"]
        claims = pyjwt.decode(tok["A"], options={"verify_signature": False})
        iss, aud = claims.get("iss"), claims.get("aud")
        print(f"real JWTs issued; iss={iss} aud={aud} sub(A)={claims['sub'][:8]}…")

        # 4) PostgREST RLS (real auth.uid)
        def accts(user):
            r = c.get("/rest/v1/tenant_accounts",
                      headers={"apikey": anon, "Authorization": f"Bearer {tok[user]}"})
            r.raise_for_status()
            return r.json()
        a_rows, b_rows = accts("A"), accts("B")
        checks = []
        checks.append(("DB RLS: A sees exactly 1 (own)", len(a_rows) == 1 and a_rows[0]["tenant_id"] == tid["A"]))
        checks.append(("DB RLS: B sees exactly 1 (own)", len(b_rows) == 1 and b_rows[0]["tenant_id"] == tid["B"]))
        checks.append(("DB RLS: A cannot see B's account", all(r["tenant_id"] != tid["B"] for r in a_rows)))

    # 5) GLACIAL backend path with REAL tokens
    sys.path.insert(0, str(ROOT / "services/api"))
    from fastapi.testclient import TestClient
    from glacial_api.adapters.cengine import CEngineReadOnlyAdapter, FixtureGatewayTransport
    from glacial_api.app import create_app
    from glacial_api.config import Settings
    from glacial_api.repo import InMemoryMembershipRepository
    from glacial_api.security.jwt_verify import JwtVerifier
    from glacial_api.security.principal import TenantMembership
    from glacial_api.security.roles import Role

    repo = InMemoryMembershipRepository(
        memberships={uid["A"]: [TenantMembership(tid["A"], Role.ADMIN)],
                     uid["B"]: [TenantMembership(tid["B"], Role.VIEWER)]},
        tenant_accounts={tid["A"]: [f"sandbox-A-{tag}"], tid["B"]: [f"sandbox-B-{tag}"]})
    verifier = JwtVerifier(issuer=iss, audience=aud if isinstance(aud, str) else aud[0],
                           hs256_secret=jwt_secret)
    adapter = CEngineReadOnlyAdapter(FixtureGatewayTransport({}), repo)
    app = create_app(Settings(supabase_issuer=iss, supabase_hs256_secret=jwt_secret), repo=repo,
                     verifier=verifier, adapter=adapter)
    tc = TestClient(app)
    hA = {"Authorization": f"Bearer {tok['A']}"}
    hB = {"Authorization": f"Bearer {tok['B']}"}
    checks.append(("backend: real token A → own tenant 200", tc.get(f"/api/tenants/{tid['A']}/accounts", headers=hA).status_code == 200))
    checks.append(("backend: real token A → tenant B 403", tc.get(f"/api/tenants/{tid['B']}/accounts", headers=hA).status_code == 403))
    checks.append(("backend: real token B → own tenant 200", tc.get(f"/api/tenants/{tid['B']}/accounts", headers=hB).status_code == 200))
    checks.append(("backend: no token → 401", tc.get(f"/api/tenants/{tid['A']}/accounts").status_code == 401))
    checks.append(("backend: /api/me real token resolves user", tc.get("/api/me", headers=hA).json().get("user_id") == uid["A"]))

    ok = True
    for name, passed in checks:
        print(("PASS " if passed else "FAIL ") + name)
        ok = ok and passed
    print("REAL_AUTH_RLS_VERIFIED" if ok else "REAL_AUTH_RLS_FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
