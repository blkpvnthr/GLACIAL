import httpx
from glacial_api.adapters.cengine import HttpGatewayTransport, gateway_bearer

class _Resp:
    def __init__(self): self.status_code = 200
    def raise_for_status(self): pass
    def json(self): return {"ok": True}

def test_forwards_bearer_when_set(monkeypatch):
    seen = {}
    def fake_get(url, headers=None, timeout=None):
        seen["headers"] = headers or {}
        return _Resp()
    monkeypatch.setattr(httpx, "get", fake_get)
    token = gateway_bearer.set("abc.def.ghi")
    try:
        HttpGatewayTransport("http://127.0.0.1:8793").get_json("/api/trading/account01/portfolio")
    finally:
        gateway_bearer.reset(token)
    assert seen["headers"].get("Authorization") == "Bearer abc.def.ghi"

def test_no_auth_header_when_unset(monkeypatch):
    seen = {}
    monkeypatch.setattr(httpx, "get", lambda url, headers=None, timeout=None: (seen.__setitem__("headers", headers or {}) or _Resp()))
    token = gateway_bearer.set(None)
    try:
        HttpGatewayTransport("http://127.0.0.1:8793").get_json("/api/trading/clock")
    finally:
        gateway_bearer.reset(token)
    assert "Authorization" not in seen["headers"]
