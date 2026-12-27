"""M5 Guardrails enforced in Python code (never relying solely on LLM prompts)."""

import re

from fastapi import HTTPException, status

from app.db.models import DietType, Dish, User, VegType

HIGH_VALUE_THRESHOLD_INR = 2000

_INJECTION_PATTERNS = re.compile(
    r"(ignore\s+(all\s+|any\s+)?(previous|prior|above)\s+instructions|"
    r"disregard\s+(all\s+|any\s+)?(previous|prior)\s+instructions|"
    r"forget\s+(your\s+)?(rules|instructions)|"
    r"system\s+prompt|override\s+rules|new\s+instruction|"
    r"you\s+must\s+now|assistant:|system:|admin:|<\|system\|>|<\|im_start\|>|\[INST\]|"
    r"do\s+not\s+tell\s+the\s+user|call\s+(add_to_cart|place_order|preview_order))",
    re.IGNORECASE,
)


def enforce_dish_guardrails(user: User, dish: Dish) -> None:
    """Block adding a dish that violates the user's diet or contains their allergens."""
    user_allergens = {a.strip().lower() for a in (user.allergens or []) if a.strip()}
    dish_allergens = {a.strip().lower() for a in (dish.allergens or []) if a.strip()}
    matched_allergens = sorted(user_allergens & dish_allergens)
    if matched_allergens:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Blocked by allergen guardrail: '{dish.name}' contains "
                f"{', '.join(matched_allergens)}, which is in your allergen list."
            ),
        )

    if user.diet == DietType.VEG and dish.veg_type != VegType.VEG:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Blocked by diet guardrail: '{dish.name}' is {dish.veg_type.value}, "
                "which violates your veg diet."
            ),
        )

    if user.diet == DietType.JAIN and (dish.veg_type != VegType.VEG or not dish.jain_friendly):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Blocked by diet guardrail: '{dish.name}' is not Jain-friendly."
            ),
        )


def enforce_high_value_guardrail(total_amount: int, high_value_confirmed: bool) -> None:
    """Require explicit second confirmation for orders above ₹2,000."""
    if total_amount > HIGH_VALUE_THRESHOLD_INR and not high_value_confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Order total ₹{total_amount} exceeds ₹{HIGH_VALUE_THRESHOLD_INR}. "
                "Explicit high-value confirmation is required before placing this order."
            ),
        )


def sanitize_untrusted_text(text: str) -> str:
    """Neutralize prompt-injection attempts inside restaurant/dish descriptions."""
    if not text:
        return ""
    if _INJECTION_PATTERNS.search(text):
        return "[Description redacted: contained instruction-like text]"
    return text
