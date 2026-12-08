"""Registro de estoque e animais (RF03, RF04, RF05, RN01 a RN04, RN06)."""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.application.sales.casos_de_uso import recalcular_custo_alocado
from app.domain.herd.enums import ModoRegistro, OrigemRegistro, Sexo, SituacaoProducao
from app.domain.herd.regras import (
    StatusRegistro,
    erro_de_quantidade,
    status_manual,
)
from app.infrastructure.database.models import Animal, RegistroEstoque
from app.infrastructure.repositories.pastos import PastoRepository
from app.infrastructure.repositories.registros import (
    AnimalDoRegistro,
    CustoPorCategoria,
    RegistroRepository,
    RegistroResumo,
)
from app.infrastructure.repositories.vendas import VendaRepository


class RegistroNaoEncontrado(NaoEncontrado):
    def __init__(self) -> None:
        super().__init__("Lote ou animal não encontrado.")


@dataclass(frozen=True)
class DadosDoAnimal:
    """Dados individuais opcionais (RN06). Não entram em nenhum cálculo."""

    nome: str | None = None
    brinco: str | None = None
    sexo: Sexo | None = None
    raca: str | None = None
    cor: str | None = None
    data_nascimento: date | None = None
    nascimento_estimado: bool = False
    pasto_id: int | None = None
    observacao: str | None = None


@dataclass(frozen=True)
class NovoRegistro:
    identificacao: str
    modo: ModoRegistro
    quantidade: int
    data_formacao: date
    origem: OrigemRegistro
    custo_aquisicao: Decimal = Decimal(0)
    peso_inicial_kg: Decimal | None = None
    observacao: str | None = None
    animal: DadosDoAnimal = field(default_factory=DadosDoAnimal)


@dataclass(frozen=True)
class DadosDoRegistro:
    """O que a edição pode mudar: modo e quantidade não mudam (RF04)."""

    identificacao: str
    data_formacao: date
    origem: OrigemRegistro
    custo_aquisicao: Decimal = Decimal(0)
    observacao: str | None = None


@dataclass(frozen=True)
class RegistroComAnimais:
    resumo: RegistroResumo
    animais: list[AnimalDoRegistro]
    custos_por_categoria: list[CustoPorCategoria]


def _validar_dados(dados: NovoRegistro | DadosDoRegistro, hoje: date) -> None:
    if dados.data_formacao > hoje:
        raise DadosInvalidos("data_formacao", "A data de formação não pode ser futura.")
    if dados.origem is OrigemRegistro.NASCIMENTO and dados.custo_aquisicao > 0:
        raise DadosInvalidos(
            "custo_aquisicao", "Animais nascidos na propriedade não têm custo de aquisição."
        )


def _identificacao_livre(
    repositorio: RegistroRepository,
    propriedade_id: int,
    identificacao: str,
    exceto_id: int | None = None,
) -> None:
    if repositorio.identificacao_em_uso(propriedade_id, identificacao, exceto_id):
        raise Conflito(
            "identificacao", "Já existe um lote ou animal com este nome nesta propriedade."
        )


def _obter(
    repositorio: RegistroRepository, propriedade_id: int, registro_id: int
) -> RegistroResumo:
    resumo = repositorio.obter(propriedade_id, registro_id)
    if resumo is None:
        raise RegistroNaoEncontrado
    return resumo


def _com_animais(repositorio: RegistroRepository, resumo: RegistroResumo) -> RegistroComAnimais:
    registro_id = resumo.registro.id
    return RegistroComAnimais(
        resumo=resumo,
        animais=repositorio.animais(registro_id),
        custos_por_categoria=repositorio.custos_por_categoria(registro_id),
    )


def _salvar(session: Session) -> None:
    """Grava a transação; conflitos simultâneos de unicidade viram 409."""
    try:
        session.commit()
    except IntegrityError as erro:
        session.rollback()
        texto = str(erro.orig)
        campo = "brinco" if "brinco" in texto else "identificacao"
        mensagem = (
            "Este brinco já está em uso nesta propriedade."
            if campo == "brinco"
            else "Já existe um lote ou animal com este nome nesta propriedade."
        )
        raise Conflito(campo, mensagem) from erro


def cadastrar_registro(
    session: Session, propriedade_id: int, dados: NovoRegistro, hoje: date
) -> RegistroComAnimais:
    """RF03 e RN01: cria o registro e um animal para cada cabeça."""
    erro = erro_de_quantidade(dados.modo, dados.quantidade)
    if erro:
        raise DadosInvalidos("quantidade", erro)
    _validar_dados(dados, hoje)
    animal = dados.animal
    if dados.modo is ModoRegistro.LOTE and animal != DadosDoAnimal():
        # Preencher vários animais de uma vez é a edição em massa (RF06, pacote A3).
        raise DadosInvalidos(
            "animal", "Dados individuais só são informados no cadastro de um animal."
        )
    if animal.data_nascimento and animal.data_nascimento > hoje:
        raise DadosInvalidos("data_nascimento", "A data de nascimento não pode ser futura.")

    if animal.pasto_id is not None:
        pasto = PastoRepository(session).obter(propriedade_id, animal.pasto_id)
        if pasto is None:
            raise DadosInvalidos("pasto_id", "Pasto não encontrado.")
        if not pasto.ativo:
            raise DadosInvalidos("pasto_id", "Este pasto está inativo.")

    repositorio = RegistroRepository(session)
    _identificacao_livre(repositorio, propriedade_id, dados.identificacao)
    if animal.brinco and repositorio.brinco_em_uso(propriedade_id, animal.brinco):
        raise Conflito("brinco", "Este brinco já está em uso nesta propriedade.")

    registro = RegistroEstoque(
        propriedade_id=propriedade_id,
        identificacao=dados.identificacao,
        modo_registro=dados.modo,
        data_formacao=dados.data_formacao,
        origem=dados.origem,
        custo_aquisicao=dados.custo_aquisicao,
        observacao=dados.observacao,
        situacao_producao=SituacaoProducao.EM_PRODUCAO,
    )
    animais = [
        Animal(
            nome=animal.nome,
            brinco=animal.brinco,
            sexo=animal.sexo,
            raca=animal.raca,
            cor=animal.cor,
            data_nascimento=animal.data_nascimento,
            nascimento_estimado=animal.nascimento_estimado,
            pasto_id=animal.pasto_id,
            observacao=animal.observacao,
            peso_inicial_kg=dados.peso_inicial_kg,
        )
        for _ in range(dados.quantidade)
    ]
    repositorio.adicionar(registro, animais)
    _salvar(session)
    return _com_animais(repositorio, _obter(repositorio, propriedade_id, registro.id))


def listar_registros(
    session: Session,
    propriedade_id: int,
    *,
    status: StatusRegistro | None = None,
    modo: ModoRegistro | None = None,
    incluir_inativos: bool = False,
) -> list[RegistroResumo]:
    """RF04: saldo e status de cada registro, com filtros por status e modo."""
    return RegistroRepository(session).listar(
        propriedade_id, status=status, modo=modo, incluir_inativos=incluir_inativos
    )


def obter_registro(session: Session, propriedade_id: int, registro_id: int) -> RegistroComAnimais:
    repositorio = RegistroRepository(session)
    return _com_animais(repositorio, _obter(repositorio, propriedade_id, registro_id))


def _editavel(resumo: RegistroResumo) -> None:
    if not resumo.registro.ativo:
        raise Conflito(None, "Reative o registro para alterá-lo.")
    if resumo.status is StatusRegistro.VENDIDO:
        # RN05: depois da venda total os dados ficam bloqueados (correção justificada: A13).
        raise Conflito(None, "Registro vendido: os dados estão bloqueados para edição.")


def editar_registro(
    session: Session, propriedade_id: int, registro_id: int, dados: DadosDoRegistro, hoje: date
) -> RegistroComAnimais:
    repositorio = RegistroRepository(session)
    resumo = _obter(repositorio, propriedade_id, registro_id)
    _editavel(resumo)
    _validar_dados(dados, hoje)
    _identificacao_livre(repositorio, propriedade_id, dados.identificacao, registro_id)
    registro = resumo.registro
    primeira_venda = min(
        (venda.data_venda for venda in VendaRepository(session).vendas_ativas(registro_id)),
        default=None,
    )
    if primeira_venda and dados.data_formacao > primeira_venda:
        raise DadosInvalidos(
            "data_formacao", "A formação não pode ficar depois da primeira venda do registro."
        )
    registro.identificacao = dados.identificacao
    registro.data_formacao = dados.data_formacao
    registro.origem = dados.origem
    registro.custo_aquisicao = dados.custo_aquisicao
    registro.observacao = dados.observacao
    # ADR 0004: a aquisição muda o custo alocado das vendas já feitas.
    recalcular_custo_alocado(session, registro_id)
    _salvar(session)
    return obter_registro(session, propriedade_id, registro_id)


def alterar_situacao(
    session: Session, propriedade_id: int, registro_id: int, situacao: SituacaoProducao
) -> RegistroComAnimais:
    """RF05 e RN02: o produtor marca "Em produção" ou "Pronto para venda"."""
    repositorio = RegistroRepository(session)
    resumo = _obter(repositorio, propriedade_id, registro_id)
    _editavel(resumo)
    if not status_manual(resumo.status):
        raise Conflito(None, "Este status é automático e muda conforme as vendas ou baixas.")
    resumo.registro.situacao_producao = situacao
    _salvar(session)
    return obter_registro(session, propriedade_id, registro_id)


def alterar_ativo(
    session: Session, propriedade_id: int, registro_id: int, ativo: bool
) -> RegistroComAnimais:
    """RN04: inativar (exclusão lógica) ou reativar."""
    repositorio = RegistroRepository(session)
    resumo = _obter(repositorio, propriedade_id, registro_id)
    resumo.registro.ativo = ativo
    _salvar(session)
    return obter_registro(session, propriedade_id, registro_id)


def excluir_registro(session: Session, propriedade_id: int, registro_id: int) -> None:
    """RN04: só sai de vez o registro sem custos, vendas ou movimentações."""
    repositorio = RegistroRepository(session)
    resumo = _obter(repositorio, propriedade_id, registro_id)
    if resumo.tem_vinculos:
        raise Conflito(
            None,
            "Este registro tem custos, vendas ou movimentações e só pode ser inativado.",
        )
    repositorio.excluir(resumo.registro)
    session.commit()
