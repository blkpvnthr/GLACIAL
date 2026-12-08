# GLACIAL M0 — OAuth Provider Configuration

Google and GitHub OAuth via Supabase/GoTrue. The **application-side integration is complete**
(`config.toml`, `apps/web/src/lib/supabase/client.ts` — PKCE, `${origin}/auth/callback`); real
client credentials are a documented external blocker. **No secret values appear in this repo or
this doc** — only `env()` references.

## Two distinct callbacks (do not confuse)

1. **Provider → Supabase** (registered in the Google/GitHub OAuth app as the authorized redirect URI):
   - Hosted: `https://<project-ref>.supabase.co/auth/v1/callback`
   - Local: `http://127.0.0.1:54621/auth/v1/callback`
2. **Supabase → app** (the PKCE code lands here; the frontend owns the exchange):
   `${origin}/auth/callback` — every serving origin must be listed in
   `config.toml → auth.additional_redirect_urls`.

## Google OAuth app

1. Google Cloud Console → **APIs & Services → Credentials → OAuth client ID** (Web application).
2. **Authorized redirect URIs:** add the hosted and local **Supabase** callbacks from (1) above
   (the Google app points at Supabase, not at the app origin).
3. Scopes: default OpenID scopes (email, profile). GLACIAL resolves identity on a **verified
   email** only (`email_optional=false`).
4. Set env vars (never commit): `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`,
   `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`.
5. `config.toml → auth.external.google`: `enabled=true`, `skip_nonce_check=false` (keep false in
   prod; it is a local-only convenience for Google ID-token nonces).

## GitHub OAuth app

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. **Authorization callback URL:** the hosted (and, for local dev, local) **Supabase** callback
   from (1) above.
3. **Scope: `user:email` is required.** GitHub users may hide their public email; this scope lets
   GoTrue read the primary **verified** email via the GitHub API. Email is kept **required**
   (`email_optional=false`) — private-email handling is the scope, not `email_optional`.
4. Set env vars (never commit): `SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID`,
   `SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET`.
5. `config.toml → auth.external.github`: `enabled=true`.

## Frontend site / redirect URLs (`config.toml → [auth]`)

| Setting | Value |
|---|---|
| `site_url` | `http://127.0.0.1:3000` |
| `additional_redirect_urls` | `http://127.0.0.1:3000/auth/callback`, `http://localhost:5173/auth/callback`, `http://localhost:5179/auth/callback`, `https://app.glacial.example/auth/callback` |

Tighten `site_url` + `additional_redirect_urls` to the **exact** production origin(s) before
go-live; never leave a wildcard. Each new serving origin must be added **both** here **and** stay
consistent with the provider app's Supabase callback.

## Frontend client env (public — `apps/web/.env.example`)

`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public anon key only — never a service-role key).
The client uses PKCE with `detectSessionInUrl:false` so the `/auth/callback` route owns the
one-time code exchange (prevents a race that would silently drop a failed sign-in into guest mode).

## Frontend integration (implemented)

`apps/web/src/lib/supabase/auth.ts` + `oauth-callback.ts` (delegating to `supabase-js`, no
hand-rolled crypto):
- `signInWithOAuth('google'|'github')` → `supabase.auth.signInWithOAuth({ provider, options: {
  redirectTo: '${origin}/auth/callback' } })`.
- `/auth/callback` runs `exchangeOAuthCode()` → `supabase.auth.exchangeCodeForSession(code)`, then
  strips the one-time `code`/`state` from the URL so a reload can't replay it. Provider errors
  (`?error=…`) are surfaced verbatim — **no silent guest fallback**.
- `linkIdentity` / `unlinkIdentity` / `listIdentities` for manual linking; `provisionMe()` calls the
  `provision_me` RPC after sign-in.

## Where the env vars are read

- OAuth client id/secret → GoTrue, via `config.toml`'s `env(...)` references (local: supabase
  `.env`; hosted: the project's Auth settings).
- They are **backend/provider** secrets — never `VITE_`-exposed, never committed, never logged.

## Status

Enabled and integrated; **not provider-verified** — real Google/GitHub sign-in requires client
credentials that are not provisioned. Redirect URIs, scopes, and env var names above are the exact
setup needed to activate it.
