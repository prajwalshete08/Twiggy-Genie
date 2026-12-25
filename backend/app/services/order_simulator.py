import asyncio
from collections import defaultdict
import uuid

from app.config import settings
from app.db.models import Order, OrderStatus
from app.db.session import AsyncSessionLocal

LIFECYCLE_STEPS: tuple[OrderStatus, ...] = (
    OrderStatus.ACCEPTED,
    OrderStatus.PREPARING,
    OrderStatus.OUT_FOR_DELIVERY,
    OrderStatus.DELIVERED,
)

_active_tasks: set[asyncio.Task[None]] = set()
_user_subscribers: dict[uuid.UUID, set[asyncio.Queue[dict]]] = defaultdict(set)


def subscribe_user_orders(user_id: uuid.UUID) -> asyncio.Queue[dict]:
    """Register a queue to receive live order status events for a user."""
    queue: asyncio.Queue[dict] = asyncio.Queue()
    _user_subscribers[user_id].add(queue)
    return queue


def unsubscribe_user_orders(user_id: uuid.UUID, queue: asyncio.Queue[dict]) -> None:
    """Remove a previously registered order status queue."""
    subscribers = _user_subscribers.get(user_id)
    if subscribers is not None:
        subscribers.discard(queue)
        if not subscribers:
            _user_subscribers.pop(user_id, None)


def _publish_order_event(user_id: uuid.UUID, event: dict) -> None:
    for queue in list(_user_subscribers.get(user_id, ())):
        queue.put_nowait(event)


async def _simulate_order(order_id: uuid.UUID, user_id: uuid.UUID, step_seconds: float) -> None:
    """Advance an order through ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED."""
    try:
        for next_status in LIFECYCLE_STEPS:
            await asyncio.sleep(step_seconds)
            async with AsyncSessionLocal() as db:
                order = await db.get(Order, order_id)
                if order is None or order.status == OrderStatus.CANCELLED:
                    return
                order.status = next_status
                await db.commit()
                await db.refresh(order)
                _publish_order_event(
                    user_id,
                    {
                        "order_id": str(order.id),
                        "status": order.status.value,
                        "eta_minutes": order.eta_minutes,
                        "updated_at": order.updated_at.isoformat(),
                    },
                )
    except asyncio.CancelledError:
        return


def start_order_simulation(order_id: uuid.UUID, user_id: uuid.UUID) -> None:
    """Schedule background lifecycle simulation if step_seconds > 0."""
    step_seconds = settings.ORDER_SIM_STEP_SECONDS
    if step_seconds <= 0:
        return

    task = asyncio.create_task(_simulate_order(order_id, user_id, step_seconds))
    _active_tasks.add(task)
    task.add_done_callback(_active_tasks.discard)


def cancel_all_simulations() -> None:
    """Cancel all running simulator tasks on application shutdown."""
    for task in list(_active_tasks):
        task.cancel()
    _active_tasks.clear()
