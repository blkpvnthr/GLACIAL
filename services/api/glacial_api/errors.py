"""Typed API errors with stable codes. 401=auth, 403=authz/tenant, 503=IdP outage."""

from __future__ import annotations


class ApiError(Exception):
    status: int = 500
    code: str = "internal_error"

    def __init__(self, message: str, *, status: int | None = None, code: str | None = None):
        super().__init__(message)
        self.message = message
        if status is not None:
            self.status = status
        if code is not None:
            self.code = code


class InvalidRequest(ApiError):
    status, code = 400, "invalid_request"


class Unauthenticated(ApiError):
    status, code = 401, "unauthenticated"


class Forbidden(ApiError):
    status, code = 403, "forbidden"


class CrossTenantDenied(Forbidden):
    code = "cross_tenant_denied"


class WriteDisabled(Forbidden):
    code = "write_disabled"


# ── M0 authorization denials (all 403; stable codes mirror AuthzReason) ──
class MfaRequired(Forbidden):
    code = "mfa_required"


class ReauthRequired(Forbidden):
    code = "reauth_required"


class TradingNotAuthorized(Forbidden):
    code = "trading_not_authorized"


class EntitlementInsufficient(Forbidden):
    code = "entitlement_insufficient"


class RoleInsufficient(Forbidden):
    code = "role_insufficient"


# ── M7 universe entitlement denials ──
class UniverseLimitExceeded(Forbidden):
    # saved-universe count exceeds the plan's allowance (entitlement → 403)
    code = "universe_limit_exceeded"


class UniverseSymbolLimitExceeded(ApiError):
    # a universe would exceed the uniform 30-symbol cap (request content → 422)
    status, code = 422, "universe_symbol_limit_exceeded"


class UpstreamUnavailable(ApiError):
    status, code = 503, "upstream_unavailable"


class NotFound(ApiError):
    status, code = 404, "not_found"
