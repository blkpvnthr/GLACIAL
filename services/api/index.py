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

from glacial_api.app import create_app

# Module-level ASGI app Vercel loads as the Function handler.
app = create_app()
