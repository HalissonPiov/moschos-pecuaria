"""A8: projeção de saídas por mês.

RF19, RN12, RN14, RNF05 e ADR 0002. Passo 15 do roteiro de aceitação.
"""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from test_api_previstos import categoria, confirmar, em, prever
from test_api_recorrencias import comprar, mensal
from test_api_vendas import HOJE, Fazenda, dia

from app.domain.costs.projecao import inicio_do_mes, somar_meses
from app.infrastructure.database.models import Custo

pytestmark = pytest.mark.db


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def mes(data: str | date) -> str:
    valor = date.fromisoformat(data) if isinstance(data, str) else data
    return inicio_do_mes(valor).isoformat()


def projecao(fazenda: Fazenda, **params: object) -> dict:
    resposta = fazenda.get("/cost-projection", params=params)
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def a_pagar(fazenda: Fazenda, registro_id: int, valor: str, vencimento: str) -> int:
    resposta = fazenda.post(
        "/purchases",
        {
            "data_compra": dia(0),
            "itens": [
                {
                    "registro_id": registro_id,
                    "categoria_id": categoria(fazenda),
                    "descricao": "Ração",
                    "valor": valor,
                    "pagamento": {"situacao": "a_pagar", "data_vencimento": vencimento},
                }
            ],
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()[0]["id"]


def total_do_mes(dados: dict, data: str) -> dict:
    return next(m for m in dados["meses"] if m["mes"] == mes(data))


# Roteiro de aceitação (escopo, seção 6, passo 15) ------------------------------


def test_cada_saida_no_seu_mes_e_o_pago_sai_da_projecao(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    # Passo 13: previsto confirmado não entra mais (é realizado e pago).
    confirmado = prever(fazenda, lote["id"]).json()
    confirmar(fazenda, confirmado["id"])
    # Passo 14: recorrência mensal de R$ 400.
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    # Passo 12: compra a pagar que vence em 3 dias.
    conta = a_pagar(fazenda, lote["id"], "1500", em(3))

    dados = projecao(fazenda, meses=6)

    assert len(dados["meses"]) == 6
    assert dados["meses"][0]["mes"] == mes(HOJE)
    tipos = [(s["tipo"], s["data"]) for s in dados["saidas"]]
    assert ("a_pagar", em(3)) in tipos
    assert ("previsto", mensal(HOJE)) in tipos
    assert ("estimado", mensal(HOJE, 2)) in tipos
    assert all(s["custo_id"] != confirmado["id"] for s in dados["saidas"])
    assert total_do_mes(dados, em(3))["a_pagar"] == "1500.00"
    assert total_do_mes(dados, mensal(HOJE))["previsto"] == "400.00"
    assert total_do_mes(dados, mensal(HOJE, 2))["estimado"] == "400.00"
    # Seis meses: o pendente (mês 1) e as estimativas até o mês 5.
    assert dados["total"] == str(1500 + 400 * 5) + ".00"

    resposta = fazenda.api.put(
        f"{fazenda.base}/costs/{conta}/pagamento",
        json={"situacao": "pago"},
        headers=fazenda.cabecalho,
    )
    assert resposta.status_code == 200, resposta.text

    depois = projecao(fazenda, meses=6)
    assert all(s["tipo"] != "a_pagar" for s in depois["saidas"])
    assert depois["total"] == str(400 * 5) + ".00"


# Regras (RF19) ---------------------------------------------------------------------


def test_fora_ficam_pagos_estornados_cancelados_e_sem_situacao(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "100")  # sem situação de pagamento
    comprar(fazenda, lote["id"], None)  # sem situação de pagamento
    estornada = a_pagar(fazenda, lote["id"], "200", em(5))
    fazenda.post(f"/costs/{estornada}/estorno")
    cancelado = prever(fazenda, lote["id"]).json()
    fazenda.post(f"/planned-costs/{cancelado['id']}/cancelamento")

    assert projecao(fazenda)["saidas"] == []
    assert projecao(fazenda)["total"] == "0.00"


def test_atrasados_entram_no_mes_corrente(fazenda: Fazenda, session: Session) -> None:
    lote = fazenda.registro()
    vencida = a_pagar(fazenda, lote["id"], "800", dia(0))
    session.get(Custo, vencida).data_vencimento = HOJE - timedelta(days=60)
    previsto = prever(fazenda, lote["id"], valor="100").json()
    session.get(Custo, previsto["id"]).data_compra = HOJE - timedelta(days=40)
    session.flush()

    dados = projecao(fazenda, meses=2)

    assert dados["meses"][0]["total"] == "900.00"
    assert {(s["tipo"], s["mes"], s["atrasada"]) for s in dados["saidas"]} == {
        ("a_pagar", mes(HOJE), True),
        ("previsto", mes(HOJE), True),
    }


def test_encerrada_nao_e_estimada(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    [recorrencia] = fazenda.get("/recurrences").json()
    fazenda.post(f"/recurrences/{recorrencia['id']}/encerramento")

    assert projecao(fazenda, meses=12)["saidas"] == []


def test_filtra_pelo_registro(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    outro = fazenda.registro(identificacao="Lote Seca 26")
    prever(fazenda, lote["id"], valor="300")
    prever(fazenda, outro["id"], valor="700")

    dados = projecao(fazenda, registro_id=outro["id"])

    assert [(s["registro"], s["valor"]) for s in dados["saidas"]] == [("Lote Seca 26", "700.00")]
    assert dados["total"] == "700.00"


def test_janela_de_meses(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    longe = somar_meses(inicio_do_mes(HOJE), 7).isoformat()
    prever(fazenda, lote["id"], data=longe)

    assert projecao(fazenda)["saidas"] == []
    assert len(projecao(fazenda, meses=12)["saidas"]) == 1
    assert fazenda.get("/cost-projection", params={"meses": 0}).status_code == 422
    assert fazenda.get("/cost-projection", params={"meses": 25}).status_code == 422


# Isolamento (RNF05, ADR 0002) ----------------------------------------------------


def test_projecao_de_outra_propriedade(api: TestClient) -> None:
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    lote_da_ana = ana.registro()
    prever(ana, lote_da_ana["id"])

    assert projecao(joao)["saidas"] == []
    assert projecao(joao, registro_id=lote_da_ana["id"])["saidas"] == []
    assert (
        api.get(f"/properties/{ana.id}/cost-projection", headers=joao.cabecalho).status_code == 404
    )
