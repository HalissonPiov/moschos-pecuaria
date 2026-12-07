"""Características livres do registro (RF06, RN06): nome e valor, vários valores por nome."""

from sqlalchemy.orm import Session

from app.application.herd.casos_de_uso import (
    RegistroComAnimais,
    _editavel,
    _obter,
    obter_registro,
)
from app.infrastructure.repositories.registros import RegistroRepository


def definir_atributos(
    session: Session,
    propriedade_id: int,
    registro_id: int,
    itens: list[tuple[str, str]],
) -> RegistroComAnimais:
    """Troca todas as características do registro pela lista enviada, sem repetir par."""
    repositorio = RegistroRepository(session)
    _editavel(_obter(repositorio, propriedade_id, registro_id))
    vistos: set[tuple[str, str]] = set()
    unicos: list[tuple[str, str]] = []
    for nome, valor in itens:
        chave = (nome.lower(), valor.lower())
        if chave not in vistos:
            vistos.add(chave)
            unicos.append((nome, valor))
    repositorio.substituir_atributos(registro_id, unicos)
    session.commit()
    return obter_registro(session, propriedade_id, registro_id)
