"""Fazenda de teste: "Fazenda da Baixada (Dados Fictícios para Teste)".

Cada conta nova recebe a sua própria cópia, criada em segundo plano logo após o cadastro, quando
FAZENDA_DE_TESTE_NO_CADASTRO está ligada. Assim quem entra pela primeira vez já vê todas as telas
com dados, e o que fizer na fazenda de teste não afeta outra conta (RNF05).

Os dados passam pelos endpoints da própria API, chamados em processo, então valem as mesmas
regras de negócio do uso normal. As datas são relativas ao dia da criação: a fazenda tem cerca
de um ano de histórico, vendas, custos pagos e a pagar, previstos e cotações.

Também pode ser criada para uma conta existente, a partir de backend/:

    python -m app.application.demo.fazenda_de_teste --email voce@exemplo.com
"""

import argparse
import json
import logging
import struct
import sys
import threading
import zlib
from contextvars import ContextVar
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.engine import make_url

from app.core.config import get_settings
from app.core.datas import hoje
from app.core.security import criar_token
from app.infrastructure.database.models import Propriedade, Usuario, UsuarioPropriedade
from app.infrastructure.database.session import SessionLocal

log = logging.getLogger("moschos.fazenda_de_teste")

NOME_DA_FAZENDA = "Fazenda da Baixada (Dados Fictícios para Teste)"
_hoje: ContextVar[date] = ContextVar("hoje_da_fazenda_de_teste")


class FalhaNaFazendaDeTeste(RuntimeError):
    """Uma chamada da API recusou os dados da fazenda de teste."""


def dia(dias_atras: int) -> str:
    return (_hoje.get() - timedelta(days=dias_atras)).isoformat()


def adiante(dias: int) -> str:
    return (_hoje.get() + timedelta(days=dias)).isoformat()


def png(largura: int, altura: int, cor_de_cima: tuple, cor_de_baixo: tuple, listras: bool) -> bytes:
    """Imagem PNG simples, sem dependências: um degradê, com linhas de "nota" se pedido."""
    linhas = []
    for y in range(altura):
        t = y / max(altura - 1, 1)
        cor = bytes(round(a + (b - a) * t) for a, b in zip(cor_de_cima, cor_de_baixo, strict=True))
        if listras and y % 24 in (0, 1) and 40 < y < altura - 40:
            linha = cor[:0]
            for x in range(largura):
                linha += b"\x8a\x8a\x8a" if 30 < x < largura - 30 else cor
        else:
            linha = cor * largura
        linhas.append(b"\x00" + linha)

    def bloco(tipo: bytes, dados: bytes) -> bytes:
        return (
            struct.pack(">I", len(dados))
            + tipo
            + dados
            + struct.pack(">I", zlib.crc32(tipo + dados) & 0xFFFFFFFF)
        )

    cabecalho = struct.pack(">IIBBBBB", largura, altura, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + bloco(b"IHDR", cabecalho)
        + bloco(b"IDAT", zlib.compress(b"".join(linhas), 9))
        + bloco(b"IEND", b"")
    )


class Api:
    """Chamadas autenticadas como o usuário dono da fazenda; para no primeiro erro."""

    def __init__(self, cliente: TestClient, usuario_id: int) -> None:
        self.cliente = cliente
        self.cabecalhos = {"Authorization": f"Bearer {criar_token(usuario_id, 'access')}"}
        self.base = ""

    def _checar(self, resposta, metodo: str, caminho: str) -> Any:
        if resposta.status_code >= 400:
            raise FalhaNaFazendaDeTeste(
                f"{metodo} {self.base}{caminho} -> {resposta.status_code}: {resposta.text}"
            )
        return resposta.json() if resposta.content else None

    def get(self, caminho: str, **params: Any) -> Any:
        r = self.cliente.get(self.base + caminho, params=params, headers=self.cabecalhos)
        return self._checar(r, "GET", caminho)

    def post(self, caminho: str, corpo: Any = None, **kwargs: Any) -> Any:
        r = self.cliente.post(self.base + caminho, json=corpo, headers=self.cabecalhos, **kwargs)
        return self._checar(r, "POST", caminho)

    def put(self, caminho: str, corpo: Any = None, **kwargs: Any) -> Any:
        r = self.cliente.put(self.base + caminho, json=corpo, headers=self.cabecalhos, **kwargs)
        return self._checar(r, "PUT", caminho)

    def patch(self, caminho: str, corpo: Any) -> Any:
        r = self.cliente.patch(self.base + caminho, json=corpo, headers=self.cabecalhos)
        return self._checar(r, "PATCH", caminho)


def preparar(email: str) -> int:
    """Confere o usuário e que a fazenda ainda não existe para ele. Devolve o id do usuário."""
    with SessionLocal() as db:
        usuario = db.scalar(select(Usuario).where(func.lower(Usuario.email) == email.lower()))
        if usuario is None:
            sys.exit(f"Nenhuma conta com o e-mail {email} neste banco. Cadastre-se no app antes.")
        ja_existe = db.scalar(
            select(Propriedade.id)
            .join(UsuarioPropriedade, UsuarioPropriedade.propriedade_id == Propriedade.id)
            .where(
                UsuarioPropriedade.usuario_id == usuario.id,
                Propriedade.nome == NOME_DA_FAZENDA,
                Propriedade.ativa.is_(True),
            )
        )
        if ja_existe:
            sys.exit(f"A conta já tem a fazenda de teste (id {ja_existe}). Nada foi criado.")
        return usuario.id


def criar_fazenda(api: Api) -> dict[str, Any]:
    fazenda = api.post(
        "/properties",
        {
            "nome": NOME_DA_FAZENDA,
            "municipio": "Montes Claros",
            "uf": "MG",
            "area_hectares": "480",
            "titular_nome": "Titular Fictício da Silva",
            "papel": "proprietario",
            "aceite_termo": True,
            "versao_termo": "1.0",
        },
    )
    fazenda_id = fazenda["id"] if "id" in fazenda else fazenda["propriedade"]["id"]
    api.base = f"/properties/{fazenda_id}"
    api.put(
        "/parametros",
        {
            "rendimento_carcaca_pct": "52",
            "praca_padrao": "Minas Gerais",
            "dias_alerta_vencimento": 7,
        },
    )
    capa = png(960, 540, (168, 205, 140), (62, 104, 58), listras=False)
    api.put("/cover", files={"foto": ("capa.png", capa, "image/png")})
    return {"id": fazenda_id}


def criar_pastos(api: Api) -> dict[str, int]:
    pastos = {
        "Pasto da Baixada": "60",
        "Pasto do Córrego": "45",
        "Pasto da Serra": "80",
        "Piquete Maternidade": "12",
        "Confinamento": "5",
    }
    ids = {
        nome: api.post("/pastures", {"nome": nome, "area_hectares": area})["id"]
        for nome, area in pastos.items()
    }
    antigo = api.post("/pastures", {"nome": "Pasto Velho (desativado)", "area_hectares": "20"})
    api.put(f"/pastures/{antigo['id']}/ativo", {"ativo": False})
    return ids


def criar_registro(api: Api, **dados: Any) -> dict[str, Any]:
    return api.post("/records", dados)


def preencher(api: Api, registro: dict[str, Any], ids: list[int], **dados: Any) -> None:
    api.patch(f"/records/{registro['id']}/animals", {"animais": ids, **dados})


def pesar(api: Api, registro_id: int, animal_id: int, pesos: list[tuple[int, float]]) -> None:
    for dias_atras, peso in pesos:
        api.post(
            f"/records/{registro_id}/animals/{animal_id}/weighings",
            {"data_pesagem": dia(dias_atras), "peso_kg": f"{peso:.1f}"},
        )


def criar_rebanho(api: Api, pastos: dict[str, int]) -> dict[str, dict[str, Any]]:
    r: dict[str, dict[str, Any]] = {}

    # 1. Engorda: comprado há 10 meses, pronto para venda e já vendido em parte.
    r["engorda"] = criar_registro(
        api,
        identificacao="Lote Nelore Engorda",
        data_formacao=dia(300),
        origem="aquisicao",
        custo_aquisicao="112000",
        modo_registro="lote",
        quantidade=40,
        peso_inicial_kg="300",
        observacao="Garrotes Nelore comprados em leilão (dados fictícios).",
    )
    ids = [a["id"] for a in r["engorda"]["animais"]]
    preencher(
        api,
        r["engorda"],
        ids[:28],
        sexo="macho",
        raca="Nelore",
        cor="Branca",
        pasto_id=pastos["Pasto da Baixada"],
    )
    preencher(
        api,
        r["engorda"],
        ids[28:],
        sexo="macho",
        raca="Nelore",
        cor="Branca",
        pasto_id=pastos["Confinamento"],
    )
    for i, animal_id in enumerate(ids[:10]):
        ganho = 0.55 + (i % 4) * 0.05
        pesar(
            api,
            r["engorda"]["id"],
            animal_id,
            [
                (240, 300 + 60 * ganho),
                (150, 300 + 150 * ganho),
                (60, 300 + 240 * ganho),
                (10, 300 + 290 * ganho),
            ],
        )
    api.put(f"/records/{r['engorda']['id']}/situacao", {"situacao_producao": "pronto_para_venda"})

    # 2. Angus cruzado: ciclo completo, todo vendido há pouco mais de um mês.
    r["angus"] = criar_registro(
        api,
        identificacao="Lote Angus Cruzado",
        data_formacao=dia(420),
        origem="aquisicao",
        custo_aquisicao="75000",
        modo_registro="lote",
        quantidade=25,
        peso_inicial_kg="280",
    )
    preencher(
        api,
        r["angus"],
        [a["id"] for a in r["angus"]["animais"]],
        sexo="macho",
        raca="Angus x Nelore",
        cor="Preta",
        pasto_id=pastos["Pasto do Córrego"],
    )

    # 3. Bezerros nascidos na fazenda, em produção, com uma morte.
    r["bezerros"] = criar_registro(
        api,
        identificacao="Bezerros Desmama",
        data_formacao=dia(200),
        origem="nascimento",
        modo_registro="lote",
        quantidade=30,
        peso_inicial_kg="35",
    )
    ids = [a["id"] for a in r["bezerros"]["animais"]]
    preencher(
        api,
        r["bezerros"],
        ids[:16],
        sexo="macho",
        raca="Nelore",
        data_nascimento=dia(205),
        nascimento_estimado=True,
        pasto_id=pastos["Pasto do Córrego"],
    )
    preencher(
        api,
        r["bezerros"],
        ids[16:],
        sexo="femea",
        raca="Nelore",
        data_nascimento=dia(205),
        nascimento_estimado=True,
        pasto_id=pastos["Pasto do Córrego"],
    )
    for animal_id in ids[:6]:
        pesar(api, r["bezerros"]["id"], animal_id, [(150, 80), (90, 135), (30, 185)])
    api.post(
        f"/records/{r['bezerros']['id']}/movements/write-offs",
        {
            "tipo": "morte",
            "data_movimentacao": dia(75),
            "quantidade": 1,
            "animais": [ids[-1]],
            "observacao": "Tristeza parasitária (fictício).",
        },
    )

    # 4. Novilhas de recria: entrada de mais animais, um descarte e uma baixa estornada.
    r["novilhas"] = criar_registro(
        api,
        identificacao="Novilhas Recria",
        data_formacao=dia(160),
        origem="aquisicao",
        custo_aquisicao="42000",
        modo_registro="lote",
        quantidade=20,
        peso_inicial_kg="220",
    )
    api.post(
        f"/records/{r['novilhas']['id']}/movements/entries",
        {
            "data_movimentacao": dia(95),
            "quantidade": 5,
            "custo_aquisicao": "11000",
            "observacao": "Reposição do lote.",
        },
    )
    detalhe = api.get(f"/records/{r['novilhas']['id']}")
    ids = [a["id"] for a in detalhe["animais"]]
    preencher(
        api,
        r["novilhas"],
        ids,
        sexo="femea",
        raca="Girolando",
        cor="Malhada",
        pasto_id=pastos["Pasto da Serra"],
    )
    api.post(
        f"/records/{r['novilhas']['id']}/movements/write-offs",
        {
            "tipo": "descarte",
            "data_movimentacao": dia(40),
            "quantidade": 1,
            "animais": [ids[3]],
            "observacao": "Problema de casco.",
        },
    )
    engano = api.post(
        f"/records/{r['novilhas']['id']}/movements/write-offs",
        {
            "tipo": "morte",
            "data_movimentacao": dia(20),
            "quantidade": 1,
            "animais": [ids[7]],
            "observacao": "Lançada por engano.",
        },
    )
    movimento_id = engano["id"] if isinstance(engano, dict) and "id" in engano else None
    if movimento_id is None:
        movimentos = api.get(f"/records/{r['novilhas']['id']}/movements")
        movimento_id = max(m["id"] for m in movimentos if m["tipo"] == "baixa_morte")
    api.post(f"/records/{r['novilhas']['id']}/movements/{movimento_id}/estorno")

    # 5 e 6. Animais individuais.
    r["touro"] = criar_registro(
        api,
        identificacao="Touro Imperador",
        data_formacao=dia(365),
        origem="aquisicao",
        custo_aquisicao="18500",
        modo_registro="individual",
        quantidade=1,
        peso_inicial_kg="720",
        animal={
            "nome": "Imperador",
            "brinco": "BX-001",
            "sexo": "macho",
            "raca": "Nelore PO",
            "cor": "Branca",
            "data_nascimento": dia(365 * 4),
            "pasto_id": pastos["Piquete Maternidade"],
            "observacao": "Reprodutor da fazenda (fictício).",
        },
    )
    pesar(
        api,
        r["touro"]["id"],
        r["touro"]["animais"][0]["id"],
        [(270, 745), (180, 760), (90, 778), (15, 790)],
    )
    r["vaca"] = criar_registro(
        api,
        identificacao="Vaca Mimosa",
        data_formacao=dia(900),
        origem="nascimento",
        modo_registro="individual",
        quantidade=1,
        peso_inicial_kg="32",
        animal={
            "nome": "Mimosa",
            "brinco": "BX-014",
            "sexo": "femea",
            "raca": "Gir",
            "cor": "Vermelha",
            "data_nascimento": dia(900),
            "pasto_id": pastos["Piquete Maternidade"],
        },
    )
    pesar(api, r["vaca"]["id"], r["vaca"]["animais"][0]["id"], [(200, 410), (100, 428), (5, 441)])

    # 7. Registro inativo, para ver o filtro de inativos.
    antigo = criar_registro(
        api,
        identificacao="Lote Antigo (inativo)",
        data_formacao=dia(600),
        origem="aquisicao",
        modo_registro="lote",
        quantidade=3,
        peso_inicial_kg="250",
    )
    api.put(f"/records/{antigo['id']}/ativo", {"ativo": False})
    return r


def categorias(api: Api) -> dict[str, int]:
    existentes = {c["nome"]: c["id"] for c in api.get("/categories")}
    for nome in ("Mão de obra", "Combustível"):
        if nome not in existentes:
            existentes[nome] = api.post("/categories", {"nome": nome})["id"]
    return existentes


def pago(dias_atras: int) -> dict[str, Any]:
    return {"situacao": "pago", "data_pagamento": dia(dias_atras)}


def a_pagar(vencimento: str) -> dict[str, Any]:
    return {"situacao": "a_pagar", "data_vencimento": vencimento}


def criar_custos(api: Api, reg: dict[str, dict[str, Any]], cat: dict[str, int]) -> None:
    engorda, angus, bezerros = reg["engorda"]["id"], reg["angus"]["id"], reg["bezerros"]["id"]
    novilhas, touro, vaca = reg["novilhas"]["id"], reg["touro"]["id"], reg["vaca"]["id"]

    def compra(dias_atras: int, fornecedor: str, itens: list[dict[str, Any]]) -> None:
        api.post(
            "/purchases", {"fornecedor": fornecedor, "data_compra": dia(dias_atras), "itens": itens}
        )

    def item(
        registro: int,
        categoria: str,
        descricao: str,
        valor: str,
        pagamento: dict | None = None,
        **extra: Any,
    ) -> dict[str, Any]:
        return {
            "registro_id": registro,
            "categoria_id": cat[categoria],
            "descricao": descricao,
            "valor": valor,
            "pagamento": pagamento,
            **extra,
        }

    # Angus: custos do ciclo, todos antes da venda total.
    for mes in range(13, 1, -1):
        d = mes * 30 + 5
        compra(
            d,
            "Agropecuária Fictícia Boa Terra",
            [
                item(angus, "Alimentação", "Ração de engorda", f"{3200 + mes * 40}", pago(d - 10)),
                item(angus, "Suplementos", "Sal mineral proteinado", "980", pago(d - 10)),
            ],
        )
    compra(
        320,
        "Veterinária Fictícia Saúde Animal",
        [item(angus, "Sanidade", "Vacina aftosa e clostridioses", "1450", pago(310))],
    )

    # Engorda, bezerros, novilhas e individuais: um ano de compras mensais.
    for mes in range(10, 0, -1):
        d = mes * 30
        compra(
            d,
            "Agropecuária Fictícia Boa Terra",
            [
                item(
                    engorda,
                    "Alimentação",
                    "Silagem e concentrado",
                    f"{4800 + mes * 55}",
                    pago(d - 5) if mes > 1 else a_pagar(adiante(4)),
                ),
                item(
                    engorda,
                    "Suplementos",
                    "Sal mineral proteinado",
                    "1320",
                    pago(d - 5) if mes > 1 else a_pagar(adiante(4)),
                ),
                item(bezerros, "Suplementos", "Creep feeding", "640", pago(d - 5)),
            ],
        )
        if mes <= 5:
            compra(
                d - 2,
                "Agropecuária Fictícia Boa Terra",
                [
                    item(
                        novilhas,
                        "Alimentação",
                        "Ração de recria",
                        f"{1850 + mes * 30}",
                        pago(d - 7) if mes > 2 else a_pagar(adiante(10 - mes)),
                    ),
                ],
            )
    compra(
        250,
        "Veterinária Fictícia Saúde Animal",
        [
            item(engorda, "Sanidade", "Vermífugo e carrapaticida", "2100", pago(245)),
            item(bezerros, "Sanidade", "Vacina brucelose (fêmeas)", "520", pago(245)),
        ],
    )
    compra(
        120,
        "Veterinária Fictícia Saúde Animal",
        [
            item(novilhas, "Sanidade", "Exame andrológico e vacinas", "1380", pago(110)),
            item(touro, "Sanidade", "Exame andrológico do touro", "650", pago(110)),
        ],
    )
    compra(
        45,
        "Posto Fictício Estrada Real",
        [item(engorda, "Combustível", "Diesel do trator", "1890", pago(40))],
    )
    compra(
        18,
        "Oficina Fictícia do Zé",
        [item(engorda, "Manutenção", "Conserto do cocho e da cerca", "2350", a_pagar(dia(3)))],
    )
    compra(
        8,
        "Veterinária Fictícia Saúde Animal",
        [item(vaca, "Sanidade", "Medicamento para mastite", "310", a_pagar(adiante(2)))],
    )
    compra(
        3,
        "Agropecuária Fictícia Boa Terra",
        [item(touro, "Alimentação", "Ração para reprodutor", "780")],
    )

    # Recorrências: a compra se repete e gera o próximo previsto.
    compra(
        25,
        "Vaqueiro Fictício João",
        [
            item(
                engorda,
                "Mão de obra",
                "Diária do vaqueiro",
                "2400",
                pago(24),
                recorrencia={"periodicidade": "mensal"},
            ),
        ],
    )
    compra(
        55,
        "Fazenda Vizinha Fictícia",
        [
            item(
                novilhas,
                "Locação",
                "Arrendamento do Pasto da Serra",
                "3600",
                pago(50),
                recorrencia={"periodicidade": "trimestral"},
            ),
        ],
    )

    # Previstos: compras futuras que ainda não contam no custo.
    api.post(
        "/planned-costs",
        {
            "registro_id": bezerros,
            "categoria_id": cat["Sanidade"],
            "descricao": "Vacinação de reforço",
            "valor": "890",
            "data_prevista": adiante(12),
            "fornecedor": "Veterinária Fictícia Saúde Animal",
        },
    )
    api.post(
        "/planned-costs",
        {
            "registro_id": engorda,
            "categoria_id": cat["Alimentação"],
            "descricao": "Compra de milho para o confinamento",
            "valor": "7600",
            "data_prevista": adiante(35),
            "fornecedor": "Agropecuária Fictícia Boa Terra",
        },
    )
    api.post(
        "/planned-costs",
        {
            "registro_id": novilhas,
            "categoria_id": cat["Suplementos"],
            "descricao": "Sal mineral da seca",
            "valor": "1150",
            "data_prevista": adiante(20),
            "periodicidade": "bimestral",
        },
    )


def criar_notas(api: Api, reg: dict[str, dict[str, Any]], cat: dict[str, int]) -> None:
    foto = png(600, 800, (250, 248, 240), (236, 232, 220), listras=True)
    notas = [
        (
            "Agropecuária Fictícia Boa Terra",
            "NF-000123",
            140,
            [(reg["engorda"]["id"], "Alimentação", "Núcleo mineral (nota)", "2760.00")],
        ),
        (
            "Veterinária Fictícia Saúde Animal",
            "NF-004581",
            65,
            [
                (reg["bezerros"]["id"], "Sanidade", "Antibiótico (nota)", "430.00"),
                (reg["novilhas"]["id"], "Sanidade", "Ivermectina (nota)", "615.50"),
            ],
        ),
        (
            "Casa Fictícia do Fazendeiro",
            "NF-118",
            12,
            [(reg["touro"]["id"], "Manutenção", "Arame e grampos (nota)", "389.90")],
        ),
    ]
    for fornecedor, numero, dias_atras, itens in notas:
        total = sum(Decimal(v) for *_, v in itens)
        dados = {
            "fornecedor": fornecedor,
            "numero_documento": numero,
            "data_compra": dia(dias_atras),
            "valor_total": str(total),
            "itens": [
                {
                    "registro_id": r,
                    "categoria_id": cat[c],
                    "descricao": d,
                    "valor": v,
                    "pagamento": pago(dias_atras),
                }
                for r, c, d, v in itens
            ],
        }
        api.post(
            "/invoices",
            files={"foto": (f"{numero}.png", foto, "image/png")},
            data={"dados": json.dumps(dados)},
        )


def criar_cotacoes(api: Api) -> None:
    for semana in range(20, -1, -1):
        base = 298 + (20 - semana) * 1.4 + (3 if semana % 3 == 0 else -1.5 if semana % 2 else 0)
        data = dia(semana * 7)
        api.post(
            "/quotes",
            {
                "data_cotacao": data,
                "praca": "Minas Gerais",
                "valor_arroba": f"{base:.2f}",
                "fonte": "Cotação fictícia",
            },
        )
        if semana % 2 == 0:
            api.post(
                "/quotes",
                {
                    "data_cotacao": data,
                    "praca": "Minas Gerais",
                    "sub_praca": "Triângulo Mineiro",
                    "valor_arroba": f"{base + 4.5:.2f}",
                    "fonte": "Cotação fictícia",
                },
            )
        if semana % 4 == 0:
            api.post(
                "/quotes",
                {
                    "data_cotacao": data,
                    "praca": "São Paulo",
                    "valor_arroba": f"{base + 9:.2f}",
                    "fonte": "Cotação fictícia",
                },
            )


def criar_vendas(api: Api, reg: dict[str, dict[str, Any]]) -> None:
    angus = reg["angus"]["id"]
    api.post(
        f"/records/{angus}/sales",
        {
            "data_venda": dia(38),
            "quantidade": 25,
            "preco_arroba": "312.50",
            "peso_vivo_kg": str(25 * 545),
            "comprador": "Frigorífico Fictício Vale Verde",
            "despesas": "3800",
            "despesas_descricao": "Frete e comissão",
            "observacao": "Venda do lote inteiro (fictícia).",
        },
    )
    engorda = reg["engorda"]["id"]
    animais = [a["id"] for a in api.get(f"/records/{engorda}")["animais"]]
    vendidos = animais[28:40]
    api.post(
        f"/records/{engorda}/sales",
        {
            "data_venda": dia(9),
            "quantidade": 12,
            "preco_arroba": "318.00",
            "peso_vivo_kg": str(12 * 560),
            "comprador": "Frigorífico Fictício Vale Verde",
            "despesas": "1650",
            "despesas_descricao": "Frete",
            "animais": vendidos,
        },
    )
    # Venda lançada e estornada, para aparecer no histórico.
    estornada = api.post(
        f"/records/{engorda}/sales",
        {
            "data_venda": dia(4),
            "quantidade": 2,
            "preco_arroba": "305.00",
            "peso_vivo_kg": "1080",
            "comprador": "Açougue Fictício Central",
            "animais": animais[:2],
        },
    )
    api.post(
        f"/sales/{estornada['id']}/estorno", {"justificativa": "Comprador desistiu da compra."}
    )


def criar_fazenda_de_teste(usuario_id: int) -> int:
    """Cria a fazenda de teste para o usuário e devolve o id. Levanta FalhaNaFazendaDeTeste."""
    from app.main import (
        app,  # aqui, e não no topo: app.main importa as rotas, que importam este módulo
    )

    _hoje.set(hoje())
    # Sem o "with", o TestClient não roda o ciclo de vida do app, que já está no ar.
    api = Api(TestClient(app), usuario_id)
    fazenda = criar_fazenda(api)
    pastos = criar_pastos(api)
    rebanho = criar_rebanho(api, pastos)
    cat = categorias(api)
    criar_cotacoes(api)
    criar_custos(api, rebanho, cat)
    criar_notas(api, rebanho, cat)
    criar_vendas(api, rebanho)
    return fazenda["id"]


# Contas com a fazenda de teste sendo montada, para a tela mostrar a espera. Fica na memória do
# processo: a API roda num processo só (Render gratuita). Se ele reiniciar no meio, a marca some.
_em_criacao: set[int] = set()
_trava = threading.Lock()


def agendar_no_cadastro(usuario_id: int) -> None:
    """Marca a conta antes da resposta do cadastro, para a primeira consulta já ver a espera."""
    with _trava:
        _em_criacao.add(usuario_id)


def em_criacao(usuario_id: int) -> bool:
    with _trava:
        return usuario_id in _em_criacao


def criar_no_cadastro(usuario_id: int) -> None:
    """Tarefa em segundo plano do cadastro: a falha é registrada e não afeta a conta."""
    try:
        fazenda_id = criar_fazenda_de_teste(usuario_id)
    except Exception:
        log.exception("Falha ao criar a fazenda de teste do usuário %s.", usuario_id)
    else:
        log.info("Fazenda de teste %s criada para o usuário %s.", fazenda_id, usuario_id)
    finally:
        with _trava:
            _em_criacao.discard(usuario_id)


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--email", required=True, help="E-mail da conta que será a proprietária da fazenda."
    )
    args = parser.parse_args()

    config = get_settings()
    destino = make_url(config.database_url)
    print(f"Banco: {destino.host}/{destino.database} · fotos: {config.photo_storage}")

    usuario_id = preparar(args.email)
    try:
        fazenda_id = criar_fazenda_de_teste(usuario_id)
    except FalhaNaFazendaDeTeste as erro:
        sys.exit(f"Falhou: {erro}")
    print(f"Pronto: {NOME_DA_FAZENDA} (id {fazenda_id}) criada para {args.email}.")


if __name__ == "__main__":
    main()
