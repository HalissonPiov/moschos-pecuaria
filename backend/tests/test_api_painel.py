"""Painel de resumo (RF30, RNF05, ADR 0002). Passo 8 do roteiro de aceitação."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from test_api_vendas import HOJE, Fazenda, dia

pytestmark = pytest.mark.db

INICIO_DO_MES = HOJE.replace(day=1)
MES_PASSADO = (INICIO_DO_MES - timedelta(days=1)).isoformat()


def no_mes(data: str) -> bool:
    return date.fromisoformat(data) >= INICIO_DO_MES


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def resumo(fazenda: Fazenda) -> dict:
    resposta = fazenda.get("/summary")
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def test_propriedade_vazia(fazenda: Fazenda) -> None:
    assert resumo(fazenda) == {
        "cabecas_em_estoque": 0,
        "registros_com_saldo": 0,
        "registros_por_status": {
            "em_producao": 0,
            "pronto_para_venda": 0,
            "parcialmente_vendido": 0,
            "vendido": 0,
            "encerrado": 0,
        },
        "custos_do_mes": {"inicio": INICIO_DO_MES.isoformat(), "total": "0", "quantidade": 0},
        "custo_acumulado": "0",
        "margem_liquida": None,
        "margem_parcial": False,
        "custos_por_categoria": [],
        "dias_de_aviso": 7,
        "vencimentos": [],
        "previstos": [],
    }


def test_passo_8_do_roteiro_saldo_custos_do_mes_e_margem(fazenda: Fazenda) -> None:
    """10 cabeças e R$ 5.000; vende 3 (custo alocado R$ 1.500); lança mais R$ 700."""
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(2))
    assert fazenda.vender(lote["id"], despesas="200").status_code == 201
    fazenda.custo(lote["id"], "700")
    outro = fazenda.registro(identificacao="Lote Recria", quantidade=4)

    painel = resumo(fazenda)

    assert painel["cabecas_em_estoque"] == 11  # 7 + 4
    assert painel["registros_com_saldo"] == 2
    assert painel["registros_por_status"]["parcialmente_vendido"] == 1
    assert painel["registros_por_status"]["em_producao"] == 1
    assert painel["custo_acumulado"] == "5700.00"
    assert painel["margem_liquida"] == "12610.00"  # RN21
    assert painel["margem_parcial"] is True  # RN23
    assert painel["custos_por_categoria"] == [{"categoria": "Alimentação", "valor": "5700.00"}]
    # Custos do mês: o de hoje sempre; o de 2 dias atrás só se ainda for este mês.
    esperado = 700 + (5000 if no_mes(dia(2)) else 0)
    assert painel["custos_do_mes"]["total"] == f"{esperado}.00"
    assert painel["custos_do_mes"]["quantidade"] == (2 if no_mes(dia(2)) else 1)
    assert outro["saldo"] == 4


def test_custos_do_mes_deixam_de_fora_mes_passado_e_estornados(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "300", MES_PASSADO)
    fazenda.custo(lote["id"], "120")
    estornado = fazenda.get("/costs").json()[0]
    assert estornado["valor"] == "120.00"
    fazenda.post(f"/costs/{estornado['id']}/estorno", {"motivo": "Lançado em dobro"})
    fazenda.custo(lote["id"], "80")

    painel = resumo(fazenda)

    assert painel["custos_do_mes"] == {
        "inicio": INICIO_DO_MES.isoformat(),
        "total": "80.00",
        "quantidade": 1,
    }
    assert painel["custo_acumulado"] == "380.00"


def test_registro_vendido_entra_na_margem_mas_nao_no_estoque(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)
    fazenda.custo(lote["id"], "300", dia(2))
    assert fazenda.vender(lote["id"], quantidade=3, peso_vivo_kg="1350").status_code == 201

    painel = resumo(fazenda)

    assert (painel["cabecas_em_estoque"], painel["custo_acumulado"]) == (0, "0")
    assert painel["registros_por_status"]["vendido"] == 1
    assert painel["margem_liquida"] == "14010.00"  # 45 @ × 318 − 300
    assert painel["margem_parcial"] is False
    assert painel["custos_por_categoria"] == []


def test_inativo_fica_fora_do_painel(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.api.put(
        f"{fazenda.base}/records/{lote['id']}/ativo",
        json={"ativo": False},
        headers=fazenda.cabecalho,
    )

    assert resumo(fazenda)["cabecas_em_estoque"] == 0


def test_outra_propriedade_nao_ve_o_painel(api: TestClient, fazenda: Fazenda) -> None:
    fazenda.registro()
    ana = Fazenda(api, "ana@exemplo.com")

    assert resumo(ana)["cabecas_em_estoque"] == 0
    assert api.get(f"{fazenda.base}/summary", headers=ana.cabecalho).status_code == 404
    assert api.get(f"{fazenda.base}/summary").status_code == 401
