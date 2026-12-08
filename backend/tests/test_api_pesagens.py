"""Pesagens de cada animal ao longo do tempo (RF08) e o peso atual do saldo (RN24)."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from test_api_vendas import Fazenda, dia

pytestmark = pytest.mark.db


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def pesar(fazenda: Fazenda, registro_id: int, animal_id: int, **dados: object):
    corpo = {"data_pesagem": dia(1), "peso_kg": "500", **dados}
    return fazenda.post(f"/records/{registro_id}/animals/{animal_id}/weighings", corpo)


def pesagens(fazenda: Fazenda, registro_id: int, animal_id: int) -> list[dict]:
    resposta = fazenda.get(f"/records/{registro_id}/animals/{animal_id}/weighings")
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def animal(detalhe: dict, animal_id: int) -> dict:
    return next(a for a in detalhe["animais"] if a["id"] == animal_id)


def test_sem_pesagem_o_peso_atual_e_o_inicial(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    primeiro = fazenda.detalhe(lote["id"])["animais"][0]

    assert primeiro["peso_atual_kg"] == "450.00"
    assert pesagens(fazenda, lote["id"], primeiro["id"]) == []


def test_pesagem_vira_o_peso_atual_e_a_mais_recente_vale(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    alvo = fazenda.detalhe(lote["id"])["animais"][0]["id"]

    nova = pesar(fazenda, lote["id"], alvo, data_pesagem=dia(10), peso_kg="480", observacao=" A ")
    assert nova.status_code == 201, nova.text
    assert animal(nova.json(), alvo)["peso_atual_kg"] == "480.00"

    # Pesagem de data anterior, lançada depois, não vira o peso atual.
    antiga = pesar(fazenda, lote["id"], alvo, data_pesagem=dia(20), peso_kg="440")
    assert animal(antiga.json(), alvo)["peso_atual_kg"] == "480.00"

    lista = pesagens(fazenda, lote["id"], alvo)
    assert [p["peso_kg"] for p in lista] == ["440.00", "480.00"]
    assert lista[1]["observacao"] == "A"


def test_o_peso_atual_alimenta_as_arrobas_do_saldo(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    antes = Decimal(fazenda.detalhe(lote["id"])["arrobas_saldo"])
    alvo = fazenda.detalhe(lote["id"])["animais"][0]["id"]

    depois = pesar(fazenda, lote["id"], alvo, peso_kg="550").json()

    assert Decimal(depois["arrobas_saldo"]) > antes


def test_excluir_pesagem_volta_ao_peso_anterior(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    alvo = fazenda.detalhe(lote["id"])["animais"][0]["id"]
    pesar(fazenda, lote["id"], alvo, data_pesagem=dia(10), peso_kg="480")
    pesar(fazenda, lote["id"], alvo, data_pesagem=dia(2), peso_kg="520")
    ultima = pesagens(fazenda, lote["id"], alvo)[-1]

    resposta = fazenda.api.delete(
        f"{fazenda.base}/records/{lote['id']}/animals/{alvo}/weighings/{ultima['id']}",
        headers=fazenda.cabecalho,
    )

    assert resposta.status_code == 200, resposta.text
    assert animal(resposta.json(), alvo)["peso_atual_kg"] == "480.00"
    assert len(pesagens(fazenda, lote["id"], alvo)) == 1


@pytest.mark.parametrize(
    ("dados", "campo"),
    [
        ({"peso_kg": "0"}, "peso_kg"),
        ({"peso_kg": "-5"}, "peso_kg"),
        ({"observacao": "x" * 201}, "observacao"),
    ],
)
def test_pesagem_invalida_e_422(fazenda: Fazenda, dados: dict, campo: str) -> None:
    lote = fazenda.registro(quantidade=2)
    alvo = fazenda.detalhe(lote["id"])["animais"][0]["id"]

    resposta = pesar(fazenda, lote["id"], alvo, **dados)

    assert resposta.status_code == 422
    assert campo in str(resposta.json())


def test_data_futura_e_recusada(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    alvo = fazenda.detalhe(lote["id"])["animais"][0]["id"]

    resposta = pesar(fazenda, lote["id"], alvo, data_pesagem=dia(-3))

    assert resposta.status_code == 422
    assert resposta.json()["campo"] == "data_pesagem"


def test_animal_baixado_nao_pode_ser_pesado(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    primeiro = fazenda.detalhe(lote["id"])["animais"][0]["id"]
    baixa = fazenda.post(
        f"/records/{lote['id']}/movements/write-offs",
        {"tipo": "morte", "data_movimentacao": dia(1), "quantidade": 1, "animais": [primeiro]},
    )
    assert baixa.status_code == 201, baixa.text

    resposta = pesar(fazenda, lote["id"], primeiro)

    assert resposta.status_code == 409


def test_animal_ou_pesagem_inexistente_e_404(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    alvo = fazenda.detalhe(lote["id"])["animais"][0]["id"]

    assert pesar(fazenda, lote["id"], alvo + 999).status_code == 404
    excluir = fazenda.api.delete(
        f"{fazenda.base}/records/{lote['id']}/animals/{alvo}/weighings/999999",
        headers=fazenda.cabecalho,
    )
    assert excluir.status_code == 404


def test_pesagem_de_outra_propriedade_e_404(api: TestClient) -> None:
    dono = Fazenda(api, "joao@exemplo.com")
    lote = dono.registro(quantidade=2)
    alvo = dono.detalhe(lote["id"])["animais"][0]["id"]
    estranho = Fazenda(api, "maria@exemplo.com")

    resposta = pesar(estranho, lote["id"], alvo)

    assert resposta.status_code == 404
