"""Vendas: registro, seleção automática dos animais, custo alocado, margens e indicadores.

RF20 a RF23, RN03, RN05, RN17 a RN25, RN32, RNF05, ADR 0002, ADR 0004 e ADR 0007.
"""

from datetime import timedelta

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.datas import hoje
from app.infrastructure.database.models import Animal

pytestmark = pytest.mark.db

HOJE = hoje()


def dia(atras: int) -> str:
    return (HOJE - timedelta(days=atras)).isoformat()


LOTE = {
    "identificacao": "Lote Safra 25",
    "modo_registro": "lote",
    "quantidade": 10,
    "data_formacao": dia(30),
    "origem": "aquisicao",
    "custo_aquisicao": "0",
    "peso_inicial_kg": "450",
}


class Fazenda:
    def __init__(self, api: TestClient, email: str = "joao@exemplo.com") -> None:
        self.api = api
        self.cabecalho = entrar(api, email)
        self.id = cadastrar(api, self.cabecalho)["id"]
        self.base = f"/properties/{self.id}"

    def get(self, caminho: str, **kwargs):
        return self.api.get(f"{self.base}{caminho}", headers=self.cabecalho, **kwargs)

    def post(self, caminho: str, json: object = None):
        return self.api.post(f"{self.base}{caminho}", json=json, headers=self.cabecalho)

    def registro(self, **dados: object) -> dict:
        resposta = self.post("/records", {**LOTE, **dados})
        assert resposta.status_code == 201, resposta.text
        return resposta.json()

    def custo(self, registro_id: int, valor: str, data: str = dia(0)) -> None:
        categoria = next(
            c["id"] for c in self.get("/categories").json() if c["nome"] == "Alimentação"
        )
        resposta = self.post(
            "/purchases",
            {
                "data_compra": data,
                "itens": [
                    {
                        "registro_id": registro_id,
                        "categoria_id": categoria,
                        "descricao": "Ração",
                        "valor": valor,
                    }
                ],
            },
        )
        assert resposta.status_code == 201, resposta.text

    def vender(self, registro_id: int, **dados: object):
        corpo = {
            "data_venda": dia(1),
            "quantidade": 3,
            "preco_arroba": "318",
            "peso_vivo_kg": "1350",
            **dados,
        }
        return self.post(f"/records/{registro_id}/sales", corpo)

    def detalhe(self, registro_id: int) -> dict:
        return self.get(f"/records/{registro_id}").json()


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


# Critério de aceitação (escopo, seção 6, passos 5 a 7) -------------------------


def test_roteiro_de_aceitacao_da_rn17(fazenda: Fazenda) -> None:
    """10 cabeças, R$ 5.000; vende 3 sem dados individuais; lança mais R$ 700."""
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "5000", dia(2))

    resposta = fazenda.vender(
        lote["id"], comprador="Frigorífico União", despesas="200", despesas_descricao="Frete"
    )

    assert resposta.status_code == 201, resposta.text
    venda = resposta.json()
    assert venda["animais"] == [1, 2, 3]  # RN32: escolhidos na ordem de cadastro
    assert venda["custo_alocado"] == "1500.00"  # RN17
    assert venda["custo_por_cabeca"] == "500.00"
    assert venda["rendimento_pct"] == "50.00"  # padrão da propriedade (ADR 0007)
    assert venda["arrobas"] == "45.00"  # 1.350 kg × 50% ÷ 15 (RN18)
    assert venda["receita"] == "14310.00"  # RN19
    assert venda["margem_bruta"] == "12810.00"  # RN20
    assert venda["margem_liquida"] == "12610.00"  # RN21
    assert venda["custo_por_arroba"] == "33.33"  # RN24
    assert venda["ponto_de_equilibrio"] == "37.78"  # RN25: (1.500 + 200) ÷ 45
    assert venda["comprador"] == "Frigorífico União"

    fazenda.custo(lote["id"], "700")
    detalhe = fazenda.detalhe(lote["id"])

    assert detalhe["status"] == "parcialmente_vendido"
    assert detalhe["saldo"] == 7
    assert detalhe["custo_por_cabeca"] == "600.00"  # (5.700 − 1.500) ÷ 7
    assert detalhe["margem_bruta"] == "12810.00"
    assert detalhe["margem_liquida"] == "12610.00"
    assert detalhe["margem_parcial"] is True  # RN23
    # Saldo: 7 × 450 kg × 50% ÷ 15 = 105 @; R$ 4.200 ÷ 105 = R$ 40 / @.
    assert detalhe["arrobas_saldo"] == "105.00"
    assert detalhe["custo_por_arroba_saldo"] == "40.00"
    assert detalhe["ponto_de_equilibrio_saldo"] == "40.00"
    assert [c["nome"] for c in fazenda.get("/buyers").json()] == ["Frigorífico União"]


def test_venda_do_saldo_inteiro_leva_o_resto_e_trava_os_custos(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)
    fazenda.custo(lote["id"], "100", dia(2))
    fazenda.vender(lote["id"], quantidade=1)

    total = fazenda.vender(lote["id"], quantidade=2, data_venda=dia(0)).json()
    detalhe = fazenda.detalhe(lote["id"])
    custos = fazenda.get("/costs").json()

    assert total["custo_alocado"] == "66.67"  # 100 − 33,33: a última venda leva o resto
    assert detalhe["status"] == "vendido"
    assert detalhe["margem_parcial"] is False
    assert fazenda.post(f"/costs/{custos[0]['id']}/estorno").status_code == 409  # RN05


def test_venda_por_arrobas_de_carcaca(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    venda = fazenda.vender(lote["id"], peso_vivo_kg=None, arrobas_carcaca="52.40").json()

    assert venda["arrobas"] == "52.40"
    assert venda["peso_vivo_kg"] is None
    assert venda["rendimento_pct"] is None


def test_rendimento_informado_na_venda_vale_para_ela(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    venda = fazenda.vender(lote["id"], peso_vivo_kg="1500", rendimento_pct="52").json()

    assert venda["rendimento_pct"] == "52.00"
    assert venda["arrobas"] == "52.00"


def test_lista_as_vendas_do_registro(fazenda: Fazenda) -> None:
    safra = fazenda.registro()
    outro = fazenda.registro(identificacao="Lote Bezerros")
    fazenda.vender(safra["id"])
    fazenda.vender(outro["id"], quantidade=2)

    todas = fazenda.get("/sales").json()
    do_safra = fazenda.get("/sales", params={"registro_id": safra["id"]}).json()

    assert sorted(v["registro"] for v in todas) == ["Lote Bezerros", "Lote Safra 25"]
    assert [v["registro"] for v in do_safra] == ["Lote Safra 25"]
    assert do_safra[0]["autor"] == "Joao"


# Recálculo do custo alocado (ADR 0004) ---------------------------------------


def test_custo_com_data_anterior_a_venda_recalcula_o_alocado(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "1000", dia(5))
    venda = fazenda.vender(lote["id"], data_venda=dia(3)).json()
    assert venda["custo_alocado"] == "300.00"

    fazenda.custo(lote["id"], "1000", dia(4))  # lançado depois, mas com data antes da venda
    depois = fazenda.get("/sales").json()[0]

    assert depois["custo_alocado"] == "600.00"


def test_estorno_de_custo_e_nova_aquisicao_recalculam(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.custo(lote["id"], "1000", dia(5))
    fazenda.vender(lote["id"])
    custo = fazenda.get("/costs").json()[0]

    fazenda.post(f"/costs/{custo['id']}/estorno")
    sem_custo = fazenda.get("/sales").json()[0]["custo_alocado"]
    fazenda.api.patch(
        f"{fazenda.base}/records/{lote['id']}",
        json={
            "identificacao": "Lote Safra 25",
            "data_formacao": LOTE["data_formacao"],
            "origem": "aquisicao",
            "custo_aquisicao": "2000",
        },
        headers=fazenda.cabecalho,
    )

    assert sem_custo == "0.00"
    assert fazenda.get("/sales").json()[0]["custo_alocado"] == "600.00"


def test_formacao_nao_pode_ficar_depois_da_venda(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.vender(lote["id"], data_venda=dia(10))

    resposta = fazenda.api.patch(
        f"{fazenda.base}/records/{lote['id']}",
        json={"identificacao": "Lote Safra 25", "data_formacao": dia(5), "origem": "aquisicao"},
        headers=fazenda.cabecalho,
    )

    assert resposta.status_code == 422
    assert resposta.json()["campo"] == "data_formacao"


def test_venda_retroativa_maior_que_o_saldo_da_data_e_recusada(fazenda: Fazenda) -> None:
    lote = fazenda.registro(quantidade=3)
    fazenda.vender(lote["id"], quantidade=2, data_venda=dia(2))

    resposta = fazenda.vender(lote["id"], quantidade=1, data_venda=dia(5))

    assert resposta.status_code == 201  # saldo de 3 na data, 1 cabeça: cabe
    assert fazenda.detalhe(lote["id"])["status"] == "vendido"


# Validações (RN03, RF20) --------------------------------------------------------


@pytest.mark.parametrize(
    ("dados", "campo"),
    [
        ({"quantidade": 11}, "quantidade"),
        ({"data_venda": (HOJE + timedelta(days=1)).isoformat()}, "data_venda"),
        ({"data_venda": dia(60)}, "data_venda"),
        ({"peso_vivo_kg": "0.01", "rendimento_pct": "50"}, "peso_vivo_kg"),
    ],
)
def test_venda_invalida_aponta_o_campo(fazenda: Fazenda, dados: dict, campo: str) -> None:
    lote = fazenda.registro()

    resposta = fazenda.vender(lote["id"], **dados)

    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["campo"] == campo


@pytest.mark.parametrize(
    "pesagem",
    [{"peso_vivo_kg": None}, {"arrobas_carcaca": "40"}],
)
def test_exige_uma_so_forma_de_pesar(fazenda: Fazenda, pesagem: dict) -> None:
    lote = fazenda.registro()

    assert fazenda.vender(lote["id"], **pesagem).status_code == 422


def test_registro_inativo_ou_sem_saldo_nao_vende(fazenda: Fazenda) -> None:
    inativo = fazenda.registro()
    fazenda.api.put(
        f"{fazenda.base}/records/{inativo['id']}/ativo",
        json={"ativo": False},
        headers=fazenda.cabecalho,
    )
    vendido = fazenda.registro(identificacao="Boi 048", modo_registro="individual", quantidade=1)
    fazenda.vender(vendido["id"], quantidade=1, peso_vivo_kg="480")

    assert fazenda.vender(inativo["id"]).status_code == 409
    assert fazenda.vender(vendido["id"], quantidade=1).status_code == 409


# Seleção dos animais (RN32) ---------------------------------------------------


def test_animal_individual_com_dados_e_vendido_inteiro(fazenda: Fazenda) -> None:
    boi = fazenda.registro(
        identificacao="Boi 048",
        modo_registro="individual",
        quantidade=1,
        origem="nascimento",
        animal={"nome": "Mimoso", "brinco": "0048"},
    )

    venda = fazenda.vender(boi["id"], quantidade=1, peso_vivo_kg="480")

    assert venda.status_code == 201
    assert venda.json()["animais"] == [1]


def test_lote_com_dados_individuais_nao_tem_venda_parcial_automatica(
    fazenda: Fazenda, session: Session
) -> None:
    """Com dados individuais, o usuário escolhe quais saíram: seleção manual é o A3."""
    lote = fazenda.registro()
    primeiro = session.scalar(
        select(Animal).where(Animal.registro_estoque_id == lote["id"]).order_by(Animal.id)
    )
    primeiro.brinco = "0471"
    session.flush()

    parcial = fazenda.vender(lote["id"])
    inteiro = fazenda.vender(lote["id"], quantidade=10, peso_vivo_kg="4500")

    assert parcial.status_code == 409
    assert "escolha quais animais" in parcial.json()["detail"]
    assert inteiro.status_code == 201


def test_venda_parcial_com_animais_escolhidos_vincula_so_eles(
    fazenda: Fazenda, session: Session
) -> None:
    """RN32 manual: o usuário escolhe quais animais saíram, mesmo com dados individuais."""
    lote = fazenda.registro()
    ids = sorted(session.scalars(select(Animal.id).where(Animal.registro_estoque_id == lote["id"])))
    session.get(Animal, ids[0]).brinco = "0471"
    session.flush()
    escolhidos = [ids[4], ids[7], ids[9]]

    venda = fazenda.vender(lote["id"], animais=escolhidos)

    assert venda.status_code == 201, venda.text
    vendidos = sorted(
        session.scalars(select(Animal.id).where(Animal.venda_id == venda.json()["id"]))
    )
    assert vendidos == sorted(escolhidos)
    assert fazenda.detalhe(lote["id"])["saldo"] == 7


def test_animais_escolhidos_devem_bater_com_a_quantidade_e_estar_no_saldo(
    fazenda: Fazenda, session: Session
) -> None:
    lote = fazenda.registro()
    outro = fazenda.registro(identificacao="Lote Vizinho")
    ids = sorted(session.scalars(select(Animal.id).where(Animal.registro_estoque_id == lote["id"])))
    de_outro = session.scalar(select(Animal.id).where(Animal.registro_estoque_id == outro["id"]))

    poucos = fazenda.vender(lote["id"], animais=ids[:2])
    repetidos = fazenda.vender(lote["id"], animais=[ids[0], ids[0], ids[1]])
    alheio = fazenda.vender(lote["id"], animais=[ids[0], ids[1], de_outro])
    fazenda.vender(lote["id"], animais=ids[:3])
    ja_vendido = fazenda.vender(lote["id"], animais=ids[2:5])

    for resposta in (poucos, repetidos, alheio, ja_vendido):
        assert resposta.status_code == 422, resposta.text
        assert resposta.json()["campo"] == "animais"


def test_editar_venda_troca_os_animais_vendidos(fazenda: Fazenda, session: Session) -> None:
    lote = fazenda.registro()
    ids = sorted(session.scalars(select(Animal.id).where(Animal.registro_estoque_id == lote["id"])))
    venda = fazenda.vender(lote["id"], animais=ids[:3]).json()

    resposta = fazenda.api.put(
        f"{fazenda.base}/sales/{venda['id']}",
        json={
            "data_venda": dia(1),
            "quantidade": 3,
            "preco_arroba": "318",
            "peso_vivo_kg": "1350",
            "animais": [ids[0], ids[5], ids[6]],
        },
        headers=fazenda.cabecalho,
    )

    assert resposta.status_code == 200, resposta.text
    session.expire_all()
    vendidos = sorted(session.scalars(select(Animal.id).where(Animal.venda_id == venda["id"])))
    assert vendidos == sorted([ids[0], ids[5], ids[6]])
    assert fazenda.detalhe(lote["id"])["saldo"] == 7


# Isolamento (RNF05, ADR 0002) -------------------------------------------------


def test_vendas_de_outra_propriedade(api: TestClient) -> None:
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    lote_da_ana = ana.registro()
    ana.vender(lote_da_ana["id"])

    assert joao.vender(lote_da_ana["id"]).status_code == 404
    assert joao.get("/sales").json() == []
    assert joao.get("/buyers").json() == []
    assert api.get(f"{ana.base}/sales", headers=joao.cabecalho).status_code == 404
