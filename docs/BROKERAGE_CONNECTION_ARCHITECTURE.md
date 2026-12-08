# Brokerage Connection Architecture (M2.7)

First provider: **Alpaca**. Provider-independent connection interface; no real customer credentials
collected in M2.

## Model
- `brokerage_connections` (per tenant): `provider`, `environment`, `credential_reference` (opaque
  handle into a secure server-side store — Supabase Vault / cloud KMS; **never a plaintext key**),
  `connection_status` (pending/active/revoked/error), `capabilities`.
- A connection may back one or more `tenant_accounts` (one per real brokerage account).

## Owner vs commercial customer (critical distinction)
The owner's existing Alpaca **API-key** integration (account01/02) does NOT authorize a commercial
multi-user platform. Commercial onboarding requires a different model:
- **Alpaca OAuth** (customer authorizes GLACIAL to their own account) or **Alpaca Broker API**
  (GLACIAL as a broker-dealer-adjacent platform) — selection pending commercial/regulatory review.
- Paper-account onboarding first; live requires commercial agreement + market-data licensing +
  regulatory qualification (§31) + credential rotation + revocation.

## To evaluate (documented, not implemented)
Trading API vs OAuth vs Broker API · paper onboarding · commercial authorization · market-data
licensing · revocation · credential rotation · capability discovery. Do not integrate additional
providers speculatively. Do not assume owner API keys extend to customers.

## Status
Abstraction + model documented; `registry.BrokerageConnection` + credential-reference protection
implemented + tested. No real customer credentials collected. Commercial model + Alpaca OAuth/Broker
selection require a separate commercial/regulatory decision.
