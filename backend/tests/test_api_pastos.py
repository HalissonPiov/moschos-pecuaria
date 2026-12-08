"""Pastos e dados individuais dos animais (RF06, RN06, RNF05)."""

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient

pytestmark = pytest.mark.db

LOTE = {
    "identificacao": "Lote Safra 25",
    "modo_registro": "lote",
    "quantidade": 4,
    "data_formacao": "2026-10-01",
    "origem": "aquisicao",
    "custo_aquisicao": "1000.00",
}


@pytest.fixture
def fazenda(api: TestClient) -> tuple[dict[str, str], str]:
    joao = entrar(api, "joao@exemplo.com")
    propriedade = cadastrar(api, joao)
    return joao, f"/properties/{propriedade['id']}"


def criar_lote(api: TestClient, fazenda: tuple[dict[str, str], str]) -> dict:
    cabecalho, base = fazenda
    resposta = api.post(f"{base}/records", json=LOTE, headers=cabecalho)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def criar_pasto(
    api: TestClient, fazenda: tuple[dict[str, str], str], nome: str = "Pasto 1"
) -> dict:
    cabecalho, base = fazenda
    resposta = api.post(
        f"{base}/pastures", json={"nome": nome, "area_hectares": "12.5"}, headers=cabecalho
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


# Pastos -----------------------------------------------------------------------


def test_cria_lista_e_renomeia_pastos(api: TestClient, fazenda: tuple[dict[str, str], str]) -> None:
    cabecalho, base = fazenda
    pasto = criar_pasto(api, fazenda)
    assert pasto["animais"] == 0
    assert pasto["tem_historico"] is False
    assert pasto["area_hectares"] == "12.50"

    editado = api.patch(
        f"{base}/pastures/{pasto['id']}", json={"nome": "Pasto da Mata"}, headers=cabecalho
    )
    assert editado.status_code == 200
    assert editado.json()["nome"] == "Pasto da Mata"
    assert editado.json()["area_hectares"] is None

    lista = api.get(f"{base}/pastures", headers=cabecalho).json()
    assert [item["nome"] for item in lista] == ["Pasto da Mata"]


def test_nome_repetido_e_recusado_sem_diferenciar_maiusculas(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    criar_pasto(api, fazenda, "Pasto 1")

    repetido = api.post(f"{base}/pastures", json={"nome": "pasto 1"}, headers=cabecalho)

    assert repetido.status_code == 409
    assert repetido.json()["campo"] == "nome"


def test_inativar_tira_da_lista_e_reativar_devolve(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    pasto = criar_pasto(api, fazenda)

    inativo = api.put(
        f"{base}/pastures/{pasto['id']}/ativo", json={"ativo": False}, headers=cabecalho
    )
    assert inativo.status_code == 200
    assert api.get(f"{base}/pastures", headers=cabecalho).json() == []
    todos = api.get(f"{base}/pastures?incluir_inativos=true", headers=cabecalho).json()
    assert [item["ativo"] for item in todos] == [False]

    api.put(f"{base}/pastures/{pasto['id']}/ativo", json={"ativo": True}, headers=cabecalho)
    assert len(api.get(f"{base}/pastures", headers=cabecalho).json()) == 1


def test_pasto_com_historico_so_inativa_e_sem_historico_exclui(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    usado = criar_pasto(api, fazenda, "Usado")
    livre = criar_pasto(api, fazenda, "Livre")
    lote = criar_lote(api, fazenda)
    api.patch(
        f"{base}/records/{lote['id']}/animals",
        json={"animais": [lote["animais"][0]["id"]], "pasto_id": usado["id"]},
        headers=cabecalho,
    )

    assert api.delete(f"{base}/pastures/{usado['id']}", headers=cabecalho).status_code == 409
    assert api.delete(f"{base}/pastures/{livre['id']}", headers=cabecalho).status_code == 204
    lista = api.get(f"{base}/pastures", headers=cabecalho).json()
    assert [(p["nome"], p["animais"], p["tem_historico"]) for p in lista] == [("Usado", 1, True)]


def test_pasto_de_outra_propriedade_nao_aparece_nem_se_acessa(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    _cabecalho, base = fazenda
    pasto = criar_pasto(api, fazenda)
    maria = entrar(api, "maria@exemplo.com")
    outra = cadastrar(api, maria, nome="Sítio Alheio")

    assert api.get(f"{base}/pastures", headers=maria).status_code == 404
    caminho = f"/properties/{outra['id']}/pastures/{pasto['id']}"
    assert api.patch(caminho, json={"nome": "X"}, headers=maria).status_code == 404
    assert api.delete(caminho, headers=maria).status_code == 404


# Animais ----------------------------------------------------------------------


def test_edita_os_dados_de_um_animal_e_o_pasto(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    pasto = criar_pasto(api, fazenda)
    lote = criar_lote(api, fazenda)
    animal = lote["animais"][1]

    resposta = api.put(
        f"{base}/records/{lote['id']}/animals/{animal['id']}",
        json={
            "nome": "Mimoso",
            "brinco": "0048",
            "sexo": "macho",
            "raca": "Nelore",
            "data_nascimento": "2025-03-01",
            "nascimento_estimado": True,
            "peso_inicial_kg": "280",
            "pasto_id": pasto["id"],
            "observacao": "Manso",
        },
        headers=cabecalho,
    )

    assert resposta.status_code == 200, resposta.text
    editado = next(a for a in resposta.json()["animais"] if a["id"] == animal["id"])
    assert (editado["nome"], editado["brinco"], editado["raca"]) == ("Mimoso", "0048", "Nelore")
    assert editado["pasto_id"] == pasto["id"]
    assert editado["nascimento_estimado"] is True
    assert resposta.json()["racas"] == ["Nelore"]
    assert api.get(f"{base}/pastures", headers=cabecalho).json()[0]["animais"] == 1


def test_brinco_repetido_e_nascimento_futuro_sao_recusados(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    lote = criar_lote(api, fazenda)
    um, dois = lote["animais"][:2]
    caminho = f"{base}/records/{lote['id']}/animals"
    api.put(f"{caminho}/{um['id']}", json={"brinco": "0001"}, headers=cabecalho)

    repetido = api.put(f"{caminho}/{dois['id']}", json={"brinco": "0001"}, headers=cabecalho)
    futuro = api.put(
        f"{caminho}/{dois['id']}", json={"data_nascimento": "2999-01-01"}, headers=cabecalho
    )

    assert repetido.status_code == 409
    assert repetido.json()["campo"] == "brinco"
    assert futuro.status_code == 422


def test_edicao_em_massa_so_muda_os_campos_enviados(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    lote = criar_lote(api, fazenda)
    ids = [a["id"] for a in lote["animais"]]
    caminho = f"{base}/records/{lote['id']}/animals"
    api.put(f"{caminho}/{ids[0]}", json={"nome": "Mimoso", "cor": "Branco"}, headers=cabecalho)

    resposta = api.patch(
        caminho, json={"animais": ids[:3], "raca": "Nelore", "sexo": "femea"}, headers=cabecalho
    )

    assert resposta.status_code == 200, resposta.text
    animais = resposta.json()["animais"]
    assert [a["raca"] for a in animais] == ["Nelore", "Nelore", "Nelore", None]
    assert [a["sexo"] for a in animais] == ["femea", "femea", "femea", None]
    assert animais[0]["nome"] == "Mimoso"
    assert animais[0]["cor"] == "Branco"


def test_edicao_em_massa_recusa_animal_de_outro_lote_e_corpo_vazio(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    lote = criar_lote(api, fazenda)
    caminho = f"{base}/records/{lote['id']}/animals"

    inexistente = api.patch(
        caminho, json={"animais": [999999], "raca": "Nelore"}, headers=cabecalho
    )
    vazio = api.patch(caminho, json={"animais": [lote["animais"][0]["id"]]}, headers=cabecalho)

    assert inexistente.status_code == 404
    assert vazio.status_code == 422


def test_animal_vendido_nao_e_editado(api: TestClient, fazenda: tuple[dict[str, str], str]) -> None:
    cabecalho, base = fazenda
    lote = criar_lote(api, fazenda)
    venda = api.post(
        f"{base}/records/{lote['id']}/sales",
        json={
            "data_venda": "2026-11-01",
            "quantidade": 2,
            "arrobas_carcaca": "30",
            "preco_arroba": "300",
            "despesas_venda": "0",
        },
        headers=cabecalho,
    )
    assert venda.status_code == 201, venda.text
    vendido = next(
        a
        for a in api.get(f"{base}/records/{lote['id']}", headers=cabecalho).json()["animais"]
        if a["situacao"] == "vendido"
    )

    resposta = api.put(
        f"{base}/records/{lote['id']}/animals/{vendido['id']}",
        json={"nome": "Tarde demais"},
        headers=cabecalho,
    )

    assert resposta.status_code == 409


# Observação do lote e do animal (RF06) -----------------------------------------


def test_observacao_do_lote_e_gravada_devolvida_e_editada(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    sem = criar_lote(api, fazenda)
    assert sem["observacao"] is None
    assert "atributos" not in sem

    criado = api.post(
        f"{base}/records",
        json={
            **LOTE,
            "identificacao": "Com texto",
            "observacao": "  Marca FB 24, vindos da safra  ",
        },
        headers=cabecalho,
    )
    assert criado.status_code == 201, criado.text
    assert criado.json()["observacao"] == "Marca FB 24, vindos da safra"
    detalhe = api.get(f"{base}/records/{criado.json()['id']}", headers=cabecalho).json()
    assert detalhe["observacao"] == "Marca FB 24, vindos da safra"

    editado = api.patch(
        f"{base}/records/{criado.json()['id']}",
        json={
            "identificacao": "Com texto",
            "data_formacao": "2026-10-01",
            "origem": "aquisicao",
            "custo_aquisicao": "1000.00",
            "observacao": "Texto novo",
        },
        headers=cabecalho,
    )
    assert editado.status_code == 200, editado.text
    assert editado.json()["observacao"] == "Texto novo"

    limpo = api.patch(
        f"{base}/records/{criado.json()['id']}",
        json={
            "identificacao": "Com texto",
            "data_formacao": "2026-10-01",
            "origem": "aquisicao",
            "custo_aquisicao": "1000.00",
            "observacao": "   ",
        },
        headers=cabecalho,
    )
    assert limpo.json()["observacao"] is None


def test_observacao_do_lote_aceita_1000_caracteres_e_recusa_1001(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda

    cabe = api.post(
        f"{base}/records",
        json={**LOTE, "identificacao": "Cabe", "observacao": "a" * 1000},
        headers=cabecalho,
    )
    passa = api.post(
        f"{base}/records",
        json={**LOTE, "identificacao": "Passa", "observacao": "a" * 1001},
        headers=cabecalho,
    )

    assert cabe.status_code == 201
    assert len(cabe.json()["observacao"]) == 1000
    assert passa.status_code == 422


def test_observacao_do_animal_aceita_1000_caracteres_e_recusa_1001(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    lote = criar_lote(api, fazenda)
    caminho = f"{base}/records/{lote['id']}/animals/{lote['animais'][0]['id']}"

    cabe = api.put(caminho, json={"observacao": "b" * 1000}, headers=cabecalho)
    passa = api.put(caminho, json={"observacao": "b" * 1001}, headers=cabecalho)

    assert cabe.status_code == 200, cabe.text
    assert len(cabe.json()["animais"][0]["observacao"]) == 1000
    assert passa.status_code == 422


def test_lote_com_observacao_exclui_e_outra_propriedade_da_404(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    lote = criar_lote(api, fazenda)
    maria = entrar(api, "maria@exemplo.com")
    outra = cadastrar(api, maria, nome="Sítio Alheio")

    alheio = api.patch(
        f"/properties/{outra['id']}/records/{lote['id']}",
        json={
            "identificacao": "X",
            "data_formacao": "2026-10-01",
            "origem": "aquisicao",
            "observacao": "x",
        },
        headers=maria,
    )
    excluido = api.delete(f"{base}/records/{lote['id']}", headers=cabecalho)

    assert alheio.status_code == 404
    assert excluido.status_code == 204


def test_registro_lista_os_pastos_dos_animais_em_estoque(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    mata = criar_pasto(api, fazenda, "Mata")
    serra = criar_pasto(api, fazenda, "Serra")
    lote = criar_lote(api, fazenda)
    ids = [a["id"] for a in lote["animais"]]
    caminho = f"{base}/records/{lote['id']}/animals"
    api.patch(caminho, json={"animais": ids[:2], "pasto_id": mata["id"]}, headers=cabecalho)
    api.patch(caminho, json={"animais": ids[2:], "pasto_id": serra["id"]}, headers=cabecalho)

    detalhe = api.get(f"{base}/records/{lote['id']}", headers=cabecalho).json()
    lista = api.get(f"{base}/records", headers=cabecalho).json()

    assert detalhe["pastos"] == ["Mata", "Serra"]
    assert lista[0]["pastos"] == ["Mata", "Serra"]
    assert all(a["pasto_id"] in (mata["id"], serra["id"]) for a in detalhe["animais"])


def _animal_avulso(pasto_id: int | None) -> dict:
    return {
        "identificacao": "Boi 048",
        "modo_registro": "individual",
        "quantidade": 1,
        "data_formacao": "2026-10-01",
        "origem": "aquisicao",
        "custo_aquisicao": "5000.00",
        "animal": {"nome": "Mimoso", "pasto_id": pasto_id},
    }


def test_animal_avulso_e_criado_ja_no_pasto_escolhido(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    pasto = criar_pasto(api, fazenda)

    resposta = api.post(f"{base}/records", json=_animal_avulso(pasto["id"]), headers=cabecalho)

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["animais"][0]["pasto_id"] == pasto["id"]
    assert resposta.json()["pastos"] == ["Pasto 1"]


def test_animal_avulso_recusa_pasto_inativo_ou_de_outra_propriedade(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, base = fazenda
    inativo = criar_pasto(api, fazenda)
    assert (
        api.put(
            f"{base}/pastures/{inativo['id']}/ativo", json={"ativo": False}, headers=cabecalho
        ).status_code
        == 200
    )
    ana = entrar(api, "ana@exemplo.com")
    alheia = f"/properties/{cadastrar(api, ana)['id']}"
    pasto_alheio = api.post(f"{alheia}/pastures", json={"nome": "Dela"}, headers=ana).json()

    for pasto_id in (inativo["id"], pasto_alheio["id"]):
        resposta = api.post(f"{base}/records", json=_animal_avulso(pasto_id), headers=cabecalho)
        assert resposta.status_code == 422
        assert resposta.json()["campo"] == "pasto_id"
