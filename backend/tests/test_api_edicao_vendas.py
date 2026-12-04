"""Editar e estornar vendas (A1): RF24, RN05, RN17, RN32, RN34, RNF05 e ADR 0004."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from test_api_vendas import Fazenda, dia

pytestmark = pytest.mark.db

VENDA = {
    "data_venda": dia(1),
    "quantidade": 3,
    "preco_arroba": "318",
    "peso_vivo_kg": "1350",
}


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def editar(fazenda: Fazenda, venda_id: int, **dados: object):
    return fazenda.api.put(
        f"{fazenda.base}/sales/{venda_id}", json={**VENDA, **dados}, headers=fazenda.cabecalho
    )


def estornar(fazenda: Fazenda, venda_id: int):
    return fazenda.post(f"/sales/{venda_id}/estorno")


def preparar(fazenda: Fazenda, **venda: object) -> tuple[dict, dict]:
    """10 cabeças de 450 kg e R$ 5.000; vende 3 ontem (custo alocado R$ 1.500)."""
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(2))
    resposta = fazenda.vender(lote["id"], **venda)
    assert resposta.status_code == 201, resposta.text
    return lote, resposta.json()


def test_roteiro_estornar_devolve_os_3_animais_e_o_status(fazenda: Fazenda) -> None:
    """Passo do A1 no roteiro de aceitação (escopo, seção 6)."""
    lote, venda = preparar(fazenda)
    assert fazenda.detalhe(lote["id"])["status"] == "parcialmente_vendido"
    assert venda["saldo_apos"] == 7  # RF22: o detalhe mostra o saldo logo depois da venda

    resposta = estornar(fazenda, venda["id"])

    assert resposta.status_code == 200, resposta.text
    estornada = resposta.json()
    assert estornada["estornada_em"] is not None
    assert estornada["animais"] == []
    assert estornada["saldo_apos"] is None
    detalhe = fazenda.detalhe(lote["id"])
    assert (detalhe["saldo"], detalhe["status"]) == (10, "em_producao")
    assert Decimal(detalhe["custo_alocado"]) == Decimal(detalhe["receita"]) == 0
    assert detalhe["margem_liquida"] is None
    assert detalhe["custo_por_cabeca"] == "500.00"
    assert all(animal["situacao"] == "em_estoque" for animal in detalhe["animais"])
    # A venda continua na lista, marcada como estornada.
    assert [v["estornada_em"] is not None for v in fazenda.get("/sales").json()] == [True]


def test_estornar_recalcula_a_venda_seguinte(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(3))
    primeira = fazenda.vender(lote["id"], data_venda=dia(2)).json()
    fazenda.custo(lote["id"], "700", dia(1))
    segunda = fazenda.vender(lote["id"], quantidade=2, data_venda=dia(0)).json()
    assert segunda["custo_alocado"] == "1200.00"  # (3.500 + 700) ÷ 7 × 2

    estornar(fazenda, primeira["id"])

    (ativa,) = [v for v in fazenda.get("/sales").json() if v["estornada_em"] is None]
    assert ativa["custo_alocado"] == "1140.00"  # 5.700 ÷ 10 × 2


def test_editar_preco_e_peso_recalcula_as_margens(fazenda: Fazenda) -> None:
    lote, venda = preparar(fazenda)

    resposta = editar(fazenda, venda["id"], preco_arroba="320", peso_vivo_kg="1380", despesas="100")

    assert resposta.status_code == 200, resposta.text
    editada = resposta.json()
    assert editada["arrobas"] == "46.00"  # 1.380 × 50% ÷ 15
    assert editada["receita"] == "14720.00"
    assert editada["custo_alocado"] == "1500.00"
    assert editada["margem_liquida"] == "13120.00"  # 14.720 − 1.500 − 100
    assert fazenda.detalhe(lote["id"])["margem_liquida"] == "13120.00"


def test_editar_por_arrobas_de_carcaca_e_comprador(fazenda: Fazenda) -> None:
    _, venda = preparar(fazenda)

    editada = editar(
        fazenda, venda["id"], peso_vivo_kg=None, arrobas_carcaca="47.5", comprador="Frigorífico Sul"
    ).json()

    assert (editada["arrobas"], editada["comprador"]) == ("47.50", "Frigorífico Sul")
    assert editada["peso_vivo_kg"] is None


def test_mais_cabecas_entram_os_primeiros_em_estoque(fazenda: Fazenda) -> None:
    lote, venda = preparar(fazenda)

    editada = editar(fazenda, venda["id"], quantidade=5, peso_vivo_kg="2250").json()

    assert editada["animais"] == [1, 2, 3, 4, 5]
    assert editada["custo_alocado"] == "2500.00"  # RN17: 5.000 ÷ 10 × 5
    assert fazenda.detalhe(lote["id"])["saldo"] == 5


def test_menos_cabecas_voltam_os_ultimos_da_venda(fazenda: Fazenda) -> None:
    lote, venda = preparar(fazenda)

    editada = editar(fazenda, venda["id"], quantidade=1, peso_vivo_kg="450").json()

    assert editada["animais"] == [1]
    assert editada["custo_alocado"] == "500.00"
    assert fazenda.detalhe(lote["id"])["saldo"] == 9


def test_quantidade_acima_do_saldo_e_recusada(fazenda: Fazenda) -> None:
    _, venda = preparar(fazenda)

    resposta = editar(fazenda, venda["id"], quantidade=11)

    assert (resposta.status_code, resposta.json()["campo"]) == (422, "quantidade")
    assert "no máximo 10 cabeças" in resposta.json()["detail"]


@pytest.mark.parametrize("data", [dia(-1), dia(60)])
def test_data_futura_ou_antes_da_formacao_e_recusada(fazenda: Fazenda, data: str) -> None:
    _, venda = preparar(fazenda)

    resposta = editar(fazenda, venda["id"], data_venda=data)

    assert (resposta.status_code, resposta.json()["campo"]) == (422, "data_venda")


def test_lote_todo_vendido_fica_travado(fazenda: Fazenda) -> None:
    """RN05: depois da venda total, só a correção justificada (A13) muda os dados."""
    lote, venda = preparar(fazenda, quantidade=10, peso_vivo_kg="4500")
    assert fazenda.detalhe(lote["id"])["status"] == "vendido"

    for resposta in (editar(fazenda, venda["id"], quantidade=10), estornar(fazenda, venda["id"])):
        assert (resposta.status_code, resposta.json()["campo"]) == (409, "justificativa")
        assert "RN05" in resposta.json()["detail"]


def test_venda_estornada_nao_muda_mais(fazenda: Fazenda) -> None:
    _, venda = preparar(fazenda)
    estornar(fazenda, venda["id"])

    assert estornar(fazenda, venda["id"]).status_code == 409
    assert editar(fazenda, venda["id"]).status_code == 409


def test_outra_propriedade_nao_edita_nem_estorna(api: TestClient, fazenda: Fazenda) -> None:
    lote, venda = preparar(fazenda)
    ana = Fazenda(api, "ana@exemplo.com")

    assert editar(ana, venda["id"]).status_code == 404
    assert estornar(ana, venda["id"]).status_code == 404
    assert fazenda.detalhe(lote["id"])["saldo"] == 7
    assert api.post(f"{fazenda.base}/sales/{venda['id']}/estorno").status_code == 401
