import asyncio
from glacial_api.adapters.cengine import bind_gateway_bearer, gateway_bearer


def test_sets_bearer_from_header():
    async def run():
        await bind_gateway_bearer(authorization="Bearer xyz.123")
        return gateway_bearer.get()
    assert asyncio.run(run()) == "xyz.123"


def test_sets_none_when_absent():
    async def run():
        await bind_gateway_bearer(authorization=None)
        return gateway_bearer.get()
    assert asyncio.run(run()) is None
