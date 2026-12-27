import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.models import User, VegType
from app.db.session import get_db
from app.schemas.commerce import (
    AddToCartRequest,
    CartOut,
    DishOut,
    OrderOut,
    OrderPreviewOut,
    OrderPreviewRequest,
    PlaceOrderRequest,
    RestaurantMenuOut,
    RestaurantOut,
    UpdateCartItemRequest,
)
from app.services import commerce

router = APIRouter(tags=["commerce"])


@router.get("/restaurants", response_model=list[RestaurantOut])
async def list_restaurants(
    city: str | None = None,
    cuisine: str | None = None,
    veg: bool = False,
    jain: bool = False,
    max_price: int | None = Query(default=None, ge=1),
    price_band: int | None = Query(default=None, ge=1, le=4),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    max_eta: int | None = Query(default=None, ge=1),
    open_only: bool = False,
    q: str | None = None,
    limit: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[RestaurantOut]:
    """Search restaurants with dietary, price, rating, and ETA filters."""
    return await commerce.search_restaurants(
        db,
        current_user,
        city=city,
        cuisine=cuisine,
        veg_only=veg,
        jain_only=jain,
        max_price=max_price,
        price_band=price_band,
        min_rating=min_rating,
        max_eta=max_eta,
        open_only=open_only,
        query=q,
        limit=limit,
    )


@router.get("/restaurants/{restaurant_id}/menu", response_model=RestaurantMenuOut)
async def get_menu(
    restaurant_id: str,
    veg_type: VegType | None = None,
    jain_friendly: bool | None = None,
    max_price: int | None = Query(default=None, ge=1),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RestaurantMenuOut:
    """Fetch a restaurant's menu with per-dish delivery ETAs."""
    return await commerce.get_restaurant_menu(
        db,
        current_user,
        restaurant_id,
        veg_type=veg_type,
        jain_friendly=jain_friendly,
        max_price=max_price,
    )


@router.get("/dishes", response_model=list[DishOut])
async def list_dishes(
    q: str | None = None,
    restaurant_id: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    veg_type: VegType | None = None,
    jain_friendly: bool | None = None,
    max_price: int | None = Query(default=None, ge=1),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    min_spice: int | None = Query(default=None, ge=0, le=5),
    max_spice: int | None = Query(default=None, ge=0, le=5),
    exclude_allergen: list[str] | None = Query(default=None),
    max_eta: int | None = Query(default=None, ge=1),
    open_only: bool = True,
    limit: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DishOut]:
    """Search dishes across restaurants with dietary, allergen, spice, price, and ETA filters."""
    return await commerce.search_dishes(
        db,
        current_user,
        query=q,
        restaurant_id=restaurant_id,
        city=city,
        cuisine=cuisine,
        veg_type=veg_type,
        jain_friendly=jain_friendly,
        max_price=max_price,
        min_rating=min_rating,
        min_spice=min_spice,
        max_spice=max_spice,
        exclude_allergens=exclude_allergen,
        max_eta=max_eta,
        open_only=open_only,
        limit=limit,
    )


@router.get("/carts", response_model=list[CartOut])
async def list_carts(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CartOut]:
    """List all active per-restaurant carts for the authenticated user."""
    return await commerce.list_carts(db, current_user)


@router.get("/cart", response_model=CartOut)
async def get_cart(
    restaurant_id: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartOut:
    """Get the authenticated user's cart (optionally filtered by restaurant_id)."""
    return await commerce.get_cart(db, current_user, restaurant_id=restaurant_id)


@router.post("/cart/items", response_model=CartOut)
async def add_cart_item(
    payload: AddToCartRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartOut:
    """Add a dish to the user's cart."""
    return await commerce.add_to_cart(
        db,
        current_user,
        dish_id=payload.dish_id,
        quantity=payload.quantity,
        replace_cart=payload.replace_cart,
    )


@router.patch("/cart/items/{dish_id}", response_model=CartOut)
async def update_cart_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartOut:
    """Update a dish's quantity in the user's cart (0 removes it)."""
    return await commerce.update_cart_item(db, current_user, dish_id, payload.quantity)


@router.delete("/cart", response_model=CartOut)
async def clear_cart(
    restaurant_id: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartOut:
    """Clear a specific restaurant cart, or all carts if restaurant_id is omitted."""
    return await commerce.clear_cart(db, current_user, restaurant_id=restaurant_id)


@router.post("/orders/preview", response_model=OrderPreviewOut)
async def preview_order(
    payload: OrderPreviewRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderPreviewOut:
    """Preview the current cart and generate a confirmation_id for placing an order."""
    delivery_address = payload.delivery_address if payload else None
    restaurant_id = payload.restaurant_id if payload else None
    return await commerce.preview_order(
        db,
        current_user,
        delivery_address=delivery_address,
        restaurant_id=restaurant_id,
    )


@router.post("/orders", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
async def place_order(
    payload: PlaceOrderRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderOut:
    """Place an order using a valid confirmation_id from preview_order."""
    return await commerce.place_order(
        db,
        current_user,
        confirmation_id=payload.confirmation_id,
        delivery_address=payload.delivery_address,
        high_value_confirmed=payload.high_value_confirmed,
    )


@router.get("/orders", response_model=list[OrderOut])
async def list_orders(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[OrderOut]:
    """List the authenticated user's orders."""
    return await commerce.list_orders(db, current_user)


@router.get("/orders/{order_id}", response_model=OrderOut)
async def get_order(
    order_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderOut:
    """Get a specific order belonging to the authenticated user."""
    return await commerce.get_order(db, current_user, order_id)
