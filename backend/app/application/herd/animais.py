"""Dados individuais dos animais (RF06, RN06): edição de um animal e preenchimento em massa."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.application.herd.casos_de_uso import (
    RegistroComAnimais,
    _editavel,
    _obter,
    _salvar,
    obter_registro,
)
from app.domain.herd.enums import Sexo
from app.infrastructure.database.models import Animal
from app.infrastructure.repositories.pastos import PastoRepository
from app.infrastructure.repositories.registros import RegistroRepository

ANIMAL_NAO_ENCONTRADO = "Animal não encontrado neste lote."
BRINCO_EM_USO = "Este brinco já está em uso nesta propriedade."
ANIMAL_FORA_DO_ESTOQUE = "Só animais em estoque podem ser alterados."


@dataclass(frozen=True)
class DadosDoAnimalEditado:
    nome: str | None
    brinco: str | None
    sexo: Sexo | None
    raca: str | None
    cor: str | None
    data_nascimento: date | None
    nascimento_estimado: bool
    peso_inicial_kg: Decimal | None
    pasto_id: int | None
    observacao: str | None


def _em_estoque(animal: Animal) -> bool:
    return animal.venda_id is None and animal.movimentacao_baixa_id is None


def _validar_data(data_nascimento: date | None, hoje: date) -> None:
    if data_nascimento and data_nascimento > hoje:
        raise DadosInvalidos("data_nascimento", "A data de nascimento não pode ser futura.")


def _validar_pasto(
    session: Session, propriedade_id: int, pasto_id: int | None, atual: set[int | None]
) -> None:
    """O pasto é da propriedade e está ativo (o animal que já está em um inativo pode ficar)."""
    if pasto_id is None or pasto_id in atual:
        return
    pasto = PastoRepository(session).obter(propriedade_id, pasto_id)
    if pasto is None:
        raise DadosInvalidos("pasto_id", "Pasto não encontrado.")
    if not pasto.ativo:
        raise DadosInvalidos("pasto_id", "Este pasto está inativo.")


def editar_animal(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    animal_id: int,
    dados: DadosDoAnimalEditado,
    hoje: date,
) -> RegistroComAnimais:
    """RF06: substitui os dados individuais de um animal em estoque."""
    repositorio = RegistroRepository(session)
    _editavel(_obter(repositorio, propriedade_id, registro_id))
    (animal,) = repositorio.animais_por_id(registro_id, [animal_id]) or (None,)
    if animal is None:
        raise NaoEncontrado(ANIMAL_NAO_ENCONTRADO)
    if not _em_estoque(animal):
        raise Conflito(None, ANIMAL_FORA_DO_ESTOQUE)
    _validar_data(dados.data_nascimento, hoje)
    _validar_pasto(session, propriedade_id, dados.pasto_id, {animal.pasto_id})
    if dados.brinco and repositorio.brinco_de_outro(propriedade_id, dados.brinco, animal.id):
        raise Conflito("brinco", BRINCO_EM_USO)
    animal.nome = dados.nome
    animal.brinco = dados.brinco
    animal.sexo = dados.sexo
    animal.raca = dados.raca
    animal.cor = dados.cor
    animal.data_nascimento = dados.data_nascimento
    animal.nascimento_estimado = dados.nascimento_estimado and dados.data_nascimento is not None
    animal.peso_inicial_kg = dados.peso_inicial_kg
    animal.pasto_id = dados.pasto_id
    animal.observacao = dados.observacao
    _salvar(session)
    return obter_registro(session, propriedade_id, registro_id)


def editar_animais_em_massa(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    animal_ids: list[int],
    campos: dict[str, object],
    hoje: date,
) -> RegistroComAnimais:
    """RF06: aplica os campos informados a todos os animais escolhidos, de uma vez."""
    repositorio = RegistroRepository(session)
    _editavel(_obter(repositorio, propriedade_id, registro_id))
    ids = sorted(set(animal_ids))
    animais = repositorio.animais_por_id(registro_id, ids)
    if len(animais) != len(ids):
        raise NaoEncontrado(ANIMAL_NAO_ENCONTRADO)
    if not all(_em_estoque(animal) for animal in animais):
        raise Conflito(None, ANIMAL_FORA_DO_ESTOQUE)
    if not campos:
        raise DadosInvalidos("campos", "Informe ao menos um dado para aplicar aos animais.")
    _validar_data(campos.get("data_nascimento"), hoje)  # type: ignore[arg-type]
    _validar_pasto(
        session,
        propriedade_id,
        campos.get("pasto_id"),  # type: ignore[arg-type]
        {animal.pasto_id for animal in animais},
    )
    for animal in animais:
        for campo, valor in campos.items():
            setattr(animal, campo, valor)
        if animal.data_nascimento is None:
            animal.nascimento_estimado = False
    _salvar(session)
    return obter_registro(session, propriedade_id, registro_id)
