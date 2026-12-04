"""Domínio de vendas: RN17 a RN25 e ADR 0004. O exemplo da RN17 é o primeiro teste."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.sales.regras import (
    Evento,
    SaldoInsuficiente,
    Tipo,
    alocar_custos,
    arrobas_do_peso_vivo,
    custo_alocado_simulado,
    indicadores_do_saldo,
    resultado_da_venda,
)

D = Decimal
DIA = date(2026, 11, 1)


def custo(valor: str, dia: date = DIA, id_: int = 0) -> Evento:
    return Evento(data=dia, tipo=Tipo.CUSTO, valor=D(valor), id=id_)


def venda(id_: int, cabecas: int, dia: date = DIA) -> Evento:
    return Evento(data=dia, tipo=Tipo.VENDA, id=id_, cabecas=cabecas)


def test_exemplo_da_rn17() -> None:
    """10 cabeças, R$ 5.000; venda de 3: R$ 500 por cabeça, R$ 1.500 alocados. Mais R$ 700:
    o saldo de custo é R$ 4.200 para 7 cabeças, R$ 600 por cabeça; a venda das 7 leva tudo."""
    eventos = [
        custo("5000", date(2026, 10, 1)),
        venda(1, 3, date(2026, 11, 1)),
        custo("700", date(2026, 11, 5)),
        venda(2, 7, date(2026, 11, 20)),
    ]

    alocados = alocar_custos(10, eventos)

    assert alocados == {1: D("1500.00"), 2: D("4200.00")}


def test_venda_que_zera_o_saldo_leva_os_centavos() -> None:
    alocados = alocar_custos(3, [custo("100"), venda(1, 1), venda(2, 1), venda(3, 1)])

    # Custo médio móvel: 66,67 ÷ 2 = 33,335 → 33,34; a última leva o resto (33,33).
    assert alocados == {1: D("33.33"), 2: D("33.34"), 3: D("33.33")}
    assert sum(alocados.values()) == D("100.00")


def test_custo_lancado_depois_nao_entra_na_venda_anterior() -> None:
    alocados = alocar_custos(
        10,
        [
            custo("1000", date(2026, 10, 1)),
            venda(1, 5, date(2026, 10, 2)),
            custo("9000", date(2026, 10, 3)),
        ],
    )

    assert alocados == {1: D("500.00")}


def test_custo_do_mesmo_dia_entra_antes_da_venda() -> None:
    assert alocar_custos(2, [venda(1, 1), custo("100")]) == {1: D("50.00")}


def test_baixa_deixa_o_custo_para_quem_fica() -> None:
    """RN17: o custo dos animais mortos ou descartados é absorvido pelos restantes."""
    eventos = [
        custo("1000"),
        Evento(data=DIA, tipo=Tipo.BAIXA, id=9, cabecas=2),
        venda(1, 4, date(2026, 11, 2)),
    ]

    assert alocar_custos(10, eventos) == {1: D("500.00")}  # 1000 ÷ 8 × 4


def test_entrada_soma_cabecas_e_custo_de_aquisicao() -> None:
    eventos = [
        custo("1000"),
        Evento(data=date(2026, 11, 2), tipo=Tipo.ENTRADA, id=4, valor=D("1000"), cabecas=10),
        venda(1, 10, date(2026, 11, 3)),
    ]

    assert alocar_custos(10, eventos) == {1: D("1000.00")}  # 2000 ÷ 20 × 10


def test_venda_maior_que_o_saldo_na_data_e_recusada() -> None:
    with pytest.raises(SaldoInsuficiente) as erro:
        alocar_custos(3, [venda(1, 2), venda(2, 2, date(2026, 11, 2))])

    assert erro.value.venda_id == 2
    assert erro.value.cabecas == 1


def test_arroba_pelo_peso_vivo() -> None:
    """RN18: 1.000 kg vivos × 50% ÷ 15 = 33,33 @."""
    assert arrobas_do_peso_vivo(D("1000"), D("50")) == D("33.33")
    assert arrobas_do_peso_vivo(D("15000"), D("52.5")) == D("525.00")


def test_resultado_da_venda() -> None:
    """RN19 a RN21, RN24, RN25: 50 @ a R$ 318, custo R$ 1.500, despesas R$ 200."""
    resultado = resultado_da_venda(D("50"), D("318"), D("1500"), D("200"), cabecas=3)

    assert resultado.receita == D("15900.00")
    assert resultado.margem_bruta == D("14400.00")
    assert resultado.margem_liquida == D("14200.00")
    assert resultado.custo_por_cabeca == D("500.00")
    assert resultado.custo_por_arroba == D("30.00")
    assert resultado.ponto_de_equilibrio == D("34.00")


def test_margem_negativa_quando_o_preco_nao_cobre_o_custo() -> None:
    resultado = resultado_da_venda(D("10"), D("100"), D("1500"), D("0"), cabecas=1)

    assert resultado.margem_liquida == D("-500.00")


def test_indicadores_do_saldo() -> None:
    """7 cabeças de 450 kg (3.150 kg) a 50%: 105 @; R$ 4.200 ÷ 105 = R$ 40 / @."""
    indicadores = indicadores_do_saldo(D("4200"), D("3150"), D("50"))

    assert indicadores is not None
    assert indicadores.arrobas == D("105.00")
    assert indicadores.custo_por_arroba == D("40.00")
    assert indicadores.ponto_de_equilibrio == D("40.00")


def test_sem_peso_nao_ha_custo_por_arroba_do_saldo() -> None:
    assert indicadores_do_saldo(D("4200"), None, D("50")) is None
    assert indicadores_do_saldo(D("4200"), D("0"), D("50")) is None


# Edição e estorno (RF24, RN05) --------------------------------------------------


def test_aumentar_a_venda_pega_os_primeiros_em_estoque():
    from app.domain.sales.regras import ajustar_animais

    ajuste = ajustar_animais(vinculados=[1, 2, 3], em_estoque=[4, 5, 6, 7], quantidade=5)

    assert (ajuste.vincular, ajuste.desvincular) == ([4, 5], [])


def test_diminuir_a_venda_devolve_os_ultimos_da_venda():
    from app.domain.sales.regras import ajustar_animais

    ajuste = ajustar_animais(vinculados=[1, 2, 3], em_estoque=[4], quantidade=1)

    assert (ajuste.vincular, ajuste.desvincular) == ([], [2, 3])
    assert ajustar_animais([1, 2], [3], 2).vincular == []


def test_a_venda_editada_nao_passa_do_saldo():
    import pytest

    from app.domain.sales.regras import AcimaDoSaldo, ajustar_animais

    with pytest.raises(AcimaDoSaldo) as erro:
        ajustar_animais(vinculados=[1, 2], em_estoque=[3], quantidade=4)
    assert erro.value.maximo == 3


def test_so_o_registro_vendido_trava_as_vendas():
    from app.domain.herd.regras import StatusRegistro
    from app.domain.sales.regras import venda_travada

    assert venda_travada(StatusRegistro.VENDIDO)
    assert not venda_travada(StatusRegistro.PARCIALMENTE_VENDIDO)


def test_saldo_logo_depois_de_cada_venda():
    from app.domain.sales.regras import saldos_apos_vendas

    eventos = [
        custo("5000", date(2026, 10, 1)),
        venda(2, 4, date(2026, 11, 20)),
        venda(1, 3, date(2026, 11, 1)),
        Evento(data=date(2026, 11, 10), tipo=Tipo.BAIXA, cabecas=1),
    ]

    assert saldos_apos_vendas(10, eventos) == {1: 7, 2: 2}


# Simulação (RF28, RN29; A10) -------------------------------------------------------


def test_simulacao_segue_a_rn17_depois_das_vendas_reais() -> None:
    """Exemplo da RN17: depois da venda de 3, R$ 3.500 para 7 cabeças (R$ 500 cada)."""
    eventos = [custo("5000", date(2026, 10, 1)), venda(1, 3, date(2026, 11, 1))]

    assert custo_alocado_simulado(10, eventos, D(0), 2) == D("1000.00")
    # A venda do saldo inteiro leva todo o custo restante.
    assert custo_alocado_simulado(10, eventos, D(0), 7) == D("3500.00")


def test_simulacao_soma_os_previstos_ao_custo_do_saldo() -> None:
    eventos = [custo("5000", date(2026, 10, 1)), venda(1, 3, date(2026, 11, 1))]

    # (3.500 + 700) ÷ 7 × 7 = 4.200; para 2 cabeças, 1.200.
    assert custo_alocado_simulado(10, eventos, D("700"), 7) == D("4200.00")
    assert custo_alocado_simulado(10, eventos, D("700"), 2) == D("1200.00")


def test_simulacao_acima_do_saldo() -> None:
    eventos = [custo("5000", date(2026, 10, 1)), venda(1, 3, date(2026, 11, 1))]

    with pytest.raises(SaldoInsuficiente) as erro:
        custo_alocado_simulado(10, eventos, D(0), 8)
    assert erro.value.cabecas == 7
