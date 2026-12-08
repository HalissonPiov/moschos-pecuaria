"""Entradas e baixas do registro (RF07, RN03, RN32, RN34)."""

from typing import Annotated

from fastapi import APIRouter, Path, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.movements import BaixaIn, EntradaIn, MovimentacaoOut
from app.application.herd.movimentacoes import (
    NovaBaixa,
    NovaEntrada,
    estornar_baixa,
    listar_movimentacoes,
    registrar_baixa,
    registrar_entrada,
)
from app.core.datas import hoje

router = APIRouter(prefix="/properties/{property_id}/records/{record_id}/movements")

Id = Annotated[int, Path(gt=0)]


@router.get("", summary="Lista as entradas e baixas do registro, inclusive as estornadas")
def list_movements(
    record_id: Id, membro: CurrentMembership, db: DbSession
) -> list[MovimentacaoOut]:
    itens = executar(lambda: listar_movimentacoes(db, membro.propriedade.id, record_id))
    return [MovimentacaoOut.de(item) for item in itens]


@router.post(
    "/entries",
    status_code=status.HTTP_201_CREATED,
    summary="Registra a entrada de animais, que cria um animal por cabeça (RF07)",
)
def create_entry(
    record_id: Id, dados: EntradaIn, membro: CurrentMembership, db: DbSession
) -> MovimentacaoOut:
    nova = NovaEntrada(
        data_movimentacao=dados.data_movimentacao,
        quantidade=dados.quantidade,
        custo_aquisicao=dados.custo_aquisicao,
        observacao=dados.observacao or None,
    )
    return MovimentacaoOut.de(
        executar(
            lambda: registrar_entrada(
                db, membro.propriedade.id, record_id, membro.vinculo.usuario_id, nova, hoje()
            )
        )
    )


@router.post(
    "/write-offs",
    status_code=status.HTTP_201_CREATED,
    summary="Registra a baixa por morte ou descarte, com os animais que saíram (RF07, RN32)",
)
def create_write_off(
    record_id: Id, dados: BaixaIn, membro: CurrentMembership, db: DbSession
) -> MovimentacaoOut:
    nova = NovaBaixa(
        tipo=dados.tipo_movimentacao,
        data_movimentacao=dados.data_movimentacao,
        quantidade=dados.quantidade,
        animais=tuple(dados.animais) if dados.animais is not None else None,
        observacao=dados.observacao or None,
    )
    return MovimentacaoOut.de(
        executar(
            lambda: registrar_baixa(
                db, membro.propriedade.id, record_id, membro.vinculo.usuario_id, nova, hoje()
            )
        )
    )


@router.post(
    "/{movement_id}/estorno",
    summary="Estorna uma baixa: os animais voltam ao saldo (RN34)",
)
def reverse_movement(
    record_id: Id, movement_id: Id, membro: CurrentMembership, db: DbSession
) -> MovimentacaoOut:
    return MovimentacaoOut.de(
        executar(lambda: estornar_baixa(db, membro.propriedade.id, record_id, movement_id))
    )
