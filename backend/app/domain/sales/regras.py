"""Vendas e margens: arroba, custo alocado, margens, custo por arroba e equilíbrio.

RN17 a RN25 e ADR 0004. Funções puras, em Decimal, com arredondamento comercial em centavos.
"""

from collections.abc import Iterable, Sequence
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
    morte: bool = False
    """Só para baixa: por morte, o custo das cabeças que saíram vira perda."""


class SaldoInsuficiente(ValueError):
    def __init__(self, venda_id: int, cabecas: int) -> None:
        super().__init__(f"Na data da venda {venda_id}, o registro tinha {cabecas} cabeças.")
        self.venda_id = venda_id
        self.cabecas = cabecas


@dataclass(frozen=True)
class Percurso:
    alocados: dict[int, Decimal]
    saldos: dict[int, int]
    custo_livre: Decimal
    """Custo ainda não alocado depois de todos os eventos."""
    cabecas: int
    """Cabeças no saldo depois de todos os eventos."""
    perdas: dict[int, Decimal]
    """Custo perdido em cada baixa por morte (custo médio por cabeça × cabeças que morreram)."""


def percorrer(cabecas_iniciais: int, eventos: Iterable[Evento]) -> Percurso:
    """Custo alocado e saldo logo depois de cada venda, na ordem dos eventos."""
    cabecas = cabecas_iniciais
    custo_livre = Decimal(0)
    alocados: dict[int, Decimal] = {}
    saldos: dict[int, int] = {}
    perdas: dict[int, Decimal] = {}
    for evento in sorted(eventos, key=lambda e: (e.data, e.tipo, e.id)):
        if evento.tipo is Tipo.CUSTO:
            custo_livre += evento.valor
        elif evento.tipo is Tipo.ENTRADA:
            custo_livre += evento.valor
            cabecas += evento.cabecas
        elif evento.tipo is Tipo.BAIXA:
            if evento.cabecas > cabecas:
                # RN03: uma baixa datada antes das cabeças existirem deixaria o saldo negativo.
                raise SaldoInsuficiente(evento.id, max(cabecas, 0))
            if evento.morte:
                perdas[evento.id] = (
                    _centavos(custo_livre * evento.cabecas / cabecas) if cabecas else Decimal(0)
                )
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
            saldos[evento.id] = cabecas
    return Percurso(alocados, saldos, custo_livre, cabecas, perdas)


def alocar_custos(cabecas_iniciais: int, eventos: Iterable[Evento]) -> dict[int, Decimal]:
    """Custo alocado de cada venda, pela ordem dos eventos (RN17).

    O custo por cabeça é o custo ainda não alocado dividido pelas cabeças antes da venda; o
    custo alocado é esse valor vezes as cabeças vendidas, arredondado só no fim. Baixas tiram
    cabeças sem levar custo (o custo fica com quem resta). A venda que zera o saldo leva todo
    o custo restante, para os centavos não sobrarem nem faltarem.
    """
    return percorrer(cabecas_iniciais, eventos).alocados


def perdas_por_morte(cabecas_iniciais: int, eventos: Iterable[Evento]) -> dict[int, Decimal]:
    """RF07: custo perdido em cada baixa por morte, na ordem dos eventos.

    É o custo médio por cabeça do momento vezes as cabeças que morreram. É só um indicador: o
    custo continua no registro e as vendas seguintes o absorvem (RN17), então não é somado
    ao custo alocado de novo.
    """
    return percorrer(cabecas_iniciais, eventos).perdas


def saldos_apos_vendas(cabecas_iniciais: int, eventos: Iterable[Evento]) -> dict[int, int]:
    """Cabeças que ficaram no registro logo depois de cada venda ativa (RF22)."""
    return percorrer(cabecas_iniciais, eventos).saldos


def custo_alocado_simulado(
    cabecas_iniciais: int,
    eventos: Iterable[Evento],
    custo_previsto: Decimal,
    quantidade: int,
) -> Decimal:
    """RF28 e RN17: custo que sairia numa venda de `quantidade` cabeças depois de todos os
    eventos do registro, com os previstos até a data somados ao custo ainda não alocado.

    É a mesma conta da venda real: proporcional às cabeças, e a venda do saldo inteiro leva
    todo o custo restante. Nada é gravado (RN29).
    """
    percurso = percorrer(cabecas_iniciais, eventos)
    if quantidade > percurso.cabecas or percurso.cabecas <= 0:
        raise SaldoInsuficiente(0, max(percurso.cabecas, 0))
    custo_livre = percurso.custo_livre + custo_previsto
    if quantidade == percurso.cabecas:
        return _centavos(custo_livre)
    return _centavos(custo_livre * quantidade / percurso.cabecas)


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


# Edição e estorno (RF24, RN05, RN34) -------------------------------------------


class AcimaDoSaldo(ValueError):
    def __init__(self, maximo: int) -> None:
        super().__init__(f"A venda pode ter no máximo {maximo} cabeças.")
        self.maximo = maximo


@dataclass(frozen=True)
class AjusteDeAnimais[A]:
    vincular: list[A]
    desvincular: list[A]


def ajustar_animais[A](
    vinculados: Sequence[A], em_estoque: Sequence[A], quantidade: int
) -> AjusteDeAnimais[A]:
    """RN32 na edição: a venda passa a ter `quantidade` animais.

    Ambas as listas vêm na ordem de cadastro. Para aumentar, entram os primeiros em estoque;
    para diminuir, voltam ao estoque os últimos da venda. Assim a venda continua sendo os
    primeiros animais, como na escolha automática.
    """
    atual = len(vinculados)
    if quantidade > atual + len(em_estoque):
        raise AcimaDoSaldo(atual + len(em_estoque))
    if quantidade >= atual:
        return AjusteDeAnimais(vincular=list(em_estoque[: quantidade - atual]), desvincular=[])
    return AjusteDeAnimais(vincular=[], desvincular=list(vinculados[quantidade:]))
