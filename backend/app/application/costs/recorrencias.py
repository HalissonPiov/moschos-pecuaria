"""Custos recorrentes: criar, gerar o próximo previsto, alterar e encerrar (RF13, RN14; A7).

A recorrência é o modelo da compra que se repete. Ela tem no máximo um previsto pendente em
A confirmar; ao confirmar ou pular esse previsto, o seguinte é gerado na próxima data. Alterar
o valor muda as próximas ocorrências e o pendente, nunca os custos já realizados.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.domain.costs.enums import NaturezaCusto, Periodicidade
from app.domain.costs.regras import proxima_data
from app.infrastructure.database.models import Custo, Recorrencia
from app.infrastructure.repositories.custos import RecorrenciaDetalhada, RecorrenciaRepository

RECORRENCIA_NAO_ENCONTRADA = "Recorrência não encontrada."
RECORRENCIA_ENCERRADA = "Esta recorrência foi encerrada e não pode mais mudar."


@dataclass(frozen=True)
class NovaRecorrencia:
    periodicidade: Periodicidade
    proxima_data: date | None = None
    """Na compra, a data do primeiro previsto; sem ela, a da compra mais um período."""


@dataclass(frozen=True)
class DadosDaRecorrencia:
    valor: Decimal
    periodicidade: Periodicidade


def primeira_data(data_compra: date, nova: NovaRecorrencia) -> date:
    """RF13: o primeiro previsto vem depois da compra que deu origem à recorrência."""
    proxima = nova.proxima_data or proxima_data(data_compra, nova.periodicidade)
    if proxima <= data_compra:
        raise DadosInvalidos(
            "proxima_data", "A próxima data da recorrência precisa ser depois da compra."
        )
    return proxima


def _previsto(recorrencia: Recorrencia, criado_por: int | None) -> Custo:
    return Custo(
        registro_estoque_id=recorrencia.registro_estoque_id,
        categoria_custo_id=recorrencia.categoria_custo_id,
        fornecedor_id=recorrencia.fornecedor_id,
        recorrencia_id=recorrencia.id,
        descricao=recorrencia.descricao,
        valor=recorrencia.valor,
        data_compra=recorrencia.proxima_data,
        natureza=NaturezaCusto.PREVISTO,
        criado_por=criado_por,
    )


def criar_recorrencia(
    session: Session, origem: Custo, periodicidade: Periodicidade, proxima: date
) -> Recorrencia:
    """RF13: a recorrência copia o custo de origem. Se a origem é uma compra realizada, o
    primeiro previsto é criado na próxima data; se é um previsto, ele mesmo é o pendente."""
    recorrencia = Recorrencia(
        registro_estoque_id=origem.registro_estoque_id,
        categoria_custo_id=origem.categoria_custo_id,
        fornecedor_id=origem.fornecedor_id,
        descricao=origem.descricao,
        valor=origem.valor,
        periodicidade=periodicidade,
        proxima_data=proxima,
    )
    session.add(recorrencia)
    session.flush()
    origem.recorrencia_id = recorrencia.id
    if origem.natureza is NaturezaCusto.REALIZADO:
        session.add(_previsto(recorrencia, origem.criado_por))
    return recorrencia


def recorrencia_ativa(session: Session, custo: Custo) -> Recorrencia | None:
    if custo.recorrencia_id is None:
        return None
    recorrencia = session.get(Recorrencia, custo.recorrencia_id)
    return recorrencia if recorrencia is not None and recorrencia.ativa else None


def gerar_proximo(session: Session, recorrencia: Recorrencia, criado_por: int | None) -> Custo:
    """RN14: o pendente foi confirmado ou pulado; o seguinte vai para a próxima data."""
    recorrencia.proxima_data = proxima_data(recorrencia.proxima_data, recorrencia.periodicidade)
    previsto = _previsto(recorrencia, criado_por)
    session.add(previsto)
    session.flush()
    return previsto


def listar_recorrencias(
    session: Session,
    propriedade_id: int,
    *,
    registro_id: int | None = None,
    incluir_encerradas: bool = False,
) -> list[RecorrenciaDetalhada]:
    return RecorrenciaRepository(session).listar(
        propriedade_id, registro_id=registro_id, incluir_encerradas=incluir_encerradas
    )


def _ativa(session: Session, propriedade_id: int, recorrencia_id: int) -> Recorrencia:
    detalhada = RecorrenciaRepository(session).obter(propriedade_id, recorrencia_id)
    if detalhada is None:
        raise NaoEncontrado(RECORRENCIA_NAO_ENCONTRADA)
    if not detalhada.recorrencia.ativa:
        raise Conflito(None, RECORRENCIA_ENCERRADA)
    return detalhada.recorrencia


def _detalhe(session: Session, propriedade_id: int, recorrencia_id: int) -> RecorrenciaDetalhada:
    return RecorrenciaRepository(session).obter(propriedade_id, recorrencia_id)  # type: ignore[return-value]


def alterar_recorrencia(
    session: Session, propriedade_id: int, recorrencia_id: int, dados: DadosDaRecorrencia
) -> RecorrenciaDetalhada:
    """RN14: o novo valor vale para o previsto pendente e as próximas ocorrências. A data do
    pendente fica como está; a nova periodicidade conta a partir dela."""
    recorrencia = _ativa(session, propriedade_id, recorrencia_id)
    recorrencia.valor = dados.valor
    recorrencia.periodicidade = dados.periodicidade
    pendente = RecorrenciaRepository(session).previsto_pendente(recorrencia.id)
    if pendente is not None:
        pendente.valor = dados.valor
    session.commit()
    return _detalhe(session, propriedade_id, recorrencia_id)


def encerrar_recorrencia(
    session: Session, propriedade_id: int, recorrencia_id: int, hoje: date
) -> RecorrenciaDetalhada:
    """RN14: não gera mais previstos. O que já foi confirmado continua no custo."""
    recorrencia = _ativa(session, propriedade_id, recorrencia_id)
    RecorrenciaRepository(session).encerrar(recorrencia, hoje)
    session.commit()
    return _detalhe(session, propriedade_id, recorrencia_id)
