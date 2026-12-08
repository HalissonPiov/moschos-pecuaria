"""Propriedades do usuário (RF32, RF33, RN35, RN36) e propriedade ativa (ADR 0002)."""

from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Response, UploadFile, status

from app.api.deps import CurrentMembership, CurrentUser, DbSession, Storage
from app.api.erros import executar
from app.api.schemas.properties import (
    DadosDaPropriedadeIn,
    FazendaDeTesteOut,
    NovaPropriedadeIn,
    ParametrosIn,
    PropriedadeCriadaOut,
    PropriedadeOut,
)
from app.application.demo.fazenda_de_teste import em_criacao
from app.application.properties.casos_de_uso import (
    DadosDaPropriedade,
    NovaPropriedade,
    Parametros,
    TermoDesatualizado,
    abrir_capa,
    alterar_parametros,
    cadastrar_propriedade,
    editar_propriedade,
    listar_propriedades,
    remover_capa,
    trocar_capa,
)
from app.core.config import get_settings
from app.domain.costs.categorias import CATEGORIAS_SUGERIDAS

router = APIRouter(prefix="/properties")


@router.get("", summary="Lista as propriedades ativas do usuário")
def list_properties(usuario: CurrentUser, db: DbSession) -> list[PropriedadeOut]:
    return [PropriedadeOut.de(membro) for membro in listar_propriedades(db, usuario.id)]


@router.get(
    "/fazenda-de-teste",
    summary="Diz se a fazenda de teste da conta ainda está sendo criada",
)
def test_farm_status(usuario: CurrentUser) -> FazendaDeTesteOut:
    # Antes de "/{property_id}": senão o texto cairia na rota do id.
    return FazendaDeTesteOut(criando=em_criacao(usuario.id))


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra uma propriedade com a declaração do papel",
)
def create_property(
    dados: NovaPropriedadeIn, usuario: CurrentUser, db: DbSession
) -> PropriedadeCriadaOut:
    try:
        membro = cadastrar_propriedade(
            db,
            usuario.id,
            NovaPropriedade(
                nome=dados.nome,
                municipio=dados.municipio,
                uf=dados.uf,
                area_hectares=dados.area_hectares,
                titular_nome=dados.titular_nome,
                papel=dados.papel,
                versao_termo=dados.versao_termo,
            ),
        )
    except TermoDesatualizado:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="O termo de declaração mudou. Leia a versão atual e aceite de novo.",
        ) from None
    return PropriedadeCriadaOut(
        **PropriedadeOut.de(membro).model_dump(), categorias_criadas=list(CATEGORIAS_SUGERIDAS)
    )


@router.get("/{property_id}", summary="Consulta a propriedade ativa")
def get_property(membro: CurrentMembership) -> PropriedadeOut:
    return PropriedadeOut.de(membro)


@router.put(
    "/{property_id}/parametros",
    summary="Altera rendimento de carcaça, praça da cotação e dias de aviso (RN13, RN18, RN27)",
)
def update_parameters(
    dados: ParametrosIn, membro: CurrentMembership, db: DbSession
) -> PropriedadeOut:
    return PropriedadeOut.de(
        alterar_parametros(
            db,
            membro,
            Parametros(
                rendimento_carcaca_pct=dados.rendimento_carcaca_pct,
                praca_padrao=dados.praca_padrao,
                dias_alerta_vencimento=dados.dias_alerta_vencimento,
            ),
        )
    )


@router.patch("/{property_id}", summary="Edita nome, município, UF e área da propriedade")
def update_property(
    dados: DadosDaPropriedadeIn, membro: CurrentMembership, db: DbSession
) -> PropriedadeOut:
    return PropriedadeOut.de(
        editar_propriedade(
            db,
            membro,
            DadosDaPropriedade(
                nome=dados.nome,
                municipio=dados.municipio,
                uf=dados.uf,
                area_hectares=dados.area_hectares,
            ),
        )
    )


@router.get(
    "/{property_id}/cover",
    summary="Baixa a foto de capa, só para membros da propriedade (RNF06)",
    response_class=Response,
)
def get_cover(membro: CurrentMembership, storage: Storage) -> Response:
    conteudo, tipo = executar(lambda: abrir_capa(storage, membro))
    return Response(
        content=conteudo,
        media_type=tipo,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.put("/{property_id}/cover", summary="Envia ou troca a foto de capa da propriedade")
async def replace_cover(
    membro: CurrentMembership,
    db: DbSession,
    storage: Storage,
    foto: Annotated[UploadFile, File(description="Foto de capa: JPEG, PNG ou WebP.")],
) -> PropriedadeOut:
    limite = get_settings().foto_max_bytes
    conteudo = await foto.read(limite + 1)
    return PropriedadeOut.de(executar(lambda: trocar_capa(db, storage, membro, conteudo, limite)))


@router.delete("/{property_id}/cover", summary="Remove a foto de capa da propriedade")
def delete_cover(membro: CurrentMembership, db: DbSession, storage: Storage) -> PropriedadeOut:
    return PropriedadeOut.de(remover_capa(db, storage, membro))
