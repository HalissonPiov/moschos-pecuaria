"""Consultas das notas fiscais, sempre filtradas pela propriedade (RNF05, ADR 0002)."""

from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.infrastructure.database.models import Custo, Fornecedor, NotaFiscal, Usuario


@dataclass(frozen=True)
class NotaResumo:
    nota: NotaFiscal
    fornecedor: str
    autor: str | None
    lancamentos_ativos: int
    soma_ativos: Decimal


class NotaRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(self, propriedade_id: int, nota_id: int | None = None) -> list[NotaResumo]:
        ativos = Custo.estornado_em.is_(None)
        quantidade = (
            select(func.count(Custo.id))
            .where(Custo.nota_fiscal_id == NotaFiscal.id, ativos)
            .correlate(NotaFiscal)
            .scalar_subquery()
        )
        soma = (
            select(func.coalesce(func.sum(Custo.valor), 0))
            .where(Custo.nota_fiscal_id == NotaFiscal.id, ativos)
            .correlate(NotaFiscal)
            .scalar_subquery()
        )
        consulta = (
            select(
                NotaFiscal,
                Fornecedor.nome.label("fornecedor"),
                Usuario.nome.label("autor"),
                quantidade.label("quantidade"),
                soma.label("soma"),
            )
            .join(Fornecedor, Fornecedor.id == NotaFiscal.fornecedor_id)
            .outerjoin(Usuario, Usuario.id == NotaFiscal.criado_por)
            .where(NotaFiscal.propriedade_id == propriedade_id)
            .order_by(NotaFiscal.data_compra.desc(), NotaFiscal.id.desc())
        )
        if nota_id is not None:
            consulta = consulta.where(NotaFiscal.id == nota_id)
        return [
            NotaResumo(
                nota=linha[0],
                fornecedor=linha.fornecedor,
                autor=linha.autor,
                lancamentos_ativos=linha.quantidade,
                soma_ativos=Decimal(linha.soma),
            )
            for linha in self.session.execute(consulta)
        ]

    def obter(self, propriedade_id: int, nota_id: int) -> NotaResumo | None:
        encontradas = self.listar(propriedade_id, nota_id)
        return encontradas[0] if encontradas else None

    def trocar_fornecedor_dos_custos(self, nota_id: int, fornecedor_id: int) -> None:
        self.session.execute(
            update(Custo).where(Custo.nota_fiscal_id == nota_id).values(fornecedor_id=fornecedor_id)
        )

    def desvincular_custos(self, nota_id: int) -> None:
        """Os custos estornados continuam no histórico, sem a nota excluída."""
        self.session.execute(
            update(Custo).where(Custo.nota_fiscal_id == nota_id).values(nota_fiscal_id=None)
        )
