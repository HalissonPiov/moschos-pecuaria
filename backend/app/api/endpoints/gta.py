"""GTA do registro e da venda: envia, baixa e remove (só membros da propriedade, RNF06)."""

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, File, Path, Response, UploadFile, status

from app.api.deps import CurrentMembership, DbSession, Storage
from app.api.erros import executar
from app.api.schemas.gta import GtaOut
from app.application.gta import (
    ArquivoDaGta,
    abrir_gta,
    registro_da_propriedade,
    remover_gta,
    trocar_gta,
    venda_da_propriedade,
)
from app.core.config import get_settings

router = APIRouter(prefix="/properties/{property_id}")

Id = Annotated[int, Path(gt=0)]
Arquivo = Annotated[
    UploadFile, File(description="GTA: imagem (JPEG, PNG ou WebP), PDF ou XML, até 8 MB.")
]


def _download(arquivo: ArquivoDaGta) -> Response:
    # Sempre como anexo: o XML não é aberto pelo navegador na origem do app.
    ascii_nome = arquivo.nome.encode("ascii", "ignore").decode() or "gta"
    return Response(
        content=arquivo.conteudo,
        media_type=arquivo.tipo,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": (
                f"attachment; filename=\"{ascii_nome}\"; filename*=UTF-8''{quote(arquivo.nome)}"
            ),
        },
    )


async def _ler(arquivo: UploadFile) -> bytes:
    return await arquivo.read(get_settings().foto_max_bytes + 1)


@router.put("/records/{record_id}/gta", summary="Envia ou troca a GTA do registro")
async def put_record_gta(
    record_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage, gta: Arquivo
) -> GtaOut:
    conteudo = await _ler(gta)
    pid = membro.propriedade.id

    def trocar():
        alvo = registro_da_propriedade(db, pid, record_id)
        return trocar_gta(
            db, storage, pid, alvo, conteudo, gta.filename, get_settings().foto_max_bytes
        )

    return GtaOut.de(executar(trocar))


@router.get("/records/{record_id}/gta", summary="Baixa a GTA do registro", response_class=Response)
def get_record_gta(record_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage):
    pid = membro.propriedade.id
    return _download(
        executar(lambda: abrir_gta(storage, registro_da_propriedade(db, pid, record_id)))
    )


@router.delete(
    "/records/{record_id}/gta",
    summary="Remove a GTA do registro",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_record_gta(
    record_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage
) -> None:
    pid = membro.propriedade.id
    executar(lambda: remover_gta(db, storage, registro_da_propriedade(db, pid, record_id)))


@router.put("/sales/{sale_id}/gta", summary="Envia ou troca a GTA da venda")
async def put_sale_gta(
    sale_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage, gta: Arquivo
) -> GtaOut:
    conteudo = await _ler(gta)
    pid = membro.propriedade.id

    def trocar():
        alvo = venda_da_propriedade(db, pid, sale_id)
        return trocar_gta(
            db, storage, pid, alvo, conteudo, gta.filename, get_settings().foto_max_bytes
        )

    return GtaOut.de(executar(trocar))


@router.get("/sales/{sale_id}/gta", summary="Baixa a GTA da venda", response_class=Response)
def get_sale_gta(sale_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage):
    pid = membro.propriedade.id
    return _download(executar(lambda: abrir_gta(storage, venda_da_propriedade(db, pid, sale_id))))


@router.delete(
    "/sales/{sale_id}/gta",
    summary="Remove a GTA da venda",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_sale_gta(
    sale_id: Id, membro: CurrentMembership, db: DbSession, storage: Storage
) -> None:
    pid = membro.propriedade.id
    executar(lambda: remover_gta(db, storage, venda_da_propriedade(db, pid, sale_id)))
