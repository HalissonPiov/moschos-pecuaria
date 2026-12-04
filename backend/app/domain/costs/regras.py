"""Regras de custo do registro (RN07, RN10, RN11, RN12, RN13, RN16, RN17)."""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from app.domain.costs.enums import SituacaoPagamento

CENTAVO = Decimal("0.01")


def custo_do_saldo(custo_acumulado: Decimal, custo_alocado: Decimal) -> Decimal:
    """O que ainda não saiu com as vendas: acumulado menos o alocado (RN17)."""
    return custo_acumulado - custo_alocado


def custo_por_cabeca(
    custo_acumulado: Decimal, custo_alocado: Decimal, saldo: int
) -> Decimal | None:
    """Custo do saldo dividido pelas cabeças no saldo; sem saldo, não há custo por cabeça."""
    if saldo <= 0:
        return None
    valor = custo_do_saldo(custo_acumulado, custo_alocado) / saldo
    return valor.quantize(CENTAVO, rounding=ROUND_HALF_UP)


def compra_realizada(data_compra: date, hoje: date) -> bool:
    """RN10: a compra já aconteceu. Compra futura é custo previsto (RN11)."""
    return data_compra <= hoje


# Custos previstos (RF14, RN11; A6) ---------------------------------------------


def previsto_valido(data_prevista: date, hoje: date) -> bool:
    """RN11: o previsto é uma compra que ainda não ocorreu, por isso a data é futura."""
    return data_prevista > hoje


def chegou_a_data(data_prevista: date, hoje: date) -> bool:
    """O previsto chegou à data esperada e espera a confirmação do produtor."""
    return data_prevista <= hoje


# Situação de pagamento e alertas (RF15, RN12, RN13; A2) ------------------------


@dataclass(frozen=True)
class Pagamento:
    """Situação de pagamento de um custo realizado. Não muda o custo acumulado (RN12)."""

    situacao: SituacaoPagamento
    data_vencimento: date | None = None
    data_pagamento: date | None = None


class PagamentoInvalido(ValueError):
    def __init__(self, campo: str, mensagem: str) -> None:
        super().__init__(mensagem)
        self.campo = campo
        self.mensagem = mensagem


def validar_pagamento(pagamento: Pagamento, data_compra: date, hoje: date) -> Pagamento:
    """RF15: "A pagar" exige o vencimento; "Pago" leva a data do pagamento (padrão: a compra).

    O vencimento não pode ser antes da compra, e o pagamento não pode ser futuro nem antes da
    compra. Devolve o pagamento normalizado, só com a data que vale para a situação.
    """
    if pagamento.situacao is SituacaoPagamento.A_PAGAR:
        if pagamento.data_vencimento is None:
            raise PagamentoInvalido("data_vencimento", "Informe o vencimento.")
        if pagamento.data_vencimento < data_compra:
            raise PagamentoInvalido(
                "data_vencimento", "O vencimento não pode ser antes da data da compra."
            )
        return Pagamento(SituacaoPagamento.A_PAGAR, data_vencimento=pagamento.data_vencimento)
    pago_em = pagamento.data_pagamento or data_compra
    if pago_em > hoje:
        raise PagamentoInvalido("data_pagamento", "A data do pagamento não pode ser futura.")
    if pago_em < data_compra:
        raise PagamentoInvalido(
            "data_pagamento", "O pagamento não pode ser antes da data da compra."
        )
    return Pagamento(
        SituacaoPagamento.PAGO,
        data_vencimento=pagamento.data_vencimento,
        data_pagamento=pago_em,
    )


def dias_para_vencer(data_vencimento: date, hoje: date) -> int:
    """Negativo quando já venceu."""
    return (data_vencimento - hoje).days


def em_alerta(data_vencimento: date | None, hoje: date, dias_de_aviso: int) -> bool:
    """RN13: a pagar que vence dentro dos dias configurados, ou que já venceu."""
    return data_vencimento is not None and dias_para_vencer(data_vencimento, hoje) <= dias_de_aviso
