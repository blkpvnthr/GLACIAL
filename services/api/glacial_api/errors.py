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


class Unauthenticated(ApiError):
    status, code = 401, "unauthenticated"


class Forbidden(ApiError):
    status, code = 403, "forbidden"


class CrossTenantDenied(Forbidden):
    code = "cross_tenant_denied"


class WriteDisabled(Forbidden):
    code = "write_disabled"


class UpstreamUnavailable(ApiError):
    status, code = 503, "upstream_unavailable"


class NotFound(ApiError):
    status, code = 404, "not_found"
