"""Pesagens de cada animal ao longo do tempo (RF08). O peso atual é o da última pesagem."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.application.herd.animais import ANIMAL_NAO_ENCONTRADO, _em_estoque
from app.application.herd.casos_de_uso import (
    RegistroComAnimais,
    _editavel,
    _obter,
    _salvar,
    obter_registro,
)
from app.infrastructure.database.models import Animal, Pesagem
from app.infrastructure.repositories.registros import RegistroRepository

PESAGEM_NAO_ENCONTRADA = "Pesagem não encontrada."
ANIMAL_FORA_DO_ESTOQUE = "Só animais em estoque podem ser pesados."


@dataclass(frozen=True)
class DadosDaPesagem:
    data_pesagem: date
    peso_kg: Decimal
    observacao: str | None


def _animal_do_registro(
    session: Session, propriedade_id: int, registro_id: int, animal_id: int
) -> Animal:
    repositorio = RegistroRepository(session)
    _obter(repositorio, propriedade_id, registro_id)
    (animal,) = repositorio.animais_por_id(registro_id, [animal_id]) or (None,)
    if animal is None:
        raise NaoEncontrado(ANIMAL_NAO_ENCONTRADO)
    return animal


def listar_pesagens(
    session: Session, propriedade_id: int, registro_id: int, animal_id: int
) -> list[Pesagem]:
    """Da mais antiga para a mais recente."""
    animal = _animal_do_registro(session, propriedade_id, registro_id, animal_id)
    return list(
        session.scalars(
            select(Pesagem)
            .where(Pesagem.animal_id == animal.id)
            .order_by(Pesagem.data_pesagem, Pesagem.id)
        )
    )


def _alteravel(session: Session, propriedade_id: int, registro_id: int, animal_id: int) -> Animal:
    animal = _animal_do_registro(session, propriedade_id, registro_id, animal_id)
    _editavel(_obter(RegistroRepository(session), propriedade_id, registro_id))
    if not _em_estoque(animal):
        raise Conflito(None, ANIMAL_FORA_DO_ESTOQUE)
    return animal


def registrar_pesagem(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    animal_id: int,
    dados: DadosDaPesagem,
    hoje: date,
) -> RegistroComAnimais:
    animal = _alteravel(session, propriedade_id, registro_id, animal_id)
    if dados.data_pesagem > hoje:
        raise DadosInvalidos("data_pesagem", "A data da pesagem não pode ser futura.")
    session.add(
        Pesagem(
            animal_id=animal.id,
            data_pesagem=dados.data_pesagem,
            peso_kg=dados.peso_kg,
            observacao=dados.observacao,
        )
    )
    _salvar(session)
    return obter_registro(session, propriedade_id, registro_id)


def excluir_pesagem(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    animal_id: int,
    pesagem_id: int,
) -> RegistroComAnimais:
    animal = _alteravel(session, propriedade_id, registro_id, animal_id)
    pesagem = session.scalar(
        select(Pesagem).where(Pesagem.id == pesagem_id, Pesagem.animal_id == animal.id)
    )
    if pesagem is None:
        raise NaoEncontrado(PESAGEM_NAO_ENCONTRADA)
    session.delete(pesagem)
    _salvar(session)
    return obter_registro(session, propriedade_id, registro_id)
