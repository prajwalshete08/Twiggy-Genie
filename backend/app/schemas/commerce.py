from datetime import datetime
import uuid

from pydantic import BaseModel, ConfigDict, Field

from app.db.models import OrderStatus, VegType


class RestaurantOut(BaseModel):
    """Restaurant search result with computed distance and ETA."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    city: str
    cuisine: str
    description: str
    lat: float
    lng: float
    rating: float
    open_hours: str
    is_open: bool
    price_band: int
    distance_km: float | None = None
    eta_minutes: int | None = None


class DishOut(BaseModel):
    """Menu dish with optional computed delivery ETA."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    restaurant_id: str
    name: str
    veg_type: VegType
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: int
    prep_minutes: int
    rating: float
    eta_minutes: int | None = None


class RestaurantMenuOut(BaseModel):
    """Full restaurant details paired with its menu dishes."""

    restaurant: RestaurantOut
    dishes: list[DishOut]


class AddToCartRequest(BaseModel):
    """Payload to add a dish to the user's cart."""

    dish_id: str = Field(min_length=1, max_length=16)
    quantity: int = Field(default=1, ge=1, le=50)
    replace_cart: bool = False


class UpdateCartItemRequest(BaseModel):
    """Payload to set a dish quantity in the cart (0 removes it)."""

    quantity: int = Field(ge=0, le=50)


class CartItemOut(BaseModel):
    """Computed cart line item."""

    dish_id: str
    dish_name: str
    veg_type: VegType
    jain_friendly: bool
    allergens: list[str]
    unit_price: int
    quantity: int
    line_total: int
    prep_minutes: int


class CartOut(BaseModel):
    """User's active cart summary."""

    id: uuid.UUID
    restaurant_id: str | None = None
    restaurant_name: str | None = None
    is_open: bool | None = None
    items: list[CartItemOut]
    total_amount: int
    eta_minutes: int | None = None


class OrderPreviewRequest(BaseModel):
    """Optional delivery address or restaurant selection for order preview."""

    delivery_address: str | None = Field(default=None, max_length=500)
    restaurant_id: str | None = Field(default=None, max_length=16)


class OrderPreviewOut(BaseModel):
    """Order preview containing the confirmation ID required by place_order."""

    confirmation_id: uuid.UUID
    restaurant_id: str
    restaurant_name: str
    delivery_address: str
    items: list[CartItemOut]
    total_amount: int
    eta_minutes: int
    requires_high_value_confirm: bool
    expires_at: datetime


class PlaceOrderRequest(BaseModel):
    """Payload to place an order using a valid confirmation ID."""

    confirmation_id: uuid.UUID
    delivery_address: str | None = Field(default=None, max_length=500)
    high_value_confirmed: bool = False


class OrderItemOut(BaseModel):
    """Line item in a placed order."""

    dish_id: str
    dish_name: str
    unit_price: int
    quantity: int
    line_total: int


class OrderOut(BaseModel):
    """Placed order with current lifecycle status."""

    id: uuid.UUID
    restaurant_id: str
    restaurant_name: str
    status: OrderStatus
    total_amount: int
    delivery_address: str
    eta_minutes: int
    created_at: datetime
    updated_at: datetime
    items: list[OrderItemOut]
