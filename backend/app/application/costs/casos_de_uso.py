"""Categorias, compras e custos (RF10, RF11, RF13, RF16, RF18, RN05, RN07 a RN10)."""

from dataclasses import dataclass, replace
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.application.correcoes import exigir_justificativa, registrar_correcao
from app.application.costs.recorrencias import NovaRecorrencia, criar_recorrencia, primeira_data
from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.application.sales.casos_de_uso import recalcular_custo_alocado
from app.domain.correcoes.regras import Acao, Entidade
from app.domain.costs.enums import NaturezaCusto, SituacaoPagamento
from app.domain.costs.regras import (
    Pagamento,
    PagamentoInvalido,
    compra_realizada,
    validar_pagamento,
)
from app.domain.herd.regras import StatusRegistro
from app.infrastructure.database.models import CategoriaCusto, Custo, Fornecedor
from app.infrastructure.repositories.custos import (
    CategoriaComUso,
    CategoriaRepository,
    CustoDetalhado,
    CustoRepository,
    FornecedorRepository,
)
from app.infrastructure.repositories.registros import RegistroRepository, RegistroResumo

CATEGORIA_NAO_ENCONTRADA = "Categoria não encontrada."
CUSTO_NAO_ENCONTRADO = "Lançamento não encontrado."
NOME_REPETIDO = "Já existe uma categoria com este nome."
REGISTRO_VENDIDO = "Lote vendido: os custos estão travados para manter o resultado correto."


# Categorias (RF11) ------------------------------------------------------------


def listar_categorias(session: Session, propriedade_id: int) -> list[CategoriaComUso]:
    return CategoriaRepository(session).listar(propriedade_id)


def _com_uso(repositorio: CategoriaRepository, propriedade_id: int, categoria_id: int):
    return next(c for c in repositorio.listar(propriedade_id) if c.categoria.id == categoria_id)


def _categoria(repositorio: CategoriaRepository, propriedade_id: int, categoria_id: int):
    categoria = repositorio.obter(propriedade_id, categoria_id)
    if categoria is None:
        raise NaoEncontrado(CATEGORIA_NAO_ENCONTRADA)
    return categoria


def _gravar_categoria(session: Session) -> None:
    try:
        session.commit()
    except IntegrityError as erro:  # mesmo nome gravado ao mesmo tempo
        session.rollback()
        raise Conflito("nome", NOME_REPETIDO) from erro


def criar_categoria(session: Session, propriedade_id: int, nome: str) -> CategoriaComUso:
    repositorio = CategoriaRepository(session)
    if repositorio.nome_em_uso(propriedade_id, nome):
        raise Conflito("nome", NOME_REPETIDO)
    categoria = CategoriaCusto(propriedade_id=propriedade_id, nome=nome)
    session.add(categoria)
    _gravar_categoria(session)
    return _com_uso(repositorio, propriedade_id, categoria.id)


def renomear_categoria(
    session: Session, propriedade_id: int, categoria_id: int, nome: str
) -> CategoriaComUso:
    """Renomear não muda os lançamentos: eles apontam para a categoria, não para o nome."""
    repositorio = CategoriaRepository(session)
    categoria = _categoria(repositorio, propriedade_id, categoria_id)
    if repositorio.nome_em_uso(propriedade_id, nome, categoria_id):
        raise Conflito("nome", NOME_REPETIDO)
    categoria.nome = nome
    _gravar_categoria(session)
    return _com_uso(repositorio, propriedade_id, categoria_id)


def alterar_categoria_ativa(
    session: Session, propriedade_id: int, categoria_id: int, ativa: bool
) -> CategoriaComUso:
    """Inativa: sai das opções de novas compras, e os lançamentos continuam com ela."""
    repositorio = CategoriaRepository(session)
    _categoria(repositorio, propriedade_id, categoria_id).ativa = ativa
    session.commit()
    return _com_uso(repositorio, propriedade_id, categoria_id)


def excluir_categoria(session: Session, propriedade_id: int, categoria_id: int) -> None:
    repositorio = CategoriaRepository(session)
    categoria = _categoria(repositorio, propriedade_id, categoria_id)
    if repositorio.em_uso(categoria_id):
        raise Conflito(None, "Esta categoria tem lançamentos e só pode ser inativada.")
    session.delete(categoria)
    session.commit()


def listar_fornecedores(session: Session, propriedade_id: int) -> list[Fornecedor]:
    return FornecedorRepository(session).listar(propriedade_id)


def sugerir_pelo_fornecedor(
    session: Session, propriedade_id: int, nome: str
) -> tuple[str, CategoriaCusto] | None:
    """RF12 e RN15: só sugere; nada é gravado até o usuário confirmar a compra."""
    return FornecedorRepository(session).ultimo_lancamento(propriedade_id, nome)


# Compras e custos (RF10, RF16, RN05, RN07 a RN10) -----------------------------


@dataclass(frozen=True)
class ItemDaCompra:
    registro_id: int
    categoria_id: int
    descricao: str
    valor: Decimal
    pagamento: Pagamento | None = None
    """RF15 (A2). Sem pagamento, a situação fica não informada."""
    recorrencia: NovaRecorrencia | None = None
    """RF13 (A7). Com recorrência, a compra se repete e gera o primeiro previsto."""


@dataclass(frozen=True)
class NovaCompra:
    fornecedor: str | None
    data_compra: date
    itens: list[ItemDaCompra]


@dataclass(frozen=True)
class DadosDoCusto:
    descricao: str
    valor: Decimal
    categoria_id: int


def _validar_data(data_compra: date, hoje: date) -> None:
    if not compra_realizada(data_compra, hoje):
        raise DadosInvalidos(
            "data_compra", "A data da compra não pode ser futura. Compras futuras são previstas."
        )


def _registro_aberto(resumo: RegistroResumo) -> None:
    """RN05: depois da venda total, os custos do registro não mudam sem correção justificada."""
    if resumo.status is StatusRegistro.VENDIDO:
        raise Conflito(None, REGISTRO_VENDIDO)


def _destino(
    registros: RegistroRepository,
    propriedade_id: int,
    registro_id: int,
    *,
    corrigivel: bool = False,
    justificativa: str | None = None,
):
    """Registro desta propriedade, ativo e não vendido por inteiro. Com `corrigivel`, o
    vendido aceita o custo se vier a justificativa (RN05; A13), que é devolvida validada."""
    resumo = registros.obter(propriedade_id, registro_id)
    if resumo is None:
        raise DadosInvalidos("registro_id", "Escolha um lote ou animal desta propriedade.")
    if not resumo.registro.ativo:
        raise Conflito("registro_id", f"{resumo.registro.identificacao} está inativo.")
    if not corrigivel:
        _registro_aberto(resumo)
    return resumo, exigir_justificativa(resumo, justificativa) if corrigivel else None


def _categoria_ativa(categorias: CategoriaRepository, propriedade_id: int, categoria_id: int):
    categoria = categorias.obter(propriedade_id, categoria_id)
    if categoria is None:
        raise DadosInvalidos("categoria_id", "Escolha uma categoria desta propriedade.")
    if not categoria.ativa:
        raise Conflito("categoria_id", f"A categoria {categoria.nome} está inativa.")
    return categoria


def preparar_custos(
    session: Session,
    propriedade_id: int,
    usuario_id: int,
    compra: NovaCompra,
    hoje: date,
    nota_fiscal_id: int | None = None,
    justificativa: str | None = None,
) -> list[Custo]:
    """Valida a compra e cria os custos na sessão, sem gravar (a compra com nota usa também).

    Item para registro vendido por inteiro só entra com a justificativa, e cada um vira uma
    correção (RN05; decidido em 04/12).
    """
    if not compra.itens:
        raise DadosInvalidos("itens", "Informe pelo menos um item da compra.")
    _validar_data(compra.data_compra, hoje)
    registros = RegistroRepository(session)
    categorias = CategoriaRepository(session)
    fornecedor = (
        FornecedorRepository(session).obter_ou_criar(propriedade_id, compra.fornecedor)
        if compra.fornecedor
        else None
    )
    custos = []
    recorrencias: list[tuple[Custo, NovaRecorrencia, date]] = []
    corrigidos: list[tuple[Custo, str]] = []
    for item in compra.itens:
        _, motivo = _destino(
            registros,
            propriedade_id,
            item.registro_id,
            corrigivel=True,
            justificativa=justificativa,
        )
        categoria = _categoria_ativa(categorias, propriedade_id, item.categoria_id)
        pagamento = (
            _pagamento_valido(item.pagamento, compra.data_compra, hoje) if item.pagamento else None
        )
        custo = Custo(
            registro_estoque_id=item.registro_id,
            categoria_custo_id=categoria.id,
            fornecedor_id=fornecedor.id if fornecedor else None,
            nota_fiscal_id=nota_fiscal_id,
            descricao=item.descricao,
            valor=item.valor,
            data_compra=compra.data_compra,
            natureza=NaturezaCusto.REALIZADO,
            criado_por=usuario_id,
            situacao_pagamento=pagamento.situacao if pagamento else None,
            data_vencimento=pagamento.data_vencimento if pagamento else None,
            data_pagamento=pagamento.data_pagamento if pagamento else None,
        )
        custos.append(custo)
        if motivo is not None:
            if item.recorrencia is not None:
                raise Conflito(
                    "recorrencia", "Lote vendido por inteiro não recebe compra recorrente."
                )
            corrigidos.append((custo, motivo))
        if item.recorrencia is not None:
            proxima = primeira_data(compra.data_compra, item.recorrencia)
            recorrencias.append((custo, item.recorrencia, proxima))
    session.add_all(custos)
    session.flush()
    for custo, nova, proxima in recorrencias:
        criar_recorrencia(session, custo, nova.periodicidade, proxima)
    for custo, motivo in corrigidos:
        registrar_correcao(
            session,
            propriedade_id=propriedade_id,
            usuario_id=usuario_id,
            entidade=Entidade.CUSTO,
            entidade_id=custo.id,
            acao=Acao.LANCAMENTO,
            justificativa=motivo,
            anteriores=None,
        )
    for registro_id in {custo.registro_estoque_id for custo in custos}:
        recalcular_custo_alocado(session, registro_id)  # ADR 0004
    return custos


def _pagamento_valido(pagamento: Pagamento, data_compra: date, hoje: date) -> Pagamento:
    try:
        return validar_pagamento(pagamento, data_compra, hoje)
    except PagamentoInvalido as erro:
        raise DadosInvalidos(erro.campo, erro.mensagem) from None


def alterar_pagamento(
    session: Session, propriedade_id: int, custo_id: int, pagamento: Pagamento, hoje: date
) -> CustoDetalhado:
    """RF15: "A pagar" com vencimento ou "Pago". Não muda o custo acumulado (RN12).

    Vale também em lote vendido: o boleto pode ser pago depois da venda; o valor não muda.
    """
    detalhado = CustoRepository(session).obter(propriedade_id, custo_id)
    if detalhado is None:
        raise NaoEncontrado(CUSTO_NAO_ENCONTRADO)
    custo = detalhado.custo
    if custo.estornado_em is not None:
        raise Conflito(None, "Este lançamento foi estornado e não pode mais mudar.")
    if pagamento.situacao is SituacaoPagamento.PAGO and pagamento.data_vencimento is None:
        # Ao pagar um "a pagar", o vencimento fica guardado como estava.
        pagamento = replace(pagamento, data_vencimento=custo.data_vencimento)
    valido = _pagamento_valido(pagamento, custo.data_compra, hoje)
    custo.situacao_pagamento = valido.situacao
    custo.data_vencimento = valido.data_vencimento
    custo.data_pagamento = valido.data_pagamento
    session.commit()
    return CustoRepository(session).obter(propriedade_id, custo_id)  # type: ignore[return-value]


def detalhar(session: Session, propriedade_id: int, custos: list[Custo]) -> list[CustoDetalhado]:
    repositorio = CustoRepository(session)
    return [repositorio.obter(propriedade_id, custo.id) for custo in custos]  # type: ignore[misc]


def registrar_compra(
    session: Session,
    propriedade_id: int,
    usuario_id: int,
    compra: NovaCompra,
    hoje: date,
    justificativa: str | None = None,
) -> list[CustoDetalhado]:
    """RF10 e RN08: cada item vira um custo no seu registro, todos na mesma transação."""
    custos = preparar_custos(
        session, propriedade_id, usuario_id, compra, hoje, justificativa=justificativa
    )
    session.commit()
    return detalhar(session, propriedade_id, custos)


def listar_custos(
    session: Session,
    propriedade_id: int,
    *,
    registro_id: int | None = None,
    incluir_estornados: bool = False,
) -> list[CustoDetalhado]:
    return CustoRepository(session).listar(
        propriedade_id, registro_id=registro_id, incluir_estornados=incluir_estornados
    )


def _custo_editavel(
    session: Session, propriedade_id: int, custo_id: int, justificativa: str | None
) -> tuple[CustoDetalhado, str | None]:
    """O custo, se pode mudar, e a justificativa quando o registro foi todo vendido (RN05)."""
    detalhado = CustoRepository(session).obter(propriedade_id, custo_id)
    if detalhado is None:
        raise NaoEncontrado(CUSTO_NAO_ENCONTRADO)
    if detalhado.custo.estornado_em is not None:
        raise Conflito(None, "Este lançamento foi estornado e não pode mais mudar.")
    resumo = RegistroRepository(session).obter(propriedade_id, detalhado.registro_id)
    assert resumo is not None
    return detalhado, exigir_justificativa(resumo, justificativa)


def _corrigir_custo(
    session: Session,
    propriedade_id: int,
    usuario_id: int | None,
    detalhado: CustoDetalhado,
    acao: Acao,
    justificativa: str,
) -> None:
    custo = detalhado.custo
    registrar_correcao(
        session,
        propriedade_id=propriedade_id,
        usuario_id=usuario_id,  # type: ignore[arg-type]
        entidade=Entidade.CUSTO,
        entidade_id=custo.id,
        acao=acao,
        justificativa=justificativa,
        anteriores={
            "descricao": custo.descricao,
            "valor": custo.valor,
            "categoria": detalhado.categoria,
            "data_compra": custo.data_compra,
        },
    )


def editar_custo(
    session: Session,
    propriedade_id: int,
    custo_id: int,
    dados: DadosDoCusto,
    *,
    usuario_id: int | None = None,
    justificativa: str | None = None,
) -> CustoDetalhado:
    detalhado, motivo = _custo_editavel(session, propriedade_id, custo_id, justificativa)
    custo = detalhado.custo
    if dados.categoria_id != custo.categoria_custo_id:
        _categoria_ativa(CategoriaRepository(session), propriedade_id, dados.categoria_id)
    if motivo is not None:
        _corrigir_custo(session, propriedade_id, usuario_id, detalhado, Acao.EDICAO, motivo)
    custo.descricao = dados.descricao
    custo.valor = dados.valor
    custo.categoria_custo_id = dados.categoria_id
    recalcular_custo_alocado(session, custo.registro_estoque_id)  # ADR 0004
    session.commit()
    return CustoRepository(session).obter(propriedade_id, custo_id)  # type: ignore[return-value]


def estornar_custo(
    session: Session,
    propriedade_id: int,
    custo_id: int,
    *,
    usuario_id: int | None = None,
    justificativa: str | None = None,
) -> CustoDetalhado:
    """RF16: o estorno tira o valor do custo do registro e mantém o lançamento no histórico."""
    detalhado, motivo = _custo_editavel(session, propriedade_id, custo_id, justificativa)
    if motivo is not None:
        _corrigir_custo(session, propriedade_id, usuario_id, detalhado, Acao.ESTORNO, motivo)
    detalhado.custo.estornado_em = datetime.now(UTC)
    recalcular_custo_alocado(session, detalhado.registro_id)  # ADR 0004
    session.commit()
    return CustoRepository(session).obter(propriedade_id, custo_id)  # type: ignore[return-value]
