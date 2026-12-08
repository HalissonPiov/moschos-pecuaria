"""Movimentações de estoque: entrada de animais e baixa por morte ou descarte (RF07).

RN03 (saldo), RN05 (travas), RN32 (animais escolhidos) e RN34 (estorno de baixa).
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.application.herd.casos_de_uso import RegistroNaoEncontrado
from app.application.sales.casos_de_uso import (
    animal_tem_dados,
    escolher_animais,
    recalcular_custo_alocado,
)
from app.domain.herd.enums import ModoRegistro, TipoMovimentacao
from app.domain.herd.regras import StatusRegistro
from app.infrastructure.database.models import Animal, MovimentacaoEstoque, RegistroEstoque
from app.infrastructure.repositories.movimentacoes import (
    MovimentacaoDetalhada,
    MovimentacaoRepository,
)
from app.infrastructure.repositories.registros import RegistroRepository, RegistroResumo
from app.infrastructure.repositories.vendas import VendaRepository

MOVIMENTACAO_NAO_ENCONTRADA = "Movimentação não encontrada."
SELECAO_MANUAL = (
    "Este lote tem animais com dados individuais: escolha quais animais saíram "
    "ou dê baixa no saldo inteiro."
)


@dataclass(frozen=True)
class NovaEntrada:
    data_movimentacao: date
    quantidade: int
    custo_aquisicao: Decimal = Decimal(0)
    observacao: str | None = None


@dataclass(frozen=True)
class NovaBaixa:
    tipo: TipoMovimentacao
    data_movimentacao: date
    quantidade: int
    animais: tuple[int, ...] | None = None
    observacao: str | None = None


def _registro_alteravel(session: Session, propriedade_id: int, registro_id: int) -> RegistroResumo:
    resumo = RegistroRepository(session).obter(propriedade_id, registro_id)
    if resumo is None:
        raise RegistroNaoEncontrado
    registro = resumo.registro
    if not registro.ativo:
        raise Conflito(None, f"{registro.identificacao} está inativo. Reative para movimentar.")
    if resumo.status is StatusRegistro.VENDIDO:
        # RN05: depois da venda total as movimentações ficam bloqueadas.
        raise Conflito(None, "Registro vendido: as movimentações estão bloqueadas.")
    return resumo


def _validar_data(data: date, registro: RegistroEstoque, hoje: date) -> None:
    if data > hoje:
        raise DadosInvalidos("data_movimentacao", "A data da movimentação não pode ser futura.")
    if data < registro.data_formacao:
        raise DadosInvalidos(
            "data_movimentacao", "A movimentação não pode ser antes da formação do registro."
        )


def _gravar(session: Session, registro_id: int) -> None:
    """Recalcula o custo alocado e grava; saldo negativo na data vira erro do campo data."""
    try:
        recalcular_custo_alocado(session, registro_id)
        session.commit()
    except DadosInvalidos as erro:
        session.rollback()
        raise DadosInvalidos(
            "data_movimentacao",
            "Nesta data o saldo do registro ficaria negativo. Confira as vendas e baixas.",
        ) from erro
    except Exception:
        session.rollback()
        raise


def _detalhe(session: Session, registro_id: int, movimentacao_id: int) -> MovimentacaoDetalhada:
    achada = MovimentacaoRepository(session).obter(registro_id, movimentacao_id)
    assert achada is not None
    return achada


def listar_movimentacoes(
    session: Session, propriedade_id: int, registro_id: int
) -> list[MovimentacaoDetalhada]:
    if RegistroRepository(session).obter(propriedade_id, registro_id) is None:
        raise RegistroNaoEncontrado
    return MovimentacaoRepository(session).listar(registro_id)


def registrar_entrada(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    usuario_id: int,
    dados: NovaEntrada,
    hoje: date,
) -> MovimentacaoDetalhada:
    """RF07: a entrada cria um animal para cada cabeça, com o custo de aquisição do conjunto."""
    resumo = _registro_alteravel(session, propriedade_id, registro_id)
    registro = resumo.registro
    if registro.modo_registro is ModoRegistro.INDIVIDUAL:
        raise Conflito(None, "Um animal individual não recebe entradas.")
    _validar_data(dados.data_movimentacao, registro, hoje)
    movimentacao = MovimentacaoEstoque(
        registro_estoque_id=registro_id,
        tipo=TipoMovimentacao.ENTRADA,
        data_movimentacao=dados.data_movimentacao,
        quantidade=dados.quantidade,
        custo_aquisicao=dados.custo_aquisicao,
        observacao=dados.observacao,
        criado_por=usuario_id,
    )
    session.add(movimentacao)
    session.flush()
    session.add_all(
        Animal(
            registro_estoque_id=registro_id,
            propriedade_id=propriedade_id,
            movimentacao_entrada_id=movimentacao.id,
        )
        for _ in range(dados.quantidade)
    )
    _gravar(session, registro_id)
    return _detalhe(session, registro_id, movimentacao.id)


def registrar_baixa(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    usuario_id: int,
    dados: NovaBaixa,
    hoje: date,
) -> MovimentacaoDetalhada:
    """RF07, RN03 e RN32: tira animais do saldo por morte ou descarte."""
    resumo = _registro_alteravel(session, propriedade_id, registro_id)
    registro = resumo.registro
    if dados.tipo is TipoMovimentacao.ENTRADA:
        raise DadosInvalidos("tipo", "Escolha morte ou descarte.")
    if registro.modo_registro is ModoRegistro.INDIVIDUAL and dados.quantidade != 1:
        raise DadosInvalidos("quantidade", "Um animal individual tem uma só baixa.")
    if dados.quantidade > resumo.saldo:
        # RN03: a baixa não pode superar o saldo.
        raise DadosInvalidos(
            "quantidade",
            f"O saldo é de {resumo.saldo} {'animal' if resumo.saldo == 1 else 'animais'}.",
        )
    _validar_data(dados.data_movimentacao, registro, hoje)

    estoque = VendaRepository(session).animais_em_estoque(registro_id)
    if dados.animais is not None:
        baixados = escolher_animais(estoque, dados.animais, dados.quantidade)
    else:
        baixados = estoque[: dados.quantidade]
        if dados.quantidade < len(estoque) and any(animal_tem_dados(a) for a in estoque):
            # RN32: com dados individuais, o usuário escolhe quais animais saíram.
            raise Conflito("animais", SELECAO_MANUAL)

    movimentacao = MovimentacaoEstoque(
        registro_estoque_id=registro_id,
        tipo=dados.tipo,
        data_movimentacao=dados.data_movimentacao,
        quantidade=dados.quantidade,
        custo_aquisicao=Decimal(0),
        observacao=dados.observacao,
        criado_por=usuario_id,
    )
    session.add(movimentacao)
    session.flush()
    for animal in baixados:
        animal.movimentacao_baixa_id = movimentacao.id
    _gravar(session, registro_id)
    return _detalhe(session, registro_id, movimentacao.id)


def estornar_baixa(
    session: Session, propriedade_id: int, registro_id: int, movimentacao_id: int
) -> MovimentacaoDetalhada:
    """RN34: os animais da baixa voltam ao saldo; a baixa fica no histórico como estornada."""
    _registro_alteravel(session, propriedade_id, registro_id)
    repositorio = MovimentacaoRepository(session)
    achada = repositorio.obter(registro_id, movimentacao_id)
    if achada is None:
        raise NaoEncontrado(MOVIMENTACAO_NAO_ENCONTRADA)
    movimentacao = achada.movimentacao
    if movimentacao.tipo is TipoMovimentacao.ENTRADA:
        raise Conflito(None, "Entradas não podem ser estornadas.")
    if movimentacao.estornada_em is not None:
        raise Conflito(None, "Esta baixa já foi estornada.")
    for animal in repositorio.animais_da_baixa(movimentacao.id):
        animal.movimentacao_baixa_id = None
    movimentacao.estornada_em = datetime.now(UTC)
    _gravar(session, registro_id)
    return _detalhe(session, registro_id, movimentacao_id)
