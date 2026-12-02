"""Vendas e margens: arroba, custo alocado, margens, custo por arroba e equilíbrio.

RN17 a RN25 e ADR 0004. Funções puras, em Decimal, com arredondamento comercial em centavos.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from enum import IntEnum

CENTAVO = Decimal("0.01")
KG_POR_ARROBA = Decimal(15)


def _centavos(valor: Decimal) -> Decimal:
    return valor.quantize(CENTAVO, rounding=ROUND_HALF_UP)


def arrobas_do_peso_vivo(peso_vivo_kg: Decimal, rendimento_pct: Decimal) -> Decimal:
    """RN18: peso vivo × rendimento de carcaça ÷ 15, com 2 casas (como no romaneio)."""
    return _centavos(peso_vivo_kg * rendimento_pct / 100 / KG_POR_ARROBA)


# Custo alocado (RN17, ADR 0004) -------------------------------------------------


class Tipo(IntEnum):
    """Ordem no mesmo dia: custos e entradas antes das saídas; baixas antes das vendas."""

    CUSTO = 0
    ENTRADA = 1
    BAIXA = 2
    VENDA = 3


@dataclass(frozen=True)
class Evento:
    data: date
    tipo: Tipo
    id: int = 0
    valor: Decimal = Decimal(0)
    cabecas: int = 0


class SaldoInsuficiente(ValueError):
    def __init__(self, venda_id: int, cabecas: int) -> None:
        super().__init__(f"Na data da venda {venda_id}, o registro tinha {cabecas} cabeças.")
        self.venda_id = venda_id
        self.cabecas = cabecas


def alocar_custos(cabecas_iniciais: int, eventos: Iterable[Evento]) -> dict[int, Decimal]:
    """Custo alocado de cada venda, pela ordem dos eventos (RN17).

    O custo por cabeça é o custo ainda não alocado dividido pelas cabeças antes da venda; o
    custo alocado é esse valor vezes as cabeças vendidas, arredondado só no fim. Baixas tiram
    cabeças sem levar custo (o custo fica com quem resta). A venda que zera o saldo leva todo
    o custo restante, para os centavos não sobrarem nem faltarem.
    """
    cabecas = cabecas_iniciais
    custo_livre = Decimal(0)
    alocados: dict[int, Decimal] = {}
    for evento in sorted(eventos, key=lambda e: (e.data, e.tipo, e.id)):
        if evento.tipo is Tipo.CUSTO:
            custo_livre += evento.valor
        elif evento.tipo is Tipo.ENTRADA:
            custo_livre += evento.valor
            cabecas += evento.cabecas
        elif evento.tipo is Tipo.BAIXA:
            cabecas -= evento.cabecas
        else:
            if evento.cabecas > cabecas or cabecas <= 0:
                raise SaldoInsuficiente(evento.id, max(cabecas, 0))
            if evento.cabecas == cabecas:
                alocado = _centavos(custo_livre)
            else:
                alocado = _centavos(custo_livre * evento.cabecas / cabecas)
            alocados[evento.id] = alocado
            custo_livre -= alocado
            cabecas -= evento.cabecas
    return alocados


# Resultado da venda (RN19 a RN21, RN24, RN25) ----------------------------------


@dataclass(frozen=True)
class ResultadoDaVenda:
    receita: Decimal
    margem_bruta: Decimal
    margem_liquida: Decimal
    custo_por_cabeca: Decimal
    custo_por_arroba: Decimal
    ponto_de_equilibrio: Decimal


def resultado_da_venda(
    arrobas: Decimal,
    preco_arroba: Decimal,
    custo_alocado: Decimal,
    despesas: Decimal,
    cabecas: int,
) -> ResultadoDaVenda:
    receita = _centavos(arrobas * preco_arroba)  # RN19
    margem_bruta = receita - custo_alocado  # RN20
    return ResultadoDaVenda(
        receita=receita,
        margem_bruta=margem_bruta,
        margem_liquida=margem_bruta - despesas,  # RN21
        custo_por_cabeca=_centavos(custo_alocado / cabecas),
        custo_por_arroba=_centavos(custo_alocado / arrobas),  # RN24
        ponto_de_equilibrio=_centavos((custo_alocado + despesas) / arrobas),  # RN25
    )


# Saldo em estoque (RN18, RN24, RN25) ---------------------------------------------


@dataclass(frozen=True)
class IndicadoresDoSaldo:
    arrobas: Decimal
    custo_por_arroba: Decimal
    ponto_de_equilibrio: Decimal


def indicadores_do_saldo(
    custo_do_saldo: Decimal, peso_vivo_kg: Decimal | None, rendimento_pct: Decimal
) -> IndicadoresDoSaldo | None:
    """Custo por arroba do saldo e equilíbrio. Sem peso informado, não há como estimar.

    O equilíbrio do saldo é o custo por arroba: as despesas de venda ainda não existem e
    somam a este valor quando a venda for feita (RN25).
    """
    if not peso_vivo_kg or peso_vivo_kg <= 0:
        return None
    arrobas = arrobas_do_peso_vivo(peso_vivo_kg, rendimento_pct)
    if arrobas <= 0:
        return None
    custo_por_arroba = _centavos(custo_do_saldo / arrobas)
    return IndicadoresDoSaldo(
        arrobas=arrobas, custo_por_arroba=custo_por_arroba, ponto_de_equilibrio=custo_por_arroba
    )
