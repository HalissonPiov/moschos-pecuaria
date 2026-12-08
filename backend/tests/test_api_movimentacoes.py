"""Movimentações: entrada de animais e baixa por morte ou descarte (RF07).

RN03 (saldo), RN04 (exclusão), RN05 (travas), RN32 (animais escolhidos), RN34 (estorno de baixa).
"""

import pytest
from fastapi.testclient import TestClient
from test_api_vendas import Fazenda, dia

pytestmark = pytest.mark.db


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


def entrada(fazenda: Fazenda, registro_id: int, **dados: object):
    corpo = {"data_movimentacao": dia(1), "quantidade": 4, "custo_aquisicao": "0", **dados}
    return fazenda.post(f"/records/{registro_id}/movements/entries", corpo)


def baixa(fazenda: Fazenda, registro_id: int, **dados: object):
    corpo = {"tipo": "morte", "data_movimentacao": dia(1), "quantidade": 1, **dados}
    return fazenda.post(f"/records/{registro_id}/movements/write-offs", corpo)


def ids_dos_animais(fazenda: Fazenda, registro_id: int) -> list[int]:
    return [a["id"] for a in fazenda.detalhe(registro_id)["animais"]]


def dar_dados(fazenda: Fazenda, registro_id: int, animais: list[int]) -> None:
    resposta = fazenda.api.patch(
        f"{fazenda.base}/records/{registro_id}/animals",
        json={"animais": animais, "raca": "Nelore"},
        headers=fazenda.cabecalho,
    )
    assert resposta.status_code == 200, resposta.text


# Entrada --------------------------------------------------------------------------


def test_entrada_cria_animais_soma_ao_saldo_e_ao_custo(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=10, custo_aquisicao="1000")

    resposta = entrada(
        fazenda, lote["id"], quantidade=5, custo_aquisicao="750", observacao=" Lote B "
    )

    assert resposta.status_code == 201, resposta.text
    mov = resposta.json()
    assert mov["tipo"] == "entrada"
    assert mov["quantidade"] == 5
    assert mov["custo_aquisicao"] == "750.00"
    assert mov["observacao"] == "Lote B"
    assert mov["animais"] == [11, 12, 13, 14, 15]
    assert mov["estornada_em"] is None
    assert mov["autor"] == "Joao"
    detalhe = fazenda.detalhe(lote["id"])
    assert detalhe["saldo"] == 15
    assert detalhe["cabecas_total"] == 15
    assert detalhe["aquisicao"] == "1750.00"
    assert detalhe["custo_acumulado"] == "1750.00"
    assert detalhe["custo_por_cabeca"] == "116.67"  # 1.750 ÷ 15
    assert len(detalhe["animais"]) == 15


def test_entrada_valida_quantidade_data_e_custo(fazenda: Fazenda) -> None:
    lote = fazenda.registro(data_formacao=dia(10))

    assert entrada(fazenda, lote["id"], quantidade=0).status_code == 422
    assert entrada(fazenda, lote["id"], custo_aquisicao="-1").status_code == 422
    futura = entrada(fazenda, lote["id"], data_movimentacao=dia(-1))
    assert futura.status_code == 422
    assert futura.json()["campo"] == "data_movimentacao"
    antes = entrada(fazenda, lote["id"], data_movimentacao=dia(11))
    assert antes.status_code == 422
    assert antes.json()["campo"] == "data_movimentacao"
    assert fazenda.detalhe(lote["id"])["saldo"] == 10


def test_animal_individual_nao_recebe_entrada(fazenda: Fazenda) -> None:
    boi = fazenda.registro(identificacao="Boi 048", modo_registro="individual", quantidade=1)

    resposta = entrada(fazenda, boi["id"])

    assert resposta.status_code == 409
    assert resposta.json()["detail"] == "Um animal individual não recebe entradas."


def test_entrada_nao_pode_ser_estornada(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    mov = entrada(fazenda, lote["id"]).json()

    resposta = fazenda.post(f"/records/{lote['id']}/movements/{mov['id']}/estorno")

    assert resposta.status_code == 409
    assert resposta.json()["detail"] == "Entradas não podem ser estornadas."


# Baixa ----------------------------------------------------------------------------


def test_baixa_automatica_escolhe_os_primeiros_e_baixa_o_saldo(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=10)
    fazenda.custo(lote["id"], "1000", dia(2))

    resposta = baixa(fazenda, lote["id"], tipo="descarte", quantidade=2, observacao="Doentes")

    assert resposta.status_code == 201, resposta.text
    mov = resposta.json()
    assert mov["tipo"] == "baixa_descarte"
    assert mov["animais"] == [1, 2]
    assert mov["custo_aquisicao"] == "0.00"
    detalhe = fazenda.detalhe(lote["id"])
    assert detalhe["saldo"] == 8
    assert detalhe["custo_por_cabeca"] == "125.00"  # o custo fica no lote: 1.000 ÷ 8
    situacoes = [a["situacao"] for a in detalhe["animais"]]
    assert situacoes[:2] == ["baixado_descarte", "baixado_descarte"]
    assert situacoes[2] == "em_estoque"


def test_baixa_por_morte_aparece_na_listagem_do_registro(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)

    baixa(fazenda, lote["id"], tipo="morte")

    assert fazenda.detalhe(lote["id"])["animais"][0]["situacao"] == "baixado_morte"
    listado = next(r for r in fazenda.get("/records").json() if r["id"] == lote["id"])
    assert listado["saldo"] == 2
    assert listado["status"] == "em_producao"


def test_baixa_acima_do_saldo_e_recusada(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)

    resposta = baixa(fazenda, lote["id"], quantidade=4)

    assert resposta.status_code == 422
    assert resposta.json()["campo"] == "quantidade"
    assert resposta.json()["detail"] == "O saldo é de 3 animais."
    assert fazenda.detalhe(lote["id"])["saldo"] == 3


def test_baixa_valida_tipo_data_e_quantidade(fazenda: Fazenda) -> None:
    lote = fazenda.registro(data_formacao=dia(10))

    assert baixa(fazenda, lote["id"], tipo="venda").status_code == 422
    assert baixa(fazenda, lote["id"], quantidade=0).status_code == 422
    futura = baixa(fazenda, lote["id"], data_movimentacao=dia(-1))
    assert futura.status_code == 422
    assert futura.json()["campo"] == "data_movimentacao"
    antes = baixa(fazenda, lote["id"], data_movimentacao=dia(11))
    assert antes.status_code == 422
    assert antes.json()["campo"] == "data_movimentacao"


def test_baixa_de_animal_individual_encerra_o_registro(fazenda: Fazenda) -> None:
    boi = fazenda.registro(identificacao="Boi 048", modo_registro="individual", quantidade=1)

    assert baixa(fazenda, boi["id"], quantidade=2).status_code == 422
    resposta = baixa(fazenda, boi["id"], tipo="morte")

    assert resposta.status_code == 201, resposta.text
    detalhe = fazenda.detalhe(boi["id"])
    assert detalhe["saldo"] == 0
    assert detalhe["status"] == "encerrado"


def test_todos_baixados_encerram_o_registro_sem_venda(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)

    assert baixa(fazenda, lote["id"], quantidade=3).status_code == 201

    detalhe = fazenda.detalhe(lote["id"])
    assert detalhe["saldo"] == 0
    assert detalhe["status"] == "encerrado"
    assert detalhe["tem_venda"] is False


# RN32: seleção dos animais ---------------------------------------------------------


def test_com_dados_individuais_a_baixa_parcial_exige_escolher_os_animais(
    fazenda: Fazenda,
) -> None:
    lote = fazenda.registro(quantidade=4)
    ids = ids_dos_animais(fazenda, lote["id"])
    dar_dados(fazenda, lote["id"], [ids[2]])

    sem_escolha = baixa(fazenda, lote["id"], quantidade=2)
    assert sem_escolha.status_code == 409
    assert sem_escolha.json()["campo"] == "animais"

    errada = baixa(fazenda, lote["id"], quantidade=2, animais=[ids[0]])
    assert errada.status_code == 422
    assert errada.json()["campo"] == "animais"
    repetida = baixa(fazenda, lote["id"], quantidade=2, animais=[ids[0], ids[0]])
    assert repetida.status_code == 422
    de_fora = baixa(fazenda, lote["id"], quantidade=1, animais=[999999])
    assert de_fora.status_code == 422

    escolhida = baixa(fazenda, lote["id"], quantidade=2, animais=[ids[2], ids[3]])
    assert escolhida.status_code == 201, escolhida.text
    assert escolhida.json()["animais"] == [3, 4]
    situacoes = [a["situacao"] for a in fazenda.detalhe(lote["id"])["animais"]]
    assert situacoes == ["em_estoque", "em_estoque", "baixado_morte", "baixado_morte"]


def test_baixa_do_saldo_inteiro_e_automatica_mesmo_com_dados_individuais(
    fazenda: Fazenda,
) -> None:
    lote = fazenda.registro(quantidade=3)
    ids = ids_dos_animais(fazenda, lote["id"])
    dar_dados(fazenda, lote["id"], ids)

    resposta = baixa(fazenda, lote["id"], quantidade=3)

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["animais"] == [1, 2, 3]


# Estorno ----------------------------------------------------------------------------


def test_estorno_devolve_os_animais_ao_saldo_e_nao_repete(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=5)
    fazenda.custo(lote["id"], "500", dia(2))
    mov = baixa(fazenda, lote["id"], quantidade=2).json()
    assert fazenda.detalhe(lote["id"])["custo_por_cabeca"] == "166.67"

    resposta = fazenda.post(f"/records/{lote['id']}/movements/{mov['id']}/estorno")

    assert resposta.status_code == 200, resposta.text
    estornada = resposta.json()
    assert estornada["estornada_em"] is not None
    assert estornada["animais"] == []
    detalhe = fazenda.detalhe(lote["id"])
    assert detalhe["saldo"] == 5
    assert detalhe["custo_por_cabeca"] == "100.00"
    assert {a["situacao"] for a in detalhe["animais"]} == {"em_estoque"}
    repetido = fazenda.post(f"/records/{lote['id']}/movements/{mov['id']}/estorno")
    assert repetido.status_code == 409
    assert repetido.json()["detail"] == "Esta baixa já foi estornada."
    # A baixa continua na lista, com o selo de estornada.
    listadas = fazenda.get(f"/records/{lote['id']}/movements").json()
    assert [m["estornada_em"] is not None for m in listadas] == [True]


def test_registro_encerrado_volta_a_producao_com_o_estorno(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=2)
    mov = baixa(fazenda, lote["id"], quantidade=2).json()
    assert fazenda.detalhe(lote["id"])["status"] == "encerrado"

    fazenda.post(f"/records/{lote['id']}/movements/{mov['id']}/estorno")

    assert fazenda.detalhe(lote["id"])["status"] == "em_producao"


def test_estorno_de_movimentacao_inexistente_ou_de_outro_registro(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)
    outro = fazenda.registro(identificacao="Outro lote", quantidade=3)
    mov = baixa(fazenda, lote["id"]).json()

    assert fazenda.post(f"/records/{lote['id']}/movements/999999/estorno").status_code == 404
    assert fazenda.post(f"/records/{outro['id']}/movements/{mov['id']}/estorno").status_code == 404


# Listagem, autor e travas -------------------------------------------------------------


def test_listagem_ordena_pela_data_mais_recente_com_o_autor(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=10, data_formacao=dia(20))
    entrada(fazenda, lote["id"], data_movimentacao=dia(10), quantidade=2)
    baixa(fazenda, lote["id"], data_movimentacao=dia(5))
    baixa(fazenda, lote["id"], data_movimentacao=dia(15), tipo="descarte")

    listadas = fazenda.get(f"/records/{lote['id']}/movements").json()

    assert [m["tipo"] for m in listadas] == ["baixa_morte", "entrada", "baixa_descarte"]
    assert {m["autor"] for m in listadas} == {"Joao"}


def test_registro_inativo_ou_vendido_trava_as_movimentacoes(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)
    mov = baixa(fazenda, lote["id"]).json()
    fazenda.api.put(
        f"{fazenda.base}/records/{lote['id']}/ativo",
        json={"ativo": False},
        headers=fazenda.cabecalho,
    )

    assert entrada(fazenda, lote["id"]).status_code == 409
    assert baixa(fazenda, lote["id"]).status_code == 409
    assert fazenda.post(f"/records/{lote['id']}/movements/{mov['id']}/estorno").status_code == 409

    vendido = fazenda.registro(identificacao="Vendido", quantidade=2)
    assert fazenda.vender(vendido["id"], quantidade=2).status_code == 201
    travada = entrada(fazenda, vendido["id"])
    assert travada.status_code == 409
    assert baixa(fazenda, vendido["id"]).status_code == 409


def test_registro_com_movimentacao_so_pode_ser_inativado(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)
    baixa(fazenda, lote["id"])

    resposta = fazenda.api.delete(f"{fazenda.base}/records/{lote['id']}", headers=fazenda.cabecalho)

    assert resposta.status_code == 409


def test_outra_propriedade_nao_enxerga_nem_movimenta(api: TestClient) -> None:
    dono = Fazenda(api)
    lote = dono.registro(quantidade=3)
    mov = baixa(dono, lote["id"]).json()
    intruso = Fazenda(api, "maria@exemplo.com")
    base = f"/properties/{intruso.id}/records/{lote['id']}/movements"

    assert intruso.get(f"/records/{lote['id']}/movements").status_code == 404
    assert (
        intruso.post(
            f"/records/{lote['id']}/movements/entries",
            {"data_movimentacao": dia(1), "quantidade": 1},
        ).status_code
        == 404
    )
    assert (
        intruso.post(
            f"/records/{lote['id']}/movements/write-offs",
            {"tipo": "morte", "data_movimentacao": dia(1), "quantidade": 1},
        ).status_code
        == 404
    )
    assert intruso.post(f"/records/{lote['id']}/movements/{mov['id']}/estorno").status_code == 404
    assert base  # rota montada com o id da propriedade dele


# Vendas depois de movimentar ----------------------------------------------------------


def test_venda_usa_o_saldo_e_o_custo_depois_de_entrada_e_baixa(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=10, custo_aquisicao="1000", data_formacao=dia(30))
    entrada(fazenda, lote["id"], data_movimentacao=dia(20), quantidade=10, custo_aquisicao="3000")
    baixa(fazenda, lote["id"], data_movimentacao=dia(10), quantidade=5)
    # Saldo: 10 + 10 − 5 = 15; custo 4.000 ÷ 15 por cabeça.

    resposta = fazenda.vender(lote["id"], data_venda=dia(5), quantidade=3)

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["custo_alocado"] == "800.00"  # 3 × 4.000 ÷ 15
    detalhe = fazenda.detalhe(lote["id"])
    assert detalhe["saldo"] == 12
    assert fazenda.vender(lote["id"], data_venda=dia(4), quantidade=13).status_code == 422


def test_baixa_datada_quando_o_saldo_nao_cobria_e_recusada(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3, data_formacao=dia(30))
    assert fazenda.vender(lote["id"], data_venda=dia(10), quantidade=2).status_code == 201
    assert entrada(fazenda, lote["id"], data_movimentacao=dia(5), quantidade=5).status_code == 201
    # Hoje o saldo é 6, mas no dia 8 era 1: uma baixa de 2 nessa data deixaria −1.

    resposta = baixa(fazenda, lote["id"], data_movimentacao=dia(8), quantidade=2)

    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["campo"] == "data_movimentacao"
    assert fazenda.detalhe(lote["id"])["saldo"] == 6


# Perda por morte (RF07) -----------------------------------------------------------


def test_morte_registra_o_custo_perdido_e_o_estorno_zera(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=10, custo_aquisicao="1000")

    morte = baixa(fazenda, lote["id"], quantidade=2)
    assert morte.status_code == 201, morte.text
    assert morte.json()["custo_perdido"] == "200.00"  # 1.000 ÷ 10 × 2
    detalhe = fazenda.detalhe(lote["id"])
    assert detalhe["perda_por_mortes"] == "200.00"
    assert detalhe["custo_por_cabeca"] == "125.00"  # o custo continua no lote: 1.000 ÷ 8

    descarte = baixa(fazenda, lote["id"], tipo="descarte", quantidade=1)
    assert descarte.json()["custo_perdido"] == "0.00"
    assert fazenda.detalhe(lote["id"])["perda_por_mortes"] == "200.00"

    estorno = fazenda.post(f"/records/{lote['id']}/movements/{morte.json()['id']}/estorno", {})
    assert estorno.status_code == 200, estorno.text
    assert fazenda.detalhe(lote["id"])["perda_por_mortes"] == "0.00"
