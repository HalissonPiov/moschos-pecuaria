from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import erros
from app.api.router import api_router
from app.core.config import get_settings

settings = get_settings()


@asynccontextmanager
async def ciclo_de_vida(_: FastAPI) -> AsyncIterator[None]:
    if get_settings().fazenda_de_teste_no_cadastro:
        from app.application.demo.modelo import preparar_modelo_em_segundo_plano

        preparar_modelo_em_segundo_plano()
    yield


app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=ciclo_de_vida)
erros.registrar(app)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(api_router)
