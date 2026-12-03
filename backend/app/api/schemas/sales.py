from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, model_validator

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
        )


class CompradorOut(BaseModel):
    id: int
    nome: str

    @classmethod
    def de(cls, comprador: Comprador) -> "CompradorOut":
        return cls(id=comprador.id, nome=comprador.nome)
