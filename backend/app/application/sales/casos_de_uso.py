"""Vendas: registro com seleção automática dos animais e custo alocado (RF20, RF21, RN17, RN32)."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.domain.sales.regras import SaldoInsuficiente, alocar_custos, arrobas_do_peso_vivo
from app.infrastructure.database.models import Animal, Comprador, RegistroEstoque, Venda
from app.infrastructure.repositories.registros import RegistroRepository
from app.infrastructure.repositories.vendas import VendaDetalhada, VendaRepository

REGISTRO_NAO_ENCONTRADO = "Lote ou animal não encontrado."


def recalcular_custo_alocado(session: Session, registro_id: int) -> None:
    """ADR 0004: grava o custo alocado de cada venda do registro, na transação em curso.

    Chamado por todo caso de uso que cria, altera ou estorna custo, venda, baixa ou os dados
    de formação do registro.
    """
    registro = session.get(RegistroEstoque, registro_id)
    if registro is None:
        return
    repositorio = VendaRepository(session)
    session.flush()
    iniciais, eventos = repositorio.eventos(registro)
    try:
        alocados = alocar_custos(iniciais, eventos)
    except SaldoInsuficiente as erro:
        raise DadosInvalidos(
            "data_venda",
            f"Na data desta venda o registro tinha só {erro.cabecas} "
            f"{'cabeça' if erro.cabecas == 1 else 'cabeças'}.",
        ) from None
    for venda in repositorio.vendas_ativas(registro_id):
        venda.custo_alocado = alocados.get(venda.id, Decimal(0))
    session.flush()


@dataclass(frozen=True)
class NovaVenda:
    data_venda: date
    quantidade: int
    preco_arroba: Decimal
    peso_vivo_kg: Decimal | None = None
    arrobas_carcaca: Decimal | None = None
    rendimento_pct: Decimal | None = None
    comprador: str | None = None
    despesas: Decimal = Decimal(0)
    despesas_descricao: str | None = None
    observacao: str | None = None


def _detalhe(session: Session, propriedade_id: int, venda_id: int) -> VendaDetalhada:
    return VendaRepository(session).listar(propriedade_id, venda_id=venda_id)[0]


def registrar_venda(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    usuario_id: int,
    dados: NovaVenda,
    hoje: date,
) -> VendaDetalhada:
    """RF20 e RN32: vende do saldo, vinculando os animais na ordem de cadastro."""
    resumo = RegistroRepository(session).obter(propriedade_id, registro_id)
    if resumo is None:
        raise NaoEncontrado(REGISTRO_NAO_ENCONTRADO)
    registro = resumo.registro
    if not registro.ativo:
        raise Conflito(None, f"{registro.identificacao} está inativo. Reative para vender.")
    if resumo.saldo == 0:
        raise Conflito(None, f"{registro.identificacao} não tem animais no saldo.")
    if dados.quantidade > resumo.saldo:
        # RN03: a venda não pode superar o saldo.
        raise DadosInvalidos(
            "quantidade",
            f"O saldo de {registro.identificacao} é de {resumo.saldo} "
            f"{'animal' if resumo.saldo == 1 else 'animais'}.",
        )
    if dados.data_venda > hoje:
        raise DadosInvalidos("data_venda", "A data da venda não pode ser futura.")
    if dados.data_venda < registro.data_formacao:
        raise DadosInvalidos("data_venda", "A venda não pode ser antes da formação do registro.")

    # RF21 e RN18: arrobas de carcaça informadas valem como estão; o peso vivo é convertido.
    if dados.arrobas_carcaca is not None:
        arrobas = dados.arrobas_carcaca
        rendimento = dados.rendimento_pct
    elif dados.peso_vivo_kg is not None:
        rendimento = dados.rendimento_pct or resumo.rendimento_pct
        arrobas = arrobas_do_peso_vivo(dados.peso_vivo_kg, rendimento)
    else:
        raise DadosInvalidos("peso_vivo_kg", "Informe o peso vivo total ou as arrobas de carcaça.")
    if arrobas <= 0:
        raise DadosInvalidos("peso_vivo_kg", "O peso informado não chega a uma arroba.")

    repositorio = VendaRepository(session)
    estoque = repositorio.animais_em_estoque(registro_id)
    vendidos = estoque[: dados.quantidade]
    if dados.quantidade < len(estoque) and any(_tem_dados(animal) for animal in estoque):
        # RN32: com dados individuais, o usuário escolhe quais animais saíram (pacote A3).
        raise Conflito(
            "quantidade",
            "Este lote tem animais com dados individuais: a escolha dos animais vendidos "
            "chega com a seleção manual. Por enquanto, venda o saldo inteiro.",
        )

    comprador: Comprador | None = (
        repositorio.comprador(propriedade_id, dados.comprador) if dados.comprador else None
    )
    venda = Venda(
        registro_estoque_id=registro_id,
        comprador_id=comprador.id if comprador else None,
        data_venda=dados.data_venda,
        quantidade_cabecas=dados.quantidade,
        peso_vivo_total_kg=dados.peso_vivo_kg if dados.arrobas_carcaca is None else None,
        arrobas_carcaca_informadas=dados.arrobas_carcaca,
        rendimento_carcaca_pct=rendimento,
        arrobas_vendidas=arrobas,
        preco_arroba=dados.preco_arroba,
        despesas_venda=dados.despesas,
        despesas_descricao=dados.despesas_descricao,
        observacao=dados.observacao,
        custo_alocado=Decimal(0),
        criado_por=usuario_id,
    )
    session.add(venda)
    session.flush()
    for animal in vendidos:
        animal.venda_id = venda.id
    try:
        recalcular_custo_alocado(session, registro_id)
        session.commit()
    except Exception:
        session.rollback()
        raise
    return _detalhe(session, propriedade_id, venda.id)


def _tem_dados(animal: Animal) -> bool:
    """RN06 e RN32: qualquer dado individual preenchido."""
    return any(
        (
            animal.nome,
            animal.brinco,
            animal.sexo,
            animal.raca,
            animal.cor,
            animal.data_nascimento,
            animal.pasto_id,
            animal.observacao,
        )
    )


def listar_vendas(
    session: Session, propriedade_id: int, registro_id: int | None = None
) -> list[VendaDetalhada]:
    return VendaRepository(session).listar(propriedade_id, registro_id=registro_id)


def listar_compradores(session: Session, propriedade_id: int) -> list[Comprador]:
    return VendaRepository(session).compradores(propriedade_id)
