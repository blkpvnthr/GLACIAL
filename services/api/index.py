"""Vercel FastAPI entrypoint for the GLACIAL backend (`api` service).

Vercel's FastAPI preset loads a module-level ``app`` ASGI instance from a
recognized entrypoint (app.py / index.py / server.py / main.py / asgi.py) at the
service root. The application itself lives in :mod:`glacial_api.app` as the
``create_app()`` factory, which reads all configuration from the environment.

This mirrors the production container entrypoint exactly:

    uvicorn glacial_api.app:create_app --factory

so the Vercel Function and the Docker/nginx deployment instantiate the app the
same way. Settings (Supabase JWKS, ATLAS base URL/token, C-Engine gateway URL,
fixture/read-only flags) come from env vars — set them in the Vercel project's
environment, NOT here.
"""

from __future__ import annotations

import os
from typing import Mapping, Optional

from glacial_api.app import create_app
from glacial_api.repo import OwnerMembershipRepository


def build_owner_repo(env: Mapping[str, str]) -> Optional[OwnerMembershipRepository]:
    """Build the single-operator membership repo from env, or None when unconfigured."""
    email = env.get("GLACIAL_OWNER_EMAIL", "").strip()
    if not email:
        return None
    tenant = (env.get("GLACIAL_OWNER_TENANT_ID", "operator") or "operator").strip()
    accounts = [a.strip() for a in env.get("GLACIAL_OWNER_ACCOUNTS", "account01,account02").split(",") if a.strip()]
    return OwnerMembershipRepository(owner_email=email, tenant_id=tenant, accounts=accounts)


# Module-level ASGI app the server loads. Gateway URL + owner env come from the environment.
app = create_app(repo=build_owner_repo(os.environ))
