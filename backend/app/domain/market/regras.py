"""Mercado: duplicidade, cotação de referência e comparação com o equilíbrio.

RN26 a RN28 e RF27. Funções puras, em Decimal.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Protocol

DIAS_PARA_DESATUALIZAR = 7
"""RN27: acima disso a tela avisa que a cotação de referência pode estar desatualizada."""


def chave(texto: str) -> str:
    """Praça, sub-praça e fonte comparadas sem diferença de maiúsculas e espaços (RN26)."""
    return " ".join(texto.split()).casefold()


class CotacaoLike(Protocol):
    id: int
    data_cotacao: date
    praca: str
    sub_praca: str
    fonte: str


def duplicada[C: CotacaoLike](
    cotacoes: Iterable[C],
    data_cotacao: date,
    praca: str,
    sub_praca: str,
    fonte: str,
    ignorar_id: int | None = None,
) -> C | None:
    """RN26: outra cotação na mesma data, praça, sub-praça e fonte, se houver.

    Na edição, `ignorar_id` é a própria cotação, que não conflita com ela mesma.
    """
    return next(
        (
            c
            for c in cotacoes
            if c.id != ignorar_id
            and c.data_cotacao == data_cotacao
            and chave(c.praca) == chave(praca)
            and chave(c.sub_praca) == chave(sub_praca)
            and chave(c.fonte) == chave(fonte)
        ),
        None,
    )


def escolher_referencia[C](geral: C | None, regional: C | None) -> C | None:
    """RN27 (02/12): a cotação geral da praça; sem nenhuma, a regional mais recente."""
    return geral if geral is not None else regional


@dataclass(frozen=True)
class Idade:
    dias: int
    desatualizada: bool


def idade_da_cotacao(data_cotacao: date, hoje: date) -> Idade:
    """RN27: dias desde a cotação, para o produtor saber se ela está desatualizada."""
    dias = max(0, (hoje - data_cotacao).days)
    return Idade(dias=dias, desatualizada=dias > DIAS_PARA_DESATUALIZAR)


@dataclass(frozen=True)
class Comparacao:
    diferenca: Decimal
    """Cotação menos ponto de equilíbrio, em R$ por arroba."""
    abaixo_do_equilibrio: bool


def comparar_com_cotacao(
    cotacao: Decimal | None, ponto_de_equilibrio: Decimal | None
) -> Comparacao | None:
    """RF27 e RN28: diferença entre a cotação e o equilíbrio; vazia sem um dos dois."""
    if cotacao is None or ponto_de_equilibrio is None:
        return None
    diferenca = cotacao - ponto_de_equilibrio
    return Comparacao(diferenca=diferenca, abaixo_do_equilibrio=diferenca < 0)
