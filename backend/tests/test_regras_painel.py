"""Totais do painel de resumo (RF30)."""

from datetime import date
from decimal import Decimal

from app.domain.dashboard.regras import ItemDoResumo, inicio_do_mes, totalizar
from app.domain.herd.regras import StatusRegistro as S


def item(status: S, saldo: int, custo: str, margem: str | None = None) -> ItemDoResumo:
    return ItemDoResumo(
        status=status,
        saldo=saldo,
        custo_acumulado=Decimal(custo),
        tem_venda=margem is not None,
        margem_liquida=Decimal(margem or 0),
    )


def test_totaliza_cabecas_custo_e_status():
    totais = totalizar(
        [
            item(S.PARCIALMENTE_VENDIDO, 7, "5700", "12610"),
            item(S.EM_PRODUCAO, 20, "30000"),
            item(S.VENDIDO, 0, "8000", "-500.50"),
            item(S.ENCERRADO, 0, "1200"),
        ]
    )

    assert (totais.cabecas_em_estoque, totais.registros_com_saldo) == (27, 2)
    # Só os registros com saldo entram no custo acumulado do painel.
    assert totais.custo_acumulado == Decimal(35700)
    assert totais.margem_liquida == Decimal("12109.50")
    assert totais.margem_parcial is True
    assert totais.registros_por_status == {
        S.EM_PRODUCAO: 1,
        S.PRONTO_PARA_VENDA: 0,
        S.PARCIALMENTE_VENDIDO: 1,
        S.VENDIDO: 1,
        S.ENCERRADO: 1,
    }


def test_sem_venda_a_margem_e_nula_e_sem_saldo_nao_e_parcial():
    assert totalizar([item(S.EM_PRODUCAO, 10, "5000")]).margem_liquida is None

    vendido = totalizar([item(S.VENDIDO, 0, "5000", "900")])
    assert (vendido.margem_liquida, vendido.margem_parcial) == (Decimal(900), False)


def test_sem_registros():
    totais = totalizar([])

    assert (totais.cabecas_em_estoque, totais.custo_acumulado, totais.margem_liquida) == (
        0,
        Decimal(0),
        None,
    )


def test_custos_do_mes_comecam_no_dia_1():
    assert inicio_do_mes(date(2026, 12, 2)) == date(2026, 12, 1)
    assert inicio_do_mes(date(2026, 2, 28)) == date(2026, 2, 1)
