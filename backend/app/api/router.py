from fastapi import APIRouter

from app.api.v1.endpoints.auth import router as auth_router
from app.api.v1.endpoints.health import router as health_router
from app.api.v1.endpoints.properties import router as properties_router
from app.api.v1.endpoints.records import router as records_router

api_router = APIRouter()
api_router.include_router(health_router, tags=["health"])
api_router.include_router(auth_router, tags=["auth"])
api_router.include_router(properties_router, tags=["properties"])
api_router.include_router(records_router, tags=["records"])
