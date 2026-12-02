"""Painel de resumo da propriedade (RF30)."""

from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from app.domain.dashboard.regras import ItemDoResumo, Totais, inicio_do_mes, totalizar
from app.infrastructure.repositories.painel import CustosDoPeriodo, PainelRepository
from app.infrastructure.repositories.registros import CustoPorCategoria, RegistroRepository


@dataclass(frozen=True)
class Resumo:
    totais: Totais
    inicio_do_mes: date
    custos_do_mes: CustosDoPeriodo
    custos_por_categoria: list[CustoPorCategoria]
    """Dos registros com saldo, sem a aquisição."""


def resumir_propriedade(session: Session, propriedade_id: int, hoje: date) -> Resumo:
    """RF30: cabeças, registros por status, custos do mês, custo acumulado e margem.

    Contam os registros ativos, como na lista do rebanho. Os vencimentos entram com o A2.
    """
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
    )
