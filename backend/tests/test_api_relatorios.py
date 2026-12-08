"""Relatórios de custos e margens por registro e por período, em tela, CSV e PDF (RF30)."""

import csv
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from test_api_vendas import Fazenda, dia

pytestmark = pytest.mark.db


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def relatorio(fazenda: Fazenda, tipo: str, de: str, ate: str, **extra: object):
    return fazenda.get("/reports", params={"tipo": tipo, "de": de, "ate": ate, **extra})


@pytest.fixture
def lote_vendido(fazenda: Fazenda) -> dict:
    """10 cabeças por R$ 10.000, R$ 500 de custo e 3 vendidas ontem."""
    lote = fazenda.registro(quantidade=10, custo_aquisicao="10000", data_formacao=dia(30))
    fazenda.custo(lote["id"], "500", dia(5))
    assert fazenda.vender(lote["id"]).status_code == 201
    return lote


def test_custos_do_periodo_somam_aquisicao_e_custos(fazenda: Fazenda, lote_vendido: dict) -> None:
    resposta = relatorio(fazenda, "custos", dia(60), dia(0))

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["titulo"] == "Custos por registro"
    [linha] = corpo["linhas"]
    assert linha["registro"] == "Lote Safra 25"
    assert (linha["modo"], linha["status"], linha["saldo"]) == ("Lote", "Parcialmente vendido", 7)
    assert (linha["aquisicao"], linha["custos"], linha["total"]) == (
        "10000.00",
        "500.00",
        "10500.00",
    )
    assert linha["acumulado"] == "10500.00"
    assert linha["por_cabeca"] == "1050.00"  # (10.500 − 3.150 já alocados) ÷ 7
    assert corpo["totais"]["total"] == "10500.00"
    assert (corpo["totais"]["saldo"], corpo["totais"]["acumulado"]) == (7, "10500.00")


def test_periodo_sem_a_formacao_traz_so_os_custos_lancados_nele(
    fazenda: Fazenda, lote_vendido: dict
) -> None:
    [linha] = relatorio(fazenda, "custos", dia(10), dia(0)).json()["linhas"]

    assert (linha["aquisicao"], linha["custos"], linha["total"]) == ("0.00", "500.00", "500.00")


def test_periodo_sem_lancamentos_vem_vazio(fazenda: Fazenda, lote_vendido: dict) -> None:
    corpo = relatorio(fazenda, "custos", dia(3), dia(2)).json()

    assert corpo["linhas"] == []
    assert corpo["totais"]["total"] == "0.00"


def test_margens_das_vendas_do_periodo(fazenda: Fazenda, lote_vendido: dict) -> None:
    resposta = relatorio(fazenda, "margens", dia(5), dia(0))

    [linha] = resposta.json()["linhas"]
    assert resposta.json()["titulo"] == "Margens por registro"
    assert (linha["vendas"], linha["cabecas"]) == (1, 3)
    assert linha["receita"] == "14310.00"  # 1.350 kg × 50% ÷ 15 = 45 @ × R$ 318
    bruta = Decimal(linha["receita"]) - Decimal(linha["custo_alocado"])
    assert Decimal(linha["margem_bruta"]) == bruta
    assert Decimal(linha["margem_liquida"]) == bruta - Decimal(linha["despesas"])
    assert resposta.json()["totais"]["receita"] == "14310.00"


def test_margens_fora_do_periodo_ou_estornadas_nao_entram(
    fazenda: Fazenda, lote_vendido: dict
) -> None:
    assert relatorio(fazenda, "margens", dia(30), dia(10)).json()["linhas"] == []


def test_filtra_por_registro(fazenda: Fazenda, lote_vendido: dict) -> None:
    outro = fazenda.registro(identificacao="Outro lote", quantidade=2, custo_aquisicao="800")

    todos = relatorio(fazenda, "custos", dia(60), dia(0)).json()["linhas"]
    so_um = relatorio(fazenda, "custos", dia(60), dia(0), registro_id=outro["id"]).json()["linhas"]

    assert {linha["registro"] for linha in todos} == {"Lote Safra 25", "Outro lote"}
    assert [linha["registro"] for linha in so_um] == ["Outro lote"]


def test_csv_abre_no_excel_em_portugues(fazenda: Fazenda, lote_vendido: dict) -> None:
    resposta = relatorio(fazenda, "custos", dia(60), dia(0), formato="csv")

    assert resposta.status_code == 200
    assert resposta.headers["content-type"].startswith("text/csv")
    assert "attachment" in resposta.headers["content-disposition"]
    assert ".csv" in resposta.headers["content-disposition"]
    assert resposta.content.startswith(b"\xef\xbb\xbf")
    linhas = resposta.content.decode("utf-8-sig").splitlines()
    assert linhas[0].startswith('"Registro";"Modo";"Status";')
    assert linhas[1].startswith(
        '"Lote Safra 25";"Lote";"Parcialmente vendido";"7";"10.000,00";"500,00";'
    )
    assert linhas[2].startswith('"Total";')
    # Importado com a vírgula também como separador, o valor não se parte.
    assert next(csv.reader([linhas[1]], delimiter=";"))[4] == "10.000,00"


def test_pdf_e_um_arquivo_pdf(fazenda: Fazenda, lote_vendido: dict) -> None:
    for tipo in ("custos", "margens"):
        resposta = relatorio(fazenda, tipo, dia(60), dia(0), formato="pdf")

        assert resposta.status_code == 200
        assert resposta.headers["content-type"] == "application/pdf"
        assert resposta.content.startswith(b"%PDF")


def test_pdf_sem_dados_tambem_e_gerado(fazenda: Fazenda) -> None:
    resposta = relatorio(fazenda, "margens", dia(60), dia(0), formato="pdf")

    assert resposta.status_code == 200
    assert resposta.content.startswith(b"%PDF")


@pytest.mark.parametrize(
    ("params", "status"),
    [
        ({"tipo": "outro", "de": dia(5), "ate": dia(0)}, 422),
        ({"tipo": "custos", "de": dia(0), "ate": dia(5)}, 422),
        ({"tipo": "custos", "de": "2000-01-01", "ate": dia(0)}, 422),
        ({"tipo": "custos", "de": dia(5), "ate": dia(0), "formato": "xml"}, 422),
        ({"tipo": "custos", "de": dia(5), "ate": dia(0), "registro_id": 999999}, 404),
    ],
)
def test_pedido_invalido(fazenda: Fazenda, params: dict, status: int) -> None:
    assert fazenda.get("/reports", params=params).status_code == status


def test_relatorio_de_outra_propriedade_e_isolado(api: TestClient, fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2, custo_aquisicao="800")
    estranho = Fazenda(api, "maria@exemplo.com")

    resposta = relatorio(estranho, "custos", dia(60), dia(0), registro_id=lote["id"])

    assert resposta.status_code == 404
    assert relatorio(estranho, "custos", dia(60), dia(0)).json()["linhas"] == []
