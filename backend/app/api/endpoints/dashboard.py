"""Painel de resumo da propriedade ativa (RF30, ADR 0002)."""

from datetime import UTC, date, datetime

from fastapi import APIRouter

from app.api.deps import CurrentMembership, DbSession
from app.api.schemas.dashboard import ResumoOut
from app.application.dashboard.casos_de_uso import resumir_propriedade

router = APIRouter(prefix="/properties/{property_id}")


def _hoje() -> date:
    return datetime.now(UTC).date()


@router.get(
    "/summary",
    summary="Cabeças, registros por status, custos do mês, custo acumulado, margem e próximos "
    "vencimentos (RF30, RN13)",
)
def get_summary(membro: CurrentMembership, db: DbSession) -> ResumoOut:
    propriedade = membro.propriedade
    hoje = _hoje()
    return ResumoOut.de(
        resumir_propriedade(db, propriedade.id, hoje, propriedade.dias_alerta_vencimento), hoje
    )
