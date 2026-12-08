"""Consultas de vendas e compradores, e os eventos que alimentam o custo alocado (ADR 0004)."""

from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.domain.costs.enums import NaturezaCusto
from app.domain.herd.enums import TipoMovimentacao
from app.domain.sales.regras import Evento, Tipo
from app.infrastructure.database.models import (
    Animal,
    Comprador,
    Custo,
    MovimentacaoEstoque,
    RegistroEstoque,
    Usuario,
    Venda,
)


@dataclass(frozen=True)
class VendaDetalhada:
    venda: Venda
    comprador: str | None
    registro_id: int
    registro: str
    autor: str | None
    animais: list[int]
    """Ordem no registro dos animais vendidos (#01, #02…)."""
    saldo_apos: int | None = None
    """Cabeças no registro logo depois desta venda; nulo na estornada."""


class VendaRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def eventos(self, registro: RegistroEstoque) -> tuple[int, list[Evento]]:
        """Cabeças da formação e os eventos que mexem no custo ou nas cabeças, em qualquer ordem."""
        iniciais = self.session.scalar(
            select(func.count(Animal.id)).where(
                Animal.registro_estoque_id == registro.id,
                Animal.movimentacao_entrada_id.is_(None),
            )
        )
        eventos = [
            Evento(data=registro.data_formacao, tipo=Tipo.CUSTO, valor=registro.custo_aquisicao)
        ]
        for custo in self.session.scalars(
            select(Custo).where(
                Custo.registro_estoque_id == registro.id,
                Custo.natureza == NaturezaCusto.REALIZADO.value,
                Custo.estornado_em.is_(None),
            )
        ):
            eventos.append(
                Evento(data=custo.data_compra, tipo=Tipo.CUSTO, valor=custo.valor, id=custo.id)
            )
        for mov in self.session.scalars(
            select(MovimentacaoEstoque).where(
                MovimentacaoEstoque.registro_estoque_id == registro.id,
                MovimentacaoEstoque.estornada_em.is_(None),
            )
        ):
            entrada = mov.tipo == TipoMovimentacao.ENTRADA
            eventos.append(
                Evento(
                    data=mov.data_movimentacao,
                    tipo=Tipo.ENTRADA if entrada else Tipo.BAIXA,
                    id=mov.id,
                    valor=mov.custo_aquisicao if entrada else 0,
                    cabecas=mov.quantidade,
                    morte=mov.tipo == TipoMovimentacao.BAIXA_MORTE,
                )
            )
        for venda in self.vendas_ativas(registro.id):
            eventos.append(
                Evento(
                    data=venda.data_venda,
                    tipo=Tipo.VENDA,
                    id=venda.id,
                    cabecas=venda.quantidade_cabecas,
                )
            )
        return iniciais or 0, eventos

    def vendas_ativas(self, registro_id: int) -> list[Venda]:
        return list(
            self.session.scalars(
                select(Venda).where(
                    Venda.registro_estoque_id == registro_id, Venda.estornada_em.is_(None)
                )
            )
        )

    def animais_em_estoque(self, registro_id: int) -> list[Animal]:
        """Na ordem de cadastro: é a ordem da escolha automática (RN32)."""
        return list(
            self.session.scalars(
                select(Animal)
                .where(
                    Animal.registro_estoque_id == registro_id,
                    Animal.venda_id.is_(None),
                    Animal.movimentacao_baixa_id.is_(None),
                )
                .order_by(Animal.id)
            )
        )

    def animais_da_venda(self, venda_id: int) -> list[Animal]:
        """Na ordem de cadastro, como foram escolhidos (RN32)."""
        return list(
            self.session.scalars(
                select(Animal).where(Animal.venda_id == venda_id).order_by(Animal.id)
            )
        )

    def listar(
        self, propriedade_id: int, *, registro_id: int | None = None, venda_id: int | None = None
    ) -> list[VendaDetalhada]:
        consulta = (
            select(
                Venda,
                Comprador.nome.label("comprador"),
                RegistroEstoque.id.label("registro_id"),
                RegistroEstoque.identificacao.label("registro"),
                Usuario.nome.label("autor"),
            )
            .join(RegistroEstoque, RegistroEstoque.id == Venda.registro_estoque_id)
            .outerjoin(Comprador, Comprador.id == Venda.comprador_id)
            .outerjoin(Usuario, Usuario.id == Venda.criado_por)
            .where(RegistroEstoque.propriedade_id == propriedade_id)
            .order_by(Venda.data_venda.desc(), Venda.id.desc())
        )
        if registro_id is not None:
            consulta = consulta.where(RegistroEstoque.id == registro_id)
        if venda_id is not None:
            consulta = consulta.where(Venda.id == venda_id)
        linhas = self.session.execute(consulta).all()
        ordens = self._ordens({linha.registro_id for linha in linhas})
        return [
            VendaDetalhada(
                venda=linha[0],
                comprador=linha.comprador,
                registro_id=linha.registro_id,
                registro=linha.registro,
                autor=linha.autor,
                animais=ordens.get(linha[0].id, []),
            )
            for linha in linhas
        ]

    def _ordens(self, registros: set[int]) -> dict[int, list[int]]:
        if not registros:
            return {}
        ordem = (
            func.row_number()
            .over(partition_by=Animal.registro_estoque_id, order_by=Animal.id)
            .label("ordem")
        )
        numerados = (
            select(Animal.venda_id, ordem)
            .where(Animal.registro_estoque_id.in_(registros))
            .subquery()
        )
        resultado: dict[int, list[int]] = {}
        for venda_id, numero in self.session.execute(
            select(numerados.c.venda_id, numerados.c.ordem)
            .where(numerados.c.venda_id.is_not(None))
            .order_by(numerados.c.ordem)
        ):
            resultado.setdefault(venda_id, []).append(numero)
        return resultado

    def compradores(self, propriedade_id: int) -> list[Comprador]:
        return list(
            self.session.scalars(
                select(Comprador)
                .where(Comprador.propriedade_id == propriedade_id, Comprador.ativo.is_(True))
                .order_by(Comprador.nome)
            )
        )

    def comprador(self, propriedade_id: int, nome: str) -> Comprador:
        """O comprador é escolhido ou criado na própria venda (escopo, seção 5.5)."""
        comprador = self.session.scalar(
            select(Comprador).where(
                Comprador.propriedade_id == propriedade_id,
                func.lower(Comprador.nome) == nome.lower(),
            )
        )
        if comprador is None:
            comprador = Comprador(propriedade_id=propriedade_id, nome=nome)
            self.session.add(comprador)
            self.session.flush()
        return comprador
