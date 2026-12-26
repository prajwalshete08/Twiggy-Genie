from fastapi import APIRouter

from app.api.agent import router as agent_router
from app.api.auth import router as auth_router
from app.api.commerce import router as commerce_router
from app.api.profile import router as profile_router

api_router = APIRouter(prefix="/api")
api_router.include_router(auth_router)
api_router.include_router(profile_router)
api_router.include_router(commerce_router)
api_router.include_router(agent_router)
