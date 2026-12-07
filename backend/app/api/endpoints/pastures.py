"""Pastos da propriedade ativa (RF06, ADR 0002)."""

from typing import Annotated

from fastapi import APIRouter, Path, Response, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.pastures import PastoAtivoIn, PastoIn, PastoOut
from app.application.herd.pastos import (
    alterar_pasto_ativo,
    criar_pasto,
    editar_pasto,
    excluir_pasto,
    listar_pastos,
)

router = APIRouter(prefix="/properties/{property_id}/pastures")

PastoId = Annotated[int, Path(gt=0)]


@router.get("", summary="Lista os pastos, com os animais de cada um (RF06)")
def list_pastures(
    membro: CurrentMembership, db: DbSession, incluir_inativos: bool = False
) -> list[PastoOut]:
    return [
        PastoOut.de(item)
        for item in listar_pastos(db, membro.propriedade.id, incluir_inativos=incluir_inativos)
    ]


@router.post("", status_code=status.HTTP_201_CREATED, summary="Cadastra um pasto (RF06)")
def create_pasture(dados: PastoIn, membro: CurrentMembership, db: DbSession) -> PastoOut:
    return PastoOut.de(
        executar(lambda: criar_pasto(db, membro.propriedade.id, dados.nome, dados.area_hectares))
    )


@router.patch("/{pasture_id}", summary="Renomeia o pasto e altera a área")
def update_pasture(
    pasture_id: PastoId, dados: PastoIn, membro: CurrentMembership, db: DbSession
) -> PastoOut:
    return PastoOut.de(
        executar(
            lambda: editar_pasto(
                db, membro.propriedade.id, pasture_id, dados.nome, dados.area_hectares
            )
        )
    )


@router.put("/{pasture_id}/ativo", summary="Inativa ou reativa o pasto")
def set_pasture_active(
    pasture_id: PastoId, dados: PastoAtivoIn, membro: CurrentMembership, db: DbSession
) -> PastoOut:
    return PastoOut.de(
        executar(lambda: alterar_pasto_ativo(db, membro.propriedade.id, pasture_id, dados.ativo))
    )


@router.delete(
    "/{pasture_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Exclui um pasto que nunca teve animais",
)
def delete_pasture(pasture_id: PastoId, membro: CurrentMembership, db: DbSession) -> Response:
    executar(lambda: excluir_pasto(db, membro.propriedade.id, pasture_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
