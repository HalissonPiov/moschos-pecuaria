"""Relatórios de custos e margens por registro e por período (RF30, RN16 a RN21).

O mesmo conteúdo sai em tela (JSON), CSV e PDF. O período vale para o que foi lançado nele:
custos pela data da compra, aquisição pela formação ou entrada, margens pela data da venda.
"""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.application.erros import DadosInvalidos, NaoEncontrado
from app.domain.costs.enums import NaturezaCusto
from app.domain.costs.regras import custo_por_cabeca
from app.domain.herd.enums import TipoMovimentacao
from app.domain.sales.regras import resultado_da_venda
from app.infrastructure.database.models import (
    Custo,
    MovimentacaoEstoque,
    RegistroEstoque,
    Venda,
)
from app.infrastructure.repositories.registros import RegistroRepository

ZERO = Decimal("0.00")
LIMITE_DO_PERIODO_EM_DIAS = 3660


class TipoRelatorio(StrEnum):
    CUSTOS = "custos"
    MARGENS = "margens"


@dataclass(frozen=True)
class Coluna:
    chave: str
    rotulo: str
    formato: str  # "texto", "inteiro" ou "dinheiro"


@dataclass
class Relatorio:
    tipo: TipoRelatorio
    titulo: str
    de: date
    ate: date
    colunas: list[Coluna]
    linhas: list[dict[str, object]] = field(default_factory=list)
    totais: dict[str, object] = field(default_factory=dict)


COLUNAS_CUSTOS = [
    Coluna("registro", "Registro", "texto"),
    Coluna("modo", "Modo", "texto"),
    Coluna("status", "Status", "texto"),
    Coluna("saldo", "Saldo (cabeças)", "inteiro"),
    Coluna("aquisicao", "Aquisição no período", "dinheiro"),
    Coluna("custos", "Custos no período", "dinheiro"),
    Coluna("total", "Total no período", "dinheiro"),
    Coluna("acumulado", "Custo acumulado", "dinheiro"),
    Coluna("por_cabeca", "Custo por cabeça", "dinheiro"),
]
COLUNAS_MARGENS = [
    Coluna("registro", "Registro", "texto"),
    Coluna("vendas", "Vendas", "inteiro"),
    Coluna("cabecas", "Cabeças vendidas", "inteiro"),
    Coluna("receita", "Receita", "dinheiro"),
    Coluna("custo_alocado", "Custo alocado", "dinheiro"),
    Coluna("margem_bruta", "Margem bruta", "dinheiro"),
    Coluna("despesas", "Despesas de venda", "dinheiro"),
    Coluna("margem_liquida", "Margem líquida", "dinheiro"),
]

ROTULO_STATUS = {
    "em_producao": "Em produção",
    "pronto_para_venda": "Pronto para venda",
    "parcialmente_vendido": "Parcialmente vendido",
    "vendido": "Vendido",
    "encerrado": "Encerrado",
}
ROTULO_MODO = {"individual": "Individual", "lote": "Lote"}


def _validar_periodo(de: date, ate: date) -> None:
    if de > ate:
        raise DadosInvalidos("de", "A data inicial não pode ser depois da final.")
    if (ate - de).days > LIMITE_DO_PERIODO_EM_DIAS:
        raise DadosInvalidos("ate", "O período não pode passar de 10 anos.")


def _por_registro(session: Session, consulta) -> dict[int, Decimal]:
    return {registro: Decimal(valor) for registro, valor in session.execute(consulta)}


def _custos(
    session: Session, propriedade_id: int, de: date, ate: date, registro_id: int | None, hoje: date
) -> Relatorio:
    resumos = RegistroRepository(session).listar(propriedade_id, incluir_inativos=True)
    if registro_id is not None:
        resumos = [r for r in resumos if r.registro.id == registro_id]
    ids = [r.registro.id for r in resumos]
    fim = min(ate, hoje)  # RN10: custo com compra no futuro ainda não conta
    custos = _por_registro(
        session,
        select(Custo.registro_estoque_id, func.sum(Custo.valor))
        .where(
            Custo.registro_estoque_id.in_(ids),
            Custo.natureza == NaturezaCusto.REALIZADO.value,
            Custo.estornado_em.is_(None),
            Custo.data_compra.between(de, fim),
        )
        .group_by(Custo.registro_estoque_id),
    )
    entradas = _por_registro(
        session,
        select(
            MovimentacaoEstoque.registro_estoque_id, func.sum(MovimentacaoEstoque.custo_aquisicao)
        )
        .where(
            MovimentacaoEstoque.registro_estoque_id.in_(ids),
            MovimentacaoEstoque.tipo == TipoMovimentacao.ENTRADA.value,
            MovimentacaoEstoque.estornada_em.is_(None),
            MovimentacaoEstoque.data_movimentacao.between(de, fim),
        )
        .group_by(MovimentacaoEstoque.registro_estoque_id),
    )
    relatorio = Relatorio(TipoRelatorio.CUSTOS, "Custos por registro", de, ate, COLUNAS_CUSTOS)
    soma: dict[str, object] = {
        "saldo": 0,
        "aquisicao": ZERO,
        "custos": ZERO,
        "total": ZERO,
        "acumulado": ZERO,
    }
    for resumo in resumos:
        r = resumo.registro
        formacao = r.custo_aquisicao if de <= r.data_formacao <= fim else ZERO
        aquisicao = formacao + entradas.get(r.id, ZERO)
        gasto = custos.get(r.id, ZERO)
        total = aquisicao + gasto
        if total == 0 and registro_id is None:
            continue
        por_cabeca = custo_por_cabeca(resumo.custo_acumulado, resumo.custo_alocado, resumo.saldo)
        relatorio.linhas.append(
            {
                "registro": r.identificacao,
                "modo": ROTULO_MODO[r.modo_registro.value],
                "status": ROTULO_STATUS[resumo.status.value],
                "saldo": resumo.saldo,
                "aquisicao": aquisicao,
                "custos": gasto,
                "total": total,
                "acumulado": resumo.custo_acumulado,
                "por_cabeca": por_cabeca,
            }
        )
        soma["saldo"] += resumo.saldo  # type: ignore[operator]
        soma["acumulado"] += resumo.custo_acumulado  # type: ignore[operator]
        soma["aquisicao"] += aquisicao  # type: ignore[operator]
        soma["custos"] += gasto  # type: ignore[operator]
        soma["total"] += total  # type: ignore[operator]
    relatorio.totais = soma
    return relatorio


def _margens(
    session: Session, propriedade_id: int, de: date, ate: date, registro_id: int | None
) -> Relatorio:
    consulta = (
        select(Venda, RegistroEstoque.identificacao)
        .join(RegistroEstoque, RegistroEstoque.id == Venda.registro_estoque_id)
        .where(
            RegistroEstoque.propriedade_id == propriedade_id,
            Venda.estornada_em.is_(None),
            Venda.data_venda.between(de, ate),
        )
        .order_by(Venda.registro_estoque_id, Venda.data_venda, Venda.id)
    )
    if registro_id is not None:
        consulta = consulta.where(Venda.registro_estoque_id == registro_id)
    por_registro: dict[int, dict[str, object]] = {}
    for venda, identificacao in session.execute(consulta):
        resultado = resultado_da_venda(
            venda.arrobas_vendidas,
            venda.preco_arroba,
            venda.custo_alocado,
            venda.despesas_venda,
            venda.quantidade_cabecas,
        )
        linha = por_registro.setdefault(
            venda.registro_estoque_id,
            {
                "registro": identificacao,
                "vendas": 0,
                "cabecas": 0,
                "receita": ZERO,
                "custo_alocado": ZERO,
                "margem_bruta": ZERO,
                "despesas": ZERO,
                "margem_liquida": ZERO,
            },
        )
        linha["vendas"] += 1  # type: ignore[operator]
        linha["cabecas"] += venda.quantidade_cabecas  # type: ignore[operator]
        linha["receita"] += resultado.receita  # type: ignore[operator]
        linha["custo_alocado"] += venda.custo_alocado  # type: ignore[operator]
        linha["margem_bruta"] += resultado.margem_bruta  # type: ignore[operator]
        linha["despesas"] += venda.despesas_venda  # type: ignore[operator]
        linha["margem_liquida"] += resultado.margem_liquida  # type: ignore[operator]
    relatorio = Relatorio(TipoRelatorio.MARGENS, "Margens por registro", de, ate, COLUNAS_MARGENS)
    relatorio.linhas = list(por_registro.values())
    chaves = ("vendas", "cabecas", "receita", "custo_alocado", "margem_bruta", "despesas")
    relatorio.totais = {c: sum((linha[c] for linha in relatorio.linhas), 0) for c in chaves}
    relatorio.totais["margem_liquida"] = sum((li["margem_liquida"] for li in relatorio.linhas), 0)  # type: ignore[misc]
    return relatorio


def gerar_relatorio(
    session: Session,
    propriedade_id: int,
    tipo: TipoRelatorio,
    de: date,
    ate: date,
    registro_id: int | None,
    hoje: date,
) -> Relatorio:
    _validar_periodo(de, ate)
    if (
        registro_id is not None
        and RegistroRepository(session).obter(propriedade_id, registro_id) is None
    ):
        raise NaoEncontrado("Registro não encontrado.")
    if tipo is TipoRelatorio.CUSTOS:
        return _custos(session, propriedade_id, de, ate, registro_id, hoje)
    return _margens(session, propriedade_id, de, ate, registro_id)
