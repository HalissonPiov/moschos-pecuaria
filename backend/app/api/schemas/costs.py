from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, Field, StringConstraints

from app.application.costs.casos_de_uso import ItemDaCompra
from app.application.costs.previstos import Confirmacao, DadosDoPrevisto, NovoPrevisto
from app.application.costs.recorrencias import DadosDaRecorrencia, NovaRecorrencia
from app.domain.correcoes.regras import Acao, Entidade
from app.domain.costs.enums import NaturezaCusto, Periodicidade, SituacaoPagamento
from app.domain.costs.projecao import Mes, Projecao, Saida, TipoDeSaida
from app.domain.costs.regras import Pagamento, SituacaoDoPrevisto, situacao_do_previsto
from app.infrastructure.database.models import Fornecedor
from app.infrastructure.repositories.correcoes import CorrecaoDetalhada
from app.infrastructure.repositories.custos import (
    CategoriaComUso,
    CustoDetalhado,
    RecorrenciaDetalhada,
)
from app.infrastructure.repositories.notas import NotaResumo


def _texto(tamanho: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=tamanho)


Valor = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]

Justificativa = Annotated[
    str | None,
    Field(
        max_length=1000,
        description="RN05 (A13): obrigatória quando o registro foi todo vendido.",
    ),
]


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


class SugestaoDoFornecedorOut(BaseModel):
    """RF12: o que o último lançamento do fornecedor sugere para o próximo item."""

    descricao: str
    categoria_id: int
    categoria: str


class PagamentoIn(BaseModel):
    """RF15 (A2): "a_pagar" com vencimento ou "pago" (sem data, vale a da compra)."""

    situacao: SituacaoPagamento
    data_vencimento: date | None = None
    data_pagamento: date | None = None

    def para_dominio(self) -> Pagamento:
        return Pagamento(self.situacao, self.data_vencimento, self.data_pagamento)


class RecorrenciaIn(BaseModel):
    """RF13 (A7): a compra se repete; sem a próxima data, vale a da compra mais um período."""

    periodicidade: Periodicidade
    proxima_data: date | None = None

    def para_dominio(self) -> NovaRecorrencia:
        return NovaRecorrencia(self.periodicidade, self.proxima_data)


class ItemDaCompraIn(BaseModel):
    registro_id: Annotated[int, Field(gt=0)]
    categoria_id: Annotated[int, Field(gt=0)]
    descricao: Annotated[str, _texto(200)]
    valor: Valor
    pagamento: PagamentoIn | None = Field(
        default=None, description="Sem pagamento, a situação fica não informada."
    )
    recorrencia: RecorrenciaIn | None = Field(
        default=None, description="RF13: a compra se repete e gera o primeiro previsto."
    )

    def para_dominio(self) -> ItemDaCompra:
        return ItemDaCompra(
            registro_id=self.registro_id,
            categoria_id=self.categoria_id,
            descricao=self.descricao,
            valor=self.valor,
            pagamento=self.pagamento.para_dominio() if self.pagamento else None,
            recorrencia=self.recorrencia.para_dominio() if self.recorrencia else None,
        )


class CompraIn(BaseModel):
    """RF10 e RN08: uma compra com um ou mais itens; cada item vira um custo."""

    fornecedor: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = (
        None
    )
    data_compra: date
    itens: Annotated[list[ItemDaCompraIn], Field(min_length=1, max_length=50)]
    justificativa: Justificativa = None


class CustoIn(BaseModel):
    descricao: Annotated[str, _texto(200)]
    valor: Valor
    categoria_id: Annotated[int, Field(gt=0)]
    justificativa: Justificativa = None


class JustificativaIn(BaseModel):
    """Estorno em registro vendido por inteiro (RN05; A13)."""

    justificativa: Justificativa = None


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
    periodicidade: Periodicidade | None = Field(
        default=None, description="RF13 (A7): o previsto é o primeiro de uma recorrência."
    )

    def para_dominio(self) -> NovoPrevisto:
        return NovoPrevisto(
            registro_id=self.registro_id,
            categoria_id=self.categoria_id,
            descricao=self.descricao,
            valor=self.valor,
            data_prevista=self.data_prevista,
            fornecedor=self.fornecedor or None,
            periodicidade=self.periodicidade,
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


class CorrecaoOut(BaseModel):
    """RN05 (A13): quem corrigiu, quando, o quê, por quê e os valores de antes."""

    id: int
    entidade: Entidade
    entidade_id: int
    acao: Acao
    justificativa: str
    autor: str | None
    criado_em: datetime
    valores_anteriores: dict[str, Any] | None

    @classmethod
    def de(cls, item: CorrecaoDetalhada) -> "CorrecaoOut":
        c = item.correcao
        dados = c.dados_anteriores or {}
        return cls(
            id=c.id,
            entidade=Entidade(c.entidade),
            entidade_id=c.entidade_id,
            acao=Acao(dados.get("acao", Acao.EDICAO.value)),
            justificativa=c.justificativa,
            autor=item.autor,
            criado_em=c.criado_em,
            valores_anteriores=dados.get("valores"),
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
    recorrencia_id: int | None = Field(description="Recorrência de onde o custo veio (A7).")
    periodicidade: Periodicidade | None
    situacao_previsto: SituacaoDoPrevisto | None = Field(
        description=(
            "Só no previsto: pendente, pulado, cancelado (avulso) ou encerrado (o último de "
            "uma recorrência encerrada)."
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
            recorrencia_id=c.recorrencia_id,
            periodicidade=item.periodicidade,
            situacao_previsto=(
                situacao_do_previsto(
                    cancelado=c.estornado_em is not None,
                    recorrente=c.recorrencia_id is not None,
                    tem_seguinte=item.tem_seguinte,
                )
                if c.natureza is NaturezaCusto.PREVISTO
                else None
            ),
        )


class PuloOut(BaseModel):
    pulado: CustoOut
    seguinte: CustoOut = Field(description="O previsto seguinte da recorrência (RN14).")


# Recorrências (RF13, RN14; A7) --------------------------------------------------


class EdicaoDeRecorrenciaIn(BaseModel):
    valor: Valor
    periodicidade: Periodicidade

    def para_dominio(self) -> DadosDaRecorrencia:
        return DadosDaRecorrencia(self.valor, self.periodicidade)


class RecorrenciaOut(BaseModel):
    id: int
    descricao: str
    valor: Decimal
    periodicidade: Periodicidade
    proxima_data: date = Field(description="Data do previsto pendente, ou do próximo a gerar.")
    ativa: bool
    encerrada_em: date | None
    categoria_id: int
    categoria: str
    fornecedor: str | None
    registro_id: int
    registro: str
    previsto_id: int | None = Field(description="Previsto pendente em A confirmar.")

    @classmethod
    def de(cls, item: RecorrenciaDetalhada) -> "RecorrenciaOut":
        r = item.recorrencia
        return cls(
            id=r.id,
            descricao=r.descricao,
            valor=r.valor,
            periodicidade=r.periodicidade,
            proxima_data=r.proxima_data,
            ativa=r.ativa,
            encerrada_em=r.encerrada_em,
            categoria_id=r.categoria_custo_id,
            categoria=item.categoria,
            fornecedor=item.fornecedor,
            registro_id=r.registro_estoque_id,
            registro=item.registro,
            previsto_id=item.previsto_id,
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
    justificativa: Justificativa = None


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


# Projeção de saídas (RF19; A8) -----------------------------------------------------


class SaidaOut(BaseModel):
    tipo: TipoDeSaida = Field(
        description="previsto, a_pagar ou estimado (próxima ocorrência de uma recorrência)."
    )
    descricao: str
    valor: Decimal
    data: date = Field(description="Data esperada ou, no a pagar, o vencimento.")
    mes: date = Field(description="Primeiro dia do mês em que a saída entra.")
    atrasada: bool = Field(description="Passou da data e continua pendente: entra no mês corrente.")
    registro_id: int
    registro: str
    categoria: str
    custo_id: int | None
    recorrencia_id: int | None
    periodicidade: Periodicidade | None

    @classmethod
    def de(cls, saida: Saida) -> "SaidaOut":
        return cls(
            tipo=saida.tipo,
            descricao=saida.descricao,
            valor=saida.valor,
            data=saida.data,
            mes=saida.mes,  # type: ignore[arg-type]
            atrasada=saida.atrasada,
            registro_id=saida.registro_id,
            registro=saida.registro,
            categoria=saida.categoria,
            custo_id=saida.custo_id,
            recorrencia_id=saida.recorrencia_id,
            periodicidade=saida.periodicidade,
        )


class MesOut(BaseModel):
    mes: date
    previsto: Decimal
    a_pagar: Decimal
    estimado: Decimal
    total: Decimal

    @classmethod
    def de(cls, mes: Mes) -> "MesOut":
        return cls(
            mes=mes.mes,
            previsto=mes.previsto,
            a_pagar=mes.a_pagar,
            estimado=mes.estimado,
            total=mes.total,
        )


class ProjecaoOut(BaseModel):
    total: Decimal
    meses: list[MesOut]
    saidas: list[SaidaOut]

    @classmethod
    def de(cls, projecao: Projecao) -> "ProjecaoOut":
        return cls(
            total=projecao.total,
            meses=[MesOut.de(m) for m in projecao.meses],
            saidas=[SaidaOut.de(s) for s in projecao.saidas],
        )
