"""Painel de resumo da propriedade (RF30). Funções puras, em Decimal."""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from app.domain.herd.regras import StatusRegistro


@dataclass(frozen=True)
class ItemDoResumo:
    """O que o painel precisa de cada registro ativo."""

    status: StatusRegistro
    saldo: int
    custo_acumulado: Decimal
    tem_venda: bool
    margem_liquida: Decimal
    """Receita − custo alocado − despesas das vendas não estornadas (RN21); zero sem venda."""


@dataclass(frozen=True)
class Totais:
    cabecas_em_estoque: int
    registros_com_saldo: int
    registros_por_status: dict[StatusRegistro, int] = field(default_factory=dict)
    custo_acumulado: Decimal = Decimal(0)
    """Dos registros com saldo: aquisição + custos que entram no acumulado (RN16)."""
    margem_liquida: Decimal | None = None
    """Soma das margens líquidas das vendas; nula sem nenhuma venda (RN21)."""
    margem_parcial: bool = False
    """RN23: algum registro vendeu e ainda tem saldo, então a margem não é final."""


def totalizar(itens: Iterable[ItemDoResumo]) -> Totais:
    """RF30: totais dos registros ativos da propriedade."""
    lista = list(itens)
    com_saldo = [item for item in lista if item.saldo > 0]
    vendidos = [item for item in lista if item.tem_venda]
    return Totais(
        cabecas_em_estoque=sum(item.saldo for item in com_saldo),
        registros_com_saldo=len(com_saldo),
        registros_por_status={
            status: sum(1 for item in lista if item.status == status) for status in StatusRegistro
        },
        custo_acumulado=sum((item.custo_acumulado for item in com_saldo), Decimal(0)),
        margem_liquida=(
            sum((item.margem_liquida for item in vendidos), Decimal(0)) if vendidos else None
        ),
        margem_parcial=any(item.saldo > 0 for item in vendidos),
    )


def inicio_do_mes(hoje: date) -> date:
    """Custos do mês (RF30): do dia 1 do mês corrente até hoje."""
    return hoje.replace(day=1)
