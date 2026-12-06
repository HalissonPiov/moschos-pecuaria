"""Projeção de saídas por mês (RF19; A8).

Entram os previstos pendentes, pela data esperada, e os custos realizados a pagar, pela data de
vencimento. Ficam fora os pagos, os estornados e os de pagamento não informado. O que já
passou da data e continua pendente entra no mês corrente, marcado como atrasado. Cada
recorrência ativa é estimada nos meses seguintes ao seu previsto pendente, sem gravar nada
(decidido em 04/12).
"""

from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal
from enum import StrEnum

from app.domain.costs.enums import Periodicidade
from app.domain.costs.regras import proxima_data

ZERO = Decimal("0.00")


class TipoDeSaida(StrEnum):
    PREVISTO = "previsto"
    A_PAGAR = "a_pagar"
    ESTIMADO = "estimado"
    """Ocorrência futura de uma recorrência ativa, calculada e não gravada."""


@dataclass(frozen=True)
class Saida:
    tipo: TipoDeSaida
    descricao: str
    valor: Decimal
    data: date
    """Data esperada (previsto e estimado) ou vencimento (a pagar)."""
    registro_id: int
    registro: str
    categoria: str
    custo_id: int | None = None
    recorrencia_id: int | None = None
    periodicidade: Periodicidade | None = None
    mes: date | None = None
    """Primeiro dia do mês em que a saída entra na projeção."""
    atrasada: bool = False


@dataclass(frozen=True)
class Recorrente:
    """Recorrência ativa com o previsto pendente na data `proxima_data`."""

    recorrencia_id: int
    descricao: str
    valor: Decimal
    periodicidade: Periodicidade
    proxima_data: date
    registro_id: int
    registro: str
    categoria: str


@dataclass(frozen=True)
class Mes:
    mes: date
    previsto: Decimal
    a_pagar: Decimal
    estimado: Decimal

    @property
    def total(self) -> Decimal:
        return self.previsto + self.a_pagar + self.estimado


@dataclass(frozen=True)
class Projecao:
    meses: list[Mes]
    saidas: list[Saida]

    @property
    def total(self) -> Decimal:
        return sum((mes.total for mes in self.meses), ZERO)


def inicio_do_mes(data: date) -> date:
    return data.replace(day=1)


def somar_meses(mes: date, quantidade: int) -> date:
    indice = mes.month - 1 + quantidade
    return date(mes.year + indice // 12, indice % 12 + 1, 1)


def estimar(recorrente: Recorrente, hoje: date, fim: date) -> list[Saida]:
    """As ocorrências depois do previsto pendente, até o fim da janela. Só datas futuras: o
    seguinte só é gerado quando o pendente é confirmado ou pulado (RN14)."""
    estimadas = []
    data = proxima_data(recorrente.proxima_data, recorrente.periodicidade)
    while data < fim:
        if data > hoje:
            estimadas.append(
                Saida(
                    tipo=TipoDeSaida.ESTIMADO,
                    descricao=recorrente.descricao,
                    valor=recorrente.valor,
                    data=data,
                    registro_id=recorrente.registro_id,
                    registro=recorrente.registro,
                    categoria=recorrente.categoria,
                    recorrencia_id=recorrente.recorrencia_id,
                    periodicidade=recorrente.periodicidade,
                )
            )
        data = proxima_data(data, recorrente.periodicidade)
    return estimadas


def projetar(
    hoje: date,
    quantidade_de_meses: int,
    pendentes: list[Saida],
    recorrentes: list[Recorrente],
) -> Projecao:
    """RF19: soma por mês, do mês corrente aos `quantidade_de_meses` seguintes.

    `pendentes` traz os previstos pendentes e os realizados a pagar, já filtrados.
    """
    inicio = inicio_do_mes(hoje)
    fim = somar_meses(inicio, quantidade_de_meses)
    candidatas = [*pendentes]
    for recorrente in recorrentes:
        candidatas.extend(estimar(recorrente, hoje, fim))

    saidas = []
    for saida in candidatas:
        if saida.data >= fim:
            continue
        atrasada = saida.data < hoje
        mes = inicio if saida.data < inicio else inicio_do_mes(saida.data)
        saidas.append(replace(saida, mes=mes, atrasada=atrasada))
    saidas.sort(key=lambda s: (s.data, s.tipo != TipoDeSaida.A_PAGAR, s.descricao))

    meses = []
    for indice in range(quantidade_de_meses):
        mes = somar_meses(inicio, indice)
        do_mes = [s for s in saidas if s.mes == mes]

        def soma(tipo: TipoDeSaida, do_mes: list[Saida] = do_mes) -> Decimal:
            return sum((s.valor for s in do_mes if s.tipo is tipo), ZERO)

        meses.append(
            Mes(
                mes=mes,
                previsto=soma(TipoDeSaida.PREVISTO),
                a_pagar=soma(TipoDeSaida.A_PAGAR),
                estimado=soma(TipoDeSaida.ESTIMADO),
            )
        )
    return Projecao(meses=meses, saidas=saidas)
