"""Cotações da propriedade ativa (RF25, RF27, RN26, RN27, ADR 0002)."""

from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Path, Response, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.market import CotacaoIn, CotacaoOut, CotacaoRegistradaOut, ReferenciaOut
from app.application.market.casos_de_uso import (
    DadosDaCotacao,
    cotacao_de_referencia,
    editar_cotacao,
    excluir_cotacao,
    listar_cotacoes,
    registrar_cotacao,
)
from app.infrastructure.database.models import Cotacao

router = APIRouter(prefix="/properties/{property_id}/quotes")

CotacaoId = Annotated[int, Path(gt=0)]


def _hoje() -> date:
    return datetime.now(UTC).date()


def _dados(dados: CotacaoIn) -> DadosDaCotacao:
    return DadosDaCotacao(
        data_cotacao=dados.data_cotacao,
        praca=dados.praca,
        sub_praca=dados.sub_praca or "",
        valor_arroba=dados.valor_arroba,
        fonte=dados.fonte,
    )


def _saida(resultado: tuple[Cotacao, bool]) -> CotacaoRegistradaOut:
    cotacao, substituida = resultado
    return CotacaoRegistradaOut(**CotacaoOut.de(cotacao).model_dump(), substituida=substituida)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Registra a cotação; a da mesma data, praça, sub-praça e fonte só é trocada "
    "com confirmação (RN26)",
)
def create_quote(
    dados: CotacaoIn, membro: CurrentMembership, db: DbSession
) -> CotacaoRegistradaOut:
    return _saida(
        executar(
            lambda: registrar_cotacao(
                db, membro.propriedade.id, _dados(dados), dados.substituir, _hoje()
            )
        )
    )


@router.get("", summary="Lista as cotações registradas, da mais recente (RF25)")
def list_quotes(membro: CurrentMembership, db: DbSession) -> list[CotacaoOut]:
    return [CotacaoOut.de(c) for c in listar_cotacoes(db, membro.propriedade.id)]


@router.get(
    "/reference",
    summary="Cotação de referência: a geral da praça configurada ou, sem ela, a regional (RN27)",
)
def get_reference(membro: CurrentMembership, db: DbSession) -> ReferenciaOut:
    propriedade = membro.propriedade
    return ReferenciaOut.de(
        propriedade.praca_padrao, cotacao_de_referencia(db, propriedade), _hoje()
    )


@router.put(
    "/{quote_id}",
    summary="Corrige a cotação; se colidir com outra da mesma chave, ela só sai com confirmação",
)
def update_quote(
    quote_id: CotacaoId, dados: CotacaoIn, membro: CurrentMembership, db: DbSession
) -> CotacaoRegistradaOut:
    return _saida(
        executar(
            lambda: editar_cotacao(
                db, membro.propriedade.id, quote_id, _dados(dados), dados.substituir, _hoje()
            )
        )
    )


@router.delete(
    "/{quote_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Exclui a cotação do histórico"
)
def delete_quote(quote_id: CotacaoId, membro: CurrentMembership, db: DbSession) -> Response:
    executar(lambda: excluir_cotacao(db, membro.propriedade.id, quote_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
