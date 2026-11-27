"""Rebanho: registro com animais, saldo, status, edição, inativação e isolamento.

RF03, RF04, RF05, RN01 a RN04, RN06, RNF05, ADR 0002 e ADR 0003.
"""

import time
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain.herd.enums import SituacaoProducao, TipoMovimentacao
from app.domain.herd.regras import StatusRegistro, status_do_registro
from app.infrastructure.database.models import (
    Animal,
    CategoriaCusto,
    Custo,
    MovimentacaoEstoque,
    RegistroEstoque,
    Venda,
)
from app.infrastructure.repositories.registros import RegistroRepository

pytestmark = pytest.mark.db

LOTE = {
    "identificacao": "Lote Safra 25",
    "modo_registro": "lote",
    "quantidade": 10,
    "data_formacao": "2026-10-01",
    "origem": "aquisicao",
    "custo_aquisicao": "41800.00",
    "peso_inicial_kg": "320",
}
ANIMAL = {
    "identificacao": "Boi 048",
    "modo_registro": "individual",
    "quantidade": 1,
    "data_formacao": "2026-09-15",
    "origem": "nascimento",
    "custo_aquisicao": "0",
    "peso_inicial_kg": None,
    "animal": {
        "nome": "Mimoso",
        "brinco": "0048",
        "sexo": "macho",
        "raca": "Nelore",
        "data_nascimento": "2024-04-15",
        "nascimento_estimado": True,
    },
}


@pytest.fixture
def fazenda(api: TestClient) -> tuple[dict[str, str], str]:
    """Usuário com uma propriedade: cabeçalho e caminho dos registros dela."""
    joao = entrar(api, "joao@exemplo.com")
    propriedade = cadastrar(api, joao)
    return joao, f"/api/v1/properties/{propriedade['id']}/records"


def criar(api: TestClient, fazenda: tuple[dict[str, str], str], **dados: object) -> dict:
    cabecalho, caminho = fazenda
    resposta = api.post(caminho, json={**LOTE, **dados}, headers=cabecalho)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


# Cadastro (RF03, RN01, RN06) --------------------------------------------------


def test_lote_cria_um_animal_por_cabeca_com_o_peso_medio(
    api: TestClient, fazenda: tuple[dict[str, str], str], session: Session
) -> None:
    corpo = criar(api, fazenda)

    assert corpo["cabecas_total"] == 10
    assert corpo["saldo"] == 10
    assert corpo["status"] == "em_producao"
    assert corpo["custo_aquisicao"] == "41800.00"
    assert corpo["peso_medio_kg"] == "320.00"
    assert corpo["tem_vinculos"] is False
    assert [animal["ordem"] for animal in corpo["animais"]] == list(range(1, 11))
    assert {animal["situacao"] for animal in corpo["animais"]} == {"em_estoque"}
    assert all(animal["nome"] is None and animal["raca"] is None for animal in corpo["animais"])
    pesos = session.scalars(
        select(Animal.peso_inicial_kg).where(Animal.registro_estoque_id == corpo["id"])
    ).all()
    assert pesos == [Decimal("320.00")] * 10


def test_individual_cria_um_animal_com_os_dados_opcionais(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    corpo = criar(api, fazenda, **ANIMAL)

    assert corpo["modo_registro"] == "individual"
    assert corpo["cabecas_total"] == 1
    assert corpo["custo_aquisicao"] == "0.00"
    assert corpo["racas"] == ["Nelore"]
    (animal,) = corpo["animais"]
    assert animal["nome"] == "Mimoso"
    assert animal["brinco"] == "0048"
    assert animal["sexo"] == "macho"
    assert animal["nascimento_estimado"] is True


def test_individual_sem_dados_aceita_textos_vazios(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    corpo = criar(
        api,
        fazenda,
        **{**ANIMAL, "animal": {"nome": " ", "brinco": "", "nascimento_estimado": True}},
    )

    (animal,) = corpo["animais"]
    assert animal["nome"] is None
    assert animal["brinco"] is None
    assert animal["nascimento_estimado"] is False  # sem data, não há estimativa


@pytest.mark.parametrize(
    ("dados", "campo"),
    [
        ({"quantidade": 1}, "quantidade"),
        ({"modo_registro": "individual", "quantidade": 3}, "quantidade"),
        ({"quantidade": 2001}, "quantidade"),
        ({"origem": "nascimento"}, "custo_aquisicao"),
        ({"animal": {"raca": "Nelore"}}, "animal"),
        ({"data_formacao": (date.today() + timedelta(days=2)).isoformat()}, "data_formacao"),
        (
            {
                **ANIMAL,
                "animal": {"data_nascimento": (date.today() + timedelta(days=2)).isoformat()},
            },
            "data_nascimento",
        ),
    ],
)
def test_cadastro_invalido_aponta_o_campo(
    api: TestClient, fazenda: tuple[dict[str, str], str], dados: dict, campo: str
) -> None:
    cabecalho, caminho = fazenda

    resposta = api.post(caminho, json={**LOTE, **dados}, headers=cabecalho)

    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["campo"] == campo


def test_identificacao_repetida_sem_diferenciar_maiusculas(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    criar(api, fazenda)
    cabecalho, caminho = fazenda

    resposta = api.post(caminho, json={**LOTE, "identificacao": "lote safra 25"}, headers=cabecalho)

    assert resposta.status_code == 409
    assert resposta.json() == {
        "detail": "Já existe um lote ou animal com este nome nesta propriedade.",
        "campo": "identificacao",
    }


def test_brinco_repetido_na_propriedade(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    criar(api, fazenda, **ANIMAL)
    cabecalho, caminho = fazenda

    resposta = api.post(caminho, json={**ANIMAL, "identificacao": "Boi 049"}, headers=cabecalho)

    assert resposta.status_code == 409
    assert resposta.json()["campo"] == "brinco"


def test_mesma_identificacao_em_outra_propriedade(api: TestClient) -> None:
    joao = entrar(api, "joao@exemplo.com")
    ana = entrar(api, "ana@exemplo.com")
    for cabecalho in (joao, ana):
        propriedade = cadastrar(api, cabecalho)
        resposta = api.post(
            f"/api/v1/properties/{propriedade['id']}/records", json=LOTE, headers=cabecalho
        )
        assert resposta.status_code == 201


# Listagem e filtros (RF04) ----------------------------------------------------


def test_lista_filtra_por_modo_status_e_inativos(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda)
    boi = criar(api, fazenda, **ANIMAL)
    inativo = criar(api, fazenda, identificacao="Lote Teste 21")
    api.put(
        f"{caminho}/{boi['id']}/situacao",
        json={"situacao_producao": "pronto_para_venda"},
        headers=cabecalho,
    )
    api.put(f"{caminho}/{inativo['id']}/ativo", json={"ativo": False}, headers=cabecalho)

    def ids(**filtros: object) -> list[int]:
        resposta = api.get(caminho, params=filtros, headers=cabecalho)
        assert resposta.status_code == 200, resposta.text
        return [registro["id"] for registro in resposta.json()]

    assert ids() == [lote["id"], boi["id"]]  # formação mais recente primeiro
    assert ids(modo="individual") == [boi["id"]]
    assert ids(status="pronto_para_venda") == [boi["id"]]
    assert ids(status="em_producao") == [lote["id"]]
    assert sorted(ids(incluir_inativos=True)) == sorted([lote["id"], boi["id"], inativo["id"]])


# Status (RF05, RN02, ADR 0003) ------------------------------------------------


def _venda(registro_id: int, quantidade: int, estornada: bool = False) -> Venda:
    return Venda(
        registro_estoque_id=registro_id,
        data_venda=date(2026, 11, 10),
        quantidade_cabecas=quantidade,
        arrobas_carcaca_informadas=Decimal(50),
        arrobas_vendidas=Decimal(50),
        preco_arroba=Decimal(318),
        custo_alocado=Decimal(1500),
        estornada_em=datetime.now(UTC) if estornada else None,
    )


def _sair(session: Session, registro_id: int, quantidade: int, **saida: int) -> None:
    animais = session.scalars(
        select(Animal)
        .where(Animal.registro_estoque_id == registro_id, Animal.venda_id.is_(None))
        .order_by(Animal.id)
        .limit(quantidade)
    ).all()
    for animal in animais:
        for coluna, valor in saida.items():
            setattr(animal, coluna, valor)
    session.flush()


def test_status_da_consulta_igual_ao_da_funcao(
    api: TestClient, fazenda: tuple[dict[str, str], str], session: Session
) -> None:
    """A consulta SQL e a função pura dão o mesmo status em todos os casos (ADR 0003)."""
    cenarios = {}
    for nome in ("intacto", "pronto", "parcial", "vendido", "estornado", "encerrado"):
        cenarios[nome] = criar(api, fazenda, identificacao=nome, quantidade=3)["id"]

    session.get(
        RegistroEstoque, cenarios["pronto"]
    ).situacao_producao = SituacaoProducao.PRONTO_PARA_VENDA
    session.get(
        RegistroEstoque, cenarios["estornado"]
    ).situacao_producao = SituacaoProducao.PRONTO_PARA_VENDA
    for nome, quantidade, estornada in (
        ("parcial", 1, False),
        ("vendido", 3, False),
        ("estornado", 3, True),
    ):
        venda = _venda(cenarios[nome], quantidade, estornada)
        session.add(venda)
        session.flush()
        if not estornada:  # no estorno, os animais voltam ao estoque (RN34)
            _sair(session, cenarios[nome], quantidade, venda_id=venda.id)
    baixa = MovimentacaoEstoque(
        registro_estoque_id=cenarios["encerrado"],
        tipo=TipoMovimentacao.BAIXA_MORTE,
        data_movimentacao=date(2026, 11, 1),
        quantidade=3,
    )
    session.add(baixa)
    session.flush()
    _sair(session, cenarios["encerrado"], 3, movimentacao_baixa_id=baixa.id)

    propriedade_id = session.get(RegistroEstoque, cenarios["intacto"]).propriedade_id
    resumos = {
        r.registro.identificacao: r for r in RegistroRepository(session).listar(propriedade_id)
    }

    esperado = {
        "intacto": StatusRegistro.EM_PRODUCAO,
        "pronto": StatusRegistro.PRONTO_PARA_VENDA,
        "parcial": StatusRegistro.PARCIALMENTE_VENDIDO,
        "vendido": StatusRegistro.VENDIDO,
        "estornado": StatusRegistro.PRONTO_PARA_VENDA,
        "encerrado": StatusRegistro.ENCERRADO,
    }
    for nome, resumo in resumos.items():
        pela_funcao = status_do_registro(
            resumo.saldo, resumo.tem_venda, resumo.registro.situacao_producao
        )
        assert resumo.status is pela_funcao is esperado[nome], nome
    assert resumos["parcial"].saldo == 2
    assert resumos["encerrado"].saldo == 0

    cabecalho, caminho = fazenda
    detalhe = api.get(f"{caminho}/{cenarios['encerrado']}", headers=cabecalho).json()
    assert {animal["situacao"] for animal in detalhe["animais"]} == {"baixado_morte"}


def test_produtor_marca_pronto_para_venda_e_volta(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda)

    pronto = api.put(
        f"{caminho}/{lote['id']}/situacao",
        json={"situacao_producao": "pronto_para_venda"},
        headers=cabecalho,
    )
    de_volta = api.put(
        f"{caminho}/{lote['id']}/situacao",
        json={"situacao_producao": "em_producao"},
        headers=cabecalho,
    )

    assert pronto.json()["status"] == "pronto_para_venda"
    assert de_volta.json()["status"] == "em_producao"


def test_status_automatico_nao_aceita_decisao_do_produtor(
    api: TestClient, fazenda: tuple[dict[str, str], str], session: Session
) -> None:
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda, quantidade=3)
    venda = _venda(lote["id"], 1)
    session.add(venda)
    session.flush()
    _sair(session, lote["id"], 1, venda_id=venda.id)

    resposta = api.put(
        f"{caminho}/{lote['id']}/situacao",
        json={"situacao_producao": "pronto_para_venda"},
        headers=cabecalho,
    )

    assert resposta.status_code == 409
    assert "automático" in resposta.json()["detail"]


# Edição (RF04) ----------------------------------------------------------------


def test_edicao_muda_dados_mas_nao_modo_nem_quantidade(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda)

    resposta = api.patch(
        f"{caminho}/{lote['id']}",
        json={
            "identificacao": "Lote Safra 25 B",
            "data_formacao": "2026-09-20",
            "origem": "aquisicao",
            "custo_aquisicao": "40000",
            "modo_registro": "individual",
            "quantidade": 1,
        },
        headers=cabecalho,
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["identificacao"] == "Lote Safra 25 B"
    assert corpo["data_formacao"] == "2026-09-20"
    assert corpo["custo_aquisicao"] == "40000.00"
    assert corpo["modo_registro"] == "lote"
    assert corpo["cabecas_total"] == 10


def test_edicao_mantem_a_propria_identificacao_e_recusa_a_de_outro(
    api: TestClient, fazenda: tuple[dict[str, str], str]
) -> None:
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda)
    criar(api, fazenda, identificacao="Lote Bezerros")
    dados = {key: LOTE[key] for key in ("data_formacao", "origem", "custo_aquisicao")}

    mesma = api.patch(
        f"{caminho}/{lote['id']}",
        json={**dados, "identificacao": "LOTE SAFRA 25"},
        headers=cabecalho,
    )
    outra = api.patch(
        f"{caminho}/{lote['id']}",
        json={**dados, "identificacao": "lote bezerros"},
        headers=cabecalho,
    )

    assert mesma.status_code == 200
    assert outra.status_code == 409
    assert outra.json()["campo"] == "identificacao"


def test_registro_vendido_fica_bloqueado(
    api: TestClient, fazenda: tuple[dict[str, str], str], session: Session
) -> None:
    """RN05: depois da venda total, os dados não mudam (correção justificada é o A13)."""
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda, quantidade=2)
    venda = _venda(lote["id"], 2)
    session.add(venda)
    session.flush()
    _sair(session, lote["id"], 2, venda_id=venda.id)

    resposta = api.patch(
        f"{caminho}/{lote['id']}",
        json={**{k: LOTE[k] for k in ("data_formacao", "origem")}, "identificacao": "Outro"},
        headers=cabecalho,
    )

    assert resposta.status_code == 409
    assert "bloqueados" in resposta.json()["detail"]


# Inativação e exclusão (RN04) -------------------------------------------------


def test_registro_sem_vinculos_pode_ser_excluido(
    api: TestClient, fazenda: tuple[dict[str, str], str], session: Session
) -> None:
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda)

    resposta = api.delete(f"{caminho}/{lote['id']}", headers=cabecalho)

    assert resposta.status_code == 204
    assert session.get(RegistroEstoque, lote["id"]) is None
    assert session.scalar(select(Animal.id).where(Animal.registro_estoque_id == lote["id"])) is None


def test_registro_com_custo_so_pode_ser_inativado_e_reativado(
    api: TestClient, fazenda: tuple[dict[str, str], str], session: Session
) -> None:
    cabecalho, caminho = fazenda
    lote = criar(api, fazenda)
    registro = session.get(RegistroEstoque, lote["id"])
    categoria = session.scalar(
        select(CategoriaCusto).where(CategoriaCusto.propriedade_id == registro.propriedade_id)
    )
    session.add(
        Custo(
            registro_estoque_id=lote["id"],
            categoria_custo_id=categoria.id,
            descricao="Sal mineral proteinado",
            data_compra=date(2026, 11, 5),
            valor=Decimal("2184.70"),
            natureza="realizado",
            situacao_pagamento="pago",
            data_pagamento=date(2026, 11, 5),
        )
    )
    session.flush()

    excluir = api.delete(f"{caminho}/{lote['id']}", headers=cabecalho)
    assert excluir.status_code == 409
    assert api.get(f"{caminho}/{lote['id']}", headers=cabecalho).json()["tem_vinculos"] is True

    inativar = api.put(f"{caminho}/{lote['id']}/ativo", json={"ativo": False}, headers=cabecalho)
    assert inativar.json()["ativo"] is False
    assert api.get(caminho, headers=cabecalho).json() == []
    editar_inativo = api.put(
        f"{caminho}/{lote['id']}/situacao",
        json={"situacao_producao": "pronto_para_venda"},
        headers=cabecalho,
    )
    assert editar_inativo.status_code == 409

    reativar = api.put(f"{caminho}/{lote['id']}/ativo", json={"ativo": True}, headers=cabecalho)
    assert reativar.json()["ativo"] is True
    assert len(api.get(caminho, headers=cabecalho).json()) == 1


# Isolamento (RNF05, ADR 0002) -------------------------------------------------


def test_registro_de_outra_propriedade_responde_404(api: TestClient) -> None:
    joao = entrar(api, "joao@exemplo.com")
    ana = entrar(api, "ana@exemplo.com")
    da_ana = cadastrar(api, ana)
    do_joao = cadastrar(api, joao)
    lote = api.post(f"/api/v1/properties/{da_ana['id']}/records", json=LOTE, headers=ana).json()

    # João na própria propriedade, mas com o id do registro da Ana.
    alheio = f"/api/v1/properties/{do_joao['id']}/records/{lote['id']}"
    # João na propriedade da Ana.
    na_propriedade_dela = f"/api/v1/properties/{da_ana['id']}/records"

    assert api.get(alheio, headers=joao).status_code == 404
    assert api.patch(alheio, json=LOTE, headers=joao).status_code == 404
    assert api.delete(alheio, headers=joao).status_code == 404
    assert api.put(f"{alheio}/ativo", json={"ativo": False}, headers=joao).status_code == 404
    assert api.get(na_propriedade_dela, headers=joao).status_code == 404
    assert api.post(na_propriedade_dela, json=LOTE, headers=joao).status_code == 404
    assert api.get(alheio.replace(str(lote["id"]), "999999"), headers=joao).status_code == 404


def test_sem_token_responde_401(api: TestClient) -> None:
    assert api.get("/api/v1/properties/1/records").status_code == 401


def test_lote_grande_cria_os_animais_numa_so_transacao(
    api: TestClient, fazenda: tuple[dict[str, str], str], session: Session
) -> None:
    """Risco R8 do cronograma: um lote de 150 cabeças é criado de uma vez."""
    inicio = time.perf_counter()
    corpo = criar(api, fazenda, quantidade=150)
    duracao = time.perf_counter() - inicio

    assert corpo["cabecas_total"] == 150
    assert len(corpo["animais"]) == 150
    assert duracao < 2, f"cadastro de 150 cabeças levou {duracao:.2f} s"
