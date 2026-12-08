"""Custos: categorias, compras, edição, estorno, bloqueio e custo acumulado.

RF10, RF11, RF16, RF18, RN05, RN07 a RN10, RN16, RN17, RNF05 e ADR 0002.
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.datas import hoje
from app.domain.costs.categorias import CATEGORIAS_SUGERIDAS
from app.infrastructure.database.models import Animal, Custo, Fornecedor, Venda

pytestmark = pytest.mark.db

HOJE = hoje().isoformat()
LOTE = {
    "identificacao": "Lote Safra 25",
    "modo_registro": "lote",
    "quantidade": 10,
    "data_formacao": "2026-10-01",
    "origem": "aquisicao",
    "custo_aquisicao": "0",
}


class Fazenda:
    """Um usuário com uma propriedade: cabeçalho, caminho base e atalhos."""

    def __init__(self, api: TestClient, email: str = "joao@exemplo.com") -> None:
        self.api = api
        self.cabecalho = entrar(api, email)
        self.id = cadastrar(api, self.cabecalho)["id"]
        self.base = f"/properties/{self.id}"

    def get(self, caminho: str, **kwargs):
        return self.api.get(f"{self.base}{caminho}", headers=self.cabecalho, **kwargs)

    def post(self, caminho: str, json: object = None):
        return self.api.post(f"{self.base}{caminho}", json=json, headers=self.cabecalho)

    def patch(self, caminho: str, json: object):
        return self.api.patch(f"{self.base}{caminho}", json=json, headers=self.cabecalho)

    def put(self, caminho: str, json: object):
        return self.api.put(f"{self.base}{caminho}", json=json, headers=self.cabecalho)

    def delete(self, caminho: str):
        return self.api.delete(f"{self.base}{caminho}", headers=self.cabecalho)

    def registro(self, **dados: object) -> dict:
        resposta = self.post("/records", {**LOTE, **dados})
        assert resposta.status_code == 201, resposta.text
        return resposta.json()

    def categoria(self, nome: str) -> int:
        return next(c["id"] for c in self.get("/categories").json() if c["nome"] == nome)

    def comprar(self, *itens: tuple[int, str, str], fornecedor: str | None = None, data=HOJE):
        """Cada item: (registro_id, categoria, valor)."""
        return self.post(
            "/purchases",
            {
                "fornecedor": fornecedor,
                "data_compra": data,
                "itens": [
                    {
                        "registro_id": registro_id,
                        "categoria_id": self.categoria(categoria),
                        "descricao": f"{categoria} do mês",
                        "valor": valor,
                    }
                    for registro_id, categoria, valor in itens
                ],
            },
        )


@pytest.fixture
def fazenda(api: TestClient) -> Fazenda:
    return Fazenda(api)


# Categorias (RF11) ------------------------------------------------------------


def test_propriedade_nova_tem_as_categorias_sugeridas_sem_uso(fazenda: Fazenda) -> None:
    categorias = fazenda.get("/categories").json()

    assert sorted(c["nome"] for c in categorias) == sorted(CATEGORIAS_SUGERIDAS)
    assert all(c["sugerida"] and c["ativa"] and c["lancamentos"] == 0 for c in categorias)


def test_cria_e_renomeia_categoria_sem_repetir_nome(fazenda: Fazenda) -> None:
    criada = fazenda.post("/categories", {"nome": "Ração"})
    repetida = fazenda.post("/categories", {"nome": "ração"})
    renomeada = fazenda.patch(f"/categories/{criada.json()['id']}", {"nome": "Ração de engorda"})
    para_outra = fazenda.patch(f"/categories/{criada.json()['id']}", {"nome": "sanidade"})

    assert criada.status_code == 201
    assert criada.json()["sugerida"] is False
    assert repetida.status_code == 409
    assert repetida.json()["campo"] == "nome"
    assert renomeada.json()["nome"] == "Ração de engorda"
    assert para_outra.status_code == 409


def test_categoria_inativa_sai_das_compras_e_volta_ao_reativar(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    sanidade = fazenda.categoria("Sanidade")

    fazenda.put(f"/categories/{sanidade}/ativa", {"ativa": False})
    recusada = fazenda.comprar((lote["id"], "Sanidade", "100"))
    fazenda.put(f"/categories/{sanidade}/ativa", {"ativa": True})
    aceita = fazenda.comprar((lote["id"], "Sanidade", "100"))

    assert recusada.status_code == 409
    assert recusada.json()["campo"] == "categoria_id"
    assert aceita.status_code == 201


def test_categoria_so_e_excluida_sem_lancamentos(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    nova = fazenda.post("/categories", {"nome": "Ração"}).json()
    fazenda.comprar((lote["id"], "Alimentação", "100"))

    usada = fazenda.delete(f"/categories/{fazenda.categoria('Alimentação')}")
    livre = fazenda.delete(f"/categories/{nova['id']}")

    assert usada.status_code == 409
    assert livre.status_code == 204
    alimentacao = next(c for c in fazenda.get("/categories").json() if c["nome"] == "Alimentação")
    assert alimentacao["lancamentos"] == 1


# Compra (RF10, RN07, RN08) ----------------------------------------------------


def test_compra_cria_um_custo_por_item_e_guarda_o_fornecedor(
    fazenda: Fazenda, session: Session
) -> None:
    safra = fazenda.registro()
    boi = fazenda.registro(identificacao="Boi 048", modo_registro="individual", quantidade=1)

    resposta = fazenda.comprar(
        (safra["id"], "Suplementos", "2184.70"),
        (boi["id"], "Sanidade", "215.30"),
        fornecedor="Agropecuária Ponte Nova",
    )
    fazenda.comprar((safra["id"], "Alimentação", "100"), fornecedor="agropecuária ponte nova")

    assert resposta.status_code == 201, resposta.text
    custos = resposta.json()
    assert [(c["registro"], c["categoria"], c["valor"]) for c in custos] == [
        ("Lote Safra 25", "Suplementos", "2184.70"),
        ("Boi 048", "Sanidade", "215.30"),
    ]
    assert {c["fornecedor"] for c in custos} == {"Agropecuária Ponte Nova"}
    assert {c["autor"] for c in custos} == {"Joao"}
    # A segunda compra, com o nome em minúsculas, reaproveita o mesmo fornecedor.
    assert [f["nome"] for f in fazenda.get("/suppliers").json()] == ["Agropecuária Ponte Nova"]
    assert len(session.scalars(select(Fornecedor.id)).all()) == 1


def test_compra_sem_fornecedor(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    resposta = fazenda.comprar((lote["id"], "Manutenção", "80"))

    assert resposta.status_code == 201
    assert resposta.json()[0]["fornecedor"] is None


@pytest.mark.parametrize(
    ("alteracao", "campo"),
    [
        ({"data_compra": (hoje() + timedelta(days=1)).isoformat()}, "data_compra"),
        ({"itens": []}, None),
    ],
)
def test_compra_invalida(fazenda: Fazenda, alteracao: dict, campo: str | None) -> None:
    lote = fazenda.registro()
    corpo = {
        "data_compra": HOJE,
        "itens": [
            {
                "registro_id": lote["id"],
                "categoria_id": fazenda.categoria("Sanidade"),
                "descricao": "Vacina",
                "valor": "10",
            }
        ],
        **alteracao,
    }

    resposta = fazenda.post("/purchases", corpo)

    assert resposta.status_code == 422
    if campo:
        assert resposta.json()["campo"] == campo


def test_valor_precisa_ser_maior_que_zero(fazenda: Fazenda) -> None:
    lote = fazenda.registro()

    assert fazenda.comprar((lote["id"], "Sanidade", "0")).status_code == 422


def test_compra_recusa_registro_inativo(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.put(f"/records/{lote['id']}/ativo", {"ativo": False})

    resposta = fazenda.comprar((lote["id"], "Sanidade", "10"))

    assert resposta.status_code == 409
    assert resposta.json()["campo"] == "registro_id"


# Custo acumulado (RF18, RN10, RN16, RN17) -------------------------------------


def _vender(
    session: Session, registro_id: int, cabecas: int, custo_alocado: str, dia: date | None = None
) -> None:
    venda = Venda(
        registro_estoque_id=registro_id,
        data_venda=dia or hoje(),
        quantidade_cabecas=cabecas,
        arrobas_carcaca_informadas=Decimal(50),
        arrobas_vendidas=Decimal(50),
        preco_arroba=Decimal(318),
        custo_alocado=Decimal(custo_alocado),
    )
    session.add(venda)
    session.flush()
    animais = session.scalars(
        select(Animal)
        .where(Animal.registro_estoque_id == registro_id, Animal.venda_id.is_(None))
        .order_by(Animal.id)
        .limit(cabecas)
    ).all()
    for animal in animais:
        animal.venda_id = venda.id
    session.flush()


def test_custo_acumulado_soma_aquisicao_e_custos_por_categoria(fazenda: Fazenda) -> None:
    lote = fazenda.registro(custo_aquisicao="4000")
    fazenda.comprar((lote["id"], "Alimentação", "600"), (lote["id"], "Sanidade", "150"))
    fazenda.comprar((lote["id"], "Alimentação", "250"))

    detalhe = fazenda.get(f"/records/{lote['id']}").json()

    assert detalhe["custo_acumulado"] == "5000.00"
    assert detalhe["aquisicao"] == "4000.00"
    assert detalhe["custos_por_categoria"] == [
        {"categoria": "Alimentação", "valor": "850.00"},
        {"categoria": "Sanidade", "valor": "150.00"},
    ]
    assert detalhe["custo_por_cabeca"] == "500.00"
    listado = next(r for r in fazenda.get("/records").json() if r["id"] == lote["id"])
    assert listado["custo_acumulado"] == "5000.00"


def test_exemplo_da_rn17_no_lote(fazenda: Fazenda, session: Session) -> None:
    """Critério de aceitação (seção 6, passos 5 e 6): vende 3, lança mais R$ 700, R$ 600/cabeça."""
    lote = fazenda.registro()
    dia = hoje()
    fazenda.comprar((lote["id"], "Alimentação", "5000"), data=(dia - timedelta(days=2)).isoformat())
    _vender(session, lote["id"], 3, "1500", dia - timedelta(days=1))
    # A compra recalcula o custo alocado (ADR 0004); a venda de ontem continua com R$ 1.500.
    fazenda.comprar((lote["id"], "Sanidade", "700"))

    detalhe = fazenda.get(f"/records/{lote['id']}").json()

    assert detalhe["saldo"] == 7
    assert detalhe["custo_acumulado"] == "5700.00"
    assert detalhe["custo_alocado"] == "1500.00"
    assert detalhe["custo_por_cabeca"] == "600.00"


def test_previsto_e_compra_futura_nao_entram_no_acumulado(
    fazenda: Fazenda, session: Session
) -> None:
    lote = fazenda.registro()
    fazenda.comprar((lote["id"], "Alimentação", "100"))
    categoria = fazenda.categoria("Alimentação")
    for natureza, dias in (("previsto", 10), ("realizado", 3)):
        session.add(
            Custo(
                registro_estoque_id=lote["id"],
                categoria_custo_id=categoria,
                descricao=f"{natureza} futuro",
                valor=Decimal(999),
                data_compra=hoje() + timedelta(days=dias),
                natureza=natureza,
            )
        )
    session.flush()

    detalhe = fazenda.get(f"/records/{lote['id']}").json()

    assert detalhe["custo_acumulado"] == "100.00"
    assert [c["descricao"] for c in fazenda.get("/costs").json()] == [
        "realizado futuro",
        "Alimentação do mês",
    ]


# Edição e estorno (RF16, RN05) ------------------------------------------------


def test_edita_descricao_valor_e_categoria(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    custo = fazenda.comprar((lote["id"], "Alimentação", "100")).json()[0]

    resposta = fazenda.patch(
        f"/costs/{custo['id']}",
        {
            "descricao": "Ração de engorda",
            "valor": "120.50",
            "categoria_id": fazenda.categoria("Suplementos"),
        },
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["categoria"] == "Suplementos"
    assert fazenda.get(f"/records/{lote['id']}").json()["custo_acumulado"] == "120.50"


def test_estorno_tira_do_acumulado_e_mantem_no_historico(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    custo = fazenda.comprar((lote["id"], "Alimentação", "100")).json()[0]

    estorno = fazenda.post(f"/costs/{custo['id']}/estorno")
    de_novo = fazenda.post(f"/costs/{custo['id']}/estorno")
    editar = fazenda.patch(
        f"/costs/{custo['id']}",
        {"descricao": "x", "valor": "1", "categoria_id": custo["categoria_id"]},
    )

    assert estorno.json()["estornado_em"] is not None
    assert de_novo.status_code == 409
    assert editar.status_code == 409
    assert fazenda.get(f"/records/{lote['id']}").json()["custo_acumulado"] == "0.00"
    assert fazenda.get("/costs").json() == []
    assert len(fazenda.get("/costs", params={"incluir_estornados": True}).json()) == 1


def test_lote_vendido_trava_os_custos(fazenda: Fazenda, session: Session) -> None:
    """RN05: depois da venda total, lançar, editar ou estornar custo exige justificativa (A13)."""
    lote = fazenda.registro(quantidade=2)
    custo = fazenda.comprar((lote["id"], "Alimentação", "100")).json()[0]
    _vender(session, lote["id"], 2, "100")

    nova = fazenda.comprar((lote["id"], "Sanidade", "10"))
    editar = fazenda.patch(
        f"/costs/{custo['id']}",
        {"descricao": "x", "valor": "1", "categoria_id": custo["categoria_id"]},
    )
    estornar = fazenda.post(f"/costs/{custo['id']}/estorno")

    for resposta in (nova, editar, estornar):
        assert (resposta.status_code, resposta.json()["campo"]) == (409, "justificativa")
        assert "RN05" in resposta.json()["detail"]
    assert fazenda.get("/costs").json()[0]["bloqueado"] is True


def test_custos_filtrados_por_registro(fazenda: Fazenda) -> None:
    safra = fazenda.registro()
    outro = fazenda.registro(identificacao="Lote Bezerros")
    fazenda.comprar((safra["id"], "Alimentação", "100"), (outro["id"], "Sanidade", "50"))

    do_safra = fazenda.get("/costs", params={"registro_id": safra["id"]}).json()

    assert [c["registro"] for c in do_safra] == ["Lote Safra 25"]


# Isolamento (RNF05, ADR 0002) -------------------------------------------------


def test_custos_e_categorias_de_outra_propriedade(api: TestClient) -> None:
    joao = Fazenda(api)
    ana = Fazenda(api, "ana@exemplo.com")
    lote_da_ana = ana.registro()
    custo_da_ana = ana.comprar((lote_da_ana["id"], "Alimentação", "100")).json()[0]
    categoria_da_ana = ana.categoria("Alimentação")
    lote_do_joao = joao.registro()

    assert joao.get("/costs").json() == []
    assert joao.post(f"/costs/{custo_da_ana['id']}/estorno").status_code == 404
    assert (
        joao.patch(
            f"/costs/{custo_da_ana['id']}",
            {"descricao": "x", "valor": "1", "categoria_id": joao.categoria("Alimentação")},
        ).status_code
        == 404
    )
    assert joao.patch(f"/categories/{categoria_da_ana}", {"nome": "x"}).status_code == 404
    assert joao.delete(f"/categories/{categoria_da_ana}").status_code == 404
    # Lote da Ana como destino de uma compra do João.
    resposta = joao.post(
        "/purchases",
        {
            "data_compra": HOJE,
            "itens": [
                {
                    "registro_id": lote_da_ana["id"],
                    "categoria_id": joao.categoria("Alimentação"),
                    "descricao": "x",
                    "valor": "1",
                }
            ],
        },
    )
    assert resposta.status_code == 422
    assert resposta.json()["campo"] == "registro_id"
    # Categoria da Ana numa compra do João.
    resposta = joao.post(
        "/purchases",
        {
            "data_compra": HOJE,
            "itens": [
                {
                    "registro_id": lote_do_joao["id"],
                    "categoria_id": categoria_da_ana,
                    "descricao": "x",
                    "valor": "1",
                }
            ],
        },
    )
    assert resposta.json()["campo"] == "categoria_id"
    assert api.get(f"/properties/{ana.id}/costs", headers=joao.cabecalho).status_code == 404


def test_registro_com_custo_nao_pode_ser_excluido(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.comprar((lote["id"], "Alimentação", "100"))

    assert fazenda.delete(f"/records/{lote['id']}").status_code == 409
    assert fazenda.get(f"/records/{lote['id']}").json()["tem_vinculos"] is True


def test_estorno_registra_a_hora(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    custo = fazenda.comprar((lote["id"], "Alimentação", "100")).json()[0]

    estornado = fazenda.post(f"/costs/{custo['id']}/estorno").json()

    momento = datetime.fromisoformat(estornado["estornado_em"])
    assert abs(datetime.now(UTC) - momento).total_seconds() < 60


# Sugestão pelo fornecedor (RF12, RN15) ----------------------------------------


def test_sugestao_vem_do_ultimo_lancamento_do_fornecedor(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.comprar((lote["id"], "Sanidade", "50"), fornecedor="Vet Rural")
    ultimo = fazenda.comprar((lote["id"], "Alimentação", "80"), fornecedor="vet rural").json()[0]

    resposta = fazenda.get("/suppliers/suggestion", params={"name": " VET RURAL "})

    assert resposta.status_code == 200
    assert resposta.json() == {
        "descricao": "Alimentação do mês",
        "categoria_id": ultimo["categoria_id"],
        "categoria": "Alimentação",
    }
    # Só sugere: nenhum custo novo foi gravado.
    assert len(fazenda.get("/costs").json()) == 2


def test_sem_historico_ou_com_custo_estornado_nao_ha_sugestao(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    assert fazenda.get("/suppliers/suggestion", params={"name": "Ninguém"}).json() is None
    custo = fazenda.comprar((lote["id"], "Sanidade", "50"), fornecedor="Vet Rural").json()[0]
    fazenda.post(f"/costs/{custo['id']}/estorno")

    assert fazenda.get("/suppliers/suggestion", params={"name": "Vet Rural"}).json() is None


def test_sugestao_ignora_categoria_inativa_e_outra_propriedade(fazenda: Fazenda) -> None:
    lote = fazenda.registro()
    fazenda.comprar((lote["id"], "Sanidade", "50"), fornecedor="Vet Rural")
    fazenda.put(f"/categories/{fazenda.categoria('Sanidade')}/ativa", {"ativa": False})

    assert fazenda.get("/suppliers/suggestion", params={"name": "Vet Rural"}).json() is None
    assert fazenda.get("/suppliers/suggestion", params={"name": ""}).status_code == 422
