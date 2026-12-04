from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.application.costs.casos_de_uso import ItemDaCompra
from app.application.costs.previstos import Confirmacao, DadosDoPrevisto, NovoPrevisto
from app.domain.costs.enums import NaturezaCusto, SituacaoPagamento
from app.domain.costs.regras import Pagamento
from app.infrastructure.database.models import Fornecedor
from app.infrastructure.repositories.custos import CategoriaComUso, CustoDetalhado
from app.infrastructure.repositories.notas import NotaResumo


def _texto(tamanho: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=tamanho)


Valor = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]


class CategoriaIn(BaseModel):
    nome: Annotated[str, _texto(60)]


class CategoriaAtivaIn(BaseModel):
    ativa: bool


class CategoriaOut(BaseModel):
    id: int
    nome: str
    sugerida: bool
    ativa: bool
    lancamentos: int = Field(description="Custos realizados e não estornados com esta categoria.")

    @classmethod
    def de(cls, item: CategoriaComUso) -> "CategoriaOut":
        c = item.categoria
        return cls(
            id=c.id, nome=c.nome, sugerida=c.sugerida, ativa=c.ativa, lancamentos=item.lancamentos
        )


class FornecedorOut(BaseModel):
    id: int
    nome: str

    @classmethod
    def de(cls, fornecedor: Fornecedor) -> "FornecedorOut":
        return cls(id=fornecedor.id, nome=fornecedor.nome)


class PagamentoIn(BaseModel):
    """RF15 (A2): "a_pagar" com vencimento ou "pago" (sem data, vale a da compra)."""

    situacao: SituacaoPagamento
    data_vencimento: date | None = None
    data_pagamento: date | None = None

    def para_dominio(self) -> Pagamento:
        return Pagamento(self.situacao, self.data_vencimento, self.data_pagamento)


class ItemDaCompraIn(BaseModel):
    registro_id: Annotated[int, Field(gt=0)]
    categoria_id: Annotated[int, Field(gt=0)]
    descricao: Annotated[str, _texto(200)]
    valor: Valor
    pagamento: PagamentoIn | None = Field(
        default=None, description="Sem pagamento, a situação fica não informada."
    )

    def para_dominio(self) -> ItemDaCompra:
        return ItemDaCompra(
            registro_id=self.registro_id,
            categoria_id=self.categoria_id,
            descricao=self.descricao,
            valor=self.valor,
            pagamento=self.pagamento.para_dominio() if self.pagamento else None,
        )


class CompraIn(BaseModel):
    """RF10 e RN08: uma compra com um ou mais itens; cada item vira um custo."""

    fornecedor: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = (
        None
    )
    data_compra: date
    itens: Annotated[list[ItemDaCompraIn], Field(min_length=1, max_length=50)]


class CustoIn(BaseModel):
    descricao: Annotated[str, _texto(200)]
    valor: Valor
    categoria_id: Annotated[int, Field(gt=0)]


class PrevistoIn(BaseModel):
    """RF14: compra que ainda não ocorreu, com a data esperada (RN11)."""

    registro_id: Annotated[int, Field(gt=0)]
    categoria_id: Annotated[int, Field(gt=0)]
    descricao: Annotated[str, _texto(200)]
    valor: Valor
    data_prevista: date
    fornecedor: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = (
        None
    )

    def para_dominio(self) -> NovoPrevisto:
        return NovoPrevisto(
            registro_id=self.registro_id,
            categoria_id=self.categoria_id,
            descricao=self.descricao,
            valor=self.valor,
            data_prevista=self.data_prevista,
            fornecedor=self.fornecedor or None,
        )


class EdicaoDePrevistoIn(BaseModel):
    descricao: Annotated[str, _texto(200)]
    valor: Valor
    categoria_id: Annotated[int, Field(gt=0)]
    data_prevista: date

    def para_dominio(self) -> DadosDoPrevisto:
        return DadosDoPrevisto(
            descricao=self.descricao,
            valor=self.valor,
            categoria_id=self.categoria_id,
            data_prevista=self.data_prevista,
        )


class ConfirmacaoIn(BaseModel):
    """RN11: valor e data efetivos; RF15: a situação de pagamento da compra."""

    valor: Valor
    data_compra: date
    pagamento: PagamentoIn

    def para_dominio(self) -> Confirmacao:
        return Confirmacao(
            valor=self.valor, data_compra=self.data_compra, pagamento=self.pagamento.para_dominio()
        )


class CustoOut(BaseModel):
    id: int
    natureza: NaturezaCusto = Field(
        description="Previsto não entra no custo acumulado; realizado entra (RN11)."
    )
    descricao: str
    valor: Decimal
    data_compra: date = Field(description="Realizado: data da compra; previsto: data esperada.")
    categoria_id: int
    categoria: str
    fornecedor: str | None
    registro_id: int
    registro: str
    autor: str | None
    nota_fiscal_id: int | None
    situacao_pagamento: SituacaoPagamento | None = Field(
        description="RF15; nula quando não foi informada (custos de antes do A2)."
    )
    data_vencimento: date | None
    data_pagamento: date | None
    estornado_em: datetime | None
    criado_em: datetime
    bloqueado: bool = Field(
        description=(
            "Lote vendido: o custo fica somente leitura (RN05); o previsto só pode ser cancelado."
        )
    )

    @classmethod
    def de(cls, item: CustoDetalhado) -> "CustoOut":
        c = item.custo
        return cls(
            id=c.id,
            natureza=c.natureza,
            descricao=c.descricao,
            valor=c.valor,
            data_compra=c.data_compra,
            categoria_id=c.categoria_custo_id,
            categoria=item.categoria,
            fornecedor=item.fornecedor,
            registro_id=item.registro_id,
            registro=item.registro,
            autor=item.autor,
            nota_fiscal_id=c.nota_fiscal_id,
            situacao_pagamento=c.situacao_pagamento,
            data_vencimento=c.data_vencimento,
            data_pagamento=c.data_pagamento,
            estornado_em=c.estornado_em,
            criado_em=c.criado_em,
            bloqueado=item.bloqueado,
        )


# Notas fiscais (RF09, RN08, ADR 0006) -------------------------------------------


class NotaIn(BaseModel):
    """Dados da compra com nota; a foto vai no mesmo envio, como arquivo."""

    fornecedor: Annotated[str, _texto(120)]
    numero_documento: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None
    ) = None
    data_compra: date
    valor_total: Valor
    itens: Annotated[list[ItemDaCompraIn], Field(min_length=1, max_length=50)]


class EdicaoDeNotaIn(BaseModel):
    fornecedor: Annotated[str, _texto(120)]
    numero_documento: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None
    ) = None


class NotaOut(BaseModel):
    id: int
    fornecedor: str
    numero_documento: str | None
    data_compra: date
    valor_total: Decimal
    autor: str | None
    lancamentos_ativos: int
    soma_lancamentos: Decimal = Field(description="Soma dos lançamentos não estornados.")
    diferenca: Decimal = Field(description="Total da nota menos a soma (RN08: só avisa).")
    criado_em: datetime

    @classmethod
    def de(cls, resumo: NotaResumo) -> "NotaOut":
        n = resumo.nota
        return cls(
            id=n.id,
            fornecedor=resumo.fornecedor,
            numero_documento=n.numero_documento,
            data_compra=n.data_compra,
            valor_total=n.valor_total,
            autor=resumo.autor,
            lancamentos_ativos=resumo.lancamentos_ativos,
            soma_lancamentos=resumo.soma_ativos,
            diferenca=n.valor_total - resumo.soma_ativos,
            criado_em=n.criado_em,
        )


class NotaCriadaOut(NotaOut):
    custos: list[CustoOut]
