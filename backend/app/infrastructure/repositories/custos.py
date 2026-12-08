"""Consultas de categorias, fornecedores e custos, sempre filtradas pela propriedade."""

from dataclasses import dataclass
from datetime import UTC, date, datetime

from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.domain.costs.enums import NaturezaCusto, Periodicidade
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
    periodicidade: Periodicidade | None = None
    """Periodicidade da recorrência de onde o custo veio (A7)."""
    tem_seguinte: bool = False
    """Há uma ocorrência depois desta na mesma recorrência: o previsto cancelado foi pulado."""


@dataclass(frozen=True)
class RecorrenciaDetalhada:
    recorrencia: Recorrencia
    categoria: str
    fornecedor: str | None
    registro: str
    previsto_id: int | None
    """Previsto pendente da recorrência (no máximo um, RN14)."""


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

    def ultimo_lancamento(
        self, propriedade_id: int, nome: str
    ) -> tuple[str, CategoriaCusto] | None:
        """RF12: descrição e categoria do último custo realizado e não estornado do fornecedor.

        Só vale categoria ativa; sem lançamento, ou com a categoria inativada, não há sugestão.
        """
        linha = self.session.execute(
            select(Custo.descricao, CategoriaCusto)
            .join(Fornecedor, Fornecedor.id == Custo.fornecedor_id)
            .join(CategoriaCusto, CategoriaCusto.id == Custo.categoria_custo_id)
            .where(
                Fornecedor.propriedade_id == propriedade_id,
                func.lower(Fornecedor.nome) == nome.strip().lower(),
                Custo.natureza == NaturezaCusto.REALIZADO.value,
                Custo.estornado_em.is_(None),
                CategoriaCusto.ativa.is_(True),
            )
            .order_by(Custo.data_compra.desc(), Custo.id.desc())
            .limit(1)
        ).first()
        return None if linha is None else (linha[0], linha[1])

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
        seguinte = aliased(Custo)
        tem_seguinte = (
            exists()
            .where(seguinte.recorrencia_id == Custo.recorrencia_id, seguinte.id > Custo.id)
            .correlate(Custo)
        )
        consulta = (
            select(
                Custo,
                CategoriaCusto.nome.label("categoria"),
                Fornecedor.nome.label("fornecedor"),
                RegistroEstoque.id.label("registro_id"),
                RegistroEstoque.identificacao.label("registro"),
                Usuario.nome.label("autor"),
                (STATUS_SQL == StatusRegistro.VENDIDO.value).label("bloqueado"),
                Recorrencia.periodicidade.label("periodicidade"),
                tem_seguinte.label("tem_seguinte"),
            )
            .join(RegistroEstoque, RegistroEstoque.id == Custo.registro_estoque_id)
            .outerjoin(Recorrencia, Recorrencia.id == Custo.recorrencia_id)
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
                periodicidade=linha.periodicidade,
                tem_seguinte=linha.tem_seguinte,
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


class RecorrenciaRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def listar(
        self,
        propriedade_id: int,
        *,
        registro_id: int | None = None,
        incluir_encerradas: bool = False,
        recorrencia_id: int | None = None,
    ) -> list[RecorrenciaDetalhada]:
        """Recorrências da propriedade, da próxima data à mais distante."""
        previsto = (
            select(Custo.id)
            .where(
                Custo.recorrencia_id == Recorrencia.id,
                Custo.natureza == NaturezaCusto.PREVISTO.value,
                Custo.estornado_em.is_(None),
            )
            .correlate(Recorrencia)
            .limit(1)
            .scalar_subquery()
        )
        consulta = (
            select(
                Recorrencia,
                CategoriaCusto.nome.label("categoria"),
                Fornecedor.nome.label("fornecedor"),
                RegistroEstoque.identificacao.label("registro"),
                previsto.label("previsto_id"),
            )
            .join(RegistroEstoque, RegistroEstoque.id == Recorrencia.registro_estoque_id)
            .join(CategoriaCusto, CategoriaCusto.id == Recorrencia.categoria_custo_id)
            .outerjoin(Fornecedor, Fornecedor.id == Recorrencia.fornecedor_id)
            .where(RegistroEstoque.propriedade_id == propriedade_id)
            .order_by(Recorrencia.ativa.desc(), Recorrencia.proxima_data, Recorrencia.id)
        )
        if registro_id is not None:
            consulta = consulta.where(RegistroEstoque.id == registro_id)
        if recorrencia_id is not None:
            consulta = consulta.where(Recorrencia.id == recorrencia_id)
        if not incluir_encerradas:
            consulta = consulta.where(Recorrencia.ativa.is_(True))
        return [
            RecorrenciaDetalhada(
                recorrencia=linha[0],
                categoria=linha.categoria,
                fornecedor=linha.fornecedor,
                registro=linha.registro,
                previsto_id=linha.previsto_id,
            )
            for linha in self.session.execute(consulta)
        ]

    def obter(self, propriedade_id: int, recorrencia_id: int) -> RecorrenciaDetalhada | None:
        encontradas = self.listar(
            propriedade_id, incluir_encerradas=True, recorrencia_id=recorrencia_id
        )
        return encontradas[0] if encontradas else None

    def previsto_pendente(self, recorrencia_id: int) -> Custo | None:
        return self.session.scalar(
            select(Custo).where(
                Custo.recorrencia_id == recorrencia_id,
                Custo.natureza == NaturezaCusto.PREVISTO.value,
                Custo.estornado_em.is_(None),
            )
        )

    def encerrar(self, recorrencia: Recorrencia, hoje: date) -> None:
        """RN14: não gera mais previstos; o pendente sai de A confirmar (decidido em 04/12)."""
        recorrencia.ativa = False
        recorrencia.encerrada_em = hoje
        pendente = self.previsto_pendente(recorrencia.id)
        if pendente is not None:
            pendente.estornado_em = datetime.now(UTC)

    def encerrar_do_registro(self, registro_id: int, hoje: date) -> None:
        """Venda total: o lote não recebe mais custos (RN05), então as recorrências acabam."""
        for recorrencia in self.session.scalars(
            select(Recorrencia).where(
                Recorrencia.registro_estoque_id == registro_id, Recorrencia.ativa.is_(True)
            )
        ):
            self.encerrar(recorrencia, hoje)
