"""Notas fiscais com foto: armazenamento privado, acesso autenticado e vínculo com os custos.

RF09, RF10, RF16, RN05, RN08, RN09, RNF06, RNF14, ADR 0002 e ADR 0006.
"""

import json
from collections.abc import Iterator
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_storage
from app.core.config import get_settings
from app.infrastructure.database.models import Animal, Custo, NotaFiscal, Venda
from app.infrastructure.storage.fotos import LocalPhotoStorage
from app.main import app

pytestmark = pytest.mark.db

JPEG = b"\xff\xd8\xff\xe0" + b"foto-da-nota" * 20
PNG = b"\x89PNG\r\n\x1a\n" + b"png" * 20
HOJE = date.today().isoformat()
LOTE = {
    "identificacao": "Lote Safra 25",
    "modo_registro": "lote",
    "quantidade": 3,
    "data_formacao": "2026-10-01",
    "origem": "aquisicao",
    "custo_aquisicao": "0",
}


@pytest.fixture
def pasta(tmp_path: Path) -> Iterator[Path]:
    """Diretório privado das fotos, só deste teste."""
    app.dependency_overrides[get_storage] = lambda: LocalPhotoStorage(tmp_path)
    yield tmp_path
    app.dependency_overrides.pop(get_storage, None)


class Fazenda:
    def __init__(self, api: TestClient, email: str = "joao@exemplo.com") -> None:
        self.api = api
        self.cabecalho = entrar(api, email)
        self.id = cadastrar(api, self.cabecalho)["id"]
        self.base = f"/properties/{self.id}"
        self.lote = api.post(f"{self.base}/records", json=LOTE, headers=self.cabecalho).json()

    def categoria(self, nome: str) -> int:
        categorias = self.api.get(f"{self.base}/categories", headers=self.cabecalho).json()
        return next(c["id"] for c in categorias if c["nome"] == nome)

    def dados(self, **alteracoes: object) -> dict:
        return {
            "fornecedor": "Agropecuária Ponte Nova",
            "numero_documento": "18492",
            "data_compra": HOJE,
            "valor_total": "2400.00",
            "itens": [
                {
                    "registro_id": self.lote["id"],
                    "categoria_id": self.categoria("Suplementos"),
                    "descricao": "Sal mineral proteinado",
                    "valor": "2184.70",
                }
            ],
            **alteracoes,
        }

    def enviar(self, foto: bytes = JPEG, nome: str = "nota.jpg", **alteracoes: object):
        return self.api.post(
            f"{self.base}/invoices",
            files={"foto": (nome, foto, "image/jpeg")},
            data={"dados": json.dumps(self.dados(**alteracoes))},
            headers=self.cabecalho,
        )


@pytest.fixture
def fazenda(api: TestClient, pasta: Path) -> Fazenda:
    return Fazenda(api)


# Registro da nota (RF09, RF10, RN08) ------------------------------------------


def test_nota_com_foto_cria_os_custos_vinculados(
    fazenda: Fazenda, pasta: Path, session: Session
) -> None:
    resposta = fazenda.enviar(nome="../../segredo.jpg")

    assert resposta.status_code == 201, resposta.text
    nota = resposta.json()
    assert nota["fornecedor"] == "Agropecuária Ponte Nova"
    assert nota["numero_documento"] == "18492"
    assert nota["lancamentos_ativos"] == 1
    assert nota["soma_lancamentos"] == "2184.70"
    assert nota["diferenca"] == "215.30"  # RN08: só um aviso, a nota foi gravada
    assert [c["nota_fiscal_id"] for c in nota["custos"]] == [nota["id"]]
    assert nota["custos"][0]["fornecedor"] == "Agropecuária Ponte Nova"
    gravada = session.get(NotaFiscal, nota["id"])
    # A chave é gerada pelo servidor; o nome enviado nunca vira caminho (ADR 0006).
    assert gravada.imagem_caminho.startswith(f"{fazenda.id}/")
    assert "segredo" not in gravada.imagem_caminho
    assert gravada.imagem_mime == "image/jpeg"
    assert (pasta / gravada.imagem_caminho).read_bytes() == JPEG


def test_lista_as_notas_da_propriedade(fazenda: Fazenda) -> None:
    fazenda.enviar()
    fazenda.enviar(foto=PNG, nome="nota.png", fornecedor="Vet Rural", valor_total="2184.70")

    notas = fazenda.api.get(f"{fazenda.base}/invoices", headers=fazenda.cabecalho).json()

    assert sorted(n["fornecedor"] for n in notas) == ["Agropecuária Ponte Nova", "Vet Rural"]
    assert {n["diferenca"] for n in notas} == {"215.30", "0.00"}


@pytest.mark.parametrize(
    ("foto", "mensagem"),
    [
        (b"", "Envie a foto da nota."),
        (b"%PDF-1.7 documento", "Envie uma foto em JPEG, PNG ou WebP."),
        (b"<script>alert(1)</script>", "Envie uma foto em JPEG, PNG ou WebP."),
    ],
)
def test_so_aceita_fotos_jpeg_png_ou_webp(
    fazenda: Fazenda, pasta: Path, foto: bytes, mensagem: str
) -> None:
    resposta = fazenda.enviar(foto=foto)

    assert resposta.status_code == 422
    assert resposta.json() == {"detail": mensagem, "campo": "foto"}
    assert not any(pasta.rglob("*.*"))


def test_foto_acima_do_limite_e_recusada(fazenda: Fazenda, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "foto_max_bytes", 50)

    resposta = fazenda.enviar()

    assert resposta.status_code == 422
    assert "grande demais" in resposta.json()["detail"]


def test_dados_invalidos_apontam_o_campo(fazenda: Fazenda) -> None:
    sem_fornecedor = fazenda.enviar(fornecedor="")
    sem_itens = fazenda.enviar(itens=[])

    assert sem_fornecedor.status_code == 422
    assert sem_fornecedor.json()["campo"] == "fornecedor"
    assert sem_itens.json()["campo"] == "itens"


def test_falha_nos_itens_nao_deixa_nota_nem_foto(
    fazenda: Fazenda, pasta: Path, session: Session
) -> None:
    resposta = fazenda.enviar(data_compra="2999-01-01")

    assert resposta.status_code == 422
    assert resposta.json()["campo"] == "data_compra"
    assert session.scalar(select(NotaFiscal.id)) is None
    assert not any(pasta.rglob("*.*"))


# Foto privada (RNF06, ADR 0006) ------------------------------------------------


def test_membro_baixa_a_foto_sem_cache_publico(fazenda: Fazenda) -> None:
    nota = fazenda.enviar().json()

    resposta = fazenda.api.get(
        f"{fazenda.base}/invoices/{nota['id']}/photo", headers=fazenda.cabecalho
    )

    assert resposta.status_code == 200
    assert resposta.content == JPEG
    assert resposta.headers["content-type"] == "image/jpeg"
    assert resposta.headers["cache-control"] == "private, no-store"


def test_foto_de_outra_propriedade_e_negada(api: TestClient, pasta: Path) -> None:
    """Teste obrigatório da ADR 0006: ninguém de fora vê a nota, nem pelo id."""
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    nota_do_joao = joao.enviar().json()

    pela_propriedade_dele = api.get(
        f"{joao.base}/invoices/{nota_do_joao['id']}/photo", headers=ana.cabecalho
    )
    pela_propriedade_dela = api.get(
        f"{ana.base}/invoices/{nota_do_joao['id']}/photo", headers=ana.cabecalho
    )
    sem_token = api.get(f"{joao.base}/invoices/{nota_do_joao['id']}/photo")

    assert pela_propriedade_dele.status_code == 404
    assert pela_propriedade_dela.status_code == 404
    assert sem_token.status_code == 401
    assert api.get(f"{ana.base}/invoices", headers=ana.cabecalho).json() == []
    assert (
        api.delete(f"{ana.base}/invoices/{nota_do_joao['id']}", headers=ana.cabecalho).status_code
        == 404
    )
    assert (
        api.patch(
            f"{ana.base}/invoices/{nota_do_joao['id']}",
            json={"fornecedor": "x"},
            headers=ana.cabecalho,
        ).status_code
        == 404
    )


def test_armazenamento_local_nao_sai_do_diretorio(tmp_path: Path) -> None:
    storage = LocalPhotoStorage(tmp_path / "fotos")

    with pytest.raises(FileNotFoundError):
        storage.open("../../etc/passwd")
    chave = storage.save(7, JPEG, "image/jpeg")
    assert chave.startswith("7/") and chave.endswith(".jpg")
    assert storage.open(chave) == JPEG
    storage.delete(chave)
    assert not (tmp_path / "fotos" / chave).exists()


# Edição, troca de foto e exclusão (RF16, RN09) --------------------------------


def test_editar_nota_muda_o_fornecedor_dos_lancamentos(fazenda: Fazenda) -> None:
    nota = fazenda.enviar().json()

    resposta = fazenda.api.patch(
        f"{fazenda.base}/invoices/{nota['id']}",
        json={"fornecedor": "Casa do Criador", "numero_documento": ""},
        headers=fazenda.cabecalho,
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["fornecedor"] == "Casa do Criador"
    assert resposta.json()["numero_documento"] is None
    custos = fazenda.api.get(f"{fazenda.base}/costs", headers=fazenda.cabecalho).json()
    assert {c["fornecedor"] for c in custos} == {"Casa do Criador"}


def test_trocar_foto_apaga_a_antiga(fazenda: Fazenda, pasta: Path) -> None:
    nota = fazenda.enviar().json()
    antigas = set(pasta.rglob("*.jpg"))

    resposta = fazenda.api.put(
        f"{fazenda.base}/invoices/{nota['id']}/photo",
        files={"foto": ("nova.png", PNG, "image/png")},
        headers=fazenda.cabecalho,
    )
    foto = fazenda.api.get(f"{fazenda.base}/invoices/{nota['id']}/photo", headers=fazenda.cabecalho)

    assert resposta.status_code == 200
    assert foto.content == PNG
    assert foto.headers["content-type"] == "image/png"
    assert not any(caminho.exists() for caminho in antigas)


def test_nota_so_e_excluida_sem_lancamentos_ativos(
    fazenda: Fazenda, pasta: Path, session: Session
) -> None:
    nota = fazenda.enviar().json()
    custo_id = nota["custos"][0]["id"]
    caminho = pasta / session.get(NotaFiscal, nota["id"]).imagem_caminho

    com_lancamento = fazenda.api.delete(
        f"{fazenda.base}/invoices/{nota['id']}", headers=fazenda.cabecalho
    )
    fazenda.api.post(f"{fazenda.base}/costs/{custo_id}/estorno", headers=fazenda.cabecalho)
    sem_lancamento = fazenda.api.delete(
        f"{fazenda.base}/invoices/{nota['id']}", headers=fazenda.cabecalho
    )

    assert com_lancamento.status_code == 409
    assert sem_lancamento.status_code == 204
    assert not caminho.exists()
    session.expire_all()
    assert session.get(Custo, custo_id).nota_fiscal_id is None  # o estorno fica no histórico


def test_nota_de_lote_vendido_nao_muda_de_fornecedor(fazenda: Fazenda, session: Session) -> None:
    """RN05: a nota tem lançamento em lote vendido."""
    nota = fazenda.enviar().json()
    venda = Venda(
        registro_estoque_id=fazenda.lote["id"],
        data_venda=date.today(),
        quantidade_cabecas=3,
        arrobas_carcaca_informadas=Decimal(50),
        arrobas_vendidas=Decimal(50),
        preco_arroba=Decimal(318),
        custo_alocado=Decimal("2184.70"),
    )
    session.add(venda)
    session.flush()
    for animal in session.scalars(
        select(Animal).where(Animal.registro_estoque_id == fazenda.lote["id"])
    ):
        animal.venda_id = venda.id
    session.flush()

    resposta = fazenda.api.patch(
        f"{fazenda.base}/invoices/{nota['id']}",
        json={"fornecedor": "Outro"},
        headers=fazenda.cabecalho,
    )

    assert resposta.status_code == 409
    assert "travados" in resposta.json()["detail"]
