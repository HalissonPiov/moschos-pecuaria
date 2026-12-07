"""Pastos da propriedade (RF06): cadastro, renomeação, inativação e exclusão."""

from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.application.erros import Conflito, NaoEncontrado
from app.infrastructure.database.models import Pasto
from app.infrastructure.repositories.pastos import PastoComUso, PastoRepository

PASTO_NAO_ENCONTRADO = "Pasto não encontrado."
NOME_REPETIDO = "Já existe um pasto com este nome."


def listar_pastos(
    session: Session, propriedade_id: int, *, incluir_inativos: bool = False
) -> list[PastoComUso]:
    return PastoRepository(session).listar(propriedade_id, incluir_inativos=incluir_inativos)


def _obter(repositorio: PastoRepository, propriedade_id: int, pasto_id: int) -> Pasto:
    pasto = repositorio.obter(propriedade_id, pasto_id)
    if pasto is None:
        raise NaoEncontrado(PASTO_NAO_ENCONTRADO)
    return pasto


def _gravar(session: Session) -> None:
    try:
        session.commit()
    except IntegrityError as erro:  # mesmo nome gravado ao mesmo tempo
        session.rollback()
        raise Conflito("nome", NOME_REPETIDO) from erro


def criar_pasto(
    session: Session, propriedade_id: int, nome: str, area_hectares: Decimal | None
) -> PastoComUso:
    repositorio = PastoRepository(session)
    if repositorio.nome_em_uso(propriedade_id, nome):
        raise Conflito("nome", NOME_REPETIDO)
    pasto = Pasto(propriedade_id=propriedade_id, nome=nome, area_hectares=area_hectares)
    session.add(pasto)
    _gravar(session)
    return repositorio.com_uso(propriedade_id, pasto.id)


def editar_pasto(
    session: Session, propriedade_id: int, pasto_id: int, nome: str, area_hectares: Decimal | None
) -> PastoComUso:
    """Renomear não muda os animais: eles apontam para o pasto, não para o nome."""
    repositorio = PastoRepository(session)
    pasto = _obter(repositorio, propriedade_id, pasto_id)
    if repositorio.nome_em_uso(propriedade_id, nome, pasto_id):
        raise Conflito("nome", NOME_REPETIDO)
    pasto.nome = nome
    pasto.area_hectares = area_hectares
    _gravar(session)
    return repositorio.com_uso(propriedade_id, pasto_id)


def alterar_pasto_ativo(
    session: Session, propriedade_id: int, pasto_id: int, ativo: bool
) -> PastoComUso:
    """Inativo sai das opções dos animais; quem já está nele continua nele."""
    repositorio = PastoRepository(session)
    _obter(repositorio, propriedade_id, pasto_id).ativo = ativo
    session.commit()
    return repositorio.com_uso(propriedade_id, pasto_id)


def excluir_pasto(session: Session, propriedade_id: int, pasto_id: int) -> None:
    repositorio = PastoRepository(session)
    pasto = _obter(repositorio, propriedade_id, pasto_id)
    if repositorio.tem_animais(pasto_id):
        raise Conflito(None, "Este pasto já teve animais e só pode ser inativado.")
    session.delete(pasto)
    session.commit()
