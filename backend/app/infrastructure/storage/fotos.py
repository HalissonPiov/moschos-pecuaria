"""Armazenamento privado das fotos das notas (RNF06, RNF14, ADR 0006).

Os casos de uso dependem só da interface `PhotoStorage`. A implementação local grava em
um diretório privado; trocar de provedor é escrever outra implementação.
"""

import uuid
from pathlib import Path
from typing import Protocol

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.infrastructure.database.models import Foto

# Tipos aceitos e a extensão gravada. O tipo é conferido pelo conteúdo, não pelo nome.
EXTENSOES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "application/pdf": "pdf",
    "application/xml": "xml",
}


class FotoInvalida(Exception):
    def __init__(self, mensagem: str) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem


def tipo_da_imagem(conteudo: bytes) -> str | None:
    """Reconhece JPEG, PNG e WebP pelos primeiros bytes do arquivo."""
    if conteudo.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if conteudo.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if conteudo[:4] == b"RIFF" and conteudo[8:12] == b"WEBP":
        return "image/webp"
    return None


def tipo_do_documento(conteudo: bytes) -> str | None:
    """Imagem, PDF ou XML (GTA), reconhecidos pelo começo do arquivo, não pelo nome."""
    if tipo := tipo_da_imagem(conteudo):
        return tipo
    if conteudo.startswith(b"%PDF-"):
        return "application/pdf"
    inicio = conteudo.removeprefix(b"\xef\xbb\xbf").lstrip()
    if inicio.startswith(b"<?xml"):
        return "application/xml"
    return None


class PhotoStorage(Protocol):
    def save(self, propriedade_id: int, conteudo: bytes, tipo: str) -> str:
        """Grava a foto e devolve a chave gerada pelo servidor."""

    def open(self, chave: str) -> bytes: ...

    def delete(self, chave: str) -> None: ...


class LocalPhotoStorage:
    """Grava em `<base>/<propriedade_id>/<uuid>.<extensão>`; o nome enviado nunca vira caminho."""

    def __init__(self, base: str | Path) -> None:
        self.base = Path(base).resolve()

    def _caminho(self, chave: str) -> Path:
        caminho = (self.base / chave).resolve()
        if not caminho.is_relative_to(self.base):
            raise FileNotFoundError(chave)
        return caminho

    def save(self, propriedade_id: int, conteudo: bytes, tipo: str) -> str:
        chave = f"{propriedade_id}/{uuid.uuid4().hex}.{EXTENSOES[tipo]}"
        caminho = self._caminho(chave)
        caminho.parent.mkdir(parents=True, exist_ok=True)
        caminho.write_bytes(conteudo)
        return chave

    def open(self, chave: str) -> bytes:
        return self._caminho(chave).read_bytes()

    def delete(self, chave: str) -> None:
        self._caminho(chave).unlink(missing_ok=True)


class DatabasePhotoStorage:
    """Grava a foto na tabela ``foto`` (``bytea``); a chave é o id em texto (ADR 0008).

    `save` só faz flush: a foto entra na mesma transação do registro que a usa, então ou as
    duas coisas são gravadas ou nenhuma. `delete` confirma por conta própria, porque os casos
    de uso o chamam depois do commit.
    """

    def __init__(self, session: Session) -> None:
        self.session = session

    @staticmethod
    def _id(chave: str) -> int:
        if not chave.isdigit():
            raise FileNotFoundError(chave)
        return int(chave)

    def save(self, propriedade_id: int, conteudo: bytes, tipo: str) -> str:
        foto = Foto(propriedade_id=propriedade_id, mime=tipo, conteudo=conteudo)
        self.session.add(foto)
        self.session.flush()
        return str(foto.id)

    def open(self, chave: str) -> bytes:
        conteudo = self.session.scalar(select(Foto.conteudo).where(Foto.id == self._id(chave)))
        if conteudo is None:
            raise FileNotFoundError(chave)
        return conteudo

    def delete(self, chave: str) -> None:
        if not chave.isdigit():
            return
        self.session.execute(delete(Foto).where(Foto.id == int(chave)))
        self.session.commit()
