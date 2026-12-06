"""Edição dos dados e foto de capa da propriedade (pedido de 05/12/2026).

RNF05, RNF06 e ADR 0002 e 0006.
"""

from collections.abc import Iterator
from pathlib import Path

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient

from app.api.deps import get_storage
from app.core.config import get_settings
from app.infrastructure.storage.fotos import LocalPhotoStorage
from app.main import app

pytestmark = pytest.mark.db

JPEG = b"\xff\xd8\xff\xe0" + b"capa-da-fazenda" * 20
PNG = b"\x89PNG\r\n\x1a\n" + b"png" * 20
DADOS = {
    "nome": "Fazenda Boa Vista",
    "municipio": "Ponte Nova",
    "uf": "MG",
    "area_hectares": "120.50",
}


@pytest.fixture
def pasta(tmp_path: Path) -> Iterator[Path]:
    app.dependency_overrides[get_storage] = lambda: LocalPhotoStorage(tmp_path)
    yield tmp_path
    app.dependency_overrides.pop(get_storage, None)


class Membro:
    def __init__(self, api: TestClient, email: str = "joao@exemplo.com") -> None:
        self.api = api
        self.cabecalho = entrar(api, email)
        self.id = cadastrar(api, self.cabecalho)["id"]
        self.base = f"/properties/{self.id}"

    def editar(self, **dados: object):
        return self.api.patch(self.base, json={**DADOS, **dados}, headers=self.cabecalho)

    def enviar_capa(self, foto: bytes = JPEG):
        return self.api.put(
            f"{self.base}/cover",
            files={"foto": ("capa.jpg", foto, "image/jpeg")},
            headers=self.cabecalho,
        )

    def capa(self):
        return self.api.get(f"{self.base}/cover", headers=self.cabecalho)


@pytest.fixture
def joao(api: TestClient, pasta: Path) -> Membro:
    return Membro(api)


# Dados ----------------------------------------------------------------------------


def test_edita_nome_municipio_uf_e_area(joao: Membro) -> None:
    resposta = joao.editar()

    assert resposta.status_code == 200, resposta.text
    dados = resposta.json()
    assert (dados["nome"], dados["municipio"], dados["uf"], dados["area_hectares"]) == (
        "Fazenda Boa Vista",
        "Ponte Nova",
        "MG",
        "120.50",
    )
    # A lista e a consulta da propriedade já mostram os dados novos.
    assert joao.api.get(joao.base, headers=joao.cabecalho).json()["nome"] == "Fazenda Boa Vista"
    lista = joao.api.get("/properties", headers=joao.cabecalho).json()
    assert [p["nome"] for p in lista] == ["Fazenda Boa Vista"]


def test_area_e_opcional_e_o_titular_nao_muda(joao: Membro) -> None:
    antes = joao.api.get(joao.base, headers=joao.cabecalho).json()

    dados = joao.editar(area_hectares=None, titular_nome="Outra pessoa").json()

    assert dados["area_hectares"] is None
    assert dados["titular_nome"] == antes["titular_nome"]


@pytest.mark.parametrize(
    ("alteracao", "campo"),
    [
        ({"nome": "   "}, "nome"),
        ({"municipio": ""}, "municipio"),
        ({"uf": "XX"}, "uf"),
        ({"area_hectares": "0"}, "area_hectares"),
    ],
)
def test_recusa_dados_invalidos(joao: Membro, alteracao: dict, campo: str) -> None:
    resposta = joao.editar(**alteracao)

    assert resposta.status_code == 422
    assert campo in str(resposta.json())


# Capa ------------------------------------------------------------------------------


def test_envia_troca_e_remove_a_capa(joao: Membro, pasta: Path) -> None:
    assert joao.capa().status_code == 404
    assert joao.api.get(joao.base, headers=joao.cabecalho).json()["tem_capa"] is False

    enviada = joao.enviar_capa()

    assert enviada.status_code == 200, enviada.text
    assert enviada.json()["tem_capa"] is True
    capa = joao.capa()
    assert (capa.status_code, capa.content) == (200, JPEG)
    assert capa.headers["content-type"] == "image/jpeg"
    assert capa.headers["cache-control"] == "private, no-store"

    trocada = joao.enviar_capa(PNG)

    assert trocada.status_code == 200
    assert joao.capa().content == PNG
    # A capa antiga sai do disco.
    assert [f.suffix for f in pasta.rglob("*.*")] == [".png"]

    removida = joao.api.delete(f"{joao.base}/cover", headers=joao.cabecalho)

    assert removida.json()["tem_capa"] is False
    assert joao.capa().status_code == 404
    assert not any(pasta.rglob("*.*"))


def test_capa_so_aceita_imagem(joao: Membro, pasta: Path) -> None:
    resposta = joao.enviar_capa(b"%PDF-1.4 nao e foto")

    assert resposta.status_code == 422
    assert resposta.json() == {"detail": "Envie uma foto em JPEG, PNG ou WebP.", "campo": "foto"}
    assert not any(pasta.rglob("*.*"))


def test_capa_acima_do_limite(joao: Membro, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "foto_max_bytes", 50)

    resposta = joao.enviar_capa()

    assert resposta.status_code == 422
    assert "grande demais" in resposta.json()["detail"]


def test_capa_vazia(joao: Membro) -> None:
    resposta = joao.enviar_capa(b"")

    assert resposta.json()["detail"] == "Envie a foto de capa."


# Isolamento (RNF05, RNF06, ADR 0002) -------------------------------------------------


def test_outra_propriedade_nao_edita_nem_ve_a_capa(api: TestClient, pasta: Path) -> None:
    joao = Membro(api)
    ana = Membro(api, "ana@exemplo.com")
    ana.enviar_capa()
    alheia = f"/properties/{ana.id}"

    assert api.patch(alheia, json=DADOS, headers=joao.cabecalho).status_code == 404
    assert api.get(f"{alheia}/cover", headers=joao.cabecalho).status_code == 404
    assert api.delete(f"{alheia}/cover", headers=joao.cabecalho).status_code == 404
    assert (
        api.put(
            f"{alheia}/cover",
            files={"foto": ("capa.jpg", JPEG, "image/jpeg")},
            headers=joao.cabecalho,
        ).status_code
        == 404
    )
    assert api.get(f"{alheia}/cover").status_code == 401
    assert ana.capa().content == JPEG
