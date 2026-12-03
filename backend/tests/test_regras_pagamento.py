"""Situação de pagamento e alertas de vencimento (A2: RF15, RN12, RN13)."""

from datetime import date

import pytest

from app.domain.costs.enums import SituacaoPagamento as S
from app.domain.costs.regras import (
    Pagamento,
    PagamentoInvalido,
    dias_para_vencer,
    em_alerta,
    validar_pagamento,
)

COMPRA = date(2026, 11, 10)
HOJE = date(2026, 11, 20)


def test_a_pagar_exige_o_vencimento_e_descarta_a_data_de_pagamento():
    pagamento = validar_pagamento(
        Pagamento(S.A_PAGAR, data_vencimento=date(2026, 12, 10), data_pagamento=HOJE), COMPRA, HOJE
    )

    assert pagamento == Pagamento(S.A_PAGAR, data_vencimento=date(2026, 12, 10))
    with pytest.raises(PagamentoInvalido) as erro:
        validar_pagamento(Pagamento(S.A_PAGAR), COMPRA, HOJE)
    assert erro.value.campo == "data_vencimento"


def test_vencimento_antes_da_compra_e_recusado():
    with pytest.raises(PagamentoInvalido) as erro:
        validar_pagamento(Pagamento(S.A_PAGAR, data_vencimento=date(2026, 11, 9)), COMPRA, HOJE)
    assert erro.value.campo == "data_vencimento"


def test_pago_sem_data_vale_a_data_da_compra():
    assert validar_pagamento(Pagamento(S.PAGO), COMPRA, HOJE).data_pagamento == COMPRA


@pytest.mark.parametrize("pago_em", [date(2026, 11, 21), date(2026, 11, 9)])
def test_pagamento_futuro_ou_antes_da_compra_e_recusado(pago_em: date):
    with pytest.raises(PagamentoInvalido) as erro:
        validar_pagamento(Pagamento(S.PAGO, data_pagamento=pago_em), COMPRA, HOJE)
    assert erro.value.campo == "data_pagamento"


@pytest.mark.parametrize(
    ("vencimento", "dias", "alerta"),
    [
        (date(2026, 11, 18), -2, True),  # vencido
        (HOJE, 0, True),
        (date(2026, 11, 27), 7, True),  # no limite dos 7 dias
        (date(2026, 11, 28), 8, False),
    ],
)
def test_alerta_com_7_dias_de_aviso(vencimento: date, dias: int, alerta: bool):
    assert dias_para_vencer(vencimento, HOJE) == dias
    assert em_alerta(vencimento, HOJE, 7) is alerta


def test_sem_vencimento_nao_ha_alerta_e_zero_dias_so_avisa_no_dia():
    assert em_alerta(None, HOJE, 7) is False
    assert em_alerta(HOJE, HOJE, 0) is True
    assert em_alerta(date(2026, 11, 21), HOJE, 0) is False
