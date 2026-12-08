"""Rebanho da propriedade ativa: registros de estoque e animais (RF03 a RF05, ADR 0002)."""

from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Path, Query, Response, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.records import (
    AnimaisEmMassaIn,
    AnimalIn,
    AtivoIn,
    DadosDoAnimalIn,
    DadosDoRegistroIn,
    NovoRegistroIn,
    PesagemIn,
    PesagemOut,
    RegistroDetalheOut,
    RegistroOut,
    SituacaoIn,
)
from app.application.herd.animais import (
    DadosDoAnimalEditado,
    editar_animais_em_massa,
    editar_animal,
)
from app.application.herd.casos_de_uso import (
    DadosDoAnimal,
    DadosDoRegistro,
    NovoRegistro,
    alterar_ativo,
    alterar_situacao,
    cadastrar_registro,
    editar_registro,
    excluir_registro,
    listar_registros,
    obter_registro,
)
from app.application.herd.pesagens import (
    DadosDaPesagem,
    excluir_pesagem,
    listar_pesagens,
    registrar_pesagem,
)
from app.application.market.casos_de_uso import cotacao_de_referencia
from app.core.datas import hoje
from app.domain.herd.enums import ModoRegistro
from app.domain.herd.regras import StatusRegistro

router = APIRouter(prefix="/properties/{property_id}/records")

RegistroId = Annotated[int, Path(gt=0)]


def _cotacao(db: DbSession, membro: CurrentMembership) -> Decimal | None:
    """RF27: o valor da cotação de referência, para comparar com o equilíbrio de cada registro."""
    cotacao = cotacao_de_referencia(db, membro.propriedade)
    return None if cotacao is None else cotacao.valor_arroba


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
        pasto_id=dados.pasto_id,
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
    cotacao = _cotacao(db, membro)
    return [
        RegistroOut.de(resumo, cotacao)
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
        observacao=_vazio_vira_nulo(dados.observacao),
        animal=_animal(dados.animal),
    )
    criado = executar(lambda: cadastrar_registro(db, membro.propriedade.id, novo, hoje()))
    return RegistroDetalheOut.com_animais(criado, _cotacao(db, membro))


@router.get("/{record_id}", summary="Consulta o registro com os animais (RF04)")
def get_record(
    record_id: RegistroId, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    return RegistroDetalheOut.com_animais(
        executar(lambda: obter_registro(db, membro.propriedade.id, record_id)),
        _cotacao(db, membro),
    )


@router.patch("/{record_id}", summary="Edita identificação, formação, origem e observação (RF04)")
def update_record(
    record_id: RegistroId, dados: DadosDoRegistroIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    novos = DadosDoRegistro(
        identificacao=dados.identificacao,
        data_formacao=dados.data_formacao,
        origem=dados.origem,
        custo_aquisicao=dados.custo_aquisicao,
        observacao=_vazio_vira_nulo(dados.observacao),
    )
    return RegistroDetalheOut.com_animais(
        executar(lambda: editar_registro(db, membro.propriedade.id, record_id, novos, hoje())),
        _cotacao(db, membro),
    )


@router.patch(
    "/{record_id}/animals", summary="Preenche os dados de vários animais de uma vez (RF06)"
)
def update_animals(
    record_id: RegistroId, dados: AnimaisEmMassaIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    campos = {
        campo: (_vazio_vira_nulo(valor) if isinstance(valor, str) else valor)
        for campo, valor in dados.model_dump(exclude={"animais"}, exclude_unset=True).items()
    }
    if "data_nascimento" not in campos:
        campos.pop("nascimento_estimado", None)
    return RegistroDetalheOut.com_animais(
        executar(
            lambda: editar_animais_em_massa(
                db, membro.propriedade.id, record_id, dados.animais, campos, hoje()
            )
        ),
        _cotacao(db, membro),
    )


@router.put("/{record_id}/animals/{animal_id}", summary="Edita os dados de um animal (RF06)")
def update_animal(
    record_id: RegistroId,
    animal_id: Annotated[int, Path(gt=0)],
    dados: AnimalIn,
    membro: CurrentMembership,
    db: DbSession,
) -> RegistroDetalheOut:
    novos = DadosDoAnimalEditado(
        nome=_vazio_vira_nulo(dados.nome),
        brinco=_vazio_vira_nulo(dados.brinco),
        sexo=dados.sexo,
        raca=_vazio_vira_nulo(dados.raca),
        cor=_vazio_vira_nulo(dados.cor),
        data_nascimento=dados.data_nascimento,
        nascimento_estimado=dados.nascimento_estimado,
        peso_inicial_kg=dados.peso_inicial_kg,
        pasto_id=dados.pasto_id,
        observacao=_vazio_vira_nulo(dados.observacao),
    )
    return RegistroDetalheOut.com_animais(
        executar(
            lambda: editar_animal(db, membro.propriedade.id, record_id, animal_id, novos, hoje())
        ),
        _cotacao(db, membro),
    )


@router.get(
    "/{record_id}/animals/{animal_id}/weighings",
    summary="Lista as pesagens de um animal (RF08)",
)
def list_weighings(
    record_id: RegistroId,
    animal_id: Annotated[int, Path(gt=0)],
    membro: CurrentMembership,
    db: DbSession,
) -> list[PesagemOut]:
    pesagens = executar(lambda: listar_pesagens(db, membro.propriedade.id, record_id, animal_id))
    return [
        PesagemOut(id=p.id, data_pesagem=p.data_pesagem, peso_kg=p.peso_kg, observacao=p.observacao)
        for p in pesagens
    ]


@router.post(
    "/{record_id}/animals/{animal_id}/weighings",
    status_code=status.HTTP_201_CREATED,
    summary="Registra uma pesagem do animal (RF08)",
)
def create_weighing(
    record_id: RegistroId,
    animal_id: Annotated[int, Path(gt=0)],
    dados: PesagemIn,
    membro: CurrentMembership,
    db: DbSession,
) -> RegistroDetalheOut:
    nova = DadosDaPesagem(
        data_pesagem=dados.data_pesagem,
        peso_kg=dados.peso_kg,
        observacao=_vazio_vira_nulo(dados.observacao),
    )
    return RegistroDetalheOut.com_animais(
        executar(
            lambda: registrar_pesagem(db, membro.propriedade.id, record_id, animal_id, nova, hoje())
        ),
        _cotacao(db, membro),
    )


@router.delete(
    "/{record_id}/animals/{animal_id}/weighings/{weighing_id}",
    summary="Exclui uma pesagem do animal (RF08)",
)
def delete_weighing(
    record_id: RegistroId,
    animal_id: Annotated[int, Path(gt=0)],
    weighing_id: Annotated[int, Path(gt=0)],
    membro: CurrentMembership,
    db: DbSession,
) -> RegistroDetalheOut:
    return RegistroDetalheOut.com_animais(
        executar(
            lambda: excluir_pesagem(db, membro.propriedade.id, record_id, animal_id, weighing_id)
        ),
        _cotacao(db, membro),
    )


@router.put("/{record_id}/situacao", summary="Marca em produção ou pronto para venda (RF05)")
def set_situation(
    record_id: RegistroId, dados: SituacaoIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    return RegistroDetalheOut.com_animais(
        executar(
            lambda: alterar_situacao(db, membro.propriedade.id, record_id, dados.situacao_producao)
        ),
        _cotacao(db, membro),
    )


@router.put("/{record_id}/ativo", summary="Inativa ou reativa o registro (RN04)")
def set_active(
    record_id: RegistroId, dados: AtivoIn, membro: CurrentMembership, db: DbSession
) -> RegistroDetalheOut:
    return RegistroDetalheOut.com_animais(
        executar(lambda: alterar_ativo(db, membro.propriedade.id, record_id, dados.ativo)),
        _cotacao(db, membro),
    )


@router.delete(
    "/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Exclui o registro sem custos, vendas nem movimentações (RN04)",
)
def delete_record(record_id: RegistroId, membro: CurrentMembership, db: DbSession) -> Response:
    executar(lambda: excluir_registro(db, membro.propriedade.id, record_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
