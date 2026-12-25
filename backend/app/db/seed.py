import asyncio
import json
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import Base
from app.db.models import Dish, Restaurant, VegType
from app.db.session import AsyncSessionLocal, engine

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


async def seed_catalog(
    db: AsyncSession,
    restaurants_path: Path | None = None,
    dishes_path: Path | None = None,
) -> tuple[int, int]:
    """Idempotently load restaurants and dishes from JSON into the database."""
    r_path = restaurants_path or (DATA_DIR / "restaurants.json")
    d_path = dishes_path or (DATA_DIR / "dishes.json")

    restaurants_data = json.loads(r_path.read_text(encoding="utf-8"))
    dishes_data = json.loads(d_path.read_text(encoding="utf-8"))

    existing_r_ids = set((await db.execute(select(Restaurant.id))).scalars().all())
    for item in restaurants_data:
        if item["id"] in existing_r_ids:
            obj = await db.get(Restaurant, item["id"])
            if obj is not None:
                for key, val in item.items():
                    setattr(obj, key, val)
        else:
            db.add(Restaurant(**item))
    await db.flush()

    existing_d_ids = set((await db.execute(select(Dish.id))).scalars().all())
    for item in dishes_data:
        payload = {**item, "veg_type": VegType(item["veg_type"])}
        if item["id"] in existing_d_ids:
            obj = await db.get(Dish, item["id"])
            if obj is not None:
                for key, val in payload.items():
                    setattr(obj, key, val)
        else:
            db.add(Dish(**payload))

    await db.commit()

    r_count = (await db.execute(select(func.count(Restaurant.id)))).scalar_one()
    d_count = (await db.execute(select(func.count(Dish.id)))).scalar_one()
    return r_count, d_count


async def main() -> None:
    """Create tables if needed and seed restaurants and dishes."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as session:
        r_count, d_count = await seed_catalog(session)
        print(f"Seeded {r_count} restaurants and {d_count} dishes.")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
