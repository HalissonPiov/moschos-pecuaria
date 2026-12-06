"""Custos previstos: lançar, editar, cancelar, pular e confirmar (RF14, RN11; A6 e A7).

O previsto é uma compra que ainda não ocorreu. Ele não entra no custo acumulado nem tem
situação de pagamento. Ao ser confirmado, vira custo realizado com o valor, a data e o
pagamento efetivos, e o custo alocado do registro é recalculado (ADR 0004).
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.costs.casos_de_uso import (
    CUSTO_NAO_ENCONTRADO,
    _categoria_ativa,
    _destino,
    _pagamento_valido,
    _validar_data,
)
from app.application.costs.recorrencias import (
    criar_recorrencia,
    gerar_proximo,
    recorrencia_ativa,
)
from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.application.sales.casos_de_uso import recalcular_custo_alocado
from app.domain.costs.enums import NaturezaCusto, Periodicidade
from app.domain.costs.regras import Pagamento, previsto_valido
from app.infrastructure.database.models import Custo
from app.infrastructure.repositories.custos import (
    CategoriaRepository,
    CustoDetalhado,
    CustoRepository,
    FornecedorRepository,
)
from app.infrastructure.repositories.registros import RegistroRepository

PREVISTO_NAO_ENCONTRADO = "Previsto não encontrado."
PREVISTO_CANCELADO = "Este previsto foi cancelado e não pode mais mudar."
PREVISTO_RECORRENTE = (
    "Este previsto é de uma recorrência: use Pular desta vez ou Encerrar recorrência."
)
PREVISTO_AVULSO = "Só o previsto de uma recorrência ativa pode ser pulado. Cancele o avulso."


@dataclass(frozen=True)
class NovoPrevisto:
    registro_id: int
    categoria_id: int
    descricao: str
    valor: Decimal
    data_prevista: date
    fornecedor: str | None = None
    periodicidade: Periodicidade | None = None
    """RF13 (A7): com periodicidade, o previsto é o primeiro de uma recorrência."""


@dataclass(frozen=True)
class DadosDoPrevisto:
    descricao: str
    valor: Decimal
    categoria_id: int
    data_prevista: date


@dataclass(frozen=True)
class Confirmacao:
    """Valor e data efetivos da compra (RN11) e a situação de pagamento (RF15)."""

    valor: Decimal
    data_compra: date
    pagamento: Pagamento


def _validar_data_prevista(data_prevista: date, hoje: date) -> None:
    if not previsto_valido(data_prevista, hoje):
        raise DadosInvalidos(
            "data_prevista",
            "A data prevista precisa ser futura. Compra que já aconteceu é lançada como compra.",
        )


def _obter(session: Session, propriedade_id: int, custo_id: int) -> CustoDetalhado:
    detalhado = CustoRepository(session).obter(propriedade_id, custo_id, NaturezaCusto.PREVISTO)
    if detalhado is None:
        raise NaoEncontrado(PREVISTO_NAO_ENCONTRADO)
    return detalhado


def _pendente(session: Session, propriedade_id: int, custo_id: int) -> Custo:
    """Previsto não cancelado, num registro ativo e não vendido por inteiro (RN05)."""
    detalhado = _obter(session, propriedade_id, custo_id)
    if detalhado.custo.estornado_em is not None:
        raise Conflito(None, PREVISTO_CANCELADO)
    _destino(RegistroRepository(session), propriedade_id, detalhado.registro_id)
    return detalhado.custo


def lancar_previsto(
    session: Session, propriedade_id: int, usuario_id: int, novo: NovoPrevisto, hoje: date
) -> CustoDetalhado:
    """RF14: o previsto vai para A confirmar e não muda o custo acumulado (RN11).

    Com periodicidade (RF13), ele é o primeiro previsto de uma recorrência nova.
    """
    _validar_data_prevista(novo.data_prevista, hoje)
    _destino(RegistroRepository(session), propriedade_id, novo.registro_id)
    categoria = _categoria_ativa(CategoriaRepository(session), propriedade_id, novo.categoria_id)
    fornecedor = (
        FornecedorRepository(session).obter_ou_criar(propriedade_id, novo.fornecedor)
        if novo.fornecedor
        else None
    )
    custo = Custo(
        registro_estoque_id=novo.registro_id,
        categoria_custo_id=categoria.id,
        fornecedor_id=fornecedor.id if fornecedor else None,
        descricao=novo.descricao,
        valor=novo.valor,
        data_compra=novo.data_prevista,
        natureza=NaturezaCusto.PREVISTO,
        criado_por=usuario_id,
    )
    session.add(custo)
    session.flush()
    if novo.periodicidade is not None:
        criar_recorrencia(session, custo, novo.periodicidade, novo.data_prevista)
    session.commit()
    return _obter(session, propriedade_id, custo.id)


def listar_previstos(
    session: Session,
    propriedade_id: int,
    *,
    registro_id: int | None = None,
    incluir_cancelados: bool = False,
) -> list[CustoDetalhado]:
    """Do mais próximo ao mais distante; os cancelados só quando pedidos."""
    return CustoRepository(session).listar(
        propriedade_id,
        registro_id=registro_id,
        incluir_estornados=incluir_cancelados,
        natureza=NaturezaCusto.PREVISTO,
    )


def editar_previsto(
    session: Session, propriedade_id: int, custo_id: int, dados: DadosDoPrevisto, hoje: date
) -> CustoDetalhado:
    custo = _pendente(session, propriedade_id, custo_id)
    _validar_data_prevista(dados.data_prevista, hoje)
    if dados.categoria_id != custo.categoria_custo_id:
        _categoria_ativa(CategoriaRepository(session), propriedade_id, dados.categoria_id)
    custo.descricao = dados.descricao
    custo.valor = dados.valor
    custo.categoria_custo_id = dados.categoria_id
    custo.data_compra = dados.data_prevista
    session.commit()
    return _obter(session, propriedade_id, custo_id)


def cancelar_previsto(session: Session, propriedade_id: int, custo_id: int) -> CustoDetalhado:
    """O previsto sai de A confirmar e fica no histórico. Vale também em lote vendido:
    ele nunca entrou no custo, então cancelar não muda o resultado."""
    custo = _obter(session, propriedade_id, custo_id).custo
    if custo.estornado_em is not None:
        raise Conflito(None, PREVISTO_CANCELADO)
    if recorrencia_ativa(session, custo) is not None:
        raise Conflito(None, PREVISTO_RECORRENTE)
    custo.estornado_em = datetime.now(UTC)
    session.commit()
    return _obter(session, propriedade_id, custo_id)


def pular_previsto(
    session: Session, propriedade_id: int, custo_id: int
) -> tuple[CustoDetalhado, CustoDetalhado]:
    """A ocorrência não acontece desta vez: sai de A confirmar sem entrar no custo, e a
    recorrência continua com o previsto seguinte (RN14). Devolve o pulado e o seguinte."""
    custo = _pendente(session, propriedade_id, custo_id)
    recorrencia = recorrencia_ativa(session, custo)
    if recorrencia is None:
        raise Conflito(None, PREVISTO_AVULSO)
    custo.estornado_em = datetime.now(UTC)
    seguinte = gerar_proximo(session, recorrencia, custo.criado_por)
    session.commit()
    return _obter(session, propriedade_id, custo_id), _obter(session, propriedade_id, seguinte.id)


def confirmar_previsto(
    session: Session,
    propriedade_id: int,
    custo_id: int,
    confirmacao: Confirmacao,
    hoje: date,
) -> CustoDetalhado:
    """RN11: o previsto passa a realizado com o valor, a data e o pagamento efetivos.

    Se ele veio de uma recorrência ativa, o previsto seguinte é gerado (RN14).
    """
    custo = _pendente(session, propriedade_id, custo_id)
    _validar_data(confirmacao.data_compra, hoje)
    pagamento = _pagamento_valido(confirmacao.pagamento, confirmacao.data_compra, hoje)
    custo.natureza = NaturezaCusto.REALIZADO
    custo.valor = confirmacao.valor
    custo.data_compra = confirmacao.data_compra
    custo.situacao_pagamento = pagamento.situacao
    custo.data_vencimento = pagamento.data_vencimento
    custo.data_pagamento = pagamento.data_pagamento
    session.flush()
    recorrencia = recorrencia_ativa(session, custo)
    if recorrencia is not None:
        gerar_proximo(session, recorrencia, custo.criado_por)
    recalcular_custo_alocado(session, custo.registro_estoque_id)  # ADR 0004
    session.commit()
    detalhado = CustoRepository(session).obter(propriedade_id, custo_id)
    if detalhado is None:  # pragma: no cover - acabou de ser gravado
        raise NaoEncontrado(CUSTO_NAO_ENCONTRADO)
    return detalhado
