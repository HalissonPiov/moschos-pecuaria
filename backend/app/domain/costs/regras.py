"""Regras de custo do registro (RN07, RN10, RN16, RN17)."""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

CENTAVO = Decimal("0.01")


def custo_do_saldo(custo_acumulado: Decimal, custo_alocado: Decimal) -> Decimal:
    """O que ainda não saiu com as vendas: acumulado menos o alocado (RN17)."""
    return custo_acumulado - custo_alocado


def custo_por_cabeca(
    custo_acumulado: Decimal, custo_alocado: Decimal, saldo: int
) -> Decimal | None:
    """Custo do saldo dividido pelas cabeças no saldo; sem saldo, não há custo por cabeça."""
    if saldo <= 0:
        return None
    valor = custo_do_saldo(custo_acumulado, custo_alocado) / saldo
    return valor.quantize(CENTAVO, rounding=ROUND_HALF_UP)


def compra_realizada(data_compra: date, hoje: date) -> bool:
    """RN10: a compra já aconteceu. Compra futura é custo previsto (RN11, pacote A6)."""
    return data_compra <= hoje
