from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.api.schemas.gta import GtaOut
from app.application.sales.simulacao import NovaSimulacao, Simulacao
from app.domain.sales.regras import resultado_da_venda
from app.infrastructure.database.models import Comprador
from app.infrastructure.repositories.vendas import VendaDetalhada


def _opcional(tamanho: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, max_length=tamanho)


Positivo = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]


class VendaIn(BaseModel):
    """RF20 e RF21: peso vivo (convertido pelo rendimento) ou arrobas de carcaça."""

    data_venda: date
    quantidade: Annotated[int, Field(ge=1)]
    preco_arroba: Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=2)]
    peso_vivo_kg: Positivo | None = None
    arrobas_carcaca: Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=2)] | None = None
    rendimento_pct: (
        Annotated[Decimal, Field(gt=0, le=100, max_digits=5, decimal_places=2)] | None
    ) = None
    comprador: Annotated[str, _opcional(120)] | None = None
    despesas: Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)] = Decimal(0)
    despesas_descricao: Annotated[str, _opcional(200)] | None = None
    observacao: Annotated[str, _opcional(200)] | None = None
    animais: Annotated[list[int], Field(min_length=1, max_length=500)] | None = Field(
        default=None,
        description="RN32 (A3): os animais vendidos; sem a lista saem os primeiros do cadastro.",
    )
    justificativa: Annotated[str | None, Field(max_length=1000)] = Field(
        default=None,
        description="RN05 (A13): obrigatória para corrigir a venda de registro todo vendido.",
    )

    @model_validator(mode="after")
    def uma_forma_de_pesar(self) -> "VendaIn":
        if (self.peso_vivo_kg is None) == (self.arrobas_carcaca is None):
            raise ValueError("Informe o peso vivo total ou as arrobas de carcaça, um dos dois.")
        return self


class VendaOut(BaseModel):
    id: int
    registro_id: int
    registro: str
    data_venda: date
    quantidade: int
    comprador: str | None
    peso_vivo_kg: Decimal | None
    arrobas_carcaca_informadas: Decimal | None
    rendimento_pct: Decimal | None
    arrobas: Decimal
    preco_arroba: Decimal
    receita: Decimal = Field(description="RN19: arrobas × preço.")
    custo_alocado: Decimal = Field(description="RN17, calculado e gravado (ADR 0004).")
    custo_por_cabeca: Decimal
    margem_bruta: Decimal = Field(description="RN20: receita − custo alocado.")
    despesas: Decimal
    despesas_descricao: str | None
    margem_liquida: Decimal = Field(description="RN21: margem bruta − despesas.")
    custo_por_arroba: Decimal = Field(description="RN24.")
    ponto_de_equilibrio: Decimal = Field(description="RN25: custo + despesas por arroba.")
    animais: list[int] = Field(description="Ordem dos animais vendidos no registro (RN32).")
    autor: str | None
    observacao: str | None
    estornada_em: datetime | None
    saldo_apos: int | None = Field(
        default=None, description="Cabeças no registro logo depois desta venda; nulo se estornada."
    )
    criado_em: datetime
    gta: GtaOut | None = None

    @classmethod
    def de(cls, item: VendaDetalhada) -> "VendaOut":
        v = item.venda
        resultado = resultado_da_venda(
            v.arrobas_vendidas,
            v.preco_arroba,
            v.custo_alocado,
            v.despesas_venda,
            v.quantidade_cabecas,
        )
        return cls(
            id=v.id,
            registro_id=item.registro_id,
            registro=item.registro,
            data_venda=v.data_venda,
            quantidade=v.quantidade_cabecas,
            comprador=item.comprador,
            peso_vivo_kg=v.peso_vivo_total_kg,
            arrobas_carcaca_informadas=v.arrobas_carcaca_informadas,
            rendimento_pct=v.rendimento_carcaca_pct,
            arrobas=v.arrobas_vendidas,
            preco_arroba=v.preco_arroba,
            receita=resultado.receita,
            custo_alocado=v.custo_alocado,
            custo_por_cabeca=resultado.custo_por_cabeca,
            margem_bruta=resultado.margem_bruta,
            despesas=v.despesas_venda,
            despesas_descricao=v.despesas_descricao,
            margem_liquida=resultado.margem_liquida,
            custo_por_arroba=resultado.custo_por_arroba,
            ponto_de_equilibrio=resultado.ponto_de_equilibrio,
            animais=item.animais,
            autor=item.autor,
            observacao=v.observacao,
            estornada_em=v.estornada_em,
            saldo_apos=item.saldo_apos,
            criado_em=v.criado_em,
            gta=GtaOut.ou_nada(v),
        )


class CompradorOut(BaseModel):
    id: int
    nome: str

    @classmethod
    def de(cls, comprador: Comprador) -> "CompradorOut":
        return cls(id=comprador.id, nome=comprador.nome)


# Simulação de venda (RF28, RN29; A10) ------------------------------------------------


class SimulacaoIn(BaseModel):
    """RF28: o mesmo cenário da venda, mais a data futura e as despesas em %."""

    quantidade: Annotated[int, Field(ge=1)]
    preco_arroba: Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=2)]
    data_venda: date
    peso_vivo_kg: Positivo | None = None
    arrobas_carcaca: Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=2)] | None = None
    rendimento_pct: (
        Annotated[Decimal, Field(gt=0, le=100, max_digits=5, decimal_places=2)] | None
    ) = None
    despesas: Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)] = Decimal(0)
    despesas_pct: Annotated[Decimal, Field(ge=0, le=100, max_digits=5, decimal_places=2)] = Decimal(
        0
    )

    @model_validator(mode="after")
    def uma_forma_de_pesar(self) -> "SimulacaoIn":
        if (self.peso_vivo_kg is None) == (self.arrobas_carcaca is None):
            raise ValueError("Informe o peso vivo total ou as arrobas de carcaça, um dos dois.")
        return self

    def para_dominio(self) -> NovaSimulacao:
        return NovaSimulacao(
            quantidade=self.quantidade,
            preco_arroba=self.preco_arroba,
            data_venda=self.data_venda,
            peso_vivo_kg=self.peso_vivo_kg,
            arrobas_carcaca=self.arrobas_carcaca,
            rendimento_pct=self.rendimento_pct,
            despesas=self.despesas,
            despesas_pct=self.despesas_pct,
        )


class SimulacaoOut(BaseModel):
    """RN29: estimativa; nada é gravado."""

    estimativa: bool = True
    registro_id: int
    registro: str
    saldo: int
    quantidade: int
    data_venda: date
    arrobas: Decimal
    rendimento_pct: Decimal | None
    preco_arroba: Decimal
    receita: Decimal
    custo_previsto: Decimal = Field(
        description="Previstos e ocorrências estimadas das recorrências até a data (A6 a A8)."
    )
    previstos: int = Field(description="Quantos previstos e estimados entraram no custo.")
    custo_alocado: Decimal = Field(description="RN17, com os previstos até a data.")
    custo_por_cabeca: Decimal
    despesas: Decimal = Field(description="Despesas em reais mais as em % da receita.")
    margem_bruta: Decimal
    margem_liquida: Decimal
    custo_por_arroba: Decimal
    ponto_de_equilibrio: Decimal

    @classmethod
    def de(cls, s: Simulacao) -> "SimulacaoOut":
        r = s.resultado
        return cls(
            registro_id=s.registro_id,
            registro=s.registro,
            saldo=s.saldo,
            quantidade=s.quantidade,
            data_venda=s.data_venda,
            arrobas=s.arrobas,
            rendimento_pct=s.rendimento_pct,
            preco_arroba=s.preco_arroba,
            receita=r.receita,
            custo_previsto=s.custo_previsto,
            previstos=s.previstos,
            custo_alocado=s.custo_alocado,
            custo_por_cabeca=r.custo_por_cabeca,
            despesas=s.despesas,
            margem_bruta=r.margem_bruta,
            margem_liquida=r.margem_liquida,
            custo_por_arroba=r.custo_por_arroba,
            ponto_de_equilibrio=r.ponto_de_equilibrio,
        )
