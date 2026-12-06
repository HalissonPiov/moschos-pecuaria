"""A2: situação de pagamento, alertas de vencimento e parâmetros da propriedade.

RF15, RN05, RN12, RN13, RN18, RN27, RNF05 e ADR 0002.
"""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from test_api_vendas import HOJE, Fazenda, dia

pytestmark = pytest.mark.db


def em(dias: int) -> str:
    return (HOJE + timedelta(days=dias)).isoformat()


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def comprar(
    fazenda: Fazenda, registro_id: int, pagamento: dict | None, data: str = dia(0), valor="300"
):
    categoria = next(
        c["id"] for c in fazenda.get("/categories").json() if c["nome"] == "Alimentação"
    )
    item = {
        "registro_id": registro_id,
        "categoria_id": categoria,
        "descricao": "Ração",
        "valor": valor,
    }
    if pagamento is not None:
        item["pagamento"] = pagamento
    return fazenda.post("/purchases", {"data_compra": data, "itens": [item]})


def pagar(fazenda: Fazenda, custo_id: int, **dados: object):
    return fazenda.api.put(
        f"{fazenda.base}/costs/{custo_id}/pagamento", json=dados, headers=fazenda.cabecalho
    )


def test_compra_a_pagar_e_paga(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    (a_pagar,) = comprar(
        fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": em(10)}
    ).json()
    (pago,) = comprar(fazenda, lote["id"], {"situacao": "pago"}, data=dia(3)).json()
    (sem,) = comprar(fazenda, lote["id"], None).json()

    assert (a_pagar["situacao_pagamento"], a_pagar["data_vencimento"]) == ("a_pagar", em(10))
    assert a_pagar["data_pagamento"] is None
    # "Pago" sem data vale a data da compra.
    assert (pago["situacao_pagamento"], pago["data_pagamento"]) == ("pago", dia(3))
    assert sem["situacao_pagamento"] is None
    # RN12: a situação de pagamento não muda o custo acumulado.
    assert fazenda.detalhe(lote["id"])["custo_acumulado"] == "900.00"


@pytest.mark.parametrize(
    ("pagamento", "campo"),
    [
        ({"situacao": "a_pagar"}, "data_vencimento"),
        ({"situacao": "a_pagar", "data_vencimento": dia(1)}, "data_vencimento"),
        ({"situacao": "pago", "data_pagamento": em(1)}, "data_pagamento"),
    ],
)
def test_pagamento_invalido_na_compra(fazenda: Fazenda, pagamento: dict, campo: str) -> None:
    lote = fazenda.registro()

    resposta = comprar(fazenda, lote["id"], pagamento)

    assert (resposta.status_code, resposta.json()["campo"]) == (422, campo)
    assert fazenda.get("/costs").json() == []


def test_marcar_como_pago_e_voltar_para_a_pagar(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    (custo,) = comprar(
        fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": em(3)}
    ).json()

    pago = pagar(fazenda, custo["id"], situacao="pago", data_pagamento=dia(0))
    assert pago.status_code == 200, pago.text
    assert (pago.json()["situacao_pagamento"], pago.json()["data_pagamento"]) == ("pago", dia(0))
    assert pago.json()["data_vencimento"] == em(3)  # o vencimento fica no histórico

    de_volta = pagar(fazenda, custo["id"], situacao="a_pagar", data_vencimento=em(5)).json()
    assert (de_volta["situacao_pagamento"], de_volta["data_pagamento"]) == ("a_pagar", None)


def test_custo_sem_situacao_pode_ser_informado_e_estornado_nao(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    (custo,) = comprar(fazenda, lote["id"], None).json()

    assert pagar(fazenda, custo["id"], situacao="pago").json()["situacao_pagamento"] == "pago"
    fazenda.post(f"/costs/{custo['id']}/estorno")
    assert pagar(fazenda, custo["id"], situacao="pago").status_code == 409


def test_lote_vendido_ainda_aceita_o_pagamento(fazenda: Fazenda) -> None:
    """O boleto pode ser pago depois da venda total: o valor do custo não muda (RN05, RN12)."""
    lote = fazenda.registro(quantidade=3)
    (custo,) = comprar(
        fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": em(5)}, data=dia(2)
    ).json()
    assert fazenda.vender(lote["id"], quantidade=3, peso_vivo_kg="1350").status_code == 201

    assert pagar(fazenda, custo["id"], situacao="pago").status_code == 200


def test_resumo_lista_os_vencimentos_dentro_dos_dias_de_aviso(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": dia(0)}, data=dia(5))
    comprar(fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": em(7)}, valor="200")
    comprar(fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": em(8)}, valor="100")
    comprar(fazenda, lote["id"], {"situacao": "pago"})

    resumo = fazenda.get("/summary").json()

    assert resumo["dias_de_aviso"] == 7
    assert [(v["valor"], v["dias_para_vencer"]) for v in resumo["vencimentos"]] == [
        ("300.00", 0),
        ("200.00", 7),
    ]
    assert resumo["vencimentos"][0]["registro"] == "Lote Safra 25"


def test_parametros_mudam_alerta_rendimento_e_praca(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    comprar(fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": em(10)})

    resposta = fazenda.api.put(
        f"{fazenda.base}/parametros",
        json={
            "rendimento_carcaca_pct": "52",
            "praca_padrao": "  Triângulo   Mineiro ",
            "dias_alerta_vencimento": 15,
        },
        headers=fazenda.cabecalho,
    )

    assert resposta.status_code == 200, resposta.text
    propriedade = resposta.json()
    assert (
        propriedade["rendimento_carcaca_pct"],
        propriedade["praca_padrao"],
        propriedade["dias_alerta_vencimento"],
    ) == ("52.00", "Triângulo Mineiro", 15)
    # RN13: com 15 dias de aviso, o vencimento em 10 dias entra no Resumo.
    assert len(fazenda.get("/summary").json()["vencimentos"]) == 1
    # RN18: 10 × 450 kg × 52% ÷ 15 = 156 @ no saldo.
    assert fazenda.detalhe(lote["id"])["arrobas_saldo"] == "156.00"
    # RN27: a referência passa a ser a da nova praça.
    assert fazenda.get("/quotes/reference").json()["praca"] == "Triângulo Mineiro"


def test_venda_ja_registrada_guarda_o_rendimento_usado(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    venda = fazenda.vender(lote["id"]).json()

    fazenda.api.put(
        f"{fazenda.base}/parametros",
        json={
            "rendimento_carcaca_pct": "55",
            "praca_padrao": "Minas Gerais",
            "dias_alerta_vencimento": 7,
        },
        headers=fazenda.cabecalho,
    )

    (mesma,) = fazenda.get("/sales").json()
    assert (mesma["rendimento_pct"], mesma["arrobas"]) == (venda["rendimento_pct"], "45.00")


@pytest.mark.parametrize(
    "dados",
    [
        {"rendimento_carcaca_pct": "0"},
        {"rendimento_carcaca_pct": "100.5"},
        {"praca_padrao": "   "},
        {"dias_alerta_vencimento": -1},
        {"dias_alerta_vencimento": 91},
    ],
)
def test_parametros_invalidos(fazenda: Fazenda, dados: dict) -> None:
    corpo = {
        "rendimento_carcaca_pct": "50",
        "praca_padrao": "Minas Gerais",
        "dias_alerta_vencimento": 7,
    }

    resposta = fazenda.api.put(
        f"{fazenda.base}/parametros", json={**corpo, **dados}, headers=fazenda.cabecalho
    )

    assert resposta.status_code == 422


def test_outra_propriedade_nao_paga_nem_altera_parametros(
    api: TestClient, fazenda: Fazenda
) -> None:
    lote = fazenda.registro()
    (custo,) = comprar(
        fazenda, lote["id"], {"situacao": "a_pagar", "data_vencimento": em(3)}
    ).json()
    ana = Fazenda(api, "ana@exemplo.com")

    assert pagar(ana, custo["id"], situacao="pago").status_code == 404
    resposta = api.put(
        f"{fazenda.base}/parametros",
        json={"rendimento_carcaca_pct": "60", "praca_padrao": "SP", "dias_alerta_vencimento": 3},
        headers=ana.cabecalho,
    )
    assert resposta.status_code == 404
    assert (
        api.get(fazenda.base, headers=fazenda.cabecalho).json()["rendimento_carcaca_pct"] == "50.00"
    )
    assert ana.get("/summary").json()["vencimentos"] == []
