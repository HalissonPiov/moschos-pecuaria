"""Fazenda de teste criada no cadastro, uma cópia por conta."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_storage
from app.application.demo import fazenda_de_teste
from app.application.demo.fazenda_de_teste import NOME_DA_FAZENDA
from app.core.config import get_settings
from app.infrastructure.storage.fotos import LocalPhotoStorage
from app.main import app

pytestmark = pytest.mark.db


@pytest.fixture(autouse=True)
def pasta(tmp_path: Path) -> Iterator[Path]:
    app.dependency_overrides[get_storage] = lambda: LocalPhotoStorage(tmp_path)
    yield tmp_path
    app.dependency_overrides.pop(get_storage, None)


def cadastrar(api: TestClient, email: str) -> dict[str, str]:
    resposta = api.post(
        "/auth/register", json={"nome": "Ana Souza", "email": email, "senha": "pasto-verde-2026"}
    )
    assert resposta.status_code == 201
    return {"Authorization": f"Bearer {resposta.json()['access_token']}"}


def test_cada_conta_nova_recebe_a_sua_fazenda_de_teste(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "fazenda_de_teste_no_cadastro", True)

    ana = cadastrar(api, "ana@exemplo.com")
    bia = cadastrar(api, "bia@exemplo.com")

    da_ana = api.get("/properties", headers=ana).json()
    da_bia = api.get("/properties", headers=bia).json()
    assert [p["nome"] for p in da_ana] == [NOME_DA_FAZENDA]
    assert [p["nome"] for p in da_bia] == [NOME_DA_FAZENDA]
    assert da_ana[0]["id"] != da_bia[0]["id"]
    assert da_ana[0]["papel"] == "proprietario"

    fazenda = da_ana[0]["id"]
    resumo = api.get(f"/properties/{fazenda}/summary", headers=ana)
    assert resumo.status_code == 200
    vendas = api.get(f"/properties/{fazenda}/sales", headers=ana).json()
    assert len([v for v in vendas if v["estornada_em"] is None]) == 2
    assert len(api.get(f"/properties/{fazenda}/invoices", headers=ana).json()) == 3
    # A Bia não vê a fazenda da Ana (RNF05).
    assert api.get(f"/properties/{fazenda}", headers=bia).status_code in (403, 404)


def test_sem_a_opcao_o_cadastro_nao_cria_fazenda(api: TestClient) -> None:
    assert get_settings().fazenda_de_teste_no_cadastro is False
    conta = cadastrar(api, "caio@exemplo.com")
    assert api.get("/properties", headers=conta).json() == []


def test_a_tela_sabe_quando_a_fazenda_de_teste_esta_sendo_criada(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.api.endpoints import auth

    monkeypatch.setattr(get_settings(), "fazenda_de_teste_no_cadastro", True)
    consultas: list[bool] = []

    def criar_e_consultar(usuario_id: int) -> None:
        consultas.append(fazenda_de_teste.em_criacao(usuario_id))
        fazenda_de_teste.criar_no_cadastro(usuario_id)

    monkeypatch.setattr(auth, "criar_no_cadastro", criar_e_consultar)
    conta = cadastrar(api, "dora@exemplo.com")

    assert consultas == [True]
    resposta = api.get("/properties/fazenda-de-teste", headers=conta)
    assert resposta.status_code == 200
    assert resposta.json() == {"criando": False}


def test_status_da_fazenda_de_teste_pede_login(api: TestClient) -> None:
    assert api.get("/properties/fazenda-de-teste").status_code == 401
