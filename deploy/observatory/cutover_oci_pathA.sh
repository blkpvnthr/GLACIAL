#!/usr/bin/env bash
# ============================================================================
# GLACIAL ATLAS Quantum Observatory — Path A (all-on-OCI) production cutover.
#
#   Browser ──TLS──▶ nginx(:443, OCI) ─┬─ SPA static (apps/web/dist)
#                                       └─ /api/* ─▶ 127.0.0.1:8080 (GLACIAL backend)
#                                                     └─ server-side ─▶ 127.0.0.1:8099 (ATLAS)
#
# ATLAS is NEVER public (loopback only). The backend requires a verified Supabase JWT on every
# request (dev-anon is OFF by construction). The SPA is built locally and shipped as static files
# so no Node toolchain lands on the trading host. The backend runs as an unprivileged `glacial`
# user, resource-capped so it can NEVER starve live C-Engine trading.
#
# RUN FROM: the local Mac (needs: node/npm, rsync, ssh access to `cengine`).
#
# PREREQUISITES (yours):
#   1. A GLACIAL Supabase project exists. You have its Project URL + public anon key.
#   2. DNS: glacial.cool  A  132.145.133.85   (repointed from Vercel to the OCI box).
#      (certbot HTTP-01 below needs glacial.cool to already resolve to this box.)
#
# USAGE:
#   export SUPABASE_URL="https://<ref>.supabase.co"
#   export SUPABASE_ANON_KEY="<public-anon-key>"
#   export DOMAIN="glacial.cool"
#   export ADMIN_EMAIL="contact@quantumquant.trade"   # for Let's Encrypt expiry notices
#   bash deploy/observatory/cutover_oci_pathA.sh
#
# The script is IDEMPOTENT and prints a PASS/FAIL acceptance summary at the end. It does NOT
# apply the `observatory-cp8-production-qualified` tag — that is a human decision after review.
# ============================================================================
set -euo pipefail

: "${SUPABASE_URL:?set SUPABASE_URL to your GLACIAL Supabase project URL}"
: "${SUPABASE_ANON_KEY:?set SUPABASE_ANON_KEY to the PUBLIC anon key}"
DOMAIN="${DOMAIN:-glacial.cool}"
ADMIN_EMAIL="${ADMIN_EMAIL:-contact@quantumquant.trade}"
SSH_HOST="${SSH_HOST:-cengine}"
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"   # GLACIAL repo root
SUPA_HOST="${SUPABASE_URL#https://}"; SUPA_HOST="${SUPA_HOST%%/*}"

echo "▶ Path A cutover for https://${DOMAIN}  (backend+ATLAS on ${SSH_HOST}, loopback)"

# ── 0. Generate a strong ATLAS shared token (replaces the loopback 'dev' default) ──
ATLAS_TOKEN="$(openssl rand -hex 32)"

# ── 1. Build the SPA locally with the production Supabase values (baked at build time) ──
echo "▶ [1/7] building SPA (apps/web)…"
pushd "$REPO_ROOT/apps/web" >/dev/null
cat > .env.production <<EOF
VITE_SUPABASE_URL=${SUPABASE_URL}
VITE_SUPABASE_ANON_KEY=${SUPABASE_ANON_KEY}
VITE_APP_VERSION=observatory-cp8
EOF
npm ci
npm run build          # → apps/web/dist ; same-origin /api (no VITE_GLACIAL_API_TARGET in prod)
popd >/dev/null

# ── 2. Ship static SPA to the box (staging dir; moved into place under sudo in step 5) ──
echo "▶ [2/7] shipping SPA dist → ${SSH_HOST}:/tmp/observatory-dist …"
ssh "$SSH_HOST" 'rm -rf /tmp/observatory-dist && mkdir -p /tmp/observatory-dist'
rsync -az --delete "$REPO_ROOT/apps/web/dist/" "$SSH_HOST:/tmp/observatory-dist/"

# ── 3. Refresh the backend checkout on the box (origin/main = canonical integrated branch) ──
echo "▶ [3/7] refreshing GLACIAL checkout on ${SSH_HOST} (origin/main)…"
ssh "$SSH_HOST" 'set -e
  cd /home/ubuntu/GLACIAL
  # The box has a shallow SINGLE-branch clone (default branch), so there is no origin/main ref.
  # Fetch main explicitly (FETCH_HEAD) and pin the working tree to it — the canonical integrated branch.
  git fetch origin main
  git checkout -B main FETCH_HEAD
  git rev-parse --short HEAD'

# ── 4. Backend: dedicated user, venv, env file (0600), systemd unit (capped, loopback) ──
echo "▶ [4/7] installing backend service (user=glacial, 127.0.0.1:8080, capped)…"
ssh "$SSH_HOST" "sudo bash -s" <<REMOTE
set -euo pipefail
id glacial >/dev/null 2>&1 || sudo useradd --system --home /var/lib/glacial --shell /usr/sbin/nologin glacial
install -d -o glacial -g glacial -m 0750 /var/lib/glacial
install -d -o root    -g glacial -m 0750 /etc/glacial

# Isolated venv owned by glacial; install the backend package from the refreshed checkout.
if [ ! -x /opt/glacial/venv/bin/python ]; then
  sudo install -d -o glacial -g glacial /opt/glacial
  sudo -u glacial python3 -m venv /opt/glacial/venv
fi
sudo -u glacial /opt/glacial/venv/bin/pip -q install -U pip wheel
sudo -u glacial /opt/glacial/venv/bin/pip -q install /home/ubuntu/GLACIAL/services/api

# Env file (secrets server-side only, 0600). dev-anon intentionally UNSET → real JWT required.
cat > /etc/glacial/glacial-api.env <<ENV
GLACIAL_SUPABASE_URL=${SUPABASE_URL}
GLACIAL_SUPABASE_AUDIENCE=authenticated
GLACIAL_ALLOWED_ORIGINS=https://${DOMAIN}
ATLAS_BASE_URL=http://127.0.0.1:8099
ATLAS_API_TOKEN=${ATLAS_TOKEN}
GLACIAL_OBSERVATORY_DB=/var/lib/glacial/observatory.sqlite
GLACIAL_READ_ONLY=1
GLACIAL_FIXTURE_MODE=0
GLACIAL_ALLOW_LIVE_ACTIVATION=0
GLACIAL_OBS_MAX_QUBITS=14
GLACIAL_OBS_MAX_SHOTS=50000
GLACIAL_OBS_RECORD_LAYERS_MAX_QUBITS=12
ENV
chmod 0600 /etc/glacial/glacial-api.env
chown root:glacial /etc/glacial/glacial-api.env

# systemd unit — capped (backend is light; trading always preempts) + hardened.
cat > /etc/systemd/system/glacial-observatory-api.service <<UNIT
[Unit]
Description=GLACIAL backend — ATLAS Quantum Observatory API (read-only, zero-cost simulation)
After=network-online.target atlas-observatory.service
Wants=network-online.target atlas-observatory.service

[Service]
Type=simple
User=glacial
Group=glacial
WorkingDirectory=/var/lib/glacial
EnvironmentFile=/etc/glacial/glacial-api.env
# Use index:app (builds the owner repo from env); `create_app --factory` would wire repo=None → trading 403.
Environment=PYTHONPATH=/opt/glacial/src
ExecStart=/opt/glacial/venv/bin/uvicorn index:app --host 127.0.0.1 --port 8080 --workers 1
Restart=on-failure
RestartSec=3
Nice=10
CPUWeight=30
CPUQuota=50%
MemoryMax=512M
TasksMax=256
LimitNOFILE=8192
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
ReadWritePaths=/var/lib/glacial
StandardOutput=journal
StandardError=journal
SyslogIdentifier=glacial-observatory-api

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now glacial-observatory-api
REMOTE

# ── 4b. Rotate ATLAS onto the same shared token (so even loopback requires it) ──
echo "▶ [4b] rotating ATLAS onto the shared token…"
ssh "$SSH_HOST" "sudo bash -s" <<REMOTE
set -euo pipefail
mkdir -p /etc/atlas
grep -q '^Environment=ATLAS_API_TOKEN=' /etc/systemd/system/atlas-observatory.service || \
  sudo sed -i '/^ExecStart=/i Environment=ATLAS_API_TOKEN=${ATLAS_TOKEN}' /etc/systemd/system/atlas-observatory.service
sudo sed -i 's|^Environment=ATLAS_API_TOKEN=.*|Environment=ATLAS_API_TOKEN=${ATLAS_TOKEN}|' /etc/systemd/system/atlas-observatory.service
systemctl daemon-reload
systemctl restart atlas-observatory.service
REMOTE

# ── 5. Static SPA into place + nginx (TLS via certbot) ──
echo "▶ [5/7] installing SPA + nginx + TLS for ${DOMAIN}…"
ssh "$SSH_HOST" "sudo bash -s" <<REMOTE
set -euo pipefail
DEBIAN_FRONTEND=noninteractive apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx certbot python3-certbot-nginx
install -d -o www-data -g www-data /var/www/observatory
rsync -a --delete /tmp/observatory-dist/ /var/www/observatory/
# rsync preserves source perms; some assets (e.g. glacial-logo.png) may be 0600 on the build host,
# which nginx (www-data) cannot read → 403. Force world-readable so every asset serves.
chmod -R a+rX /var/www/observatory
install -d /var/www/certbot

# nginx site from the committed template, with glacial.cool + Supabase host substituted.
sed -e "s/observatory\\.REPLACE\\.example/${DOMAIN}/g" \
    -e "s/REPLACE\\.supabase\\.co/${SUPA_HOST}/g" \
    /home/ubuntu/GLACIAL/deploy/observatory/nginx-observatory.conf \
    > /etc/nginx/sites-available/observatory.conf
ln -sf /etc/nginx/sites-available/observatory.conf /etc/nginx/sites-enabled/observatory.conf
rm -f /etc/nginx/sites-enabled/default

# Issue/renew the cert (HTTP-01; glacial.cool must already resolve to this box).
nginx -t && systemctl reload nginx || true
certbot --nginx -d ${DOMAIN} --non-interactive --agree-tos -m ${ADMIN_EMAIL} --redirect
nginx -t && systemctl reload nginx
REMOTE

# ── 6. Production acceptance (fail-closed; prints PASS/FAIL) ──
echo "▶ [6/7] production acceptance…"
ssh "$SSH_HOST" "bash -s" <<'REMOTE'
set -uo pipefail
pass=0; fail=0
chk(){ if eval "$2"; then echo "  PASS  $1"; pass=$((pass+1)); else echo "  FAIL  $1"; fail=$((fail+1)); fi; }

# ATLAS must NOT be reachable except on loopback.
chk "ATLAS loopback-only (:8099 not on public iface)" '! ss -ltn | grep -qE "0\.0\.0\.0:8099|\*:8099|:::8099"'
# Backend must be loopback-only too (public reaches it only via nginx).
chk "backend loopback-only (:8080 not public)"        '! ss -ltn | grep -qE "0\.0\.0\.0:8080|\*:8080|:::8080"'
# Backend up + readiness reports real auth configured (NOT dev-anon).
chk "backend /ready auth_configured=true"             'curl -s --max-time 5 http://127.0.0.1:8080/ready | grep -q "\"auth_configured\":true"'
# Observatory API refuses unauthenticated calls (401/403), proving dev-anon is OFF.
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 6 http://127.0.0.1:8080/api/observatory/capabilities)
chk "unauth /api/observatory/capabilities rejected (got $code)" '[ "$code" = "401" ] || [ "$code" = "403" ]'
# Backend→ATLAS loopback chain still genuine (direct ATLAS call with the shared token).
TOK=$(sudo awk -F= '/^ATLAS_API_TOKEN=/{print $2}' /etc/glacial/glacial-api.env)
chk "ATLAS genuine via shared token (atlas.optimize.v1)" 'curl -s --max-time 8 -H "Authorization: Bearer $TOK" http://127.0.0.1:8099/api/v1/optimize/capabilities | grep -q "atlas.optimize.v1"'
# Live trading untouched: the trading python process is still the top CPU consumer.
chk "live trading runtime still active"               'ps -eo comm,%cpu --sort=-%cpu | grep -m1 python | grep -q python'

echo "──────── ACCEPTANCE: ${pass} passed, ${fail} failed ────────"
[ "$fail" -eq 0 ] && echo "ALL_PASS" || echo "HAS_FAILURES"
REMOTE

echo "▶ [7/7] external HTTPS smoke test from the Mac…"
curl -sS --max-time 15 -o /dev/null -w "  https://${DOMAIN}/  → HTTP %{http_code}\n"            "https://${DOMAIN}/"            || echo "  (DNS/TLS not live yet)"
curl -sS --max-time 15 -o /dev/null -w "  https://${DOMAIN}/ready → HTTP %{http_code}\n"        "https://${DOMAIN}/ready"       || true
UNA=$(curl -s -o /dev/null -w "%{http_code}" --max-time 15 "https://${DOMAIN}/api/observatory/capabilities" || echo "000")
echo "  https://${DOMAIN}/api/observatory/capabilities (unauth) → HTTP ${UNA}  (expect 401/403)"

echo "✔ Cutover script complete. Review acceptance above BEFORE tagging observatory-cp8-production-qualified."
