"""Consultas do rebanho. O saldo e o status são calculados por SQL (ADR 0003)."""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import (
    Date,
    Select,
    and_,
    bindparam,
    case,
    delete,
    exists,
    func,
    literal,
    or_,
    select,
)
from sqlalchemy.orm import Session

from app.core.datas import hoje
from app.domain.costs.enums import NaturezaCusto
from app.domain.herd.enums import ModoRegistro, TipoMovimentacao
from app.domain.herd.regras import SituacaoAnimal, StatusRegistro
from app.infrastructure.database.models import (
    Animal,
    AtributoRegistro,
    CategoriaCusto,
    Custo,
    MovimentacaoEstoque,
    OfertaFrigorifico,
    Pasto,
    Pesagem,
    Propriedade,
    Recorrencia,
    RegistroEstoque,
    Venda,
)

_em_estoque = and_(Animal.venda_id.is_(None), Animal.movimentacao_baixa_id.is_(None))

_total = (
    select(func.count(Animal.id))
    .where(Animal.registro_estoque_id == RegistroEstoque.id)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_saldo = (
    select(func.count(Animal.id))
    .where(Animal.registro_estoque_id == RegistroEstoque.id, _em_estoque)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_tem_venda = exists(
    select(Venda.id).where(
        Venda.registro_estoque_id == RegistroEstoque.id, Venda.estornada_em.is_(None)
    )
).correlate(RegistroEstoque)
_pastos = (
    select(func.array_agg(func.distinct(Pasto.nome)))
    .join(Animal, Animal.pasto_id == Pasto.id)
    .where(Animal.registro_estoque_id == RegistroEstoque.id, _em_estoque)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_racas = (
    select(func.array_agg(func.distinct(Animal.raca)))
    .where(Animal.registro_estoque_id == RegistroEstoque.id, _em_estoque, Animal.raca.is_not(None))
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_peso_medio = (
    select(func.round(func.avg(Animal.peso_inicial_kg), 2))
    .where(Animal.registro_estoque_id == RegistroEstoque.id, _em_estoque)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_vinculos = or_(
    *(
        exists(select(tabela.id).where(tabela.registro_estoque_id == RegistroEstoque.id)).correlate(
            RegistroEstoque
        )
        for tabela in (Custo, Venda, MovimentacaoEstoque, Recorrencia, OfertaFrigorifico)
    )
)

# "Hoje" no fuso do produtor, calculado a cada execução (o CURRENT_DATE do banco segue o fuso
# da sessão, em geral UTC, e vira o dia às 21h de Brasília).
_HOJE = bindparam("hoje", callable_=hoje, type_=Date, unique=True)

# RN10 e RN16: entram os custos realizados, não estornados, com compra até hoje.
CUSTO_CONTA = and_(
    Custo.natureza == NaturezaCusto.REALIZADO.value,
    Custo.estornado_em.is_(None),
    Custo.data_compra <= _HOJE,
)
_custos_realizados = (
    select(func.coalesce(func.sum(Custo.valor), 0))
    .where(Custo.registro_estoque_id == RegistroEstoque.id, CUSTO_CONTA)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
# Aquisição das entradas (A4): já entra na conta para não mudar quando o pacote chegar.
_aquisicao_entradas = (
    select(func.coalesce(func.sum(MovimentacaoEstoque.custo_aquisicao), 0))
    .where(
        MovimentacaoEstoque.registro_estoque_id == RegistroEstoque.id,
        MovimentacaoEstoque.tipo == TipoMovimentacao.ENTRADA.value,
        MovimentacaoEstoque.estornada_em.is_(None),
        MovimentacaoEstoque.data_movimentacao <= _HOJE,
    )
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
CUSTO_ACUMULADO_SQL = RegistroEstoque.custo_aquisicao + _aquisicao_entradas + _custos_realizados
# Custo que já saiu com as vendas não estornadas (RN17, ADR 0004; gravado pelo pacote 7).
_custo_alocado = (
    select(func.coalesce(func.sum(Venda.custo_alocado), 0))
    .where(Venda.registro_estoque_id == RegistroEstoque.id, Venda.estornada_em.is_(None))
    .correlate(RegistroEstoque)
    .scalar_subquery()
)

_vendas_ativas = and_(Venda.registro_estoque_id == RegistroEstoque.id, Venda.estornada_em.is_(None))
# RN19: receita de cada venda arredondada em centavos, como no resultado da venda.
_receita = (
    select(func.coalesce(func.sum(func.round(Venda.arrobas_vendidas * Venda.preco_arroba, 2)), 0))
    .where(_vendas_ativas)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_despesas = (
    select(func.coalesce(func.sum(Venda.despesas_venda), 0))
    .where(_vendas_ativas)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
# Peso atual de cada animal em estoque: a última pesagem (C1) ou o peso inicial (RN24).
_peso_atual = func.coalesce(
    select(Pesagem.peso_kg)
    .where(Pesagem.animal_id == Animal.id)
    .order_by(Pesagem.data_pesagem.desc(), Pesagem.id.desc())
    .limit(1)
    .correlate(Animal)
    .scalar_subquery(),
    Animal.peso_inicial_kg,
)
_peso_saldo = (
    select(func.sum(_peso_atual))
    .where(Animal.registro_estoque_id == RegistroEstoque.id, _em_estoque)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_pesados_saldo = (
    select(func.count(_peso_atual))
    .where(Animal.registro_estoque_id == RegistroEstoque.id, _em_estoque)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)
_rendimento = (
    select(Propriedade.rendimento_carcaca_pct)
    .where(Propriedade.id == RegistroEstoque.propriedade_id)
    .correlate(RegistroEstoque)
    .scalar_subquery()
)

# Mesma tabela da função status_do_registro (domain/herd/regras.py).
STATUS_SQL = case(
    (and_(_tem_venda, _saldo == 0), literal(StatusRegistro.VENDIDO.value)),
    (_tem_venda, literal(StatusRegistro.PARCIALMENTE_VENDIDO.value)),
    (_saldo == 0, literal(StatusRegistro.ENCERRADO.value)),
    else_=RegistroEstoque.situacao_producao,
)


@dataclass(frozen=True)
class RegistroResumo:
    registro: RegistroEstoque
    cabecas_total: int
    saldo: int
    tem_venda: bool
    status: StatusRegistro
    racas: list[str]
    pastos: list[str]
    peso_medio_kg: Decimal | None
    tem_vinculos: bool
    custo_acumulado: Decimal
    custo_alocado: Decimal
    aquisicao_entradas: Decimal
    receita: Decimal
    despesas_venda: Decimal
    peso_saldo_kg: Decimal | None
    """Peso vivo estimado do saldo: média dos animais com peso × cabeças no saldo."""
    rendimento_pct: Decimal


@dataclass(frozen=True)
class CustoPorCategoria:
    categoria: str
    valor: Decimal


@dataclass(frozen=True)
class AnimalDoRegistro:
    animal: Animal
    ordem: int
    situacao: SituacaoAnimal


class RegistroRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def _consulta(self) -> Select:
        return select(
            RegistroEstoque,
            _total.label("total"),
            _saldo.label("saldo"),
            _tem_venda.label("tem_venda"),
            STATUS_SQL.label("status"),
            _racas.label("racas"),
            _pastos.label("pastos"),
            _peso_medio.label("peso_medio"),
            _vinculos.label("vinculos"),
            CUSTO_ACUMULADO_SQL.label("custo_acumulado"),
            _custo_alocado.label("custo_alocado"),
            _aquisicao_entradas.label("aquisicao_entradas"),
            _receita.label("receita"),
            _despesas.label("despesas"),
            _peso_saldo.label("peso_saldo"),
            _pesados_saldo.label("pesados_saldo"),
            _rendimento.label("rendimento"),
        )

    @staticmethod
    def _resumo(linha) -> RegistroResumo:
        return RegistroResumo(
            registro=linha[0],
            cabecas_total=linha.total,
            saldo=linha.saldo,
            tem_venda=linha.tem_venda,
            status=StatusRegistro(linha.status),
            racas=sorted(linha.racas or []),
            pastos=sorted(linha.pastos or []),
            peso_medio_kg=linha.peso_medio,
            tem_vinculos=linha.vinculos,
            custo_acumulado=Decimal(linha.custo_acumulado),
            custo_alocado=Decimal(linha.custo_alocado),
            aquisicao_entradas=Decimal(linha.aquisicao_entradas),
            receita=Decimal(linha.receita),
            despesas_venda=Decimal(linha.despesas),
            peso_saldo_kg=(
                Decimal(linha.peso_saldo) / linha.pesados_saldo * linha.saldo
                if linha.pesados_saldo
                else None
            ),
            rendimento_pct=linha.rendimento,
        )

    def listar(
        self,
        propriedade_id: int,
        *,
        status: StatusRegistro | None = None,
        modo: ModoRegistro | None = None,
        incluir_inativos: bool = False,
    ) -> list[RegistroResumo]:
        consulta = self._consulta().where(RegistroEstoque.propriedade_id == propriedade_id)
        if not incluir_inativos:
            consulta = consulta.where(RegistroEstoque.ativo.is_(True))
        if status is not None:
            consulta = consulta.where(STATUS_SQL == status.value)
        if modo is not None:
            consulta = consulta.where(RegistroEstoque.modo_registro == modo)
        consulta = consulta.order_by(
            RegistroEstoque.data_formacao.desc(), RegistroEstoque.id.desc()
        )
        return [self._resumo(linha) for linha in self.session.execute(consulta)]

    def obter(self, propriedade_id: int, registro_id: int) -> RegistroResumo | None:
        linha = self.session.execute(
            self._consulta().where(
                RegistroEstoque.id == registro_id,
                RegistroEstoque.propriedade_id == propriedade_id,
            )
        ).one_or_none()
        return None if linha is None else self._resumo(linha)

    def identificacao_em_uso(
        self, propriedade_id: int, identificacao: str, exceto_id: int | None = None
    ) -> bool:
        """A identificação é única na propriedade, sem diferenciar maiúsculas."""
        consulta = select(RegistroEstoque.id).where(
            RegistroEstoque.propriedade_id == propriedade_id,
            func.lower(RegistroEstoque.identificacao) == identificacao.lower(),
        )
        if exceto_id is not None:
            consulta = consulta.where(RegistroEstoque.id != exceto_id)
        return self.session.scalar(consulta.limit(1)) is not None

    def brinco_em_uso(self, propriedade_id: int, brinco: str) -> bool:
        """Brinco único na propriedade, inclusive entre animais vendidos (modelo, B5)."""
        return (
            self.session.scalar(
                select(Animal.id)
                .where(Animal.propriedade_id == propriedade_id, Animal.brinco == brinco)
                .limit(1)
            )
            is not None
        )

    def animais(self, registro_id: int) -> list[AnimalDoRegistro]:
        situacao = case(
            (Animal.venda_id.is_not(None), literal(SituacaoAnimal.VENDIDO.value)),
            (
                MovimentacaoEstoque.tipo == TipoMovimentacao.BAIXA_MORTE.value,
                literal(SituacaoAnimal.BAIXADO_MORTE.value),
            ),
            (
                MovimentacaoEstoque.tipo == TipoMovimentacao.BAIXA_DESCARTE.value,
                literal(SituacaoAnimal.BAIXADO_DESCARTE.value),
            ),
            else_=literal(SituacaoAnimal.EM_ESTOQUE.value),
        )
        linhas = self.session.execute(
            select(Animal, situacao.label("situacao"))
            .outerjoin(MovimentacaoEstoque, MovimentacaoEstoque.id == Animal.movimentacao_baixa_id)
            .where(Animal.registro_estoque_id == registro_id)
            .order_by(Animal.id)
        ).all()
        return [
            AnimalDoRegistro(animal=linha[0], ordem=indice, situacao=SituacaoAnimal(linha.situacao))
            for indice, linha in enumerate(linhas, start=1)
        ]

    def animais_por_id(self, registro_id: int, ids: Sequence[int]) -> list[Animal]:
        """Os animais do registro com estes ids, na ordem de cadastro."""
        return list(
            self.session.scalars(
                select(Animal)
                .where(Animal.registro_estoque_id == registro_id, Animal.id.in_(ids))
                .order_by(Animal.id)
            )
        )

    def brinco_de_outro(self, propriedade_id: int, brinco: str, animal_id: int) -> bool:
        return (
            self.session.scalar(
                select(Animal.id)
                .where(
                    Animal.propriedade_id == propriedade_id,
                    Animal.brinco == brinco,
                    Animal.id != animal_id,
                )
                .limit(1)
            )
            is not None
        )

    def atributos(self, registro_id: int) -> list[AtributoRegistro]:
        return list(
            self.session.scalars(
                select(AtributoRegistro)
                .where(AtributoRegistro.registro_estoque_id == registro_id)
                .order_by(AtributoRegistro.id)
            )
        )

    def substituir_atributos(self, registro_id: int, itens: Sequence[tuple[str, str]]) -> None:
        self.session.execute(
            delete(AtributoRegistro).where(AtributoRegistro.registro_estoque_id == registro_id)
        )
        self.session.add_all(
            AtributoRegistro(registro_estoque_id=registro_id, nome=nome, valor=valor)
            for nome, valor in itens
        )
        self.session.flush()

    def custos_por_categoria(self, registro_id: int) -> list[CustoPorCategoria]:
        """RF18: custos que entram no acumulado, somados por categoria, do maior ao menor."""
        linhas = self.session.execute(
            select(CategoriaCusto.nome, func.sum(Custo.valor).label("valor"))
            .join(CategoriaCusto, CategoriaCusto.id == Custo.categoria_custo_id)
            .where(Custo.registro_estoque_id == registro_id, CUSTO_CONTA)
            .group_by(CategoriaCusto.nome)
            .order_by(func.sum(Custo.valor).desc(), CategoriaCusto.nome)
        ).all()
        return [CustoPorCategoria(categoria=linha.nome, valor=linha.valor) for linha in linhas]

    def adicionar(self, registro: RegistroEstoque, animais: Sequence[Animal]) -> None:
        self.session.add(registro)
        self.session.flush()
        for animal in animais:
            animal.registro_estoque_id = registro.id
            animal.propriedade_id = registro.propriedade_id
        self.session.add_all(animais)
        self.session.flush()

    def excluir(self, registro: RegistroEstoque) -> None:
        self.session.execute(
            delete(AtributoRegistro).where(AtributoRegistro.registro_estoque_id == registro.id)
        )
        self.session.execute(delete(Animal).where(Animal.registro_estoque_id == registro.id))
        self.session.delete(registro)
        self.session.flush()
