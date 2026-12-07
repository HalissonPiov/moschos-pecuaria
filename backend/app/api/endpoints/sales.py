"""Vendas da propriedade ativa (RF20 a RF24, RN05, RN17 a RN25, RN32, RN34, ADR 0002, ADR 0004)."""

from typing import Annotated

from fastapi import APIRouter, Path, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.costs import CorrecaoOut, JustificativaIn
from app.api.schemas.sales import CompradorOut, SimulacaoIn, SimulacaoOut, VendaIn, VendaOut
from app.application.correcoes import listar_correcoes
from app.application.sales.casos_de_uso import (
    NovaVenda,
    editar_venda,
    estornar_venda,
    listar_compradores,
    listar_vendas,
    registrar_venda,
)
from app.application.sales.simulacao import simular_venda
from app.core.datas import hoje

router = APIRouter(prefix="/properties/{property_id}")

Id = Annotated[int, Path(gt=0)]


def _nova(dados: VendaIn) -> NovaVenda:
    return NovaVenda(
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
        animais=tuple(dados.animais) if dados.animais is not None else None,
    )


@router.post(
    "/records/{record_id}/sales",
    status_code=status.HTTP_201_CREATED,
    summary="Registra a venda total ou parcial, com os animais escolhidos na ordem (RF20, RN32)",
)
def create_sale(
    record_id: Id, dados: VendaIn, membro: CurrentMembership, db: DbSession
) -> VendaOut:
    nova = _nova(dados)
    return VendaOut.de(
        executar(
            lambda: registrar_venda(
                db, membro.propriedade.id, record_id, membro.vinculo.usuario_id, nova, hoje()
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


@router.put(
    "/sales/{sale_id}",
    summary="Corrige a venda e recalcula o custo alocado e as margens (RF24); após a venda "
    "total, só com justificativa (RN05)",
)
def update_sale(sale_id: Id, dados: VendaIn, membro: CurrentMembership, db: DbSession) -> VendaOut:
    return VendaOut.de(
        executar(
            lambda: editar_venda(
                db,
                membro.propriedade.id,
                sale_id,
                _nova(dados),
                hoje(),
                usuario_id=membro.vinculo.usuario_id,
                justificativa=dados.justificativa,
            )
        )
    )


@router.post(
    "/sales/{sale_id}/estorno",
    summary="Estorna a venda: os animais voltam ao saldo e as margens são recalculadas (RN34)",
)
def reverse_sale(
    sale_id: Id,
    membro: CurrentMembership,
    db: DbSession,
    dados: JustificativaIn | None = None,
) -> VendaOut:
    return VendaOut.de(
        executar(
            lambda: estornar_venda(
                db,
                membro.propriedade.id,
                sale_id,
                usuario_id=membro.vinculo.usuario_id,
                justificativa=dados.justificativa if dados else None,
            )
        )
    )


@router.get(
    "/records/{record_id}/corrections",
    summary="Lista as correções justificadas dos custos e das vendas do registro (RN05)",
)
def list_corrections(record_id: Id, membro: CurrentMembership, db: DbSession) -> list[CorrecaoOut]:
    return [
        CorrecaoOut.de(item)
        for item in executar(lambda: listar_correcoes(db, membro.propriedade.id, record_id))
    ]


@router.post(
    "/records/{record_id}/sale-simulations",
    summary="Simula uma venda e estima a margem, sem gravar nada (RF28, RN29)",
)
def simulate_sale(
    record_id: Id, dados: SimulacaoIn, membro: CurrentMembership, db: DbSession
) -> SimulacaoOut:
    nova = dados.para_dominio()
    return SimulacaoOut.de(
        executar(lambda: simular_venda(db, membro.propriedade.id, record_id, nova, hoje()))
    )
