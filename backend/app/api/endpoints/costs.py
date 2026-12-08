"""Custos da propriedade ativa: categorias, fornecedores, compras, lançamentos, previstos e
recorrências (ADR 0002)."""

from typing import Annotated

from fastapi import APIRouter, Path, Query, Response, status

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.costs import (
    CategoriaAtivaIn,
    CategoriaIn,
    CategoriaOut,
    CompraIn,
    ConfirmacaoIn,
    CustoIn,
    CustoOut,
    EdicaoDePrevistoIn,
    EdicaoDeRecorrenciaIn,
    FornecedorOut,
    JustificativaIn,
    PagamentoIn,
    PrevistoIn,
    ProjecaoOut,
    PuloOut,
    RecorrenciaOut,
    SugestaoDoFornecedorOut,
)
from app.application.costs.casos_de_uso import (
    DadosDoCusto,
    NovaCompra,
    alterar_categoria_ativa,
    alterar_pagamento,
    criar_categoria,
    editar_custo,
    estornar_custo,
    excluir_categoria,
    listar_categorias,
    listar_custos,
    listar_fornecedores,
    registrar_compra,
    renomear_categoria,
    sugerir_pelo_fornecedor,
)
from app.application.costs.previstos import (
    cancelar_previsto,
    confirmar_previsto,
    editar_previsto,
    lancar_previsto,
    listar_previstos,
    pular_previsto,
)
from app.application.costs.projecao import MESES_PADRAO, projetar_saidas
from app.application.costs.recorrencias import (
    alterar_recorrencia,
    encerrar_recorrencia,
    listar_recorrencias,
)
from app.core.datas import hoje

router = APIRouter(prefix="/properties/{property_id}")

Id = Annotated[int, Path(gt=0)]


# Categorias (RF11) ------------------------------------------------------------


@router.get("/categories", summary="Lista as categorias de custo, com o uso de cada uma")
def list_categories(membro: CurrentMembership, db: DbSession) -> list[CategoriaOut]:
    return [CategoriaOut.de(item) for item in listar_categorias(db, membro.propriedade.id)]


@router.post("/categories", status_code=status.HTTP_201_CREATED, summary="Cria uma categoria")
def create_category(dados: CategoriaIn, membro: CurrentMembership, db: DbSession) -> CategoriaOut:
    return CategoriaOut.de(executar(lambda: criar_categoria(db, membro.propriedade.id, dados.nome)))


@router.patch("/categories/{category_id}", summary="Renomeia uma categoria")
def rename_category(
    category_id: Id, dados: CategoriaIn, membro: CurrentMembership, db: DbSession
) -> CategoriaOut:
    return CategoriaOut.de(
        executar(lambda: renomear_categoria(db, membro.propriedade.id, category_id, dados.nome))
    )


@router.put("/categories/{category_id}/ativa", summary="Inativa ou reativa uma categoria")
def set_category_active(
    category_id: Id, dados: CategoriaAtivaIn, membro: CurrentMembership, db: DbSession
) -> CategoriaOut:
    return CategoriaOut.de(
        executar(
            lambda: alterar_categoria_ativa(db, membro.propriedade.id, category_id, dados.ativa)
        )
    )


@router.delete(
    "/categories/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Exclui uma categoria sem lançamentos",
)
def delete_category(category_id: Id, membro: CurrentMembership, db: DbSession) -> Response:
    executar(lambda: excluir_categoria(db, membro.propriedade.id, category_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/suppliers", summary="Lista os fornecedores já usados nas compras")
def list_suppliers(membro: CurrentMembership, db: DbSession) -> list[FornecedorOut]:
    return [FornecedorOut.de(f) for f in listar_fornecedores(db, membro.propriedade.id)]


@router.get(
    "/suppliers/suggestion",
    summary="Sugere descrição e categoria pelo último lançamento do fornecedor (RF12, RN15)",
)
def supplier_suggestion(
    membro: CurrentMembership,
    db: DbSession,
    name: Annotated[str, Query(min_length=1, max_length=120)],
) -> SugestaoDoFornecedorOut | None:
    achada = sugerir_pelo_fornecedor(db, membro.propriedade.id, name)
    if achada is None:
        return None
    descricao, categoria = achada
    return SugestaoDoFornecedorOut(
        descricao=descricao, categoria_id=categoria.id, categoria=categoria.nome
    )


# Compras e lançamentos (RF10, RF16, RN05, RN07 a RN10) -----------------------


@router.post(
    "/purchases",
    status_code=status.HTTP_201_CREATED,
    summary="Registra uma compra: cada item vira um custo no seu lote ou animal",
)
def create_purchase(dados: CompraIn, membro: CurrentMembership, db: DbSession) -> list[CustoOut]:
    compra = NovaCompra(
        fornecedor=dados.fornecedor or None,
        data_compra=dados.data_compra,
        itens=[item.para_dominio() for item in dados.itens],
    )
    criados = executar(
        lambda: registrar_compra(
            db,
            membro.propriedade.id,
            membro.vinculo.usuario_id,
            compra,
            hoje(),
            justificativa=dados.justificativa,
        )
    )
    return [CustoOut.de(item) for item in criados]


@router.get("/costs", summary="Lista os custos realizados, de um registro ou de todos")
def list_costs(
    membro: CurrentMembership,
    db: DbSession,
    registro_id: int | None = None,
    incluir_estornados: bool = False,
) -> list[CustoOut]:
    return [
        CustoOut.de(item)
        for item in listar_custos(
            db,
            membro.propriedade.id,
            registro_id=registro_id,
            incluir_estornados=incluir_estornados,
        )
    ]


@router.patch(
    "/costs/{cost_id}",
    summary="Edita descrição, valor e categoria de um custo; em lote vendido, com justificativa",
)
def update_cost(cost_id: Id, dados: CustoIn, membro: CurrentMembership, db: DbSession) -> CustoOut:
    novos = DadosDoCusto(
        descricao=dados.descricao, valor=dados.valor, categoria_id=dados.categoria_id
    )
    return CustoOut.de(
        executar(
            lambda: editar_custo(
                db,
                membro.propriedade.id,
                cost_id,
                novos,
                usuario_id=membro.vinculo.usuario_id,
                justificativa=dados.justificativa,
            )
        )
    )


@router.post(
    "/costs/{cost_id}/estorno",
    summary="Estorna um custo (RF16); em lote vendido, com justificativa (RN05)",
)
def reverse_cost(
    cost_id: Id,
    membro: CurrentMembership,
    db: DbSession,
    dados: JustificativaIn | None = None,
) -> CustoOut:
    return CustoOut.de(
        executar(
            lambda: estornar_custo(
                db,
                membro.propriedade.id,
                cost_id,
                usuario_id=membro.vinculo.usuario_id,
                justificativa=dados.justificativa if dados else None,
            )
        )
    )


@router.put(
    "/costs/{cost_id}/pagamento",
    summary="Marca o custo como pago ou a pagar, com vencimento (RF15); não muda o acumulado",
)
def set_payment(
    cost_id: Id, dados: PagamentoIn, membro: CurrentMembership, db: DbSession
) -> CustoOut:
    return CustoOut.de(
        executar(
            lambda: alterar_pagamento(
                db, membro.propriedade.id, cost_id, dados.para_dominio(), hoje()
            )
        )
    )


# Custos previstos (RF14, RN11; A6) ---------------------------------------------


@router.post(
    "/planned-costs",
    status_code=status.HTTP_201_CREATED,
    summary="Lança um custo previsto: compra futura que não entra no custo acumulado (RN11)",
)
def create_planned_cost(dados: PrevistoIn, membro: CurrentMembership, db: DbSession) -> CustoOut:
    return CustoOut.de(
        executar(
            lambda: lancar_previsto(
                db, membro.propriedade.id, membro.vinculo.usuario_id, dados.para_dominio(), hoje()
            )
        )
    )


@router.get("/planned-costs", summary="Lista os custos previstos, do mais próximo ao mais distante")
def list_planned_costs(
    membro: CurrentMembership,
    db: DbSession,
    registro_id: int | None = None,
    incluir_cancelados: bool = False,
) -> list[CustoOut]:
    return [
        CustoOut.de(item)
        for item in listar_previstos(
            db,
            membro.propriedade.id,
            registro_id=registro_id,
            incluir_cancelados=incluir_cancelados,
        )
    ]


@router.patch(
    "/planned-costs/{cost_id}", summary="Edita descrição, valor, categoria e data de um previsto"
)
def update_planned_cost(
    cost_id: Id, dados: EdicaoDePrevistoIn, membro: CurrentMembership, db: DbSession
) -> CustoOut:
    return CustoOut.de(
        executar(
            lambda: editar_previsto(
                db, membro.propriedade.id, cost_id, dados.para_dominio(), hoje()
            )
        )
    )


@router.post("/planned-costs/{cost_id}/cancelamento", summary="Cancela um previsto")
def cancel_planned_cost(cost_id: Id, membro: CurrentMembership, db: DbSession) -> CustoOut:
    return CustoOut.de(executar(lambda: cancelar_previsto(db, membro.propriedade.id, cost_id)))


@router.post(
    "/planned-costs/{cost_id}/confirmacao",
    summary="Confirma o previsto com valor, data e pagamento efetivos; ele passa a realizado",
)
def confirm_planned_cost(
    cost_id: Id, dados: ConfirmacaoIn, membro: CurrentMembership, db: DbSession
) -> CustoOut:
    return CustoOut.de(
        executar(
            lambda: confirmar_previsto(
                db, membro.propriedade.id, cost_id, dados.para_dominio(), hoje()
            )
        )
    )


@router.post(
    "/planned-costs/{cost_id}/pulo",
    summary="Pula a ocorrência de uma recorrência; o previsto seguinte é gerado (RN14)",
)
def skip_planned_cost(cost_id: Id, membro: CurrentMembership, db: DbSession) -> PuloOut:
    pulado, seguinte = executar(lambda: pular_previsto(db, membro.propriedade.id, cost_id))
    return PuloOut(pulado=CustoOut.de(pulado), seguinte=CustoOut.de(seguinte))


# Recorrências (RF13, RN14; A7) --------------------------------------------------


@router.get("/recurrences", summary="Lista as recorrências, de um registro ou de todos")
def list_recurrences(
    membro: CurrentMembership,
    db: DbSession,
    registro_id: int | None = None,
    incluir_encerradas: bool = False,
) -> list[RecorrenciaOut]:
    return [
        RecorrenciaOut.de(item)
        for item in listar_recorrencias(
            db,
            membro.propriedade.id,
            registro_id=registro_id,
            incluir_encerradas=incluir_encerradas,
        )
    ]


@router.patch(
    "/recurrences/{recurrence_id}",
    summary="Altera o valor e a periodicidade das próximas ocorrências (RN14)",
)
def update_recurrence(
    recurrence_id: Id, dados: EdicaoDeRecorrenciaIn, membro: CurrentMembership, db: DbSession
) -> RecorrenciaOut:
    return RecorrenciaOut.de(
        executar(
            lambda: alterar_recorrencia(
                db, membro.propriedade.id, recurrence_id, dados.para_dominio()
            )
        )
    )


@router.post(
    "/recurrences/{recurrence_id}/encerramento",
    summary="Encerra a recorrência: nenhum previsto novo é gerado",
)
def end_recurrence(recurrence_id: Id, membro: CurrentMembership, db: DbSession) -> RecorrenciaOut:
    return RecorrenciaOut.de(
        executar(lambda: encerrar_recorrencia(db, membro.propriedade.id, recurrence_id, hoje()))
    )


# Projeção de saídas (RF19; A8) -----------------------------------------------------


@router.get(
    "/cost-projection",
    summary="Projeta as saídas por mês: previstos, contas a pagar e recorrências estimadas",
)
def get_cost_projection(
    membro: CurrentMembership,
    db: DbSession,
    meses: Annotated[int, Query(ge=1, le=24)] = MESES_PADRAO,
    registro_id: int | None = None,
) -> ProjecaoOut:
    return ProjecaoOut.de(
        projetar_saidas(db, membro.propriedade.id, hoje(), meses=meses, registro_id=registro_id)
    )
