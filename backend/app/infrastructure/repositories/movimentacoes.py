"""Consultas das movimentações de estoque: entradas e baixas (RF07)."""

from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.infrastructure.database.models import Animal, MovimentacaoEstoque, Usuario


@dataclass(frozen=True)
class MovimentacaoDetalhada:
    movimentacao: MovimentacaoEstoque
    autor: str | None
    animais: list[int]
    """Ordem no registro (#01, #02…) dos animais ligados; vazia na baixa estornada."""


class MovimentacaoRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(
        self, registro_id: int, movimentacao_id: int | None = None
    ) -> list[MovimentacaoDetalhada]:
        consulta = (
            select(MovimentacaoEstoque, Usuario.nome)
            .outerjoin(Usuario, Usuario.id == MovimentacaoEstoque.criado_por)
            .where(MovimentacaoEstoque.registro_estoque_id == registro_id)
            .order_by(MovimentacaoEstoque.data_movimentacao.desc(), MovimentacaoEstoque.id.desc())
        )
        if movimentacao_id is not None:
            consulta = consulta.where(MovimentacaoEstoque.id == movimentacao_id)
        linhas = self.session.execute(consulta).all()
        ordens = self._ordens(registro_id)
        return [
            MovimentacaoDetalhada(movimentacao=mov, autor=autor, animais=ordens.get(mov.id, []))
            for mov, autor in linhas
        ]

    def obter(self, registro_id: int, movimentacao_id: int) -> MovimentacaoDetalhada | None:
        achadas = self.listar(registro_id, movimentacao_id)
        return achadas[0] if achadas else None

    def animais_da_baixa(self, movimentacao_id: int) -> list[Animal]:
        return list(
            self.session.scalars(
                select(Animal)
                .where(Animal.movimentacao_baixa_id == movimentacao_id)
                .order_by(Animal.id)
            )
        )

    def _ordens(self, registro_id: int) -> dict[int, list[int]]:
        ordem = func.row_number().over(order_by=Animal.id).label("ordem")
        numerados = (
            select(Animal.movimentacao_entrada_id, Animal.movimentacao_baixa_id, ordem)
            .where(Animal.registro_estoque_id == registro_id)
            .subquery()
        )
        resultado: dict[int, list[int]] = {}
        for entrada_id, baixa_id, numero in self.session.execute(
            select(
                numerados.c.movimentacao_entrada_id,
                numerados.c.movimentacao_baixa_id,
                numerados.c.ordem,
            ).order_by(numerados.c.ordem)
        ):
            for movimentacao_id in (entrada_id, baixa_id):
                if movimentacao_id is not None:
                    resultado.setdefault(movimentacao_id, []).append(numero)
        return resultado
