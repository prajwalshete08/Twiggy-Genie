from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import uuid

import pytest
import pytest_asyncio
from fastapi import HTTPException
from mcp.server.mcpserver.exceptions import ToolError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route
from starlette.testclient import TestClient

from app import mcp_server as mcp_module
from app.db.base import Base
from app.db.models import DietType, Dish, OrderPreview, Restaurant, User, VegType
from app.services.auth import create_access_token, hash_password
from app.services.mcp_auth import (
    list_mcp_tokens,
    request_mcp_otp,
    revoke_mcp_token,
    verify_mcp_otp,
)


@pytest_asyncio.fixture
async def mcp_env(monkeypatch):
    """Set up an isolated in-memory SQLite database and patch mcp_server._db_session."""
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    @asynccontextmanager
    async def override_db_session():
        async with session_factory() as session:
            yield session

    monkeypatch.setattr(mcp_module, "_db_session", override_db_session)
    monkeypatch.setattr(mcp_module, "_SESSION_AUTH_TOKEN", None)
    monkeypatch.delenv("TWIGGY_AUTH_TOKEN", raising=False)
    monkeypatch.delenv("TWIGGY_USER_EMAIL", raising=False)
    monkeypatch.delenv("TWIGGY_USER_PASSWORD", raising=False)

    async with session_factory() as db:
        user_a = User(
            email="asha@example.com",
            password_hash=hash_password("password123"),
            full_name="Asha Rao",
            city="Bengaluru",
            address="12 MG Road, Bengaluru",
            lat=12.9716,
            lng=77.5946,
            diet=DietType.VEG,
            allergens=["peanuts"],
            default_budget=800,
        )
        user_b = User(
            email="rohan@example.com",
            password_hash=hash_password("password123"),
            full_name="Rohan Mehta",
            city="Bengaluru",
            address="Indiranagar, Bengaluru",
            lat=12.9784,
            lng=77.6408,
            diet=DietType.NON_VEG,
            allergens=[],
            default_budget=1000,
        )
        open_rest = Restaurant(
            id="R001",
            name="Meghana Foods",
            city="Bengaluru",
            cuisine="Biryani",
            description="Authentic Andhra style biryani.",
            lat=12.9719,
            lng=77.6412,
            rating=4.6,
            open_hours="11:00-23:00",
            is_open=True,
            price_band=2,
        )
        closed_rest = Restaurant(
            id="R002",
            name="Midnight Kitchen",
            city="Bengaluru",
            cuisine="North Indian",
            description="Currently closed kitchen.",
            lat=12.9750,
            lng=77.6000,
            rating=4.2,
            open_hours="18:00-22:00",
            is_open=False,
            price_band=2,
        )
        dish_open = Dish(
            id="D0001",
            restaurant_id="R001",
            name="Paneer Biryani",
            veg_type=VegType.VEG,
            jain_friendly=False,
            spice_level=3,
            allergens=["dairy"],
            price=320,
            prep_minutes=20,
            rating=4.7,
        )
        dish_closed = Dish(
            id="D0002",
            restaurant_id="R002",
            name="Dal Tadka",
            veg_type=VegType.VEG,
            jain_friendly=True,
            spice_level=2,
            allergens=[],
            price=210,
            prep_minutes=15,
            rating=4.3,
        )
        db.add_all([user_a, user_b, open_rest, closed_rest, dish_open, dish_closed])
        await db.commit()
        await db.refresh(user_a)
        await db.refresh(user_b)

    yield {
        "session_factory": session_factory,
        "user_a": user_a,
        "user_b": user_b,
        "token_a": create_access_token(user_a.id),
        "token_b": create_access_token(user_b.id),
    }

    await engine.dispose()


@pytest.mark.asyncio
async def test_mcp_tools_have_typed_schemas(mcp_env) -> None:
    tools = await mcp_module.mcp.list_tools()
    tool_map = {t.name: t for t in tools}

    expected = {
        "login",
        "get_profile",
        "search_restaurants",
        "search_dishes",
        "get_menu",
        "get_cart",
        "add_to_cart",
        "update_cart_item",
        "clear_cart",
        "preview_order",
        "place_order",
        "list_orders",
        "get_order",
    }
    assert expected.issubset(tool_map.keys())
    for name in expected:
        assert tool_map[name].input_schema is not None
        assert tool_map[name].output_schema is not None


@pytest.mark.asyncio
async def test_mcp_per_user_auth_and_isolation(mcp_env, monkeypatch) -> None:
    # Unauthenticated calls must fail
    with pytest.raises(ToolError) as exc_info:
        await mcp_module.mcp.call_tool("get_cart", {})
    assert "Authentication required" in str(exc_info.value.__cause__ or exc_info.value)

    # Login as user A via login tool
    login_res = await mcp_module.mcp.call_tool(
        "login", {"email": "asha@example.com", "password": "password123"}
    )
    login_data = login_res.structured_content
    assert login_data["user"]["email"] == "asha@example.com"

    # User A adds D0001 to cart
    cart_a_res = await mcp_module.mcp.call_tool(
        "add_to_cart", {"dish_id": "D0001", "quantity": 2}
    )
    cart_a = cart_a_res.structured_content
    assert cart_a["total_amount"] == 640
    assert len(cart_a["items"]) == 1

    # Switch to User B via TWIGGY_AUTH_TOKEN -> User B's cart must be empty
    monkeypatch.setattr(mcp_module, "_SESSION_AUTH_TOKEN", None)
    monkeypatch.setenv("TWIGGY_AUTH_TOKEN", mcp_env["token_b"])

    profile_b_res = await mcp_module.mcp.call_tool("get_profile", {})
    assert profile_b_res.structured_content["email"] == "rohan@example.com"

    cart_b_res = await mcp_module.mcp.call_tool("get_cart", {})
    cart_b = cart_b_res.structured_content
    assert cart_b["items"] == []
    assert cart_b["total_amount"] == 0


@pytest.mark.asyncio
async def test_mcp_place_order_requires_valid_unexpired_confirmation(mcp_env, monkeypatch) -> None:
    monkeypatch.setenv("TWIGGY_AUTH_TOKEN", mcp_env["token_a"])

    # Closed restaurant dish cannot be added
    with pytest.raises(ToolError) as exc_info:
        await mcp_module.mcp.call_tool("add_to_cart", {"dish_id": "D0002", "quantity": 1})
    assert "currently closed" in str(exc_info.value.__cause__ or exc_info.value)

    # Add dish from open restaurant
    await mcp_module.mcp.call_tool("add_to_cart", {"dish_id": "D0001", "quantity": 1})

    # Random confirmation_id must fail
    with pytest.raises(ToolError) as exc_info:
        await mcp_module.mcp.call_tool(
            "place_order", {"confirmation_id": str(uuid.uuid4())}
        )
    assert "Invalid confirmation_id" in str(exc_info.value.__cause__ or exc_info.value)

    # Expired confirmation_id must fail
    expired_id = uuid.uuid4()
    async with mcp_env["session_factory"]() as db:
        db.add(
            OrderPreview(
                id=expired_id,
                user_id=mcp_env["user_a"].id,
                restaurant_id="R001",
                total_amount=320,
                items_snapshot=[],
                expires_at=datetime.now(timezone.utc) - timedelta(minutes=1),
            )
        )
        await db.commit()

    with pytest.raises(ToolError) as exc_info:
        await mcp_module.mcp.call_tool(
            "place_order", {"confirmation_id": str(expired_id)}
        )
    assert "expired" in str(exc_info.value.__cause__ or exc_info.value)

    # Valid preview_order -> place_order succeeds
    preview_res = await mcp_module.mcp.call_tool("preview_order", {})
    preview = preview_res.structured_content
    conf_id = preview["confirmation_id"]
    assert preview["total_amount"] == 320

    order_res = await mcp_module.mcp.call_tool("place_order", {"confirmation_id": conf_id})
    order = order_res.structured_content
    assert order["status"] == "PLACED"
    assert order["total_amount"] == 320

    # Reusing the same confirmation_id must fail
    with pytest.raises(ToolError) as exc_info:
        await mcp_module.mcp.call_tool("place_order", {"confirmation_id": conf_id})
    assert "already been used" in str(exc_info.value.__cause__ or exc_info.value)


@pytest.mark.asyncio
async def test_mcp_http_mode_requires_per_request_bearer_header(mcp_env, monkeypatch) -> None:
    class FakeRequest:
        def __init__(self, headers: dict[str, str]):
            self.headers = headers

    class FakeRequestContext:
        def __init__(self, headers: dict[str, str]):
            self.request = FakeRequest(headers)

    class FakeCtx:
        def __init__(self, headers: dict[str, str]):
            self.request_context = FakeRequestContext(headers)

    monkeypatch.setattr(mcp_module, "_TRANSPORT_MODE", "streamable-http")
    monkeypatch.setattr(mcp_module, "_SESSION_AUTH_TOKEN", mcp_env["token_a"])
    monkeypatch.setenv("TWIGGY_AUTH_TOKEN", mcp_env["token_a"])

    # In HTTP mode, env/session tokens must NOT be used when Authorization header is absent
    async with mcp_env["session_factory"]() as db:
        with pytest.raises(ToolError, match="Authorization: Bearer"):
            await mcp_module._resolve_current_user(db, FakeCtx({}))

        # With User B's Bearer header, it resolves User B (ignoring User A's env/session token)
        resolved = await mcp_module._resolve_current_user(
            db, FakeCtx({"Authorization": f"Bearer {mcp_env['token_b']}"})
        )
        assert resolved.email == "rohan@example.com"


@pytest.mark.asyncio
async def test_mcp_gmail_otp_mint_and_http_connector_gate(mcp_env, monkeypatch) -> None:
    monkeypatch.setattr("app.services.mcp_auth.settings.SMTP_USER", "")
    monkeypatch.setattr("app.services.mcp_auth.settings.SMTP_APP_PASSWORD", "")

    async with mcp_env["session_factory"]() as db:
        otp_res = await request_mcp_otp(db, "asha@example.com")
        assert otp_res.delivery == "dev_fallback"
        assert otp_res.dev_otp is not None and len(otp_res.dev_otp) == 6

        # Wrong OTP must fail
        with pytest.raises(HTTPException) as exc_info:
            await verify_mcp_otp(db, "asha@example.com", "000000")
        assert exc_info.value.status_code == 400

        # Valid OTP issues a Bearer JWT
        token_res = await verify_mcp_otp(db, "asha@example.com", otp_res.dev_otp)
        assert token_res.user.email == "asha@example.com"
        minted_token = token_res.access_token

        # Reusing the same OTP must fail
        with pytest.raises(HTTPException) as reuse_exc:
            await verify_mcp_otp(db, "asha@example.com", otp_res.dev_otp)
        assert reuse_exc.value.status_code == 400

    # Verify HTTP connector middleware blocks unauthenticated/invalid tokens and allows valid ones
    async def ok_endpoint(_request):
        return JSONResponse({"ok": True})

    gated_app = Starlette(routes=[Route("/mcp", ok_endpoint, methods=["POST"])])
    gated_app.add_middleware(mcp_module._McpBearerAuthMiddleware)

    with TestClient(gated_app) as client:
        assert client.post("/mcp").status_code == 401
        assert (
            client.post("/mcp", headers={"Authorization": "Bearer invalid.jwt.token"}).status_code
            == 401
        )
        assert (
            client.post("/mcp", headers={"Authorization": f"Bearer {minted_token}"}).status_code
            == 200
        )
        # Default ALLOW_QUERY_TOKEN=False rejects ?token= in URL
        assert client.post(f"/mcp?token={minted_token}").status_code == 401
        assert client.post("/mcp?token=bad.token").status_code == 401

        # Only when explicitly enabled (e.g. local dev) is ?token= accepted
        monkeypatch.setattr("app.mcp_server.settings.ALLOW_QUERY_TOKEN", True)
        assert client.post(f"/mcp?token={minted_token}").status_code == 200
        assert (
            client.post("/mcp", headers={"Authorization": f"Bearer {minted_token}"}).status_code
            == 200
        )

    # Revoking the token must immediately reject it with 401
    async with mcp_env["session_factory"]() as db:
        tokens = await list_mcp_tokens(db, mcp_env["user_a"])
        assert len(tokens) == 1
        await revoke_mcp_token(db, mcp_env["user_a"], tokens[0].id)

    with TestClient(gated_app) as client:
        assert (
            client.post("/mcp", headers={"Authorization": f"Bearer {minted_token}"}).status_code
            == 401
        )


@pytest.mark.asyncio
async def test_mcp_otp_lockout_after_5_failed_attempts(mcp_env, monkeypatch) -> None:
    monkeypatch.setattr("app.services.mcp_auth.settings.SMTP_USER", "")
    monkeypatch.setattr("app.services.mcp_auth.settings.SMTP_APP_PASSWORD", "")

    async with mcp_env["session_factory"]() as db:
        otp_res = await request_mcp_otp(db, "asha@example.com")
        for _ in range(4):
            with pytest.raises(HTTPException) as exc_info:
                await verify_mcp_otp(db, "asha@example.com", "000000")
            assert exc_info.value.status_code == 400

        # 5th failed attempt locks out the OTP with 429
        with pytest.raises(HTTPException) as lock_exc:
            await verify_mcp_otp(db, "asha@example.com", "000000")
        assert lock_exc.value.status_code == 429

        # Even the real OTP no longer works once locked out
        with pytest.raises(HTTPException) as after_exc:
            await verify_mcp_otp(db, "asha@example.com", otp_res.dev_otp)
        assert after_exc.value.status_code == 400


@pytest.mark.asyncio
async def test_separate_carts_per_restaurant(mcp_env, monkeypatch) -> None:
    from app.services import commerce as commerce_service

    async with mcp_env["session_factory"]() as db:
        rest_b = Restaurant(
            id="R003",
            name="South Kitchen",
            city="Bengaluru",
            cuisine="South Indian",
            description="Fresh dosas.",
            lat=12.9716,
            lng=77.5946,
            rating=4.5,
            open_hours="08:00-22:00",
            is_open=True,
            price_band=1,
        )
        dish_b = Dish(
            id="D0003",
            restaurant_id="R003",
            name="Masala Dosa",
            veg_type=VegType.VEG,
            jain_friendly=False,
            spice_level=2,
            allergens=[],
            price=140,
            prep_minutes=12,
            rating=4.6,
        )
        db.add_all([rest_b, dish_b])
        await db.commit()

        user = mcp_env["user_a"]
        await commerce_service.add_to_cart(db, user, "D0001", quantity=1)
        await commerce_service.add_to_cart(db, user, "D0003", quantity=2)

        carts = await commerce_service.list_carts(db, user)
        assert len(carts) == 2
        by_rest = {c.restaurant_id: c for c in carts}
        assert by_rest["R001"].total_amount == 320
        assert by_rest["R003"].total_amount == 280

        # Ordering from R001 keeps R003's cart intact
        preview = await commerce_service.preview_order(db, user, restaurant_id="R001")
        await commerce_service.place_order(db, user, confirmation_id=preview.confirmation_id)

        remaining = await commerce_service.list_carts(db, user)
        assert len(remaining) == 1
        assert remaining[0].restaurant_id == "R003"
