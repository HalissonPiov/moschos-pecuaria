"""Rebanho da propriedade ativa: registros de estoque e animais (RF03 a RF05, ADR 0002)."""

from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Path, Query, Response, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import ErroDeCampo
from app.api.v1.schemas.records import (
    AtivoIn,
    DadosDoAnimalIn,
    DadosDoRegistroIn,
    NovoRegistroIn,
    RegistroDetalheOut,
    RegistroOut,
    SituacaoIn,
)
from app.application.herd.casos_de_uso import (
    Conflito,
    DadosDoAnimal,
    DadosDoRegistro,
    DadosInvalidos,
    NovoRegistro,
    RegistroNaoEncontrado,
    alterar_ativo,
    alterar_situacao,
    cadastrar_registro,
    editar_registro,
    excluir_registro,
    listar_registros,
    obter_registro,
)
from app.domain.herd.enums import ModoRegistro
from app.domain.herd.regras import StatusRegistro

router = APIRouter(prefix="/properties/{property_id}/records")

RegistroId = Annotated[int, Path(gt=0)]


def _hoje() -> date:
    return datetime.now(UTC).date()


def _executar[T](acao: Callable[[], T]) -> T:
    """Traduz os erros dos casos de uso para HTTP."""
    try:
        return acao()
    except RegistroNaoEncontrado:
        raise ErroDeCampo(status.HTTP_404_NOT_FOUND, "Lote ou animal não encontrado.") from None
    except DadosInvalidos as erro:
        raise ErroDeCampo(status.HTTP_422_UNPROCESSABLE_ENTITY, erro.mensagem, erro.campo) from None
    except Conflito as erro:
        raise ErroDeCampo(status.HTTP_409_CONFLICT, erro.mensagem, erro.campo) from None


def _vazio_vira_nulo(valor: str | None) -> str | None:
    return valor or None


def _animal(dados: DadosDoAnimalIn | None) -> DadosDoAnimal:
    if dados is None:
        return DadosDoAnimal()
    return DadosDoAnimal(
        nome=_vazio_vira_nulo(dados.nome),
        brinco=_vazio_vira_nulo(dados.brinco),
        sexo=dados.sexo,
        raca=_vazio_vira_nulo(dados.raca),
        cor=_vazio_vira_nulo(dados.cor),
        data_nascimento=dados.data_nascimento,
        nascimento_estimado=dados.nascimento_estimado and dados.data_nascimento is not None,
        observacao=_vazio_vira_nulo(dados.observacao),
    )


@router.get("", summary="Lista os registros com saldo e status (RF04)")
def list_records(
    membro: CurrentMembership,
    db: DbSession,
    status_registro: Annotated[StatusRegistro | None, Query(alias="status")] = None,
    modo: ModoRegistro | None = None,
    incluir_inativos: bool = False,
) -> list[RegistroOut]:
    return [
        RegistroOut.de(resumo)
        for resumo in listar_registros(
            db,
            membro.propriedade.id,
            status=status_registro,
            modo=modo,
            incluir_inativos=incluir_inativos,
        )
    ]


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra um lote ou animal e cria um animal por cabeça (RF03)",
)
def create_record(
    dados: NovoRegistroIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    novo = NovoRegistro(
        identificacao=dados.identificacao,
        modo=dados.modo_registro,
        quantidade=dados.quantidade,
        data_formacao=dados.data_formacao,
        origem=dados.origem,
        custo_aquisicao=dados.custo_aquisicao,
        peso_inicial_kg=dados.peso_inicial_kg,
        animal=_animal(dados.animal),
    )
    criado = _executar(lambda: cadastrar_registro(db, membro.propriedade.id, novo, _hoje()))
    return RegistroDetalheOut.com_animais(criado)


@router.get("/{record_id}", summary="Consulta o registro com os animais (RF04)")
def get_record(
    record_id: RegistroId, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    return RegistroDetalheOut.com_animais(
        _executar(lambda: obter_registro(db, membro.propriedade.id, record_id))
    )


@router.patch("/{record_id}", summary="Edita identificação, formação e origem (RF04)")
def update_record(
    record_id: RegistroId, dados: DadosDoRegistroIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    novos = DadosDoRegistro(
        identificacao=dados.identificacao,
        data_formacao=dados.data_formacao,
        origem=dados.origem,
        custo_aquisicao=dados.custo_aquisicao,
    )
    return RegistroDetalheOut.com_animais(
        _executar(lambda: editar_registro(db, membro.propriedade.id, record_id, novos, _hoje()))
    )


@router.put("/{record_id}/situacao", summary="Marca em produção ou pronto para venda (RF05)")
def set_situation(
    record_id: RegistroId, dados: SituacaoIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    return RegistroDetalheOut.com_animais(
        _executar(
            lambda: alterar_situacao(db, membro.propriedade.id, record_id, dados.situacao_producao)
        )
    )


@router.put("/{record_id}/ativo", summary="Inativa ou reativa o registro (RN04)")
def set_active(
    record_id: RegistroId, dados: AtivoIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    return RegistroDetalheOut.com_animais(
        _executar(lambda: alterar_ativo(db, membro.propriedade.id, record_id, dados.ativo))
    )


@router.delete(
    "/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Exclui o registro sem custos, vendas nem movimentações (RN04)",
)
def delete_record(record_id: RegistroId, membro: CurrentMembership, db: DbSession) -> Response:
    _executar(lambda: excluir_registro(db, membro.propriedade.id, record_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
