"""Custo do saldo e custo por cabeça (RN16, RN17) e compra realizada (RN10)."""

from datetime import date
from decimal import Decimal

from app.domain.costs.regras import compra_realizada, custo_do_saldo, custo_por_cabeca


def test_exemplo_da_rn17() -> None:
    """10 cabeças, R$ 5.000; vendem-se 3 (R$ 1.500 alocados); mais R$ 700: R$ 600 por cabeça."""
    assert custo_por_cabeca(Decimal(5000), Decimal(0), 10) == Decimal("500.00")
    assert custo_do_saldo(Decimal(5000), Decimal(1500)) == Decimal(3500)
    assert custo_por_cabeca(Decimal(5700), Decimal(1500), 7) == Decimal("600.00")


def test_sem_saldo_nao_ha_custo_por_cabeca() -> None:
    assert custo_por_cabeca(Decimal(5000), Decimal(5000), 0) is None


def test_custo_por_cabeca_arredonda_para_o_centavo() -> None:
    assert custo_por_cabeca(Decimal(100), Decimal(0), 3) == Decimal("33.33")
    assert custo_por_cabeca(Decimal(200), Decimal(0), 3) == Decimal("66.67")


def test_compra_de_hoje_ou_antes_e_realizada() -> None:
    hoje = date(2026, 11, 20)
    assert compra_realizada(date(2026, 11, 20), hoje)
    assert compra_realizada(date(2026, 1, 1), hoje)
    assert not compra_realizada(date(2026, 11, 21), hoje)
