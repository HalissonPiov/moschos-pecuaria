"""Guia de Trânsito Animal (GTA): um arquivo opcional por registro e por venda.

Imagem (JPEG, PNG, WebP), PDF ou XML, reconhecidos pelo conteúdo. O arquivo fica no mesmo
armazenamento privado das fotos (ADR 0006, ADR 0008) e só membros da propriedade o baixam.
"""

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.erros import DadosInvalidos, NaoEncontrado
from app.infrastructure.database.models import RegistroEstoque, Venda
from app.infrastructure.storage.fotos import PhotoStorage, tipo_do_documento

SEM_GTA = "Nenhuma GTA anexada."
REGISTRO_NAO_ENCONTRADO = "Registro não encontrado."
VENDA_NAO_ENCONTRADA = "Venda não encontrada."
EXTENSAO = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "application/pdf": "pdf",
    "application/xml": "xml",
}

ComGta = RegistroEstoque | Venda


@dataclass(frozen=True)
class ArquivoDaGta:
    conteudo: bytes
    tipo: str
    nome: str


def registro_da_propriedade(
    session: Session, propriedade_id: int, registro_id: int
) -> RegistroEstoque:
    registro = session.scalar(
        select(RegistroEstoque).where(
            RegistroEstoque.id == registro_id, RegistroEstoque.propriedade_id == propriedade_id
        )
    )
    if registro is None:
        raise NaoEncontrado(REGISTRO_NAO_ENCONTRADO)
    return registro


def venda_da_propriedade(session: Session, propriedade_id: int, venda_id: int) -> Venda:
    venda = session.scalar(
        select(Venda)
        .join(RegistroEstoque, RegistroEstoque.id == Venda.registro_estoque_id)
        .where(Venda.id == venda_id, RegistroEstoque.propriedade_id == propriedade_id)
    )
    if venda is None:
        raise NaoEncontrado(VENDA_NAO_ENCONTRADA)
    return venda


def _nome_seguro(nome: str | None, tipo: str) -> str:
    """Só o nome do arquivo, sem pastas nem caracteres de controle, com a extensão do tipo real."""
    base = re.split(r"[\\/]", nome or "")[-1]
    base = re.sub(r"[\x00-\x1f\x7f\"]", "", base).strip().rsplit(".", 1)[0][:150]
    return f"{base or 'gta'}.{EXTENSAO[tipo]}"


def validar_gta(conteudo: bytes, limite: int) -> str:
    if not conteudo:
        raise DadosInvalidos("gta", "Envie o arquivo da GTA.")
    if len(conteudo) > limite:
        raise DadosInvalidos("gta", "O arquivo é grande demais. Envie um de até 8 MB.")
    tipo = tipo_do_documento(conteudo)
    if tipo is None:
        raise DadosInvalidos("gta", "Envie a GTA em imagem (JPEG, PNG ou WebP), PDF ou XML.")
    return tipo


def trocar_gta(
    session: Session,
    storage: PhotoStorage,
    propriedade_id: int,
    alvo: ComGta,
    conteudo: bytes,
    nome: str | None,
    limite: int,
) -> ComGta:
    """Grava a nova GTA e só então apaga a anterior, para não ficar sem nenhuma se algo falhar."""
    tipo = validar_gta(conteudo, limite)
    anterior = alvo.gta_caminho
    chave = storage.save(propriedade_id, conteudo, tipo)
    try:
        alvo.gta_caminho = chave
        alvo.gta_mime = tipo
        alvo.gta_nome = _nome_seguro(nome, tipo)
        session.commit()
    except Exception:
        session.rollback()
        storage.delete(chave)
        raise
    if anterior:
        storage.delete(anterior)
    return alvo


def remover_gta(session: Session, storage: PhotoStorage, alvo: ComGta) -> ComGta:
    anterior = alvo.gta_caminho
    alvo.gta_caminho = alvo.gta_mime = alvo.gta_nome = None
    session.commit()
    if anterior:
        storage.delete(anterior)
    return alvo


def abrir_gta(storage: PhotoStorage, alvo: ComGta) -> ArquivoDaGta:
    if not alvo.gta_caminho:
        raise NaoEncontrado(SEM_GTA)
    try:
        conteudo = storage.open(alvo.gta_caminho)
    except FileNotFoundError:
        raise NaoEncontrado(SEM_GTA) from None
    tipo = alvo.gta_mime or "application/octet-stream"
    return ArquivoDaGta(conteudo, tipo, alvo.gta_nome or f"gta.{EXTENSAO.get(tipo, 'bin')}")
