from collections.abc import AsyncGenerator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.db.base import Base
from app.db.session import get_db
from app.main import app


@pytest.fixture
def client() -> TestClient:
    """Provide a TestClient backed by an isolated in-memory SQLite database."""
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async def init_db() -> None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    import asyncio

    asyncio.run(init_db())
    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()
    asyncio.run(engine.dispose())


def test_signup_login_and_profile_flow(client: TestClient) -> None:
    signup_res = client.post(
        "/api/auth/signup",
        json={
            "email": "Asha@Example.com",
            "password": "strong-password-123",
            "full_name": "Asha Rao",
            "address": "12 MG Road, Bengaluru",
            "diet": "jain",
            "allergens": ["Peanuts", " peanuts ", "Dairy"],
            "default_budget": 800,
        },
    )
    assert signup_res.status_code == 201, signup_res.text
    data = signup_res.json()
    assert data["token_type"] == "bearer"
    assert data["user"]["email"] == "asha@example.com"
    assert data["user"]["diet"] == "jain"
    assert data["user"]["allergens"] == ["peanuts", "dairy"]
    assert data["user"]["default_budget"] == 800

    token = data["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Duplicate signup should return 409
    dup_res = client.post(
        "/api/auth/signup",
        json={
            "email": "asha@example.com",
            "password": "strong-password-123",
        },
    )
    assert dup_res.status_code == 409

    # Login with valid credentials
    login_res = client.post(
        "/api/auth/login",
        json={"email": "asha@example.com", "password": "strong-password-123"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["user"]["email"] == "asha@example.com"

    # Login with wrong password fails
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "asha@example.com", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # Authenticated /me and /profile
    me_res = client.get("/api/auth/me", headers=headers)
    assert me_res.status_code == 200
    assert me_res.json()["address"] == "12 MG Road, Bengaluru"

    # Update profile
    patch_res = client.patch(
        "/api/profile",
        headers=headers,
        json={
            "diet": "veg",
            "allergens": ["Tree Nuts", "Soy"],
            "default_budget": 1200,
        },
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["diet"] == "veg"
    assert updated["allergens"] == ["tree nuts", "soy"]
    assert updated["default_budget"] == 1200
    assert updated["address"] == "12 MG Road, Bengaluru"


def test_protected_routes_require_valid_token(client: TestClient) -> None:
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/profile", headers={"Authorization": "Bearer bad.token"}).status_code == 401
