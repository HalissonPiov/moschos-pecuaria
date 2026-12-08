"""Vendas: registro com seleção automática dos animais e custo alocado (RF20, RF21, RN17, RN32).

Editar e estornar (RF24, RN05, RN34) entraram com o A1.
"""

from dataclasses import dataclass, replace
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.correcoes import exigir_justificativa, registrar_correcao
from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.domain.correcoes.regras import Acao, Entidade
from app.domain.herd.enums import TipoMovimentacao
from app.domain.sales.regras import (
    AcimaDoSaldo,
    AjusteDeAnimais,
    SaldoInsuficiente,
    ajustar_animais,
    arrobas_do_peso_vivo,
    percorrer,
    saldos_apos_vendas,
)
from app.infrastructure.database.models import (
    Animal,
    Comprador,
    MovimentacaoEstoque,
    RegistroEstoque,
    Venda,
)
from app.infrastructure.repositories.custos import RecorrenciaRepository
from app.infrastructure.repositories.registros import RegistroRepository, RegistroResumo
from app.infrastructure.repositories.vendas import VendaDetalhada, VendaRepository

REGISTRO_NAO_ENCONTRADO = "Lote ou animal não encontrado."
VENDA_NAO_ENCONTRADA = "Venda não encontrada."
SELECAO_MANUAL = (
    "Este lote tem animais com dados individuais: escolha quais animais foram vendidos "
    "ou venda o saldo inteiro."
)


def _encerrar_se_vendido(
    session: Session, propriedade_id: int, registro_id: int, hoje: date
) -> None:
    """Venda total (decidido em 04/12): as recorrências do registro acabam, porque ele não
    recebe mais custos (RN05). Estornar a venda depois não as reabre."""
    session.flush()
    resumo = RegistroRepository(session).obter(propriedade_id, registro_id)
    if resumo is not None and resumo.saldo == 0:
        RecorrenciaRepository(session).encerrar_do_registro(registro_id, hoje)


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
        percurso = percorrer(iniciais, eventos)
        alocados = percurso.alocados
    except SaldoInsuficiente as erro:
        raise DadosInvalidos(
            "data_venda",
            f"Na data desta venda o registro tinha só {erro.cabecas} "
            f"{'cabeça' if erro.cabecas == 1 else 'cabeças'}.",
        ) from None
    for venda in repositorio.vendas_ativas(registro_id):
        venda.custo_alocado = alocados.get(venda.id, Decimal(0))
    for mov in session.scalars(
        select(MovimentacaoEstoque).where(
            MovimentacaoEstoque.registro_estoque_id == registro_id,
            MovimentacaoEstoque.tipo == TipoMovimentacao.BAIXA_MORTE,
        )
    ):
        # A baixa estornada não fica no percurso: sua perda volta a zero.
        mov.custo_perdido = percurso.perdas.get(mov.id, Decimal(0))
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
    animais: tuple[int, ...] | None = None
    """RN32 manual: os animais escolhidos. Sem a lista, saem os primeiros do cadastro."""


def escolher_animais(
    disponiveis: list[Animal], ids: tuple[int, ...], quantidade: int
) -> list[Animal]:
    """RN32: os animais escolhidos devem existir no saldo e ser tantos quanto as cabeças."""
    if len(set(ids)) != len(ids) or len(ids) != quantidade:
        raise DadosInvalidos(
            "animais",
            f"Escolha exatamente {quantidade} {'animal' if quantidade == 1 else 'animais'}.",
        )
    por_id = {animal.id: animal for animal in disponiveis}
    if any(animal_id not in por_id for animal_id in ids):
        raise DadosInvalidos("animais", "Um dos animais escolhidos não está disponível para venda.")
    return [animal for animal in disponiveis if animal.id in set(ids)]


def _com_saldos(session: Session, vendas: list[VendaDetalhada]) -> list[VendaDetalhada]:
    """RF22: o saldo logo depois de cada venda ativa, pela mesma ordem do custo alocado."""
    repositorio = VendaRepository(session)
    saldos: dict[int, int] = {}
    for registro_id in {item.registro_id for item in vendas}:
        registro = session.get(RegistroEstoque, registro_id)
        if registro is None:
            continue
        iniciais, eventos = repositorio.eventos(registro)
        try:
            saldos.update(saldos_apos_vendas(iniciais, eventos))
        except SaldoInsuficiente:
            continue
    return [replace(item, saldo_apos=saldos.get(item.venda.id)) for item in vendas]


def _detalhe(session: Session, propriedade_id: int, venda_id: int) -> VendaDetalhada:
    return _com_saldos(session, VendaRepository(session).listar(propriedade_id, venda_id=venda_id))[
        0
    ]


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
    _validar_data(dados.data_venda, registro.data_formacao, hoje)
    arrobas, rendimento = _arrobas(dados, resumo.rendimento_pct)

    repositorio = VendaRepository(session)
    estoque = repositorio.animais_em_estoque(registro_id)
    if dados.animais is not None:
        vendidos = escolher_animais(estoque, dados.animais, dados.quantidade)
    else:
        vendidos = estoque[: dados.quantidade]
        if dados.quantidade < len(estoque) and any(animal_tem_dados(animal) for animal in estoque):
            # RN32: com dados individuais, o usuário escolhe quais animais saíram.
            raise Conflito("quantidade", SELECAO_MANUAL)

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
        _encerrar_se_vendido(session, propriedade_id, registro_id, hoje)
        session.commit()
    except Exception:
        session.rollback()
        raise
    return _detalhe(session, propriedade_id, venda.id)


def _validar_data(data_venda: date, data_formacao: date, hoje: date) -> None:
    if data_venda > hoje:
        raise DadosInvalidos("data_venda", "A data da venda não pode ser futura.")
    if data_venda < data_formacao:
        raise DadosInvalidos("data_venda", "A venda não pode ser antes da formação do registro.")


def _arrobas(dados: NovaVenda, rendimento_padrao: Decimal) -> tuple[Decimal, Decimal | None]:
    """RF21 e RN18: arrobas de carcaça informadas valem como estão; o peso vivo é convertido."""
    if dados.arrobas_carcaca is not None:
        arrobas, rendimento = dados.arrobas_carcaca, dados.rendimento_pct
    elif dados.peso_vivo_kg is not None:
        rendimento = dados.rendimento_pct or rendimento_padrao
        arrobas = arrobas_do_peso_vivo(dados.peso_vivo_kg, rendimento)
    else:
        raise DadosInvalidos("peso_vivo_kg", "Informe o peso vivo total ou as arrobas de carcaça.")
    if arrobas <= 0:
        raise DadosInvalidos("peso_vivo_kg", "O peso informado não chega a uma arroba.")
    return arrobas, rendimento


def _venda_alteravel(
    session: Session, propriedade_id: int, venda_id: int, justificativa: str | None
) -> tuple[Venda, RegistroResumo, str | None]:
    """A venda, o registro dela e, se ele foi todo vendido, a justificativa (RF24, RN05)."""
    detalhes = VendaRepository(session).listar(propriedade_id, venda_id=venda_id)
    if not detalhes:
        raise NaoEncontrado(VENDA_NAO_ENCONTRADA)
    venda = detalhes[0].venda
    if venda.estornada_em is not None:
        raise Conflito(None, "Esta venda já foi estornada.")
    resumo = RegistroRepository(session).obter(propriedade_id, venda.registro_estoque_id)
    if resumo is None:
        raise NaoEncontrado(VENDA_NAO_ENCONTRADA)
    if not resumo.registro.ativo:
        raise Conflito(
            None, f"{resumo.registro.identificacao} está inativo. Reative para corrigir."
        )
    return venda, resumo, exigir_justificativa(resumo, justificativa)


def _corrigir_venda(
    session: Session,
    propriedade_id: int,
    usuario_id: int | None,
    venda: Venda,
    acao: Acao,
    justificativa: str,
) -> None:
    registrar_correcao(
        session,
        propriedade_id=propriedade_id,
        usuario_id=usuario_id,  # type: ignore[arg-type]
        entidade=Entidade.VENDA,
        entidade_id=venda.id,
        acao=acao,
        justificativa=justificativa,
        anteriores={
            "data_venda": venda.data_venda,
            "quantidade": venda.quantidade_cabecas,
            "arrobas": venda.arrobas_vendidas,
            "preco_arroba": venda.preco_arroba,
            "despesas": venda.despesas_venda,
            "custo_alocado": venda.custo_alocado,
        },
    )


def editar_venda(
    session: Session,
    propriedade_id: int,
    venda_id: int,
    dados: NovaVenda,
    hoje: date,
    *,
    usuario_id: int | None = None,
    justificativa: str | None = None,
) -> VendaDetalhada:
    """RF24: corrige a venda e recalcula o custo alocado e as margens do registro.

    Em registro todo vendido, só com justificativa, gravada com os valores de antes (RN05).
    """
    venda, resumo, motivo = _venda_alteravel(session, propriedade_id, venda_id, justificativa)
    _validar_data(dados.data_venda, resumo.registro.data_formacao, hoje)
    arrobas, rendimento = _arrobas(dados, resumo.rendimento_pct)

    repositorio = VendaRepository(session)
    vinculados = repositorio.animais_da_venda(venda.id)
    estoque = repositorio.animais_em_estoque(venda.registro_estoque_id)
    disponiveis = sorted([*vinculados, *estoque], key=lambda animal: animal.id)
    if dados.animais is not None:
        escolhidos = escolher_animais(disponiveis, dados.animais, dados.quantidade)
        ajuste = AjusteDeAnimais(
            vincular=[animal for animal in escolhidos if animal not in vinculados],
            desvincular=[animal for animal in vinculados if animal not in escolhidos],
        )
    else:
        try:
            ajuste = ajustar_animais(vinculados, estoque, dados.quantidade)
        except AcimaDoSaldo as erro:
            raise DadosInvalidos(
                "quantidade",
                f"Esta venda pode ter no máximo {erro.maximo} "
                f"{'cabeça' if erro.maximo == 1 else 'cabeças'}: as dela mais o saldo.",
            ) from None
        if (
            dados.quantidade != len(vinculados)
            and dados.quantidade < len(disponiveis)
            and any(animal_tem_dados(animal) for animal in disponiveis)
        ):
            raise Conflito("quantidade", SELECAO_MANUAL)

    if motivo is not None:
        _corrigir_venda(session, propriedade_id, usuario_id, venda, Acao.EDICAO, motivo)
    comprador = repositorio.comprador(propriedade_id, dados.comprador) if dados.comprador else None
    venda.comprador_id = comprador.id if comprador else None
    venda.data_venda = dados.data_venda
    venda.quantidade_cabecas = dados.quantidade
    venda.peso_vivo_total_kg = dados.peso_vivo_kg if dados.arrobas_carcaca is None else None
    venda.arrobas_carcaca_informadas = dados.arrobas_carcaca
    venda.rendimento_carcaca_pct = rendimento
    venda.arrobas_vendidas = arrobas
    venda.preco_arroba = dados.preco_arroba
    venda.despesas_venda = dados.despesas
    venda.despesas_descricao = dados.despesas_descricao
    venda.observacao = dados.observacao
    venda.atualizado_em = datetime.now(UTC)
    for animal in ajuste.desvincular:
        animal.venda_id = None
    for animal in ajuste.vincular:
        animal.venda_id = venda.id
    try:
        recalcular_custo_alocado(session, venda.registro_estoque_id)
        _encerrar_se_vendido(session, propriedade_id, venda.registro_estoque_id, hoje)
        session.commit()
    except Exception:
        session.rollback()
        raise
    return _detalhe(session, propriedade_id, venda.id)


def estornar_venda(
    session: Session,
    propriedade_id: int,
    venda_id: int,
    *,
    usuario_id: int | None = None,
    justificativa: str | None = None,
) -> VendaDetalhada:
    """RF24 e RN34: os animais voltam ao saldo; a venda fica no histórico como estornada."""
    venda, _, motivo = _venda_alteravel(session, propriedade_id, venda_id, justificativa)
    if motivo is not None:
        _corrigir_venda(session, propriedade_id, usuario_id, venda, Acao.ESTORNO, motivo)
    for animal in VendaRepository(session).animais_da_venda(venda.id):
        animal.venda_id = None
    agora = datetime.now(UTC)
    venda.estornada_em = agora
    venda.atualizado_em = agora
    try:
        recalcular_custo_alocado(session, venda.registro_estoque_id)
        session.commit()
    except Exception:
        session.rollback()
        raise
    return _detalhe(session, propriedade_id, venda.id)


def animal_tem_dados(animal: Animal) -> bool:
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
    return _com_saldos(
        session, VendaRepository(session).listar(propriedade_id, registro_id=registro_id)
    )


def listar_compradores(session: Session, propriedade_id: int) -> list[Comprador]:
    return VendaRepository(session).compradores(propriedade_id)
