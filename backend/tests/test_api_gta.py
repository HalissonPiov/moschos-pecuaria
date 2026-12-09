"""Guia de Trânsito Animal (GTA) no cadastro do registro e na venda."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_api_vendas import Fazenda

from app.api.deps import get_storage
from app.infrastructure.storage.fotos import LocalPhotoStorage
from app.main import app

pytestmark = pytest.mark.db

PDF = b"%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n"
XML = b'\xef\xbb\xbf<?xml version="1.0" encoding="UTF-8"?><gta><numero>123</numero></gta>'
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


@pytest.fixture(autouse=True)
def pasta(tmp_path: Path) -> Iterator[Path]:
    app.dependency_overrides[get_storage] = lambda: LocalPhotoStorage(tmp_path)
    yield tmp_path
    app.dependency_overrides.pop(get_storage, None)


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def enviar(fazenda: Fazenda, caminho: str, nome: str, conteudo: bytes, tipo: str):
    return fazenda.api.put(
        f"{fazenda.base}{caminho}/gta",
        files={"gta": (nome, conteudo, tipo)},
        headers=fazenda.cabecalho,
    )


@pytest.mark.parametrize(
    ("nome", "conteudo", "tipo"),
    [
        ("GTA 123.pdf", PDF, "application/pdf"),
        ("gta.xml", XML, "application/xml"),
        ("foto.png", PNG, "image/png"),
    ],
)
def test_gta_do_registro_em_pdf_xml_ou_imagem(
    fazenda: Fazenda, nome: str, conteudo: bytes, tipo: str
) -> None:
    registro = fazenda.registro()
    assert fazenda.detalhe(registro["id"])["gta"] is None

    resposta = enviar(fazenda, f"/records/{registro['id']}", nome, conteudo, "text/plain")
    assert resposta.status_code == 200, resposta.text
    assert resposta.json() == {"nome": nome, "tipo": tipo}
    assert fazenda.detalhe(registro["id"])["gta"] == {"nome": nome, "tipo": tipo}

    baixada = fazenda.get(f"/records/{registro['id']}/gta")
    assert baixada.status_code == 200
    assert baixada.content == conteudo
    assert baixada.headers["content-type"].startswith(tipo)
    assert baixada.headers["content-disposition"].startswith("attachment")


def test_trocar_e_remover_a_gta_apaga_o_arquivo_anterior(fazenda: Fazenda, pasta: Path) -> None:
    registro = fazenda.registro()
    enviar(fazenda, f"/records/{registro['id']}", "a.pdf", PDF, "application/pdf")
    enviar(fazenda, f"/records/{registro['id']}", "b.xml", XML, "application/xml")
    assert len([p for p in pasta.rglob("*") if p.is_file()]) == 1
    assert fazenda.detalhe(registro["id"])["gta"]["nome"] == "b.xml"

    apagada = fazenda.api.delete(
        f"{fazenda.base}/records/{registro['id']}/gta", headers=fazenda.cabecalho
    )
    assert apagada.status_code == 204
    assert fazenda.detalhe(registro["id"])["gta"] is None
    assert not [p for p in pasta.rglob("*") if p.is_file()]
    assert fazenda.get(f"/records/{registro['id']}/gta").status_code == 404


def test_gta_da_venda(fazenda: Fazenda) -> None:
    registro = fazenda.registro()
    venda = fazenda.vender(registro["id"]).json()
    assert venda["gta"] is None

    resposta = enviar(fazenda, f"/sales/{venda['id']}", "../../gta-venda.PDF", PDF, "a/b")
    assert resposta.status_code == 200
    assert resposta.json() == {"nome": "gta-venda.pdf", "tipo": "application/pdf"}
    (listada,) = fazenda.get("/sales").json()
    assert listada["gta"] == {"nome": "gta-venda.pdf", "tipo": "application/pdf"}
    assert fazenda.get(f"/sales/{venda['id']}/gta").content == PDF


def test_arquivo_que_nao_e_gta_e_recusado(fazenda: Fazenda) -> None:
    registro = fazenda.registro()
    html = b"<html><script>alert(1)</script></html>"
    resposta = enviar(fazenda, f"/records/{registro['id']}", "gta.xml", html, "application/xml")
    assert resposta.status_code == 422
    assert fazenda.detalhe(registro["id"])["gta"] is None


def test_gta_de_outra_propriedade_nao_e_vista(api: TestClient, fazenda: Fazenda) -> None:
    registro = fazenda.registro()
    enviar(fazenda, f"/records/{registro['id']}", "a.pdf", PDF, "application/pdf")
    outra = Fazenda(api, "maria@exemplo.com")
    caminho = f"{outra.base}/records/{registro['id']}/gta"
    assert api.get(caminho, headers=outra.cabecalho).status_code == 404
    alheia = api.get(f"{fazenda.base}/records/{registro['id']}/gta", headers=outra.cabecalho)
    assert alheia.status_code in (403, 404)
