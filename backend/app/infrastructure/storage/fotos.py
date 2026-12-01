"""Armazenamento privado das fotos das notas (RNF06, RNF14, ADR 0006).

Os casos de uso dependem só da interface `PhotoStorage`. A implementação local grava em
um diretório privado; trocar de provedor é escrever outra implementação.
"""

import uuid
from pathlib import Path
from typing import Protocol

# Tipos aceitos e a extensão gravada. O tipo é conferido pelo conteúdo, não pelo nome.
EXTENSOES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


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
