from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field

from app.application.dashboard.casos_de_uso import Resumo
from app.domain.costs.regras import chegou_a_data, dias_para_vencer
from app.domain.herd.regras import StatusRegistro
from app.infrastructure.repositories.painel import Previsto, Vencimento


class CustosDoMesOut(BaseModel):
    inicio: date = Field(description="Dia 1 do mês corrente.")
    total: Decimal
    quantidade: int = Field(description="Lançamentos que entram no acumulado (RN16).")


class CategoriaDoResumoOut(BaseModel):
    categoria: str
    valor: Decimal


class VencimentoOut(BaseModel):
    custo_id: int
    descricao: str
    registro: str
    valor: Decimal
    data_vencimento: date
    dias_para_vencer: int = Field(description="Negativo quando já venceu.")

    @classmethod
    def de(cls, item: Vencimento, hoje: date) -> "VencimentoOut":
        c = item.custo
        assert c.data_vencimento is not None
        return cls(
            custo_id=c.id,
            descricao=c.descricao,
            registro=item.registro,
            valor=c.valor,
            data_vencimento=c.data_vencimento,
            dias_para_vencer=dias_para_vencer(c.data_vencimento, hoje),
        )


class PrevistoDoResumoOut(BaseModel):
    custo_id: int
    descricao: str
    categoria: str
    registro: str
    valor: Decimal
    data_prevista: date
    a_confirmar: bool = Field(description="Chegou a data: espera a confirmação do produtor.")

    @classmethod
    def de(cls, item: Previsto, hoje: date) -> "PrevistoDoResumoOut":
        c = item.custo
        return cls(
            custo_id=c.id,
            descricao=c.descricao,
            categoria=item.categoria,
            registro=item.registro,
            valor=c.valor,
            data_prevista=c.data_compra,
            a_confirmar=chegou_a_data(c.data_compra, hoje),
        )


class ResumoOut(BaseModel):
    """RF30. Contam os registros ativos."""

    cabecas_em_estoque: int
    registros_com_saldo: int
    registros_por_status: dict[StatusRegistro, int]
    custos_do_mes: CustosDoMesOut
    custo_acumulado: Decimal = Field(description="Dos registros com saldo (RN16).")
    margem_liquida: Decimal | None = Field(description="Das vendas não estornadas; nula sem venda.")
    margem_parcial: bool = Field(description="RN23: há venda em registro que ainda tem saldo.")
    custos_por_categoria: list[CategoriaDoResumoOut] = Field(
        description="RF18 nos registros com saldo, sem a aquisição."
    )
    dias_de_aviso: int = Field(description="RN13: parâmetro da propriedade (padrão 7).")
    vencimentos: list[VencimentoOut] = Field(
        description="A pagar que vencem dentro dos dias de aviso, e os vencidos (RN13)."
    )
    previstos: list[PrevistoDoResumoOut] = Field(
        description="Previstos dos próximos 30 dias e os que já esperam confirmação (RF14)."
    )

    @classmethod
    def de(cls, resumo: Resumo, hoje: date) -> "ResumoOut":
        totais = resumo.totais
        return cls(
            cabecas_em_estoque=totais.cabecas_em_estoque,
            registros_com_saldo=totais.registros_com_saldo,
            registros_por_status=totais.registros_por_status,
            custos_do_mes=CustosDoMesOut(
                inicio=resumo.inicio_do_mes,
                total=resumo.custos_do_mes.total,
                quantidade=resumo.custos_do_mes.quantidade,
            ),
            custo_acumulado=totais.custo_acumulado,
            margem_liquida=totais.margem_liquida,
            margem_parcial=totais.margem_parcial,
            custos_por_categoria=[
                CategoriaDoResumoOut(categoria=linha.categoria, valor=linha.valor)
                for linha in resumo.custos_por_categoria
            ],
            dias_de_aviso=resumo.dias_de_aviso,
            vencimentos=[VencimentoOut.de(item, hoje) for item in resumo.vencimentos],
            previstos=[PrevistoDoResumoOut.de(item, hoje) for item in resumo.previstos],
        )
