from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api import api_router
from app.config import settings
from app.db.base import Base
from app.db.session import engine
from app.mcp_server import build_http_app, mcp as mcp_server
from app.services.order_simulator import cancel_all_simulations

mcp_http_app = build_http_app("streamable-http")


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Ensure database tables exist on startup and run the MCP session manager."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        try:
            await conn.execute(
                text(
                    "ALTER TABLE mcp_otp_codes ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0"
                )
            )
            await conn.execute(
                text("ALTER TABLE carts DROP CONSTRAINT IF EXISTS carts_user_id_key")
            )
            await conn.execute(text("DROP INDEX IF EXISTS ix_carts_user_id"))
            await conn.execute(
                text("CREATE INDEX IF NOT EXISTS ix_carts_user_id ON carts (user_id)")
            )
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_restaurant_cart ON carts (user_id, restaurant_id)"
                )
            )
        except Exception:
            pass
    async with mcp_server.session_manager.run():
        yield
    cancel_all_simulations()
    await engine.dispose()


app = FastAPI(title=settings.APP_NAME, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    """Liveness check endpoint."""
    return {"status": "ok"}


# Mount Streamable HTTP MCP server at /mcp on the main FastAPI server.
app.mount("/", mcp_http_app)
