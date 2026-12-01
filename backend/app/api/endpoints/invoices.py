"""Notas fiscais com foto da propriedade ativa (RF09, RF16, RN08, RNF06, ADR 0002, ADR 0006)."""

from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, File, Form, Path, Response, UploadFile, status
from pydantic import ValidationError

from app.api.deps import CurrentMembership, DbSession, Storage
from app.api.erros import ErroDeCampo, executar
from app.api.schemas.costs import CustoOut, EdicaoDeNotaIn, NotaCriadaOut, NotaIn, NotaOut
from app.application.costs.casos_de_uso import ItemDaCompra
from app.application.costs.notas import (
    NovaNota,
    abrir_foto,
    editar_nota,
    excluir_nota,
    listar_notas,
    registrar_nota,
    trocar_foto,
)
from app.core.config import get_settings

router = APIRouter(prefix="/properties/{property_id}/invoices")

Id = Annotated[int, Path(gt=0)]


def _hoje() -> date:
    return datetime.now(UTC).date()


async def _ler_foto(foto: UploadFile) -> bytes:
    """Lê até um byte além do limite: o caso de uso recusa o que passar."""
    return await foto.read(get_settings().foto_max_bytes + 1)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Registra a nota com a foto e cria um custo por item (RF09, RF10)",
)
async def create_invoice(
    membro: CurrentMembership,
    db: DbSession,
    storage: Storage,
    foto: Annotated[UploadFile, File(description="Foto da nota: JPEG, PNG ou WebP.")],
    dados: Annotated[str, Form(description="JSON com fornecedor, data, total e itens.")],
) -> NotaCriadaOut:
    try:
        entrada = NotaIn.model_validate_json(dados)
    except ValidationError as erro:
        campo = str(erro.errors()[0]["loc"][0]) if erro.errors() else None
        raise ErroDeCampo(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Confira os dados da nota.", campo
        ) from None
    nota = NovaNota(
        fornecedor=entrada.fornecedor,
        numero_documento=entrada.numero_documento or None,
        data_compra=entrada.data_compra,
        valor_total=entrada.valor_total,
        itens=[
            ItemDaCompra(
                registro_id=item.registro_id,
                categoria_id=item.categoria_id,
                descricao=item.descricao,
                valor=item.valor,
            )
            for item in entrada.itens
        ],
    )
    conteudo = await _ler_foto(foto)
    criada = executar(
        lambda: registrar_nota(
            db,
            storage,
            membro.propriedade.id,
            membro.vinculo.usuario_id,
            nota,
            conteudo,
            get_settings().foto_max_bytes,
            _hoje(),
        )
    )
    return NotaCriadaOut(
        **NotaOut.de(criada.nota).model_dump(), custos=[CustoOut.de(c) for c in criada.custos]
    )


@router.get("", summary="Lista as notas, com a soma dos lançamentos ativos (RN08)")
def list_invoices(membro: CurrentMembership, db: DbSession) -> list[NotaOut]:
    return [NotaOut.de(resumo) for resumo in listar_notas(db, membro.propriedade.id)]


@router.get(
    "/{invoice_id}/photo",
    summary="Baixa a foto da nota, só para membros da propriedade (RNF06)",
    response_class=Response,
)
def get_invoice_photo(
    invoice_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage
) -> Response:
    conteudo, tipo = executar(lambda: abrir_foto(db, storage, membro.propriedade.id, invoice_id))
    return Response(
        content=conteudo,
        media_type=tipo,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.patch("/{invoice_id}", summary="Edita o fornecedor e o número da nota")
def update_invoice(
    invoice_id: Id, dados: EdicaoDeNotaIn, membro: CurrentMembership, db: DbSession
) -> NotaOut:
    return NotaOut.de(
        executar(
            lambda: editar_nota(
                db,
                membro.propriedade.id,
                invoice_id,
                dados.fornecedor,
                dados.numero_documento or None,
            )
        )
    )


@router.put("/{invoice_id}/photo", summary="Troca a foto da nota")
async def replace_invoice_photo(
    invoice_id: Id,
    membro: CurrentMembership,
    db: DbSession,
    storage: Storage,
    foto: Annotated[UploadFile, File(description="Nova foto: JPEG, PNG ou WebP.")],
) -> NotaOut:
    conteudo = await _ler_foto(foto)
    return NotaOut.de(
        executar(
            lambda: trocar_foto(
                db,
                storage,
                membro.propriedade.id,
                invoice_id,
                conteudo,
                get_settings().foto_max_bytes,
            )
        )
    )


@router.delete(
    "/{invoice_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Exclui a nota sem lançamentos ativos, com a foto",
)
def delete_invoice(
    invoice_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage
) -> Response:
    executar(lambda: excluir_nota(db, storage, membro.propriedade.id, invoice_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
