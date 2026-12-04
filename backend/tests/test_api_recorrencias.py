"""A7: custos recorrentes, previsto seguinte, pular, alterar e encerrar.

RF13, RN05, RN11, RN14, RNF05 e ADR 0002. Passo 14 do roteiro de aceitação.
"""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from test_api_previstos import categoria, confirmar, em, prever
from test_api_vendas import HOJE, Fazenda, dia

from app.domain.costs.enums import Periodicidade
from app.domain.costs.regras import proxima_data

pytestmark = pytest.mark.db


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def mensal(data: date | str, vezes: int = 1) -> str:
    atual = date.fromisoformat(data) if isinstance(data, str) else data
    for _ in range(vezes):
        atual = proxima_data(atual, Periodicidade.MENSAL)
    return atual.isoformat()


def comprar(fazenda: Fazenda, registro_id: int, recorrencia: dict | None, valor="400", data=None):
    item = {
        "registro_id": registro_id,
        "categoria_id": categoria(fazenda),
        "descricao": "Sal mineral",
        "valor": valor,
    }
    if recorrencia is not None:
        item["recorrencia"] = recorrencia
    return fazenda.post("/purchases", {"data_compra": data or dia(0), "itens": [item]})


def previstos(fazenda: Fazenda, **params: object) -> list[dict]:
    return fazenda.get("/planned-costs", params=params).json()


def recorrencias(fazenda: Fazenda, **params: object) -> list[dict]:
    return fazenda.get("/recurrences", params=params).json()


def alterar(fazenda: Fazenda, recorrencia_id: int, valor="450", periodicidade="mensal"):
    return fazenda.api.patch(
        f"{fazenda.base}/recurrences/{recorrencia_id}",
        json={"valor": valor, "periodicidade": periodicidade},
        headers=fazenda.cabecalho,
    )


def encerrar(fazenda: Fazenda, recorrencia_id: int):
    return fazenda.post(f"/recurrences/{recorrencia_id}/encerramento")


# Roteiro de aceitação (escopo, seção 6, passo 14) ------------------------------


def test_compra_mensal_gera_um_previsto_por_vez_ate_encerrar(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    compra = comprar(fazenda, lote["id"], {"periodicidade": "mensal"})

    assert compra.status_code == 201, compra.text
    realizado = compra.json()[0]
    assert (realizado["natureza"], realizado["periodicidade"]) == ("realizado", "mensal")
    assert realizado["recorrencia_id"] is not None
    assert realizado["situacao_previsto"] is None
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "400.00"
    # RF13: o previsto do mês seguinte vai para A confirmar, sem entrar no custo (RN11).
    [primeiro] = previstos(fazenda)
    assert (primeiro["descricao"], primeiro["valor"], primeiro["data_compra"]) == (
        "Sal mineral",
        "400.00",
        mensal(HOJE),
    )
    assert (primeiro["recorrencia_id"], primeiro["periodicidade"]) == (
        realizado["recorrencia_id"],
        "mensal",
    )
    assert primeiro["situacao_previsto"] == "pendente"
    [recorrencia] = recorrencias(fazenda)
    assert (recorrencia["proxima_data"], recorrencia["previsto_id"]) == (
        mensal(HOJE),
        primeiro["id"],
    )

    # RN14: confirmado o previsto, o do outro mês aparece.
    assert confirmar(fazenda, primeiro["id"], valor="400").status_code == 200
    [segundo] = previstos(fazenda)
    assert segundo["data_compra"] == mensal(HOJE, 2)
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "800.00"

    # Encerrada, nenhum previsto novo surge; o pendente sai junto (decidido em 04/12).
    encerrada = encerrar(fazenda, recorrencia["id"])
    assert encerrada.status_code == 200, encerrada.text
    assert (encerrada.json()["ativa"], encerrada.json()["encerrada_em"]) == (False, dia(0))
    assert encerrada.json()["previsto_id"] is None
    assert previstos(fazenda) == []
    historico = previstos(fazenda, incluir_cancelados=True)
    assert [(p["id"], p["situacao_previsto"]) for p in historico] == [(segundo["id"], "encerrado")]
    assert recorrencias(fazenda) == []
    assert len(recorrencias(fazenda, incluir_encerradas=True)) == 1
    # O que já foi confirmado continua no custo.
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "800.00"


# Criação (RF13) ---------------------------------------------------------------------


def test_proxima_data_informada_na_compra(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    resposta = comprar(fazenda, lote["id"], {"periodicidade": "semanal", "proxima_data": em(3)})

    assert resposta.status_code == 201, resposta.text
    [previsto] = previstos(fazenda)
    assert (previsto["data_compra"], previsto["periodicidade"]) == (em(3), "semanal")


@pytest.mark.parametrize("proxima", [dia(0), dia(1)])
def test_proxima_data_precisa_ser_depois_da_compra(fazenda: Fazenda, proxima: str) -> None:
    lote = fazenda.registro()

    resposta = comprar(fazenda, lote["id"], {"periodicidade": "mensal", "proxima_data": proxima})

    assert (resposta.status_code, resposta.json()["campo"]) == (422, "proxima_data")
    # A compra inteira é recusada: nada é gravado.
    assert fazenda.get("/costs").json() == []
    assert recorrencias(fazenda) == []


def test_compra_antiga_pode_gerar_previsto_que_ja_chegou_a_data(fazenda: Fazenda) -> None:
    """Compra de 40 dias atrás, mensal: o primeiro previsto já espera a confirmação."""
    lote = fazenda.registro()

    resposta = comprar(fazenda, lote["id"], {"periodicidade": "mensal"}, data=dia(40))

    assert resposta.status_code == 201, resposta.text
    assert previstos(fazenda)[0]["data_compra"] == mensal(dia(40))


def test_compra_sem_recorrencia_nao_gera_previsto(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    compra = comprar(fazenda, lote["id"], None).json()[0]

    assert (compra["recorrencia_id"], compra["periodicidade"]) == (None, None)
    assert previstos(fazenda) == []


def test_previsto_recorrente_e_o_primeiro_da_recorrencia(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    resposta = prever(fazenda, lote["id"], data=em(10), periodicidade="trimestral")

    assert resposta.status_code == 201, resposta.text
    previsto = resposta.json()
    assert previsto["periodicidade"] == "trimestral"
    assert [p["id"] for p in previstos(fazenda)] == [previsto["id"]]
    [recorrencia] = recorrencias(fazenda)
    assert (recorrencia["proxima_data"], recorrencia["previsto_id"]) == (em(10), previsto["id"])
    assert recorrencia["fornecedor"] is None

    assert confirmar(fazenda, previsto["id"]).status_code == 200
    seguinte = previstos(fazenda)[0]
    # A próxima conta da data prevista, não da data em que foi confirmado.
    assert (
        seguinte["data_compra"]
        == proxima_data(date.fromisoformat(em(10)), Periodicidade.TRIMESTRAL).isoformat()
    )
    # O valor do seguinte é o da recorrência, não o confirmado (R$ 320).
    assert seguinte["valor"] == "300.00"


# Pular (RN14) -----------------------------------------------------------------------


def test_pular_gera_o_seguinte_e_nao_entra_no_custo(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    [primeiro] = previstos(fazenda)

    resposta = fazenda.post(f"/planned-costs/{primeiro['id']}/pulo")

    assert resposta.status_code == 200, resposta.text
    pulo = resposta.json()
    assert pulo["pulado"]["situacao_previsto"] == "pulado"
    assert pulo["seguinte"]["data_compra"] == mensal(HOJE, 2)
    assert [p["id"] for p in previstos(fazenda)] == [pulo["seguinte"]["id"]]
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "400.00"
    # O pulado não muda mais.
    assert fazenda.post(f"/planned-costs/{primeiro['id']}/pulo").status_code == 409
    assert confirmar(fazenda, primeiro["id"]).status_code == 409


def test_previsto_avulso_nao_e_pulado(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    avulso = prever(fazenda, lote["id"]).json()

    resposta = fazenda.post(f"/planned-costs/{avulso['id']}/pulo")

    assert resposta.status_code == 409
    assert "Cancele" in resposta.json()["detail"]


def test_previsto_de_recorrencia_ativa_nao_e_cancelado(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    [previsto] = previstos(fazenda)

    resposta = fazenda.post(f"/planned-costs/{previsto['id']}/cancelamento")

    assert resposta.status_code == 409
    assert "Pular desta vez" in resposta.json()["detail"]


def test_situacoes_do_historico(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    avulso = prever(fazenda, lote["id"], data=em(2)).json()
    fazenda.post(f"/planned-costs/{avulso['id']}/cancelamento")
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    [recorrente] = previstos(fazenda)
    fazenda.post(f"/planned-costs/{recorrente['id']}/pulo")
    [recorrencia] = recorrencias(fazenda)
    encerrar(fazenda, recorrencia["id"])

    historico = previstos(fazenda, incluir_cancelados=True)

    assert [p["situacao_previsto"] for p in historico] == ["cancelado", "pulado", "encerrado"]


# Alterar e encerrar (RN14) -------------------------------------------------------


def test_alterar_valor_muda_o_pendente_e_as_proximas_nunca_os_realizados(
    fazenda: Fazenda,
) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    [recorrencia] = recorrencias(fazenda)

    resposta = alterar(fazenda, recorrencia["id"], valor="450", periodicidade="bimestral")

    assert resposta.status_code == 200, resposta.text
    assert (resposta.json()["valor"], resposta.json()["periodicidade"]) == ("450.00", "bimestral")
    [pendente] = previstos(fazenda)
    # A data do pendente fica; o valor muda.
    assert (pendente["valor"], pendente["data_compra"]) == ("450.00", mensal(HOJE))
    assert [c["valor"] for c in fazenda.get("/costs").json()] == ["400.00"]
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "400.00"

    confirmar(fazenda, pendente["id"], valor="450")
    [seguinte] = previstos(fazenda)
    assert (seguinte["valor"], seguinte["periodicidade"]) == ("450.00", "bimestral")
    assert (
        seguinte["data_compra"]
        == proxima_data(date.fromisoformat(mensal(HOJE)), Periodicidade.BIMESTRAL).isoformat()
    )


def test_recorrencia_encerrada_nao_muda_mais(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    [recorrencia] = recorrencias(fazenda)
    encerrar(fazenda, recorrencia["id"])

    assert encerrar(fazenda, recorrencia["id"]).status_code == 409
    assert alterar(fazenda, recorrencia["id"]).status_code == 409


def test_alterar_valida_os_dados(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    [recorrencia] = recorrencias(fazenda)

    assert alterar(fazenda, recorrencia["id"], valor="0").status_code == 422
    assert alterar(fazenda, recorrencia["id"], periodicidade="diaria").status_code == 422
    assert fazenda.post(f"/recurrences/{recorrencia['id'] + 999}/encerramento").status_code == 404


def test_lista_as_recorrencias_do_registro(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    outro = fazenda.registro(identificacao="Lote Seca 26")
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"})
    comprar(fazenda, outro["id"], {"periodicidade": "semanal"})

    do_lote = recorrencias(fazenda, registro_id=lote["id"])

    assert [(r["registro"], r["periodicidade"]) for r in do_lote] == [("Lote Safra 25", "mensal")]
    assert do_lote[0]["categoria"] == "Alimentação"
    # Todas, da próxima data à mais distante.
    assert [r["periodicidade"] for r in recorrencias(fazenda)] == ["semanal", "mensal"]


def test_venda_total_encerra_as_recorrencias_do_registro(fazenda: Fazenda) -> None:
    """Decidido em 04/12: o lote vendido não recebe mais custos (RN05)."""
    lote = fazenda.registro(quantidade=3)
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"}, data=dia(2))

    assert fazenda.vender(lote["id"]).status_code == 201

    assert recorrencias(fazenda) == []
    [encerrada] = recorrencias(fazenda, incluir_encerradas=True)
    assert encerrada["encerrada_em"] == dia(0)
    assert previstos(fazenda) == []
    assert previstos(fazenda, incluir_cancelados=True)[0]["situacao_previsto"] == "encerrado"


def test_venda_parcial_mantem_as_recorrencias(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"periodicidade": "mensal"}, data=dia(2))

    assert fazenda.vender(lote["id"], quantidade=3).status_code == 201

    assert len(recorrencias(fazenda)) == 1
    assert len(previstos(fazenda)) == 1


# Isolamento (RNF05, ADR 0002) ----------------------------------------------------


def test_recorrencias_de_outra_propriedade(api: TestClient) -> None:
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    lote_da_ana = ana.registro()
    comprar(ana, lote_da_ana["id"], {"periodicidade": "mensal"})
    [recorrencia] = recorrencias(ana)
    [previsto] = previstos(ana)

    assert recorrencias(joao) == []
    assert alterar(joao, recorrencia["id"]).status_code == 404
    assert encerrar(joao, recorrencia["id"]).status_code == 404
    assert joao.post(f"/planned-costs/{previsto['id']}/pulo").status_code == 404
    assert api.get(f"/properties/{ana.id}/recurrences", headers=joao.cabecalho).status_code == 404
    assert recorrencias(ana)[0]["valor"] == "400.00"
