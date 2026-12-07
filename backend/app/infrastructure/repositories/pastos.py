"""Consultas dos pastos da propriedade (RF06)."""

from dataclasses import dataclass

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.infrastructure.database.models import Animal, Pasto

_em_estoque = and_(Animal.venda_id.is_(None), Animal.movimentacao_baixa_id.is_(None))


@dataclass(frozen=True)
class PastoComUso:
    pasto: Pasto
    animais: int
    tem_historico: bool


class PastoRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(self, propriedade_id: int, *, incluir_inativos: bool = False) -> list[PastoComUso]:
        consulta = (
            select(
                Pasto,
                func.count(Animal.id).filter(_em_estoque).label("animais"),
                func.count(Animal.id).label("historico"),
            )
            .outerjoin(Animal, Animal.pasto_id == Pasto.id)
            .where(Pasto.propriedade_id == propriedade_id)
            .group_by(Pasto.id)
            .order_by(Pasto.nome)
        )
        if not incluir_inativos:
            consulta = consulta.where(Pasto.ativo.is_(True))
        return [
            PastoComUso(pasto=linha[0], animais=linha.animais, tem_historico=linha.historico > 0)
            for linha in self.session.execute(consulta).all()
        ]

    def obter(self, propriedade_id: int, pasto_id: int) -> Pasto | None:
        return self.session.scalar(
            select(Pasto).where(Pasto.propriedade_id == propriedade_id, Pasto.id == pasto_id)
        )

    def com_uso(self, propriedade_id: int, pasto_id: int) -> PastoComUso:
        return next(
            item
            for item in self.listar(propriedade_id, incluir_inativos=True)
            if item.pasto.id == pasto_id
        )

    def nome_em_uso(self, propriedade_id: int, nome: str, exceto_id: int | None = None) -> bool:
        consulta = select(Pasto.id).where(
            Pasto.propriedade_id == propriedade_id, func.lower(Pasto.nome) == nome.lower()
        )
        if exceto_id is not None:
            consulta = consulta.where(Pasto.id != exceto_id)
        return self.session.scalar(consulta.limit(1)) is not None

    def tem_animais(self, pasto_id: int) -> bool:
        return (
            self.session.scalar(select(Animal.id).where(Animal.pasto_id == pasto_id).limit(1))
            is not None
        )
