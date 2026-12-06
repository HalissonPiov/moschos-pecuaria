"""Projeção de saídas por mês (RF19; A8): regras puras, sem banco."""

from datetime import date
from decimal import Decimal

from app.domain.costs.enums import Periodicidade
from app.domain.costs.projecao import (
    Recorrente,
    Saida,
    TipoDeSaida,
    projetar,
    somar_meses,
)

HOJE = date(2026, 12, 10)


def saida(tipo: TipoDeSaida, valor: str, data: date, descricao: str = "Item") -> Saida:
    return Saida(
        tipo=tipo,
        descricao=descricao,
        valor=Decimal(valor),
        data=data,
        registro_id=1,
        registro="Lote Safra 25",
        categoria="Alimentação",
    )


def sal(proxima: date, periodicidade=Periodicidade.MENSAL, valor="400") -> Recorrente:
    return Recorrente(
        recorrencia_id=7,
        descricao="Sal mineral",
        valor=Decimal(valor),
        periodicidade=periodicidade,
        proxima_data=proxima,
        registro_id=1,
        registro="Lote Safra 25",
        categoria="Suplementos",
    )


def test_soma_cada_saida_no_seu_mes() -> None:
    projecao = projetar(
        HOJE,
        3,
        [
            saida(TipoDeSaida.PREVISTO, "300", date(2026, 12, 20)),
            saida(TipoDeSaida.A_PAGAR, "1000", date(2027, 1, 5)),
            saida(TipoDeSaida.A_PAGAR, "500", date(2027, 1, 31)),
            saida(TipoDeSaida.PREVISTO, "200", date(2027, 2, 1)),
        ],
        [],
    )

    assert [m.mes for m in projecao.meses] == [
        date(2026, 12, 1),
        date(2027, 1, 1),
        date(2027, 2, 1),
    ]
    assert [(m.previsto, m.a_pagar, m.total) for m in projecao.meses] == [
        (Decimal(300), Decimal(0), Decimal(300)),
        (Decimal(0), Decimal(1500), Decimal(1500)),
        (Decimal(200), Decimal(0), Decimal(200)),
    ]
    assert projecao.total == Decimal(2000)


def test_fora_da_janela_nao_entra() -> None:
    projecao = projetar(HOJE, 2, [saida(TipoDeSaida.PREVISTO, "300", date(2027, 2, 1))], [])

    assert projecao.total == 0
    assert projecao.saidas == []


def test_atrasada_entra_no_mes_corrente() -> None:
    projecao = projetar(
        HOJE,
        2,
        [
            saida(TipoDeSaida.A_PAGAR, "800", date(2026, 10, 15), "Vencida"),
            saida(TipoDeSaida.PREVISTO, "100", date(2026, 12, 5), "Chegou à data"),
            saida(TipoDeSaida.PREVISTO, "50", HOJE, "Hoje"),
        ],
        [],
    )

    assert projecao.meses[0].total == Decimal(950)
    assert [(s.descricao, s.mes, s.atrasada) for s in projecao.saidas] == [
        ("Vencida", date(2026, 12, 1), True),
        ("Chegou à data", date(2026, 12, 1), True),
        ("Hoje", date(2026, 12, 1), False),
    ]


def test_recorrencia_e_estimada_depois_do_pendente() -> None:
    # O pendente de 05/01 já vem entre os previstos; a recorrência estima fev., mar. e abr.
    projecao = projetar(
        HOJE,
        5,
        [saida(TipoDeSaida.PREVISTO, "400", date(2027, 1, 5), "Sal mineral")],
        [sal(date(2027, 1, 5))],
    )

    estimadas = [s for s in projecao.saidas if s.tipo is TipoDeSaida.ESTIMADO]
    assert [s.data for s in estimadas] == [date(2027, 2, 5), date(2027, 3, 5), date(2027, 4, 5)]
    assert all(s.recorrencia_id == 7 for s in estimadas)
    assert [m.estimado for m in projecao.meses] == [0, 0, 400, 400, 400]
    assert projecao.meses[1].previsto == Decimal(400)


def test_recorrencia_semanal_soma_varias_no_mes() -> None:
    projecao = projetar(HOJE, 1, [], [sal(date(2026, 12, 3), Periodicidade.SEMANAL, "100")])

    # 10/12 é hoje e não entra; 17, 24 e 31/12 entram.
    assert projecao.meses[0].estimado == Decimal(300)


def test_pendente_atrasado_nao_gera_estimativas_no_passado() -> None:
    projecao = projetar(HOJE, 2, [], [sal(date(2026, 9, 1))])

    # 01/10, 01/11 e 01/12 já passaram: só 01/01 é estimado.
    assert [s.data for s in projecao.saidas] == [date(2027, 1, 1)]


def test_somar_meses_vira_o_ano() -> None:
    assert somar_meses(date(2026, 11, 1), 3) == date(2027, 2, 1)
