"""A13: correção justificada de custos e vendas depois da venda total.

RN05, RN17, RF16, RF24, RNF05 e ADR 0002. Passo 17 do roteiro de aceitação.
"""

import pytest
from fastapi.testclient import TestClient
from test_api_edicao_vendas import editar, estornar
from test_api_previstos import categoria
from test_api_vendas import Fazenda, dia

pytestmark = pytest.mark.db

MOTIVO = "Preço do romaneio lançado errado"


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def vendido(fazenda: Fazenda) -> tuple[dict, dict, dict]:
    """Exemplo da RN17: 10 cabeças, R$ 5.000; vendem-se 3 e depois as 7 restantes."""
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(3))
    primeira = fazenda.vender(lote["id"], data_venda=dia(2)).json()
    ultima = fazenda.vender(lote["id"], quantidade=7, peso_vivo_kg="3150", data_venda=dia(1)).json()
    assert fazenda.detalhe(lote["id"])["status"] == "vendido"
    return lote, primeira, ultima


def correcoes(fazenda: Fazenda, registro_id: int) -> list[dict]:
    resposta = fazenda.get(f"/records/{registro_id}/corrections")
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def custos_do(fazenda: Fazenda, registro_id: int) -> list[dict]:
    return fazenda.get("/costs", params={"registro_id": registro_id}).json()


# Roteiro de aceitação (escopo, seção 6, passo 17) ------------------------------


def test_corrige_o_preco_da_venda_com_justificativa(fazenda: Fazenda) -> None:
    lote, _, ultima = vendido(fazenda)
    corpo = {"quantidade": 7, "peso_vivo_kg": "3150", "data_venda": dia(1)}

    recusa = editar(fazenda, ultima["id"], preco_arroba="330", **corpo)

    assert (recusa.status_code, recusa.json()["campo"]) == (409, "justificativa")
    assert correcoes(fazenda, lote["id"]) == []

    resposta = editar(fazenda, ultima["id"], preco_arroba="330", justificativa=MOTIVO, **corpo)

    assert resposta.status_code == 200, resposta.text
    venda = resposta.json()
    # 105 @ × R$ 330 = R$ 34.650; custo alocado R$ 3.500 (RN17).
    assert (venda["receita"], venda["custo_alocado"]) == ("34650.00", "3500.00")
    assert venda["margem_bruta"] == "31150.00"
    detalhe = fazenda.detalhe(lote["id"])
    assert detalhe["status"] == "vendido"
    assert detalhe["receita"] == str(14310 + 34650) + ".00"
    [correcao] = correcoes(fazenda, lote["id"])
    assert (correcao["entidade"], correcao["entidade_id"], correcao["acao"]) == (
        "venda",
        ultima["id"],
        "edicao",
    )
    assert correcao["justificativa"] == MOTIVO
    assert correcao["autor"] == "Joao"
    assert correcao["valores_anteriores"]["preco_arroba"] == "318.00"
    assert correcao["valores_anteriores"]["quantidade"] == 7


# Vendas ------------------------------------------------------------------------------


def test_estorno_com_justificativa_reabre_o_saldo(fazenda: Fazenda) -> None:
    lote, _, ultima = vendido(fazenda)

    assert estornar(fazenda, ultima["id"]).status_code == 409
    resposta = fazenda.post(f"/sales/{ultima['id']}/estorno", {"justificativa": MOTIVO})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["estornada_em"] is not None
    detalhe = fazenda.detalhe(lote["id"])
    assert (detalhe["status"], detalhe["saldo"]) == ("parcialmente_vendido", 7)
    [correcao] = correcoes(fazenda, lote["id"])
    assert (correcao["acao"], correcao["valores_anteriores"]["custo_alocado"]) == (
        "estorno",
        "3500.00",
    )
    # Com saldo de novo, a outra venda muda sem justificativa.
    assert estornar(fazenda, ultima["id"] - 1).status_code == 200


@pytest.mark.parametrize("motivo", ["", "   ", "curto"])
def test_justificativa_curta_e_recusada(fazenda: Fazenda, motivo: str) -> None:
    _, _, ultima = vendido(fazenda)

    resposta = editar(fazenda, ultima["id"], quantidade=7, justificativa=motivo)

    assert (resposta.status_code, resposta.json()["campo"]) == (409, "justificativa")


def test_fora_da_venda_total_nada_muda(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(3))
    venda = fazenda.vender(lote["id"]).json()

    assert editar(fazenda, venda["id"], preco_arroba="330").status_code == 200
    # A justificativa enviada sem necessidade é ignorada: nada é gravado como correção.
    assert editar(fazenda, venda["id"], justificativa=MOTIVO).status_code == 200
    assert correcoes(fazenda, lote["id"]) == []


# Custos ------------------------------------------------------------------------------


def test_editar_e_estornar_custo_com_justificativa(fazenda: Fazenda) -> None:
    lote, primeira, ultima = vendido(fazenda)
    [custo] = custos_do(fazenda, lote["id"])
    corpo = {"descricao": "Ração", "valor": "5700", "categoria_id": custo["categoria_id"]}

    assert (
        fazenda.api.patch(
            f"{fazenda.base}/costs/{custo['id']}", json=corpo, headers=fazenda.cabecalho
        ).status_code
        == 409
    )
    editado = fazenda.api.patch(
        f"{fazenda.base}/costs/{custo['id']}",
        json={**corpo, "justificativa": MOTIVO},
        headers=fazenda.cabecalho,
    )

    assert editado.status_code == 200, editado.text
    assert editado.json()["valor"] == "5700.00"
    # RN17: o custo alocado das vendas é recalculado (3 de 10, depois as 7 restantes).
    vendas = {v["id"]: v for v in fazenda.get("/sales").json()}
    assert (vendas[primeira["id"]]["custo_alocado"], vendas[ultima["id"]]["custo_alocado"]) == (
        "1710.00",
        "3990.00",
    )

    estornado = fazenda.post(f"/costs/{custo['id']}/estorno", {"justificativa": MOTIVO})
    assert estornado.status_code == 200, estornado.text
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "0.00"

    lista = correcoes(fazenda, lote["id"])
    assert [(c["entidade"], c["acao"]) for c in lista] == [
        ("custo", "estorno"),
        ("custo", "edicao"),
    ]
    assert lista[1]["valores_anteriores"]["valor"] == "5000.00"
    assert lista[0]["valores_anteriores"]["valor"] == "5700.00"


def test_custo_novo_em_lote_vendido_com_justificativa(fazenda: Fazenda) -> None:
    """Decidido em 04/12: lançar custo depois da venda total também é correção."""
    lote, _, _ = vendido(fazenda)
    item = {
        "registro_id": lote["id"],
        "categoria_id": categoria(fazenda),
        "descricao": "Frete esquecido",
        "valor": "300",
    }

    sem = fazenda.post("/purchases", {"data_compra": dia(1), "itens": [item]})
    com = fazenda.post(
        "/purchases", {"data_compra": dia(1), "itens": [item], "justificativa": MOTIVO}
    )
    recorrente = fazenda.post(
        "/purchases",
        {
            "data_compra": dia(1),
            "itens": [{**item, "recorrencia": {"periodicidade": "mensal"}}],
            "justificativa": MOTIVO,
        },
    )

    assert (sem.status_code, sem.json()["campo"]) == (409, "justificativa")
    assert com.status_code == 201, com.text
    assert (recorrente.status_code, recorrente.json()["campo"]) == (409, "recorrencia")
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "5300.00"
    [correcao] = correcoes(fazenda, lote["id"])
    assert (correcao["entidade_id"], correcao["acao"], correcao["valores_anteriores"]) == (
        com.json()[0]["id"],
        "lancamento",
        None,
    )


def test_previsto_continua_travado_no_lote_vendido(fazenda: Fazenda) -> None:
    lote, _, _ = vendido(fazenda)

    resposta = fazenda.post(
        "/planned-costs",
        {
            "registro_id": lote["id"],
            "categoria_id": categoria(fazenda),
            "descricao": "Sal",
            "valor": "100",
            "data_prevista": "2099-01-01",
            "justificativa": MOTIVO,
        },
    )

    assert resposta.status_code == 409


# Isolamento (RNF05, ADR 0002) ----------------------------------------------------


def test_correcoes_de_outra_propriedade(api: TestClient) -> None:
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    lote, _, ultima = vendido(ana)
    editar(ana, ultima["id"], quantidade=7, peso_vivo_kg="3150", justificativa=MOTIVO)

    assert joao.get(f"/records/{lote['id']}/corrections").status_code == 404
    assert editar(joao, ultima["id"], justificativa=MOTIVO).status_code == 404
    assert (
        api.get(f"/properties/{ana.id}/records/{lote['id']}/corrections", headers=joao.cabecalho)
    ).status_code == 404
    assert len(correcoes(ana, lote["id"])) == 1
