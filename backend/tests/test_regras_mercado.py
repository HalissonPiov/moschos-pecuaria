"""Regras de mercado: RN26 a RN28 e RF27."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

import pytest

from app.domain.market.regras import (
    DIAS_PARA_DESATUALIZAR,
    chave,
    comparar_com_cotacao,
    duplicada,
    escolher_referencia,
    idade_da_cotacao,
)

DIA = date(2026, 11, 20)


@dataclass
class Cot:
    data_cotacao: date
    praca: str
    fonte: str
    sub_praca: str = ""
    id: int = 1


def test_chave_ignora_maiusculas_e_espacos():
    assert chave("  Minas   Gerais ") == chave("minas gerais")


def test_duplicada_exige_data_praca_sub_praca_e_fonte_iguais():
    existentes = [Cot(DIA, "Minas Gerais", "Escritório local")]

    assert duplicada(existentes, DIA, "minas gerais", "", "ESCRITÓRIO LOCAL") is existentes[0]
    assert duplicada(existentes, DIA, "Minas Gerais", "", "Frigorífico") is None
    assert duplicada(existentes, DIA, "São Paulo", "", "Escritório local") is None
    assert duplicada(existentes, DIA, "Minas Gerais", "Triângulo", "Escritório local") is None
    assert duplicada(existentes, date(2026, 11, 19), "Minas Gerais", "", "Escritório local") is None


def test_duplicada_na_edicao_ignora_a_propria_cotacao():
    existentes = [Cot(DIA, "Minas Gerais", "Escritório local", "Triângulo Mineiro", id=7)]

    assert (
        duplicada(existentes, DIA, "Minas Gerais", "triângulo  mineiro", "Escritório local", 7)
        is None
    )
    assert duplicada(existentes, DIA, "Minas Gerais", "Triângulo Mineiro", "Escritório local", 8)


def test_referencia_prefere_a_geral_e_cai_para_a_regional():
    geral, regional = Cot(DIA, "Minas Gerais", "A"), Cot(DIA, "Minas Gerais", "A", "Triângulo")

    assert escolher_referencia(geral, regional) is geral
    assert escolher_referencia(None, regional) is regional
    assert escolher_referencia(None, None) is None


@pytest.mark.parametrize(
    ("dias", "desatualizada"),
    [(0, False), (DIAS_PARA_DESATUALIZAR, False), (DIAS_PARA_DESATUALIZAR + 1, True)],
)
def test_idade_avisa_depois_de_7_dias(dias, desatualizada):
    idade = idade_da_cotacao(date.fromordinal(DIA.toordinal() - dias), DIA)

    assert (idade.dias, idade.desatualizada) == (dias, desatualizada)


def test_comparacao_acima_abaixo_e_vazia():
    acima = comparar_com_cotacao(Decimal("318.00"), Decimal("37.78"))
    assert acima is not None
    assert (acima.diferenca, acima.abaixo_do_equilibrio) == (Decimal("280.22"), False)

    abaixo = comparar_com_cotacao(Decimal("300.00"), Decimal("320.50"))
    assert abaixo is not None
    assert (abaixo.diferenca, abaixo.abaixo_do_equilibrio) == (Decimal("-20.50"), True)

    empate = comparar_com_cotacao(Decimal("300.00"), Decimal("300.00"))
    assert empate is not None and not empate.abaixo_do_equilibrio

    assert comparar_com_cotacao(None, Decimal(300)) is None
    assert comparar_com_cotacao(Decimal(300), None) is None
