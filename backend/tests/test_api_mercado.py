"""Mercado: cotações, duplicidade, referência e comparação com o equilíbrio.

RF25, RF27, RN26 a RN28, RNF05 e ADR 0002. Sub-praças, edição e exclusão: mudança de escopo
de 02/12/2026.
"""

from datetime import timedelta

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient

from app.core.datas import hoje

pytestmark = pytest.mark.db

HOJE = hoje()


def dia(atras: int) -> str:
    return (HOJE - timedelta(days=atras)).isoformat()


COTACAO = {
    "data_cotacao": dia(0),
    "praca": "Minas Gerais",
    "valor_arroba": "318.00",
    "fonte": "Escritório local",
}

# 10 cabeças de 450 kg e R$ 5.000: 150 @ no saldo, equilíbrio de R$ 33,33 / @.
LOTE = {
    "identificacao": "Lote Safra 25",
    "modo_registro": "lote",
    "quantidade": 10,
    "data_formacao": dia(30),
    "origem": "aquisicao",
    "custo_aquisicao": "5000",
    "peso_inicial_kg": "450",
}


class Fazenda:
    def __init__(self, api: TestClient, email: str = "joao@exemplo.com") -> None:
        self.api = api
        self.cabecalho = entrar(api, email)
        self.id = cadastrar(api, self.cabecalho)["id"]
        self.base = f"/properties/{self.id}"

    def get(self, caminho: str):
        return self.api.get(f"{self.base}{caminho}", headers=self.cabecalho)

    def cotar(self, **dados: object):
        return self.api.post(
            f"{self.base}/quotes", json={**COTACAO, **dados}, headers=self.cabecalho
        )

    def editar(self, cotacao_id: int, **dados: object):
        return self.api.put(
            f"{self.base}/quotes/{cotacao_id}", json={**COTACAO, **dados}, headers=self.cabecalho
        )

    def excluir(self, cotacao_id: int):
        return self.api.delete(f"{self.base}/quotes/{cotacao_id}", headers=self.cabecalho)


@pytest.fixture
def joao(api: TestClient) -> Fazenda:
    return Fazenda(api)


def test_registra_e_lista_da_mais_recente(joao: Fazenda):
    antiga = joao.cotar(data_cotacao=dia(10), valor_arroba="305.5")
    nova = joao.cotar(praca="  Triângulo   Mineiro ", fonte="Frigorífico")

    assert antiga.status_code == 201, antiga.text
    assert nova.json() | {"id": 0, "criado_em": ""} == {
        "id": 0,
        "criado_em": "",
        "data_cotacao": dia(0),
        "praca": "Triângulo Mineiro",
        "sub_praca": None,
        "valor_arroba": "318.00",
        "fonte": "Frigorífico",
        "substituida": False,
    }
    lista = joao.get("/quotes").json()
    assert [(c["data_cotacao"], c["valor_arroba"]) for c in lista] == [
        (dia(0), "318.00"),
        (dia(10), "305.50"),
    ]


def test_duplicidade_pede_confirmacao_e_substitui(joao: Fazenda):
    joao.cotar()

    repetida = joao.cotar(praca="minas gerais", fonte="ESCRITÓRIO LOCAL", valor_arroba="320")
    assert repetida.status_code == 409
    assert repetida.json()["campo"] == "duplicada"
    assert "R$ 318,00" in repetida.json()["detail"]
    assert [c["valor_arroba"] for c in joao.get("/quotes").json()] == ["318.00"]

    trocada = joao.cotar(valor_arroba="320", substituir=True)
    assert trocada.status_code == 201
    assert trocada.json()["substituida"] is True
    assert [c["valor_arroba"] for c in joao.get("/quotes").json()] == ["320.00"]


def test_outra_fonte_ou_praca_na_mesma_data_nao_e_duplicada(joao: Fazenda):
    joao.cotar()

    assert joao.cotar(fonte="Frigorífico").status_code == 201
    assert joao.cotar(praca="Triângulo Mineiro").status_code == 201
    assert len(joao.get("/quotes").json()) == 3


@pytest.mark.parametrize(
    ("dados", "campo"),
    [
        ({"data_cotacao": dia(-1)}, "data_cotacao"),
        ({"valor_arroba": "0"}, "valor_arroba"),
        ({"praca": "  "}, "praca"),
        ({"fonte": ""}, "fonte"),
    ],
)
def test_valida_os_dados(joao: Fazenda, dados: dict, campo: str):
    resposta = joao.cotar(**dados)

    assert resposta.status_code == 422
    corpo = resposta.json()
    assert corpo.get("campo") == campo or campo in str(corpo["detail"])


def test_referencia_e_a_mais_recente_da_praca_configurada(joao: Fazenda):
    vazia = joao.get("/quotes/reference").json()
    assert vazia == {"praca": "Minas Gerais", "cotacao": None, "dias": None, "desatualizada": False}

    joao.cotar(data_cotacao=dia(9), valor_arroba="305")
    joao.cotar(praca="São Paulo", valor_arroba="331.20")
    antiga = joao.get("/quotes/reference").json()
    assert (antiga["cotacao"]["valor_arroba"], antiga["dias"], antiga["desatualizada"]) == (
        "305.00",
        9,
        True,
    )

    joao.cotar(data_cotacao=dia(2), valor_arroba="318", fonte="Frigorífico")
    recente = joao.get("/quotes/reference").json()
    assert (recente["cotacao"]["valor_arroba"], recente["dias"], recente["desatualizada"]) == (
        "318.00",
        2,
        False,
    )


def test_registro_compara_a_cotacao_com_o_equilibrio(joao: Fazenda):
    criado = joao.api.post(f"{joao.base}/records", json=LOTE, headers=joao.cabecalho).json()
    assert criado["diferenca_cotacao"] is None
    assert criado["abaixo_do_equilibrio"] is False

    joao.cotar(valor_arroba="318")
    registro = joao.get(f"/records/{criado['id']}").json()
    assert registro["ponto_de_equilibrio_saldo"] == "33.33"
    assert (registro["diferenca_cotacao"], registro["abaixo_do_equilibrio"]) == ("284.67", False)

    # RN28: cotação abaixo do equilíbrio é sinalizada, também na lista.
    joao.cotar(valor_arroba="30", substituir=True)
    (item,) = joao.get("/records").json()
    assert (item["diferenca_cotacao"], item["abaixo_do_equilibrio"]) == ("-3.33", True)


def test_sub_praca_e_outra_chave_da_mesma_praca(joao: Fazenda):
    geral = joao.cotar().json()
    regional = joao.cotar(sub_praca="  Triângulo   Mineiro ", valor_arroba="326.40")

    assert regional.status_code == 201, regional.text
    assert (geral["sub_praca"], regional.json()["sub_praca"]) == (None, "Triângulo Mineiro")
    repetida = joao.cotar(sub_praca="triângulo mineiro", valor_arroba="330")
    assert repetida.status_code == 409
    assert "Minas Gerais › Triângulo Mineiro" in repetida.json()["detail"]
    assert joao.cotar(sub_praca="", valor_arroba="319").status_code == 409


def test_referencia_prefere_a_geral_e_sem_ela_usa_a_regional(joao: Fazenda):
    joao.cotar(sub_praca="Triângulo Mineiro", data_cotacao=dia(3), valor_arroba="326.40")
    joao.cotar(sub_praca="Zona da Mata", data_cotacao=dia(1), valor_arroba="310")
    regional = joao.get("/quotes/reference").json()["cotacao"]
    assert (regional["sub_praca"], regional["valor_arroba"]) == ("Zona da Mata", "310.00")

    # A geral vale mesmo sendo mais antiga que a regional.
    joao.cotar(data_cotacao=dia(5), valor_arroba="318")
    geral = joao.get("/quotes/reference").json()["cotacao"]
    assert (geral["sub_praca"], geral["valor_arroba"]) == (None, "318.00")


def test_edita_a_cotacao_e_a_referencia_acompanha(joao: Fazenda):
    criada = joao.cotar().json()

    editada = joao.editar(criada["id"], valor_arroba="321.50", fonte="Frigorífico", sub_praca="Sul")

    assert editada.status_code == 200, editada.text
    assert editada.json() | {"criado_em": ""} == {
        "id": criada["id"],
        "criado_em": "",
        "data_cotacao": dia(0),
        "praca": "Minas Gerais",
        "sub_praca": "Sul",
        "valor_arroba": "321.50",
        "fonte": "Frigorífico",
        "substituida": False,
    }
    assert joao.get("/quotes/reference").json()["cotacao"]["valor_arroba"] == "321.50"


def test_editar_para_a_chave_de_outra_pede_confirmacao_e_tira_a_outra(joao: Fazenda):
    antiga = joao.cotar(valor_arroba="318").json()
    outra = joao.cotar(fonte="Frigorífico", valor_arroba="315").json()

    colisao = joao.editar(outra["id"], valor_arroba="316")
    assert colisao.status_code == 409
    assert colisao.json()["campo"] == "duplicada"

    trocada = joao.editar(outra["id"], valor_arroba="316", substituir=True)
    assert trocada.status_code == 200
    assert trocada.json()["substituida"] is True
    lista = joao.get("/quotes").json()
    assert [(c["id"], c["fonte"], c["valor_arroba"]) for c in lista] == [
        (outra["id"], "Escritório local", "316.00")
    ]
    assert antiga["id"] not in [c["id"] for c in lista]


def test_editar_mantendo_a_chave_nao_e_duplicidade(joao: Fazenda):
    criada = joao.cotar().json()

    assert joao.editar(criada["id"], praca="minas gerais", valor_arroba="319").status_code == 200


def test_editar_valida_a_data(joao: Fazenda):
    criada = joao.cotar().json()

    resposta = joao.editar(criada["id"], data_cotacao=dia(-1))
    assert (resposta.status_code, resposta.json()["campo"]) == (422, "data_cotacao")


def test_exclui_a_cotacao_e_a_referencia_volta_para_a_anterior(joao: Fazenda):
    joao.cotar(data_cotacao=dia(4), valor_arroba="305")
    recente = joao.cotar(valor_arroba="318").json()

    assert joao.excluir(recente["id"]).status_code == 204
    assert [c["valor_arroba"] for c in joao.get("/quotes").json()] == ["305.00"]
    assert joao.get("/quotes/reference").json()["cotacao"]["valor_arroba"] == "305.00"
    assert joao.excluir(recente["id"]).status_code == 404


def test_outra_propriedade_nao_ve_nem_registra(api: TestClient, joao: Fazenda):
    cotacao = joao.cotar().json()
    ana = Fazenda(api, "ana@exemplo.com")

    assert ana.get("/quotes").json() == []
    assert ana.get("/quotes/reference").json()["cotacao"] is None
    assert api.get(f"{joao.base}/quotes", headers=ana.cabecalho).status_code == 404
    assert api.post(f"{joao.base}/quotes", json=COTACAO, headers=ana.cabecalho).status_code == 404
    assert api.get(f"{joao.base}/quotes/reference", headers=ana.cabecalho).status_code == 404
    # Pela própria propriedade, a cotação do João não existe.
    assert ana.editar(cotacao["id"]).status_code == 404
    assert ana.excluir(cotacao["id"]).status_code == 404
    assert [c["valor_arroba"] for c in joao.get("/quotes").json()] == ["318.00"]


def test_exige_login(api: TestClient, joao: Fazenda):
    assert api.get(f"{joao.base}/quotes").status_code == 401
