"""Cotações da propriedade (RF25, RN26, RN27)."""

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.infrastructure.database.models import Cotacao


class CotacaoRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(self, propriedade_id: int) -> list[Cotacao]:
        """Da mais recente para a mais antiga."""
        return list(
            self.session.scalars(
                select(Cotacao)
                .where(Cotacao.propriedade_id == propriedade_id)
                .order_by(Cotacao.data_cotacao.desc(), Cotacao.id.desc())
            )
        )

    def da_data(self, propriedade_id: int, data_cotacao: date) -> list[Cotacao]:
        return list(
            self.session.scalars(
                select(Cotacao).where(
                    Cotacao.propriedade_id == propriedade_id,
                    Cotacao.data_cotacao == data_cotacao,
                )
            )
        )

    def obter(self, propriedade_id: int, cotacao_id: int) -> Cotacao | None:
        return self.session.scalars(
            select(Cotacao).where(
                Cotacao.propriedade_id == propriedade_id, Cotacao.id == cotacao_id
            )
        ).first()

    def mais_recente(self, propriedade_id: int, praca: str, *, geral: bool) -> Cotacao | None:
        """A última da praça, geral ou de qualquer sub-praça (na mesma data, a última registrada)."""
        sub_praca = Cotacao.sub_praca == "" if geral else Cotacao.sub_praca != ""
        return self.session.scalars(
            select(Cotacao)
            .where(
                Cotacao.propriedade_id == propriedade_id,
                func.lower(Cotacao.praca) == praca.lower(),
                sub_praca,
            )
            .order_by(Cotacao.data_cotacao.desc(), Cotacao.id.desc())
            .limit(1)
        ).first()
