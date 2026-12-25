from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import api_router
from app.config import settings
from app.db.base import Base
from app.db.session import engine
from app.services.order_simulator import cancel_all_simulations


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Ensure database tables exist on startup during local development."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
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
