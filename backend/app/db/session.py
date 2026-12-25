from collections.abc import AsyncGenerator
import ssl
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings


def _build_engine_args(database_url: str) -> tuple[str, dict]:
    """Normalize asyncpg URLs by translating libpq SSL query params into connect_args."""
    if database_url.startswith("postgresql://"):
        database_url = database_url.replace("postgresql://", "postgresql+asyncpg://", 1)

    if not database_url.startswith("postgresql+asyncpg://"):
        return database_url, {}

    parsed = urlparse(database_url)
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    sslmode = query_params.pop("sslmode", None)
    query_params.pop("channel_binding", None)

    cleaned_url = urlunparse(parsed._replace(query=urlencode(query_params)))
    connect_args: dict = {}
    if sslmode and sslmode != "disable":
        connect_args["ssl"] = ssl.create_default_context()

    return cleaned_url, connect_args


_database_url, _connect_args = _build_engine_args(settings.DATABASE_URL)

engine = create_async_engine(
    _database_url,
    connect_args=_connect_args,
    echo=False,
    future=True,
    pool_pre_ping=True,
)
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session per request."""
    async with AsyncSessionLocal() as session:
        yield session
