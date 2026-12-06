"""Notas fiscais com foto (RF09, RF10, RF16, RN08, RN09, RNF06, ADR 0006)."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.costs.casos_de_uso import (
    REGISTRO_VENDIDO,
    CustoDetalhado,
    ItemDaCompra,
    NovaCompra,
    detalhar,
    preparar_custos,
)
from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.infrastructure.database.models import NotaFiscal
from app.infrastructure.repositories.custos import CustoRepository, FornecedorRepository
from app.infrastructure.repositories.notas import NotaRepository, NotaResumo
from app.infrastructure.storage.fotos import PhotoStorage, tipo_da_imagem

NOTA_NAO_ENCONTRADA = "Nota não encontrada."


@dataclass(frozen=True)
class NovaNota:
    fornecedor: str
    numero_documento: str | None
    data_compra: date
    valor_total: Decimal
    itens: list[ItemDaCompra]
    justificativa: str | None = None
    """RN05 (A13): item para registro vendido por inteiro."""


@dataclass(frozen=True)
class NotaComCustos:
    nota: NotaResumo
    custos: list[CustoDetalhado]


def validar_foto(conteudo: bytes, limite: int, oque: str = "a foto da nota") -> str:
    """Só JPEG, PNG e WebP, reconhecidos pelo conteúdo, até o limite de tamanho (ADR 0006)."""
    if not conteudo:
        raise DadosInvalidos("foto", f"Envie {oque}.")
    if len(conteudo) > limite:
        raise DadosInvalidos("foto", "A foto é grande demais. Tire outra ou escolha uma menor.")
    tipo = tipo_da_imagem(conteudo)
    if tipo is None:
        raise DadosInvalidos("foto", "Envie uma foto em JPEG, PNG ou WebP.")
    return tipo


def _nota(session: Session, propriedade_id: int, nota_id: int) -> NotaResumo:
    resumo = NotaRepository(session).obter(propriedade_id, nota_id)
    if resumo is None:
        raise NaoEncontrado(NOTA_NAO_ENCONTRADA)
    return resumo


def registrar_nota(
    session: Session,
    storage: PhotoStorage,
    propriedade_id: int,
    usuario_id: int,
    dados: NovaNota,
    foto: bytes,
    limite: int,
    hoje: date,
) -> NotaComCustos:
    """RF09 e RF10: a foto, a nota e os custos dela entram juntos ou não entram."""
    tipo = validar_foto(foto, limite)
    if not dados.fornecedor:
        raise DadosInvalidos("fornecedor", "Informe o fornecedor da nota.")
    compra = NovaCompra(
        fornecedor=dados.fornecedor, data_compra=dados.data_compra, itens=dados.itens
    )
    chave = storage.save(propriedade_id, foto, tipo)
    try:
        fornecedor = FornecedorRepository(session).obter_ou_criar(propriedade_id, dados.fornecedor)
        nota = NotaFiscal(
            propriedade_id=propriedade_id,
            fornecedor_id=fornecedor.id,
            numero_documento=dados.numero_documento,
            data_compra=dados.data_compra,
            valor_total=dados.valor_total,
            imagem_caminho=chave,
            imagem_mime=tipo,
            criado_por=usuario_id,
        )
        session.add(nota)
        session.flush()
        custos = preparar_custos(
            session,
            propriedade_id,
            usuario_id,
            compra,
            hoje,
            nota.id,
            justificativa=dados.justificativa,
        )
        session.commit()
    except Exception:
        session.rollback()
        storage.delete(chave)
        raise
    return NotaComCustos(
        nota=_nota(session, propriedade_id, nota.id),
        custos=detalhar(session, propriedade_id, custos),
    )


def listar_notas(session: Session, propriedade_id: int) -> list[NotaResumo]:
    return NotaRepository(session).listar(propriedade_id)


def abrir_foto(
    session: Session, storage: PhotoStorage, propriedade_id: int, nota_id: int
) -> tuple[bytes, str]:
    """RNF06: a foto só sai pela API autenticada, depois de conferir a propriedade."""
    nota = _nota(session, propriedade_id, nota_id).nota
    try:
        conteudo = storage.open(nota.imagem_caminho)
    except FileNotFoundError:
        raise NaoEncontrado("A foto desta nota não foi encontrada.") from None
    return conteudo, nota.imagem_mime or "image/jpeg"


def editar_nota(
    session: Session,
    propriedade_id: int,
    nota_id: int,
    fornecedor: str,
    numero_documento: str | None,
) -> NotaResumo:
    """O fornecedor da nota vale também para os lançamentos dela."""
    nota = _nota(session, propriedade_id, nota_id).nota
    travados = [
        custo
        for custo in CustoRepository(session).listar(propriedade_id)
        if custo.custo.nota_fiscal_id == nota_id and custo.bloqueado
    ]
    if travados:
        # RN05: a nota tem lançamento em lote vendido (correção justificada: A13).
        raise Conflito(None, REGISTRO_VENDIDO)
    novo = FornecedorRepository(session).obter_ou_criar(propriedade_id, fornecedor)
    nota.fornecedor_id = novo.id
    nota.numero_documento = numero_documento
    NotaRepository(session).trocar_fornecedor_dos_custos(nota_id, novo.id)
    session.commit()
    return _nota(session, propriedade_id, nota_id)


def trocar_foto(
    session: Session,
    storage: PhotoStorage,
    propriedade_id: int,
    nota_id: int,
    foto: bytes,
    limite: int,
) -> NotaResumo:
    tipo = validar_foto(foto, limite)
    nota = _nota(session, propriedade_id, nota_id).nota
    antiga = nota.imagem_caminho
    nota.imagem_caminho = storage.save(propriedade_id, foto, tipo)
    nota.imagem_mime = tipo
    session.commit()
    storage.delete(antiga)
    return _nota(session, propriedade_id, nota_id)


def excluir_nota(
    session: Session, storage: PhotoStorage, propriedade_id: int, nota_id: int
) -> None:
    """RF16 e RN09: a nota com lançamentos ativos fica; sem eles, sai com a foto."""
    resumo = _nota(session, propriedade_id, nota_id)
    if resumo.lancamentos_ativos:
        raise Conflito(None, "Estorne os lançamentos desta nota antes de excluí-la.")
    chave = resumo.nota.imagem_caminho
    NotaRepository(session).desvincular_custos(nota_id)
    session.delete(resumo.nota)
    session.commit()
    storage.delete(chave)
