"""Painel de resumo da propriedade ativa (RF30, ADR 0002)."""

from fastapi import APIRouter

from app.api.deps import CurrentMembership, DbSession
from app.api.schemas.dashboard import ResumoOut
from app.application.dashboard.casos_de_uso import resumir_propriedade
from app.core.datas import hoje

router = APIRouter(prefix="/properties/{property_id}")


@router.get(
    "/summary",
    summary="Cabeças, registros por status, custos do mês, custo acumulado, margem e próximos "
    "vencimentos (RF30, RN13)",
)
def get_summary(membro: CurrentMembership, db: DbSession) -> ResumoOut:
    propriedade = membro.propriedade
    dia = hoje()
    return ResumoOut.de(
        resumir_propriedade(db, propriedade.id, dia, propriedade.dias_alerta_vencimento), dia
    )
