"""Status exibido do registro (RN02, ADR 0003) e quantidade de cabeças (RN01)."""

import pytest

from app.domain.herd.enums import ModoRegistro, SituacaoProducao
from app.domain.herd.regras import (
    MAX_CABECAS_POR_REGISTRO,
    StatusRegistro,
    erro_de_quantidade,
    status_do_registro,
    status_manual,
)

EM = SituacaoProducao.EM_PRODUCAO
PRONTO = SituacaoProducao.PRONTO_PARA_VENDA


@pytest.mark.parametrize(
    ("saldo", "tem_venda", "situacao", "esperado"),
    [
        (10, False, EM, StatusRegistro.EM_PRODUCAO),
        (10, False, PRONTO, StatusRegistro.PRONTO_PARA_VENDA),
        (7, True, PRONTO, StatusRegistro.PARCIALMENTE_VENDIDO),
        (7, True, EM, StatusRegistro.PARCIALMENTE_VENDIDO),
        (0, True, PRONTO, StatusRegistro.VENDIDO),
        (0, False, PRONTO, StatusRegistro.ENCERRADO),
        (0, False, EM, StatusRegistro.ENCERRADO),
    ],
)
def test_tabela_da_adr_0003(
    saldo: int, tem_venda: bool, situacao: SituacaoProducao, esperado: StatusRegistro
) -> None:
    assert status_do_registro(saldo, tem_venda, situacao) is esperado


def test_estorno_da_venda_devolve_a_decisao_do_produtor() -> None:
    """Sem venda não estornada, volta a valer o que está gravado (ADR 0003)."""
    assert status_do_registro(7, True, PRONTO) is StatusRegistro.PARCIALMENTE_VENDIDO
    assert status_do_registro(10, False, PRONTO) is StatusRegistro.PRONTO_PARA_VENDA


@pytest.mark.parametrize(
    ("status", "manual"),
    [
        (StatusRegistro.EM_PRODUCAO, True),
        (StatusRegistro.PRONTO_PARA_VENDA, True),
        (StatusRegistro.PARCIALMENTE_VENDIDO, False),
        (StatusRegistro.VENDIDO, False),
        (StatusRegistro.ENCERRADO, False),
    ],
)
def test_so_dois_status_sao_decisao_do_produtor(status: StatusRegistro, manual: bool) -> None:
    assert status_manual(status) is manual


@pytest.mark.parametrize(
    ("modo", "quantidade", "valido"),
    [
        (ModoRegistro.INDIVIDUAL, 1, True),
        (ModoRegistro.INDIVIDUAL, 2, False),
        (ModoRegistro.LOTE, 1, False),
        (ModoRegistro.LOTE, 2, True),
        (ModoRegistro.LOTE, MAX_CABECAS_POR_REGISTRO, True),
        (ModoRegistro.LOTE, MAX_CABECAS_POR_REGISTRO + 1, False),
    ],
)
def test_quantidade_por_modo(modo: ModoRegistro, quantidade: int, valido: bool) -> None:
    assert (erro_de_quantidade(modo, quantidade) is None) is valido
