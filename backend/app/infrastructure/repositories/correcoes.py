"""Correções justificadas (RN05), sempre filtradas pela propriedade."""

from dataclasses import dataclass

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.domain.correcoes.regras import Entidade
from app.infrastructure.database.models import CorrecaoJustificada, Custo, Usuario, Venda


@dataclass(frozen=True)
class CorrecaoDetalhada:
    correcao: CorrecaoJustificada
    autor: str | None


class CorrecaoRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar_do_registro(self, propriedade_id: int, registro_id: int) -> list[CorrecaoDetalhada]:
        """Correções dos custos e das vendas do registro, da mais recente à mais antiga."""
        do_custo = and_(
            CorrecaoJustificada.entidade == Entidade.CUSTO.value,
            CorrecaoJustificada.entidade_id.in_(
                select(Custo.id).where(Custo.registro_estoque_id == registro_id)
            ),
        )
        da_venda = and_(
            CorrecaoJustificada.entidade == Entidade.VENDA.value,
            CorrecaoJustificada.entidade_id.in_(
                select(Venda.id).where(Venda.registro_estoque_id == registro_id)
            ),
        )
        linhas = self.session.execute(
            select(CorrecaoJustificada, Usuario.nome.label("autor"))
            .outerjoin(Usuario, Usuario.id == CorrecaoJustificada.usuario_id)
            .where(CorrecaoJustificada.propriedade_id == propriedade_id, or_(do_custo, da_venda))
            .order_by(CorrecaoJustificada.criado_em.desc(), CorrecaoJustificada.id.desc())
        )
        return [CorrecaoDetalhada(correcao=linha[0], autor=linha.autor) for linha in linhas]
