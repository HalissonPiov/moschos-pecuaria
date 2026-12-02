"""Vendas da propriedade ativa (RF20 a RF23, RN17 a RN25, RN32, ADR 0002, ADR 0004)."""

from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Path, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.sales import CompradorOut, VendaIn, VendaOut
from app.application.sales.casos_de_uso import (
    NovaVenda,
    listar_compradores,
    listar_vendas,
    registrar_venda,
)

router = APIRouter(prefix="/properties/{property_id}")

Id = Annotated[int, Path(gt=0)]


def _hoje() -> date:
    return datetime.now(UTC).date()


@router.post(
    "/records/{record_id}/sales",
    status_code=status.HTTP_201_CREATED,
    summary="Registra a venda total ou parcial, com os animais escolhidos na ordem (RF20, RN32)",
)
def create_sale(
    record_id: Id, dados: VendaIn, membro: CurrentMembership, db: DbSession
) -> VendaOut:
    nova = NovaVenda(
        data_venda=dados.data_venda,
        quantidade=dados.quantidade,
        preco_arroba=dados.preco_arroba,
        peso_vivo_kg=dados.peso_vivo_kg,
        arrobas_carcaca=dados.arrobas_carcaca,
        rendimento_pct=dados.rendimento_pct,
        comprador=dados.comprador or None,
        despesas=dados.despesas,
        despesas_descricao=dados.despesas_descricao or None,
        observacao=dados.observacao or None,
    )
    return VendaOut.de(
        executar(
            lambda: registrar_venda(
                db, membro.propriedade.id, record_id, membro.vinculo.usuario_id, nova, _hoje()
            )
        )
    )


@router.get("/sales", summary="Lista as vendas com receita, custo alocado e margens (RF22)")
def list_sales(
    membro: CurrentMembership, db: DbSession, registro_id: int | None = None
) -> list[VendaOut]:
    return [VendaOut.de(v) for v in listar_vendas(db, membro.propriedade.id, registro_id)]


@router.get("/buyers", summary="Lista os compradores já usados nas vendas")
def list_buyers(membro: CurrentMembership, db: DbSession) -> list[CompradorOut]:
    return [CompradorOut.de(c) for c in listar_compradores(db, membro.propriedade.id)]
