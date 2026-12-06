"""Painel de resumo da propriedade (RF30)."""

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.domain.dashboard.regras import ItemDoResumo, Totais, inicio_do_mes, totalizar
from app.infrastructure.repositories.painel import (
    CustosDoPeriodo,
    PainelRepository,
    Previsto,
    Vencimento,
)
from app.infrastructure.repositories.registros import CustoPorCategoria, RegistroRepository


@dataclass(frozen=True)
class Resumo:
    totais: Totais
    inicio_do_mes: date
    custos_do_mes: CustosDoPeriodo
    custos_por_categoria: list[CustoPorCategoria]
    """Dos registros com saldo, sem a aquisição."""
    dias_de_aviso: int
    vencimentos: list[Vencimento]
    """RN13 (A2): a pagar que vencem dentro dos dias de aviso, e os vencidos."""
    previstos: list[Previsto]
    """RF14 (A6): previstos até DIAS_DE_PREVISTOS à frente, e os que esperam confirmação."""


DIAS_DE_PREVISTOS = 30


def resumir_propriedade(
    session: Session, propriedade_id: int, hoje: date, dias_de_aviso: int
) -> Resumo:
    """RF30: cabeças, registros por status, custos do mês, custo acumulado, margem e os
    próximos vencimentos (A2) e previstos (A6). Contam os registros ativos, como na lista do rebanho."""
    registros = RegistroRepository(session).listar(propriedade_id)
    itens = [
        ItemDoResumo(
            status=resumo.status,
            saldo=resumo.saldo,
            custo_acumulado=resumo.custo_acumulado,
            tem_venda=resumo.tem_venda,
            margem_liquida=resumo.receita - resumo.custo_alocado - resumo.despesas_venda,
        )
        for resumo in registros
    ]
    painel = PainelRepository(session)
    inicio = inicio_do_mes(hoje)
    return Resumo(
        totais=totalizar(itens),
        inicio_do_mes=inicio,
        custos_do_mes=painel.custos_do_periodo(propriedade_id, inicio, hoje),
        custos_por_categoria=painel.custos_por_categoria(
            [resumo.registro.id for resumo in registros if resumo.saldo > 0]
        ),
        dias_de_aviso=dias_de_aviso,
        vencimentos=painel.vencimentos_ate(propriedade_id, hoje + timedelta(days=dias_de_aviso)),
        previstos=painel.previstos_ate(propriedade_id, hoje + timedelta(days=DIAS_DE_PREVISTOS)),
    )
