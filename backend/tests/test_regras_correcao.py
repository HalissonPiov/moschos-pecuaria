"""Correção justificada (RN05; A13): regras puras."""

import pytest

from app.domain.correcoes.regras import (
    JustificativaObrigatoria,
    exige_justificativa,
    justificativa_valida,
)
from app.domain.herd.regras import StatusRegistro


@pytest.mark.parametrize("status", [s for s in StatusRegistro if s is not StatusRegistro.VENDIDO])
def test_fora_da_venda_total_nao_ha_justificativa(status: StatusRegistro) -> None:
    assert exige_justificativa(status) is False
    assert justificativa_valida(status, None) is None
    assert justificativa_valida(status, "Qualquer motivo informado") is None


def test_venda_total_exige_justificativa() -> None:
    assert exige_justificativa(StatusRegistro.VENDIDO) is True
    for texto in (None, "", "   ", "curto"):
        with pytest.raises(JustificativaObrigatoria):
            justificativa_valida(StatusRegistro.VENDIDO, texto)


def test_justificativa_vem_limpa() -> None:
    texto = justificativa_valida(StatusRegistro.VENDIDO, "  Preço lançado errado no romaneio  ")

    assert texto == "Preço lançado errado no romaneio"
