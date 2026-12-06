"""Consultas do painel de resumo (RF30) que não saem da lista de registros."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.domain.costs.enums import NaturezaCusto, SituacaoPagamento
from app.infrastructure.database.models import CategoriaCusto, Custo, RegistroEstoque
from app.infrastructure.repositories.registros import CUSTO_CONTA, CustoPorCategoria


@dataclass(frozen=True)
class CustosDoPeriodo:
    total: Decimal
    quantidade: int


@dataclass(frozen=True)
class Vencimento:
    custo: Custo
    registro: str


@dataclass(frozen=True)
class Previsto:
    custo: Custo
    registro: str
    categoria: str


class PainelRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def custos_do_periodo(self, propriedade_id: int, inicio: date, fim: date) -> CustosDoPeriodo:
        """Custos que entram no acumulado (RN16) com compra no período, de todos os registros."""
        linha = self.session.execute(
            select(func.coalesce(func.sum(Custo.valor), 0), func.count(Custo.id))
            .join(RegistroEstoque, RegistroEstoque.id == Custo.registro_estoque_id)
            .where(
                RegistroEstoque.propriedade_id == propriedade_id,
                CUSTO_CONTA,
                Custo.data_compra >= inicio,
                Custo.data_compra <= fim,
            )
        ).one()
        return CustosDoPeriodo(total=Decimal(linha[0]), quantidade=linha[1])

    def custos_por_categoria(self, registro_ids: Sequence[int]) -> list[CustoPorCategoria]:
        """RF18 somado nos registros dados (sem a aquisição), do maior ao menor."""
        if not registro_ids:
            return []
        linhas = self.session.execute(
            select(CategoriaCusto.nome, func.sum(Custo.valor).label("valor"))
            .join(CategoriaCusto, CategoriaCusto.id == Custo.categoria_custo_id)
            .where(Custo.registro_estoque_id.in_(registro_ids), CUSTO_CONTA)
            .group_by(CategoriaCusto.nome)
            .order_by(func.sum(Custo.valor).desc(), CategoriaCusto.nome)
        ).all()
        return [CustoPorCategoria(categoria=linha.nome, valor=linha.valor) for linha in linhas]

    def vencimentos_ate(self, propriedade_id: int, limite: date) -> list[Vencimento]:
        """RN13: custos a pagar, não estornados, que vencem até o limite (inclui os vencidos)."""
        linhas = self.session.execute(
            select(Custo, RegistroEstoque.identificacao)
            .join(RegistroEstoque, RegistroEstoque.id == Custo.registro_estoque_id)
            .where(
                RegistroEstoque.propriedade_id == propriedade_id,
                Custo.natureza == NaturezaCusto.REALIZADO.value,
                Custo.situacao_pagamento == SituacaoPagamento.A_PAGAR.value,
                Custo.estornado_em.is_(None),
                Custo.data_vencimento <= limite,
            )
            .order_by(Custo.data_vencimento, Custo.id)
        ).all()
        return [Vencimento(custo=linha[0], registro=linha[1]) for linha in linhas]

    def previstos_ate(self, propriedade_id: int, limite: date) -> list[Previsto]:
        """RF14 (A6): previstos não cancelados com data até o limite (inclui os atrasados)."""
        linhas = self.session.execute(
            select(Custo, RegistroEstoque.identificacao, CategoriaCusto.nome)
            .join(RegistroEstoque, RegistroEstoque.id == Custo.registro_estoque_id)
            .join(CategoriaCusto, CategoriaCusto.id == Custo.categoria_custo_id)
            .where(
                RegistroEstoque.propriedade_id == propriedade_id,
                Custo.natureza == NaturezaCusto.PREVISTO.value,
                Custo.estornado_em.is_(None),
                Custo.data_compra <= limite,
            )
            .order_by(Custo.data_compra, Custo.id)
        ).all()
        return [Previsto(custo=linha[0], registro=linha[1], categoria=linha[2]) for linha in linhas]
