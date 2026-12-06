"""A10: simulação de venda, sem gravar nada.

RF28, RN17 a RN25, RN29, RNF05 e ADR 0002. Passo 16 do roteiro de aceitação.
"""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_api_previstos import em, prever
from test_api_recorrencias import comprar
from test_api_vendas import HOJE, Fazenda, dia

from app.domain.costs.enums import Periodicidade
from app.domain.costs.regras import proxima_data
from app.infrastructure.database.base import Base

pytestmark = pytest.mark.db


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def simular(fazenda: Fazenda, registro_id: int, **dados: object):
    corpo = {
        "quantidade": 7,
        "preco_arroba": "318",
        "peso_vivo_kg": "3150",
        "data_venda": dia(0),
        **dados,
    }
    return fazenda.post(f"/records/{registro_id}/sale-simulations", corpo)


def lote_do_roteiro(fazenda: Fazenda) -> dict:
    """Exemplo da RN17: 10 cabeças, R$ 5.000; vendem-se 3; mais R$ 700. Saldo: 7 cabeças e
    R$ 4.200 de custo."""
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(2))
    assert fazenda.vender(lote["id"]).status_code == 201
    fazenda.custo(lote["id"], "700")
    return lote


def contagens(session: Session) -> dict[str, int]:
    return {
        tabela.name: session.scalar(select(func.count()).select_from(tabela))
        for tabela in Base.metadata.sorted_tables
    }


# Roteiro de aceitação (escopo, seção 6, passo 16) ------------------------------


def test_simula_dois_precos_sem_mudar_nada(fazenda: Fazenda, session: Session) -> None:
    lote = lote_do_roteiro(fazenda)
    antes = (
        fazenda.detalhe(lote["id"]),
        fazenda.get("/sales").json(),
        fazenda.get("/summary").json(),
        contagens(session),
    )

    a_318 = simular(fazenda, lote["id"], despesas="850", despesas_pct="1.5")
    a_280 = simular(fazenda, lote["id"], preco_arroba="280", despesas="850", despesas_pct="1.5")

    assert a_318.status_code == 200, a_318.text
    s = a_318.json()
    assert s["estimativa"] is True
    assert (s["registro"], s["saldo"], s["quantidade"]) == ("Lote Safra 25", 7, 7)
    assert (s["arrobas"], s["rendimento_pct"]) == ("105.00", "50.00")  # 3.150 kg × 50% ÷ 15
    assert s["receita"] == "33390.00"  # RN19
    assert s["custo_alocado"] == "4200.00"  # RN17: o saldo inteiro leva o custo restante
    assert s["custo_por_cabeca"] == "600.00"
    assert s["despesas"] == "1350.85"  # R$ 850 + 1,5% da receita
    assert s["margem_bruta"] == "29190.00"  # RN20
    assert s["margem_liquida"] == "27839.15"  # RN21
    assert s["custo_por_arroba"] == "40.00"  # RN24
    assert s["ponto_de_equilibrio"] == "52.87"  # RN25: (4.200 + 1.350,85) ÷ 105
    assert (s["custo_previsto"], s["previstos"]) == ("0.00", 0)

    t = a_280.json()
    assert (t["receita"], t["margem_bruta"], t["margem_liquida"]) == (
        "29400.00",
        "25200.00",
        "23909.00",
    )
    assert t["custo_alocado"] == s["custo_alocado"]

    # RN29: o lote, as vendas, o resumo e nenhuma tabela mudam.
    depois = (
        fazenda.detalhe(lote["id"]),
        fazenda.get("/sales").json(),
        fazenda.get("/summary").json(),
        contagens(session),
    )
    assert depois == antes


# Custo com os previstos até a data (decidido em 04/12) ----------------------------


def test_soma_os_previstos_e_as_recorrencias_ate_a_data(fazenda: Fazenda) -> None:
    lote = lote_do_roteiro(fazenda)
    prever(fazenda, lote["id"], valor="350", data=em(10))
    prever(fazenda, lote["id"], valor="999", data=em(400))  # depois da data simulada
    comprar(fazenda, lote["id"], {"periodicidade": "mensal", "proxima_data": em(5)}, valor="100")
    data = HOJE + timedelta(days=70)
    # Recorrência: o pendente (em 5 dias) e as estimadas até a data.
    ocorrencias, atual = 0, date.fromisoformat(em(5))
    while atual <= data:
        ocorrencias += 1
        atual = proxima_data(atual, Periodicidade.MENSAL)

    s = simular(fazenda, lote["id"], data_venda=data.isoformat(), quantidade=2).json()

    custo_previsto = 350 + 100 * ocorrencias
    assert s["custo_previsto"] == f"{custo_previsto}.00"
    assert s["previstos"] == 1 + ocorrencias
    # (4.200 + 100 da compra recorrente + previstos) × 2 ÷ 7.
    esperado = (4300 + custo_previsto) * 2 / 7
    assert s["custo_alocado"] == f"{esperado:.2f}"


def test_hoje_nao_soma_os_previstos_futuros(fazenda: Fazenda) -> None:
    lote = lote_do_roteiro(fazenda)
    prever(fazenda, lote["id"], valor="350", data=em(10))

    assert simular(fazenda, lote["id"]).json()["custo_alocado"] == "4200.00"


# Validação --------------------------------------------------------------------------


def test_arrobas_de_carcaca_e_rendimento_informado(fazenda: Fazenda) -> None:
    lote = lote_do_roteiro(fazenda)

    carcaca = simular(fazenda, lote["id"], peso_vivo_kg=None, arrobas_carcaca="110").json()
    rendimento = simular(fazenda, lote["id"], rendimento_pct="54").json()

    assert (carcaca["arrobas"], carcaca["rendimento_pct"]) == ("110.00", None)
    assert (rendimento["arrobas"], rendimento["rendimento_pct"]) == ("113.40", "54.00")


@pytest.mark.parametrize(
    ("dados", "campo"),
    [
        ({"quantidade": 8}, "quantidade"),
        ({"data_venda": dia(1)}, "data_venda"),
        ({"data_venda": (HOJE + timedelta(days=800)).isoformat()}, "data_venda"),
    ],
)
def test_recusa_dados_invalidos(fazenda: Fazenda, dados: dict, campo: str) -> None:
    lote = lote_do_roteiro(fazenda)

    resposta = simular(fazenda, lote["id"], **dados)

    assert (resposta.status_code, resposta.json()["campo"]) == (422, campo)


def test_peso_vivo_ou_arrobas_um_dos_dois(fazenda: Fazenda) -> None:
    lote = lote_do_roteiro(fazenda)

    assert simular(fazenda, lote["id"], arrobas_carcaca="110").status_code == 422
    assert simular(fazenda, lote["id"], peso_vivo_kg=None).status_code == 422


def test_lote_vendido_ou_inativo_nao_simula(fazenda: Fazenda) -> None:
    vendido = fazenda.registro(quantidade=3)
    fazenda.vender(vendido["id"])
    inativo = fazenda.registro(identificacao="Lote Seca 26")
    fazenda.api.put(
        f"{fazenda.base}/records/{inativo['id']}/ativo",
        json={"ativo": False},
        headers=fazenda.cabecalho,
    )

    assert simular(fazenda, vendido["id"], quantidade=1).status_code == 409
    assert simular(fazenda, inativo["id"], quantidade=1).status_code == 409


# Isolamento (RNF05, ADR 0002) ----------------------------------------------------


def test_simulacao_de_outra_propriedade(api: TestClient) -> None:
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    lote_da_ana = ana.registro()

    assert simular(joao, lote_da_ana["id"]).status_code == 404
    assert (
        api.post(
            f"/properties/{ana.id}/records/{lote_da_ana['id']}/sale-simulations",
            json={
                "quantidade": 1,
                "preco_arroba": "300",
                "peso_vivo_kg": "450",
                "data_venda": dia(0),
            },
            headers=joao.cabecalho,
        ).status_code
        == 404
    )
