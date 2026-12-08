"""Fazenda de teste criada no cadastro, uma cópia por conta."""

from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.deps import get_storage
from app.application.demo import modelo
from app.application.demo.fazenda_de_teste import NOME_DA_FAZENDA
from app.core.config import get_settings
from app.core.datas import hoje
from app.infrastructure.database.models import Cotacao, Propriedade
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
        consultas.append(modelo.em_criacao(usuario_id))
        modelo.criar_no_cadastro(usuario_id)

    monkeypatch.setattr(auth, "criar_no_cadastro", criar_e_consultar)
    conta = cadastrar(api, "dora@exemplo.com")

    assert consultas == [True]
    resposta = api.get("/properties/fazenda-de-teste", headers=conta)
    assert resposta.status_code == 200
    assert resposta.json() == {"criando": False}


def test_status_da_fazenda_de_teste_pede_login(api: TestClient) -> None:
    assert api.get("/properties/fazenda-de-teste").status_code == 401


def test_o_modelo_e_montado_uma_vez_fica_oculto_e_a_copia_anda_as_datas(
    api: TestClient, session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "fazenda_de_teste_no_cadastro", True)
    cadastrar(api, "eva@exemplo.com")
    modelo_id = session.scalar(
        select(Propriedade.id).where(Propriedade.nome == modelo.NOME_DO_MODELO)
    )
    assert modelo_id is not None
    assert session.get(Propriedade, modelo_id).ativa is False

    # O modelo foi montado há 10 dias: a cópia de hoje traz as datas 10 dias para a frente.
    dez_dias = timedelta(days=10)
    session.execute(
        update(Propriedade)
        .where(Propriedade.id == modelo_id)
        .values(criado_em=Propriedade.criado_em - dez_dias)
    )
    session.execute(
        update(Cotacao)
        .where(Cotacao.propriedade_id == modelo_id)
        .values(data_cotacao=Cotacao.data_cotacao - dez_dias)
    )
    session.flush()

    conta = cadastrar(api, "fabio@exemplo.com")
    montagens = session.scalar(
        select(func.count())
        .select_from(Propriedade)
        .where(Propriedade.nome == modelo.NOME_DO_MODELO)
    )
    assert montagens == 1
    (fazenda,) = api.get("/properties", headers=conta).json()
    cotacoes = api.get(f"/properties/{fazenda['id']}/quotes", headers=conta).json()
    assert max(c["data_cotacao"] for c in cotacoes) == hoje().isoformat()
    assert api.get(f"/properties/{fazenda['id']}/cover", headers=conta).status_code == 200
    (nota, *_) = api.get(f"/properties/{fazenda['id']}/invoices", headers=conta).json()
    foto = api.get(f"/properties/{fazenda['id']}/invoices/{nota['id']}/photo", headers=conta)
    assert foto.status_code == 200
