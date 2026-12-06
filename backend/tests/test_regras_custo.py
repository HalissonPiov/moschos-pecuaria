"""Custo do saldo e por cabeça (RN16, RN17), compra realizada (RN10), previsto (RN11) e recorrência (RN14)."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.costs.enums import Periodicidade
from app.domain.costs.regras import (
    chegou_a_data,
    compra_realizada,
    custo_do_saldo,
    custo_por_cabeca,
    previsto_valido,
    proxima_data,
    situacao_do_previsto,
)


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


def test_previsto_exige_data_futura() -> None:
    """RN11: a compra do previsto ainda não ocorreu."""
    hoje = date(2026, 12, 3)
    assert previsto_valido(date(2026, 12, 4), hoje)
    assert not previsto_valido(date(2026, 12, 3), hoje)
    assert not previsto_valido(date(2026, 12, 1), hoje)


def test_previsto_espera_confirmacao_a_partir_da_data() -> None:
    hoje = date(2026, 12, 3)
    assert chegou_a_data(date(2026, 12, 3), hoje)
    assert chegou_a_data(date(2026, 11, 20), hoje)
    assert not chegou_a_data(date(2026, 12, 4), hoje)


# Recorrência (A7) ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("periodicidade", "esperada"),
    [
        (Periodicidade.SEMANAL, date(2026, 12, 17)),
        (Periodicidade.QUINZENAL, date(2026, 12, 25)),
        (Periodicidade.MENSAL, date(2027, 1, 10)),
        (Periodicidade.BIMESTRAL, date(2027, 2, 10)),
        (Periodicidade.TRIMESTRAL, date(2027, 3, 10)),
        (Periodicidade.SEMESTRAL, date(2027, 6, 10)),
        (Periodicidade.ANUAL, date(2027, 12, 10)),
    ],
)
def test_proxima_data_de_cada_periodicidade(periodicidade: Periodicidade, esperada: date) -> None:
    assert proxima_data(date(2026, 12, 10), periodicidade) == esperada


def test_fim_de_mes_vai_para_o_ultimo_dia_e_o_dia_escorrega() -> None:
    fevereiro = proxima_data(date(2027, 1, 31), Periodicidade.MENSAL)
    assert fevereiro == date(2027, 2, 28)
    assert proxima_data(fevereiro, Periodicidade.MENSAL) == date(2027, 3, 28)
    assert proxima_data(date(2028, 1, 31), Periodicidade.MENSAL) == date(2028, 2, 29)
    assert proxima_data(date(2027, 8, 31), Periodicidade.SEMESTRAL) == date(2028, 2, 29)
    assert proxima_data(date(2028, 2, 29), Periodicidade.ANUAL) == date(2029, 2, 28)


def test_situacao_do_previsto() -> None:
    assert situacao_do_previsto(cancelado=False, recorrente=True, tem_seguinte=False) == "pendente"
    assert situacao_do_previsto(cancelado=True, recorrente=False, tem_seguinte=False) == "cancelado"
    assert situacao_do_previsto(cancelado=True, recorrente=True, tem_seguinte=True) == "pulado"
    assert situacao_do_previsto(cancelado=True, recorrente=True, tem_seguinte=False) == "encerrado"
