"""Projeção de saídas da propriedade (RF19; A8): monta as entradas e chama o domínio."""

from datetime import date

from sqlalchemy.orm import Session

from app.domain.costs.enums import NaturezaCusto, SituacaoPagamento
from app.domain.costs.projecao import Projecao, Recorrente, Saida, TipoDeSaida, projetar
from app.infrastructure.repositories.custos import (
    CustoDetalhado,
    CustoRepository,
    RecorrenciaRepository,
)

MESES_PADRAO = 6


def _saida(item: CustoDetalhado, tipo: TipoDeSaida, data: date) -> Saida:
    custo = item.custo
    return Saida(
        tipo=tipo,
        descricao=custo.descricao,
        valor=custo.valor,
        data=data,
        registro_id=item.registro_id,
        registro=item.registro,
        categoria=item.categoria,
        custo_id=custo.id,
        recorrencia_id=custo.recorrencia_id,
        periodicidade=item.periodicidade,
    )


def projetar_saidas(
    session: Session,
    propriedade_id: int,
    hoje: date,
    *,
    meses: int = MESES_PADRAO,
    registro_id: int | None = None,
) -> Projecao:
    """Previstos pendentes e realizados a pagar; pagos, estornados e sem situação ficam fora."""
    custos = CustoRepository(session)
    previstos = custos.listar(
        propriedade_id, registro_id=registro_id, natureza=NaturezaCusto.PREVISTO
    )
    a_pagar = [
        item
        for item in custos.listar(propriedade_id, registro_id=registro_id)
        if item.custo.situacao_pagamento is SituacaoPagamento.A_PAGAR
        and item.custo.data_vencimento is not None
    ]
    pendentes = [
        *(_saida(item, TipoDeSaida.PREVISTO, item.custo.data_compra) for item in previstos),
        *(_saida(item, TipoDeSaida.A_PAGAR, item.custo.data_vencimento) for item in a_pagar),  # type: ignore[arg-type]
    ]
    recorrentes = [
        Recorrente(
            recorrencia_id=item.recorrencia.id,
            descricao=item.recorrencia.descricao,
            valor=item.recorrencia.valor,
            periodicidade=item.recorrencia.periodicidade,
            proxima_data=item.recorrencia.proxima_data,
            registro_id=item.recorrencia.registro_estoque_id,
            registro=item.registro,
            categoria=item.categoria,
        )
        for item in RecorrenciaRepository(session).listar(propriedade_id, registro_id=registro_id)
        # Sem o pendente não há de onde contar (não deve acontecer: RN14).
        if item.previsto_id is not None
    ]
    return projetar(hoje, meses, pendentes, recorrentes)
