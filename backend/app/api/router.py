from fastapi import APIRouter

from app.api.endpoints.auth import router as auth_router
from app.api.endpoints.costs import router as costs_router
from app.api.endpoints.dashboard import router as dashboard_router
from app.api.endpoints.gta import router as gta_router
from app.api.endpoints.health import router as health_router
from app.api.endpoints.invoices import router as invoices_router
from app.api.endpoints.market import router as market_router
from app.api.endpoints.movements import router as movements_router
from app.api.endpoints.pastures import router as pastures_router
from app.api.endpoints.properties import router as properties_router
from app.api.endpoints.records import router as records_router
from app.api.endpoints.reports import router as reports_router
from app.api.endpoints.sales import router as sales_router

api_router = APIRouter()
api_router.include_router(health_router, tags=["health"])
api_router.include_router(auth_router, tags=["auth"])
api_router.include_router(properties_router, tags=["properties"])
api_router.include_router(records_router, tags=["records"])
api_router.include_router(pastures_router, tags=["pastures"])
api_router.include_router(movements_router, tags=["movements"])
api_router.include_router(costs_router, tags=["costs"])
api_router.include_router(invoices_router, tags=["invoices"])
api_router.include_router(sales_router, tags=["sales"])
api_router.include_router(market_router, tags=["market"])
api_router.include_router(dashboard_router, tags=["dashboard"])
api_router.include_router(reports_router, tags=["reports"])
api_router.include_router(gta_router, tags=["gta"])
