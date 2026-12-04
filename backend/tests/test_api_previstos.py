"""A6: custos previstos, edição, cancelamento e confirmação.

RF14, RN05, RN10, RN11, RN17, RF15, RNF05 e ADR 0002. Passo 13 do roteiro de aceitação.
"""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from test_api_vendas import HOJE, Fazenda, dia

from app.infrastructure.database.models import Custo

pytestmark = pytest.mark.db


def em(dias: int) -> str:
    return (HOJE + timedelta(days=dias)).isoformat()


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def categoria(fazenda: Fazenda, nome: str = "Alimentação") -> int:
    return next(c["id"] for c in fazenda.get("/categories").json() if c["nome"] == nome)


def prever(fazenda: Fazenda, registro_id: int, valor="300", data=None, **dados: object):
    return fazenda.post(
        "/planned-costs",
        {
            "registro_id": registro_id,
            "categoria_id": categoria(fazenda),
            "descricao": "Sal mineral",
            "valor": valor,
            "data_prevista": data or em(10),
            **dados,
        },
    )


def confirmar(fazenda: Fazenda, custo_id: int, valor="320", data=None, pagamento=None):
    return fazenda.post(
        f"/planned-costs/{custo_id}/confirmacao",
        {
            "valor": valor,
            "data_compra": data or dia(0),
            "pagamento": pagamento or {"situacao": "pago"},
        },
    )


def editar(fazenda: Fazenda, custo_id: int, **dados: object):
    corpo = {
        "descricao": "Sal proteinado",
        "valor": "350",
        "categoria_id": categoria(fazenda),
        "data_prevista": em(15),
        **dados,
    }
    return fazenda.api.patch(
        f"{fazenda.base}/planned-costs/{custo_id}", json=corpo, headers=fazenda.cabecalho
    )


# Roteiro de aceitação (escopo, seção 6, passo 13) ------------------------------


def test_previsto_nao_entra_no_custo_ate_ser_confirmado(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(2))

    resposta = prever(fazenda, lote["id"], fornecedor="Agropecuária Ponte Nova")

    assert resposta.status_code == 201, resposta.text
    previsto = resposta.json()
    assert previsto["natureza"] == "previsto"
    assert previsto["data_compra"] == em(10)
    assert previsto["situacao_pagamento"] is None
    assert previsto["fornecedor"] == "Agropecuária Ponte Nova"
    # RN11: o previsto não compõe o custo acumulado nem aparece entre os realizados.
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "5000.00"
    assert [c["descricao"] for c in fazenda.get("/costs").json()] == ["Ração"]
    assert [c["id"] for c in fazenda.get("/planned-costs").json()] == [previsto["id"]]

    confirmado = confirmar(fazenda, previsto["id"])

    assert confirmado.status_code == 200, confirmado.text
    custo = confirmado.json()
    assert (custo["natureza"], custo["valor"], custo["data_compra"]) == (
        "realizado",
        "320.00",
        dia(0),
    )
    assert (custo["situacao_pagamento"], custo["data_pagamento"]) == ("pago", dia(0))
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "5320.00"
    assert fazenda.get("/planned-costs").json() == []
    assert len(fazenda.get("/costs").json()) == 2


def test_confirmacao_recalcula_o_custo_alocado(fazenda: Fazenda) -> None:
    """RN17 e ADR 0004: 10 cabeças, R$ 5.000, vendem-se 3 ontem.

    Confirmado com data de hoje, o previsto fica todo no saldo: R$ 600 por cabeça. Com data
    de antes da venda, ele entra no custo alocado da venda: (5.700 × 3 ÷ 10) = R$ 1.710.
    """
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(3))
    assert fazenda.vender(lote["id"]).status_code == 201
    hoje = prever(fazenda, lote["id"], valor="650").json()
    antes = prever(fazenda, lote["id"], valor="650").json()

    confirmar(fazenda, hoje["id"], valor="700", data=dia(0))
    depois_da_venda = fazenda.detalhe(lote["id"])
    fazenda.post(f"/costs/{hoje['id']}/estorno")
    confirmar(fazenda, antes["id"], valor="700", data=dia(2))
    antes_da_venda = fazenda.detalhe(lote["id"])

    assert depois_da_venda["custo_acumulado"] == "5700.00"
    assert depois_da_venda["custo_alocado"] == "1500.00"
    assert depois_da_venda["custo_por_cabeca"] == "600.00"
    assert antes_da_venda["custo_alocado"] == "1710.00"
    assert antes_da_venda["custo_por_cabeca"] == "570.00"


def test_confirmar_a_pagar_exige_vencimento(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    previsto = prever(fazenda, lote["id"]).json()

    sem = confirmar(fazenda, previsto["id"], pagamento={"situacao": "a_pagar"})
    com = confirmar(
        fazenda, previsto["id"], pagamento={"situacao": "a_pagar", "data_vencimento": em(20)}
    )

    assert (sem.status_code, sem.json()["campo"]) == (422, "data_vencimento")
    assert com.status_code == 200
    assert (com.json()["situacao_pagamento"], com.json()["data_vencimento"]) == (
        "a_pagar",
        em(20),
    )


# Validação (RN10, RN11) ---------------------------------------------------------


@pytest.mark.parametrize("data", [dia(0), dia(5)])
def test_previsto_exige_data_futura(fazenda: Fazenda, data: str) -> None:
    lote = fazenda.registro()

    resposta = prever(fazenda, lote["id"], data=data)

    assert (resposta.status_code, resposta.json()["campo"]) == (422, "data_prevista")
    assert fazenda.get("/planned-costs").json() == []


def test_confirmacao_nao_aceita_data_futura(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    previsto = prever(fazenda, lote["id"]).json()

    resposta = confirmar(fazenda, previsto["id"], data=em(1))

    assert (resposta.status_code, resposta.json()["campo"]) == (422, "data_compra")
    assert fazenda.get("/planned-costs").json()[0]["natureza"] == "previsto"


def test_previsto_recusa_registro_inativo_e_categoria_inativa(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.api.put(
        f"{fazenda.base}/categories/{categoria(fazenda)}/ativa",
        json={"ativa": False},
        headers=fazenda.cabecalho,
    )
    assert prever(fazenda, lote["id"]).status_code == 409

    outro = fazenda.registro(identificacao="Lote Bezerros")
    fazenda.api.put(
        f"{fazenda.base}/categories/{categoria(fazenda)}/ativa",
        json={"ativa": True},
        headers=fazenda.cabecalho,
    )
    fazenda.api.put(
        f"{fazenda.base}/records/{outro['id']}/ativo",
        json={"ativo": False},
        headers=fazenda.cabecalho,
    )
    assert prever(fazenda, outro["id"]).status_code == 409


# Edição e cancelamento ----------------------------------------------------------


def test_edita_o_previsto(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    previsto = prever(fazenda, lote["id"]).json()

    resposta = editar(fazenda, previsto["id"])
    passada = editar(fazenda, previsto["id"], data_prevista=dia(0))

    assert resposta.status_code == 200, resposta.text
    editado = resposta.json()
    assert (editado["descricao"], editado["valor"], editado["data_compra"]) == (
        "Sal proteinado",
        "350.00",
        em(15),
    )
    assert (passada.status_code, passada.json()["campo"]) == (422, "data_prevista")


def test_cancelado_sai_da_lista_e_nao_muda_mais(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    previsto = prever(fazenda, lote["id"]).json()

    cancelado = fazenda.post(f"/planned-costs/{previsto['id']}/cancelamento")

    assert cancelado.status_code == 200
    assert cancelado.json()["estornado_em"] is not None
    assert fazenda.get("/planned-costs").json() == []
    historico = fazenda.get("/planned-costs", params={"incluir_cancelados": True}).json()
    assert [c["id"] for c in historico] == [previsto["id"]]
    assert fazenda.post(f"/planned-costs/{previsto['id']}/cancelamento").status_code == 409
    assert confirmar(fazenda, previsto["id"]).status_code == 409
    assert editar(fazenda, previsto["id"]).status_code == 409


def test_lista_do_mais_proximo_ao_mais_distante(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    distante = prever(fazenda, lote["id"], data=em(40)).json()
    proximo = prever(fazenda, lote["id"], data=em(3)).json()

    ids = [c["id"] for c in fazenda.get("/planned-costs").json()]

    assert ids == [proximo["id"], distante["id"]]


def test_lote_vendido_so_permite_cancelar_o_previsto(fazenda: Fazenda) -> None:
    """RN05: depois da venda total não se lança nem confirma; cancelar não muda o resultado."""
    lote = fazenda.registro(quantidade=3)
    fazenda.custo(lote["id"], "100", dia(2))
    previsto = prever(fazenda, lote["id"]).json()
    assert fazenda.vender(lote["id"]).status_code == 201

    assert prever(fazenda, lote["id"]).status_code == 409
    assert confirmar(fazenda, previsto["id"]).status_code == 409
    assert editar(fazenda, previsto["id"]).status_code == 409
    assert fazenda.get("/planned-costs").json()[0]["bloqueado"] is True
    assert fazenda.post(f"/planned-costs/{previsto['id']}/cancelamento").status_code == 200


def test_rotas_de_realizado_e_de_previsto_nao_se_misturam(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "100")
    realizado = fazenda.get("/costs").json()[0]
    previsto = prever(fazenda, lote["id"]).json()

    assert fazenda.post(f"/costs/{previsto['id']}/estorno").status_code == 404
    assert (
        fazenda.api.put(
            f"{fazenda.base}/costs/{previsto['id']}/pagamento",
            json={"situacao": "pago"},
            headers=fazenda.cabecalho,
        ).status_code
        == 404
    )
    assert confirmar(fazenda, realizado["id"]).status_code == 404
    assert fazenda.post(f"/planned-costs/{realizado['id']}/cancelamento").status_code == 404


# Resumo (RF30) -------------------------------------------------------------------


def test_resumo_mostra_os_previstos_dos_proximos_30_dias(
    fazenda: Fazenda, session: Session
) -> None:
    lote = fazenda.registro()
    perto = prever(fazenda, lote["id"], data=em(5)).json()
    prever(fazenda, lote["id"], data=em(45))
    atrasado = prever(fazenda, lote["id"], data=em(1)).json()
    # O previsto chegou à data: espera a confirmação.
    session.get(Custo, atrasado["id"]).data_compra = HOJE - timedelta(days=2)
    session.flush()

    previstos = fazenda.get("/summary").json()["previstos"]

    assert [(p["custo_id"], p["a_confirmar"]) for p in previstos] == [
        (atrasado["id"], True),
        (perto["id"], False),
    ]
    assert previstos[1]["categoria"] == "Alimentação"
    assert previstos[1]["registro"] == "Lote Safra 25"


# Isolamento (RNF05, ADR 0002) ----------------------------------------------------


def test_previstos_de_outra_propriedade(api: TestClient) -> None:
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    lote_da_ana = ana.registro()
    previsto_da_ana = prever(ana, lote_da_ana["id"]).json()

    assert joao.get("/planned-costs").json() == []
    assert confirmar(joao, previsto_da_ana["id"]).status_code == 404
    assert editar(joao, previsto_da_ana["id"]).status_code == 404
    assert joao.post(f"/planned-costs/{previsto_da_ana['id']}/cancelamento").status_code == 404
    resposta = prever(joao, lote_da_ana["id"])
    assert (resposta.status_code, resposta.json()["campo"]) == (422, "registro_id")
    assert api.get(f"/properties/{ana.id}/planned-costs", headers=joao.cabecalho).status_code == 404
