"""Consultas de categorias, fornecedores e custos, sempre filtradas pela propriedade."""

from dataclasses import dataclass

from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session

from app.domain.costs.enums import NaturezaCusto
from app.domain.herd.regras import StatusRegistro
from app.infrastructure.database.models import (
    CategoriaCusto,
    Custo,
    Fornecedor,
    Recorrencia,
    RegistroEstoque,
    Usuario,
)
from app.infrastructure.repositories.registros import STATUS_SQL


@dataclass(frozen=True)
class CategoriaComUso:
    categoria: CategoriaCusto
    lancamentos: int


@dataclass(frozen=True)
class CustoDetalhado:
    custo: Custo
    categoria: str
    fornecedor: str | None
    registro_id: int
    registro: str
    autor: str | None
    bloqueado: bool


class CategoriaRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(self, propriedade_id: int) -> list[CategoriaComUso]:
        lancamentos = (
            select(func.count(Custo.id))
            .where(
                Custo.categoria_custo_id == CategoriaCusto.id,
                Custo.natureza == NaturezaCusto.REALIZADO.value,
                Custo.estornado_em.is_(None),
            )
            .correlate(CategoriaCusto)
            .scalar_subquery()
        )
        linhas = self.session.execute(
            select(CategoriaCusto, lancamentos.label("lancamentos"))
            .where(CategoriaCusto.propriedade_id == propriedade_id)
            .order_by(CategoriaCusto.nome)
        ).all()
        return [
            CategoriaComUso(categoria=linha[0], lancamentos=linha.lancamentos) for linha in linhas
        ]

    def obter(self, propriedade_id: int, categoria_id: int) -> CategoriaCusto | None:
        return self.session.scalar(
            select(CategoriaCusto).where(
                CategoriaCusto.id == categoria_id, CategoriaCusto.propriedade_id == propriedade_id
            )
        )

    def nome_em_uso(self, propriedade_id: int, nome: str, exceto_id: int | None = None) -> bool:
        consulta = select(CategoriaCusto.id).where(
            CategoriaCusto.propriedade_id == propriedade_id,
            func.lower(CategoriaCusto.nome) == nome.lower(),
        )
        if exceto_id is not None:
            consulta = consulta.where(CategoriaCusto.id != exceto_id)
        return self.session.scalar(consulta.limit(1)) is not None

    def em_uso(self, categoria_id: int) -> bool:
        """Usada por algum custo (inclusive estornado) ou recorrência: não pode sair de vez."""
        return bool(
            self.session.scalar(
                select(
                    or_(
                        exists(select(Custo.id).where(Custo.categoria_custo_id == categoria_id)),
                        exists(
                            select(Recorrencia.id).where(
                                Recorrencia.categoria_custo_id == categoria_id
                            )
                        ),
                    )
                )
            )
        )


class FornecedorRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(self, propriedade_id: int) -> list[Fornecedor]:
        return list(
            self.session.scalars(
                select(Fornecedor)
                .where(Fornecedor.propriedade_id == propriedade_id, Fornecedor.ativo.is_(True))
                .order_by(Fornecedor.nome)
            )
        )

    def obter_ou_criar(self, propriedade_id: int, nome: str) -> Fornecedor:
        """O fornecedor é escolhido ou criado no próprio lançamento (escopo, seção 5.5)."""
        fornecedor = self.session.scalar(
            select(Fornecedor).where(
                Fornecedor.propriedade_id == propriedade_id,
                func.lower(Fornecedor.nome) == nome.lower(),
            )
        )
        if fornecedor is None:
            fornecedor = Fornecedor(propriedade_id=propriedade_id, nome=nome)
            self.session.add(fornecedor)
            self.session.flush()
        return fornecedor


class CustoRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(
        self,
        propriedade_id: int,
        *,
        registro_id: int | None = None,
        incluir_estornados: bool = False,
        custo_id: int | None = None,
        natureza: NaturezaCusto = NaturezaCusto.REALIZADO,
    ) -> list[CustoDetalhado]:
        """Custos realizados ou previstos (RN11) da propriedade; nunca os dois juntos."""
        consulta = (
            select(
                Custo,
                CategoriaCusto.nome.label("categoria"),
                Fornecedor.nome.label("fornecedor"),
                RegistroEstoque.id.label("registro_id"),
                RegistroEstoque.identificacao.label("registro"),
                Usuario.nome.label("autor"),
                (STATUS_SQL == StatusRegistro.VENDIDO.value).label("bloqueado"),
            )
            .join(RegistroEstoque, RegistroEstoque.id == Custo.registro_estoque_id)
            .join(CategoriaCusto, CategoriaCusto.id == Custo.categoria_custo_id)
            .outerjoin(Fornecedor, Fornecedor.id == Custo.fornecedor_id)
            .outerjoin(Usuario, Usuario.id == Custo.criado_por)
            .where(
                RegistroEstoque.propriedade_id == propriedade_id,
                Custo.natureza == natureza.value,
            )
            .order_by(
                *(
                    (Custo.data_compra, Custo.id)
                    if natureza is NaturezaCusto.PREVISTO
                    else (Custo.data_compra.desc(), Custo.id.desc())
                )
            )
        )
        if registro_id is not None:
            consulta = consulta.where(RegistroEstoque.id == registro_id)
        if custo_id is not None:
            consulta = consulta.where(Custo.id == custo_id)
        if not incluir_estornados:
            consulta = consulta.where(Custo.estornado_em.is_(None))
        return [
            CustoDetalhado(
                custo=linha[0],
                categoria=linha.categoria,
                fornecedor=linha.fornecedor,
                registro_id=linha.registro_id,
                registro=linha.registro,
                autor=linha.autor,
                bloqueado=linha.bloqueado,
            )
            for linha in self.session.execute(consulta)
        ]

    def obter(
        self,
        propriedade_id: int,
        custo_id: int,
        natureza: NaturezaCusto = NaturezaCusto.REALIZADO,
    ) -> CustoDetalhado | None:
        encontrados = self.listar(
            propriedade_id, incluir_estornados=True, custo_id=custo_id, natureza=natureza
        )
        return encontrados[0] if encontrados else None
