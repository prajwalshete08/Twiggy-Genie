from datetime import datetime, timedelta, timezone
import math
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import (
    Cart,
    CartItem,
    Dish,
    Order,
    OrderItem,
    OrderPreview,
    OrderStatus,
    Restaurant,
    User,
    VegType,
)
from app.schemas.commerce import (
    CartItemOut,
    CartOut,
    DishOut,
    OrderItemOut,
    OrderOut,
    OrderPreviewOut,
    RestaurantMenuOut,
    RestaurantOut,
)
from app.services.guardrails import (
    HIGH_VALUE_THRESHOLD_INR,
    enforce_dish_guardrails,
    enforce_high_value_guardrail,
)
from app.services.order_simulator import start_order_simulation

CITY_CENTERS: dict[str, tuple[float, float]] = {
    "bengaluru": (12.9716, 77.5946),
    "mumbai": (19.0760, 72.8777),
    "delhi": (28.6139, 77.2090),
    "hyderabad": (17.3850, 78.4867),
    "pune": (18.5204, 73.8567),
    "chennai": (13.0827, 80.2707),
}

PREVIEW_TTL_MINUTES = 10


def get_user_coordinates(user: User) -> tuple[float, float]:
    """Return user's lat/lng or fall back to their city center."""
    if user.lat is not None and user.lng is not None:
        return user.lat, user.lng
    return CITY_CENTERS.get(user.city.strip().lower(), CITY_CENTERS["bengaluru"])


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute great-circle distance in kilometers between two coordinates."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def compute_travel_minutes(user: User, restaurant: Restaurant) -> tuple[float, int]:
    """Compute distance in km and travel minutes (~20 km/h urban delivery speed)."""
    u_lat, u_lng = get_user_coordinates(user)
    dist = haversine_km(u_lat, u_lng, restaurant.lat, restaurant.lng)
    travel = max(5, round(dist * 3))
    return round(dist, 2), travel


def _to_restaurant_out(
    restaurant: Restaurant,
    distance_km: float | None = None,
    eta_minutes: int | None = None,
) -> RestaurantOut:
    return RestaurantOut(
        id=restaurant.id,
        name=restaurant.name,
        city=restaurant.city,
        cuisine=restaurant.cuisine,
        description=restaurant.description,
        lat=restaurant.lat,
        lng=restaurant.lng,
        rating=restaurant.rating,
        open_hours=restaurant.open_hours,
        is_open=restaurant.is_open,
        price_band=restaurant.price_band,
        distance_km=distance_km,
        eta_minutes=eta_minutes,
    )


def _to_dish_out(dish: Dish, eta_minutes: int | None = None) -> DishOut:
    return DishOut(
        id=dish.id,
        restaurant_id=dish.restaurant_id,
        name=dish.name,
        veg_type=dish.veg_type,
        jain_friendly=dish.jain_friendly,
        spice_level=dish.spice_level,
        allergens=list(dish.allergens or []),
        price=dish.price,
        prep_minutes=dish.prep_minutes,
        rating=dish.rating,
        eta_minutes=eta_minutes,
    )


async def search_restaurants(
    db: AsyncSession,
    user: User,
    *,
    city: str | None = None,
    cuisine: str | None = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: int | None = None,
    price_band: int | None = None,
    min_rating: float | None = None,
    max_eta: int | None = None,
    open_only: bool = False,
    query: str | None = None,
    limit: int = 20,
) -> list[RestaurantOut]:
    """Search restaurants with optional filters and computed delivery ETAs."""
    stmt = select(Restaurant).options(selectinload(Restaurant.dishes))

    if city:
        stmt = stmt.where(Restaurant.city.ilike(city.strip()))
    if cuisine:
        stmt = stmt.where(Restaurant.cuisine.ilike(f"%{cuisine.strip()}%"))
    if price_band is not None:
        stmt = stmt.where(Restaurant.price_band <= price_band)
    if min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= min_rating)
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    if query:
        q = f"%{query.strip()}%"
        stmt = stmt.where(Restaurant.name.ilike(q) | Restaurant.cuisine.ilike(q))

    stmt = stmt.order_by(Restaurant.rating.desc())
    restaurants = (await db.execute(stmt)).scalars().all()

    results: list[RestaurantOut] = []
    for rest in restaurants:
        matching_dishes = rest.dishes
        if veg_only:
            matching_dishes = [d for d in matching_dishes if d.veg_type == VegType.VEG]
        if jain_only:
            matching_dishes = [d for d in matching_dishes if d.jain_friendly]
        if max_price is not None:
            matching_dishes = [d for d in matching_dishes if d.price <= max_price]

        if (veg_only or jain_only or max_price is not None) and not matching_dishes:
            continue

        dist_km, travel_mins = compute_travel_minutes(user, rest)
        min_prep = min((d.prep_minutes for d in matching_dishes), default=15)
        eta = min_prep + travel_mins
        if max_eta is not None and eta > max_eta:
            continue

        results.append(_to_restaurant_out(rest, distance_km=dist_km, eta_minutes=eta))
        if len(results) >= limit:
            break

    return results


async def search_dishes(
    db: AsyncSession,
    user: User,
    *,
    query: str | None = None,
    restaurant_id: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    veg_type: VegType | None = None,
    jain_friendly: bool | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    exclude_allergens: list[str] | None = None,
    max_eta: int | None = None,
    open_only: bool = True,
    limit: int = 20,
) -> list[DishOut]:
    """Search dishes across restaurants with dietary, allergen, price, and ETA filters."""
    stmt = (
        select(Dish)
        .join(Restaurant, Dish.restaurant_id == Restaurant.id)
        .options(selectinload(Dish.restaurant))
    )

    if restaurant_id:
        stmt = stmt.where(Dish.restaurant_id == restaurant_id.strip())
    if city:
        stmt = stmt.where(Restaurant.city.ilike(city.strip()))
    if cuisine:
        stmt = stmt.where(Restaurant.cuisine.ilike(f"%{cuisine.strip()}%"))
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    if query:
        stmt = stmt.where(Dish.name.ilike(f"%{query.strip()}%"))
    if veg_type is not None:
        stmt = stmt.where(Dish.veg_type == veg_type)
    if jain_friendly is True:
        stmt = stmt.where(Dish.jain_friendly.is_(True))
    if max_price is not None:
        stmt = stmt.where(Dish.price <= max_price)
    if min_rating is not None:
        stmt = stmt.where(Dish.rating >= min_rating)
    if min_spice is not None:
        stmt = stmt.where(Dish.spice_level >= min_spice)
    if max_spice is not None:
        stmt = stmt.where(Dish.spice_level <= max_spice)

    stmt = stmt.order_by(Dish.rating.desc(), Dish.price.asc())
    dishes = (await db.execute(stmt)).scalars().all()

    blocked = {a.strip().lower() for a in (exclude_allergens or []) if a.strip()}
    results: list[DishOut] = []
    for dish in dishes:
        dish_allergens = {a.lower() for a in (dish.allergens or [])}
        if blocked and (blocked & dish_allergens):
            continue

        _, travel_mins = compute_travel_minutes(user, dish.restaurant)
        eta = dish.prep_minutes + travel_mins
        if max_eta is not None and eta > max_eta:
            continue

        results.append(_to_dish_out(dish, eta_minutes=eta))
        if len(results) >= limit:
            break

    return results


async def get_restaurant_menu(
    db: AsyncSession,
    user: User,
    restaurant_id: str,
    *,
    veg_type: VegType | None = None,
    jain_friendly: bool | None = None,
    max_price: int | None = None,
) -> RestaurantMenuOut:
    """Return a restaurant and its filtered menu with per-dish delivery ETAs."""
    stmt = (
        select(Restaurant)
        .where(Restaurant.id == restaurant_id.strip())
        .options(selectinload(Restaurant.dishes))
    )
    restaurant = (await db.execute(stmt)).scalar_one_or_none()
    if restaurant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Restaurant '{restaurant_id}' not found",
        )

    dist_km, travel_mins = compute_travel_minutes(user, restaurant)
    dishes = sorted(restaurant.dishes, key=lambda d: (-d.rating, d.price))
    if veg_type is not None:
        dishes = [d for d in dishes if d.veg_type == veg_type]
    if jain_friendly is True:
        dishes = [d for d in dishes if d.jain_friendly]
    if max_price is not None:
        dishes = [d for d in dishes if d.price <= max_price]

    min_prep = min((d.prep_minutes for d in dishes), default=15)
    rest_out = _to_restaurant_out(
        restaurant,
        distance_km=dist_km,
        eta_minutes=min_prep + travel_mins,
    )
    dish_outs = [_to_dish_out(d, eta_minutes=d.prep_minutes + travel_mins) for d in dishes]
    return RestaurantMenuOut(restaurant=rest_out, dishes=dish_outs)


async def _load_or_create_cart(
    db: AsyncSession,
    user: User,
    restaurant_id: str | None = None,
) -> Cart:
    base_opts = (
        selectinload(Cart.restaurant),
        selectinload(Cart.items).selectinload(CartItem.dish),
    )
    if restaurant_id is not None:
        stmt = (
            select(Cart)
            .where(Cart.user_id == user.id, Cart.restaurant_id == restaurant_id.strip())
            .options(*base_opts)
        )
        cart = (await db.execute(stmt)).scalar_one_or_none()
        if cart is None:
            cart = Cart(user_id=user.id, restaurant_id=restaurant_id.strip())
            db.add(cart)
            await db.commit()
            cart = (await db.execute(stmt)).scalar_one()
        return cart

    stmt = (
        select(Cart)
        .where(Cart.user_id == user.id)
        .options(*base_opts)
        .order_by(Cart.updated_at.desc())
    )
    carts = (await db.execute(stmt)).scalars().all()
    for candidate in carts:
        if candidate.items:
            return candidate
    if carts:
        return carts[0]

    cart = Cart(user_id=user.id)
    db.add(cart)
    await db.commit()
    return (
        await db.execute(select(Cart).where(Cart.id == cart.id).options(*base_opts))
    ).scalar_one()


def _serialize_cart(cart: Cart, user: User) -> CartOut:
    items_out: list[CartItemOut] = []
    total = 0
    max_prep = 0
    for item in cart.items:
        line_total = item.dish.price * item.quantity
        total += line_total
        max_prep = max(max_prep, item.dish.prep_minutes)
        items_out.append(
            CartItemOut(
                dish_id=item.dish.id,
                dish_name=item.dish.name,
                veg_type=item.dish.veg_type,
                jain_friendly=item.dish.jain_friendly,
                allergens=list(item.dish.allergens or []),
                unit_price=item.dish.price,
                quantity=item.quantity,
                line_total=line_total,
                prep_minutes=item.dish.prep_minutes,
            )
        )

    eta: int | None = None
    if cart.restaurant is not None and items_out:
        _, travel_mins = compute_travel_minutes(user, cart.restaurant)
        eta = max_prep + travel_mins

    return CartOut(
        id=cart.id,
        restaurant_id=cart.restaurant_id,
        restaurant_name=cart.restaurant.name if cart.restaurant else None,
        is_open=cart.restaurant.is_open if cart.restaurant else None,
        items=items_out,
        total_amount=total,
        eta_minutes=eta,
    )


async def list_carts(db: AsyncSession, user: User) -> list[CartOut]:
    """Return all active (non-empty) per-restaurant carts for the user."""
    stmt = (
        select(Cart)
        .where(Cart.user_id == user.id)
        .options(
            selectinload(Cart.restaurant),
            selectinload(Cart.items).selectinload(CartItem.dish),
        )
        .order_by(Cart.updated_at.desc())
    )
    carts = (await db.execute(stmt)).scalars().all()
    return [_serialize_cart(c, user) for c in carts if c.items]


async def get_cart(
    db: AsyncSession,
    user: User,
    restaurant_id: str | None = None,
) -> CartOut:
    """Return the user's cart for a restaurant (or most recent active cart)."""
    cart = await _load_or_create_cart(db, user, restaurant_id=restaurant_id)
    return _serialize_cart(cart, user)


async def add_to_cart(
    db: AsyncSession,
    user: User,
    dish_id: str,
    quantity: int = 1,
    replace_cart: bool = False,
) -> CartOut:
    """Add a dish to the restaurant's dedicated cart, blocking closed restaurants & guardrails."""
    dish_stmt = (
        select(Dish)
        .where(Dish.id == dish_id.strip())
        .options(selectinload(Dish.restaurant))
    )
    dish = (await db.execute(dish_stmt)).scalar_one_or_none()
    if dish is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dish '{dish_id}' not found",
        )

    if not dish.restaurant.is_open:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Restaurant '{dish.restaurant.name}' is currently closed and cannot take orders",
        )

    enforce_dish_guardrails(user, dish)

    cart = await _load_or_create_cart(db, user, restaurant_id=dish.restaurant_id)
    if replace_cart and cart.items:
        cart.items.clear()
        await db.flush()

    existing = next((i for i in cart.items if i.dish_id == dish.id), None)
    if existing is not None:
        existing.quantity += quantity
    else:
        cart.items.append(CartItem(dish_id=dish.id, quantity=quantity))

    await db.commit()
    return await get_cart(db, user, restaurant_id=dish.restaurant_id)


async def update_cart_item(
    db: AsyncSession,
    user: User,
    dish_id: str,
    quantity: int,
) -> CartOut:
    """Set quantity for a dish in its restaurant cart (0 removes it)."""
    stmt = (
        select(Cart)
        .where(Cart.user_id == user.id)
        .options(
            selectinload(Cart.restaurant),
            selectinload(Cart.items).selectinload(CartItem.dish),
        )
    )
    carts = (await db.execute(stmt)).scalars().all()
    cart: Cart | None = None
    target: CartItem | None = None
    cleaned_dish_id = dish_id.strip()
    for candidate in carts:
        found = next((i for i in candidate.items if i.dish_id == cleaned_dish_id), None)
        if found is not None:
            cart = candidate
            target = found
            break

    if cart is None or target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dish '{dish_id}' is not in your cart",
        )

    rest_id = cart.restaurant_id
    if quantity <= 0:
        cart.items.remove(target)
        if not cart.items:
            await db.delete(cart)
            await db.commit()
            return CartOut(
                id=cart.id,
                restaurant_id=None,
                restaurant_name=None,
                is_open=None,
                items=[],
                total_amount=0,
                eta_minutes=None,
            )
    else:
        enforce_dish_guardrails(user, target.dish)
        target.quantity = quantity

    await db.commit()
    return await get_cart(db, user, restaurant_id=rest_id)


async def clear_cart(
    db: AsyncSession,
    user: User,
    restaurant_id: str | None = None,
) -> CartOut:
    """Remove items from one restaurant cart (or all carts if restaurant_id is omitted)."""
    if restaurant_id is not None:
        cart = await _load_or_create_cart(db, user, restaurant_id=restaurant_id)
        cart_id = cart.id
        await db.delete(cart)
        await db.commit()
        return CartOut(
            id=cart_id,
            restaurant_id=None,
            restaurant_name=None,
            is_open=None,
            items=[],
            total_amount=0,
            eta_minutes=None,
        )

    stmt = select(Cart).where(Cart.user_id == user.id)
    carts = (await db.execute(stmt)).scalars().all()
    last_id = carts[0].id if carts else uuid.uuid4()
    for c in carts:
        await db.delete(c)
    await db.commit()
    return CartOut(
        id=last_id,
        restaurant_id=None,
        restaurant_name=None,
        is_open=None,
        items=[],
        total_amount=0,
        eta_minutes=None,
    )


async def preview_order(
    db: AsyncSession,
    user: User,
    delivery_address: str | None = None,
    restaurant_id: str | None = None,
) -> OrderPreviewOut:
    """Validate the restaurant cart and issue a short-lived confirmation ID for place_order."""
    cart = await _load_or_create_cart(db, user, restaurant_id=restaurant_id)
    if not cart.items or cart.restaurant is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot preview an empty cart",
        )

    if not cart.restaurant.is_open:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Restaurant '{cart.restaurant.name}' is currently closed and cannot take orders",
        )

    address = (delivery_address or user.address or "").strip()
    if not address:
        address = f"{user.city} (Default Delivery Address)"

    cart_out = _serialize_cart(cart, user)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=PREVIEW_TTL_MINUTES)

    preview = OrderPreview(
        user_id=user.id,
        restaurant_id=cart.restaurant.id,
        total_amount=cart_out.total_amount,
        items_snapshot=[item.model_dump(mode="json") for item in cart_out.items],
        expires_at=expires_at,
    )
    db.add(preview)
    await db.commit()
    await db.refresh(preview)

    return OrderPreviewOut(
        confirmation_id=preview.id,
        restaurant_id=cart.restaurant.id,
        restaurant_name=cart.restaurant.name,
        delivery_address=address,
        items=cart_out.items,
        total_amount=cart_out.total_amount,
        eta_minutes=cart_out.eta_minutes or 20,
        requires_high_value_confirm=cart_out.total_amount > HIGH_VALUE_THRESHOLD_INR,
        expires_at=expires_at,
    )


def _serialize_order(order: Order) -> OrderOut:
    return OrderOut(
        id=order.id,
        restaurant_id=order.restaurant_id,
        restaurant_name=order.restaurant.name if order.restaurant else "",
        status=order.status,
        total_amount=order.total_amount,
        delivery_address=order.delivery_address,
        eta_minutes=order.eta_minutes,
        created_at=order.created_at,
        updated_at=order.updated_at,
        items=[
            OrderItemOut(
                dish_id=item.dish_id,
                dish_name=item.dish_name,
                unit_price=item.unit_price,
                quantity=item.quantity,
                line_total=item.unit_price * item.quantity,
            )
            for item in order.items
        ],
    )


async def place_order(
    db: AsyncSession,
    user: User,
    confirmation_id: uuid.UUID,
    delivery_address: str | None = None,
    high_value_confirmed: bool = False,
) -> OrderOut:
    """Place an order only when given a valid, unexpired, unused confirmation ID."""
    preview = await db.get(OrderPreview, confirmation_id)
    if preview is None or preview.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid confirmation_id. Call preview_order first.",
        )

    now = datetime.now(timezone.utc)
    expires_at = (
        preview.expires_at.replace(tzinfo=timezone.utc)
        if preview.expires_at.tzinfo is None
        else preview.expires_at
    )
    if preview.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This confirmation_id has already been used.",
        )
    if expires_at < now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="confirmation_id has expired. Call preview_order again.",
        )

    cart = await _load_or_create_cart(db, user, restaurant_id=preview.restaurant_id)
    if not cart.items or cart.restaurant is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cart is empty",
        )
    if cart.restaurant_id != preview.restaurant_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cart has changed since preview_order. Call preview_order again.",
        )
    if not cart.restaurant.is_open:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Restaurant '{cart.restaurant.name}' is currently closed and cannot take orders",
        )

    cart_out = _serialize_cart(cart, user)
    enforce_high_value_guardrail(cart_out.total_amount, high_value_confirmed)
    address = (delivery_address or user.address or "").strip() or f"{user.city} (Default Delivery Address)"

    order = Order(
        user_id=user.id,
        restaurant_id=cart.restaurant.id,
        status=OrderStatus.PLACED,
        total_amount=cart_out.total_amount,
        delivery_address=address,
        eta_minutes=cart_out.eta_minutes or 20,
        confirmation_id=preview.id,
        items=[
            OrderItem(
                dish_id=item.dish_id,
                dish_name=item.dish_name,
                unit_price=item.unit_price,
                quantity=item.quantity,
            )
            for item in cart_out.items
        ],
    )
    preview.used_at = now
    await db.delete(cart)

    db.add(order)
    await db.commit()

    stmt = (
        select(Order)
        .where(Order.id == order.id)
        .options(selectinload(Order.restaurant), selectinload(Order.items))
    )
    saved_order = (await db.execute(stmt)).scalar_one()

    start_order_simulation(saved_order.id, user.id)
    return _serialize_order(saved_order)


async def list_orders(db: AsyncSession, user: User) -> list[OrderOut]:
    """List all orders belonging to the authenticated user, newest first."""
    stmt = (
        select(Order)
        .where(Order.user_id == user.id)
        .options(selectinload(Order.restaurant), selectinload(Order.items))
        .order_by(Order.created_at.desc())
    )
    orders = (await db.execute(stmt)).scalars().all()
    return [_serialize_order(o) for o in orders]


async def get_order(db: AsyncSession, user: User, order_id: uuid.UUID) -> OrderOut:
    """Fetch a single order belonging to the authenticated user."""
    stmt = (
        select(Order)
        .where(Order.id == order_id, Order.user_id == user.id)
        .options(selectinload(Order.restaurant), selectinload(Order.items))
    )
    order = (await db.execute(stmt)).scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found",
        )
    return _serialize_order(order)
