from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field

from app.application.dashboard.casos_de_uso import Resumo
from app.domain.herd.regras import StatusRegistro


class CustosDoMesOut(BaseModel):
    inicio: date = Field(description="Dia 1 do mês corrente.")
    total: Decimal
    quantidade: int = Field(description="Lançamentos que entram no acumulado (RN16).")


class CategoriaDoResumoOut(BaseModel):
    categoria: str
    valor: Decimal


class ResumoOut(BaseModel):
    """RF30. Contam os registros ativos; os vencimentos entram com o A2."""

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

    @classmethod
    def de(cls, resumo: Resumo) -> "ResumoOut":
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
        )
