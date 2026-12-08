"""Recuperação de senha por link de uso único com prazo (RF02)."""

import io
import json
import logging
import re
import smtplib
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta
from typing import Self

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.infrastructure.database.models import RecuperacaoSenha, Usuario
from app.infrastructure.email import enviar_email

pytestmark = pytest.mark.db

CONTA = {"nome": "João Batista", "email": "joao@exemplo.com", "senha": "pasto-verde-2026"}
NOVA_SENHA = "capim-novo-2027"


@pytest.fixture(autouse=True)
def log_do_email_ligado() -> None:
    """O fileConfig do Alembic (migrations dos testes) desliga loggers já criados."""
    logging.getLogger("moschos.email").disabled = False


@pytest.fixture
def enviados(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, str]]:
    """Troca o envio de e-mail por uma lista, para ler o link sem SMTP."""
    caixa: list[dict[str, str]] = []
    monkeypatch.setattr(
        "app.api.endpoints.auth.enviar_email",
        lambda para, assunto, texto: caixa.append(
            {"para": para, "assunto": assunto, "texto": texto}
        ),
    )
    return caixa


def token_do_email(email: dict[str, str]) -> str:
    achado = re.search(r"entrar\?tela=new-password&token=([\w-]+)", email["texto"])
    assert achado is not None
    return achado.group(1)


def cadastrar(api: TestClient) -> None:
    assert api.post("/auth/register", json=CONTA).status_code == 201


def pedir(api: TestClient, email: str = CONTA["email"]):
    return api.post("/auth/forgot-password", json={"email": email})


def redefinir(api: TestClient, token: str, senha: str = NOVA_SENHA):
    return api.post("/auth/reset-password", json={"token": token, "senha": senha})


def entrar(api: TestClient, senha: str):
    return api.post("/auth/login", json={"email": CONTA["email"], "senha": senha})


def test_pedido_envia_o_link_e_a_nova_senha_vale(
    api: TestClient, enviados: list[dict[str, str]]
) -> None:
    cadastrar(api)

    resposta = pedir(api, "  JOAO@exemplo.com ")

    assert resposta.status_code == 202
    assert len(enviados) == 1
    email = enviados[0]
    assert email["para"].lower() == CONTA["email"]
    assert "/entrar?tela=new-password&token=" in email["texto"]
    assert "60 minutos" in email["texto"]
    assert redefinir(api, token_do_email(email)).status_code == 204
    assert entrar(api, NOVA_SENHA).status_code == 200
    assert entrar(api, CONTA["senha"]).status_code == 401


def test_o_banco_guarda_so_o_hash_do_token(
    api: TestClient, session: Session, enviados: list[dict[str, str]]
) -> None:
    cadastrar(api)
    pedir(api)

    token = token_do_email(enviados[0])
    pedido = session.scalars(select(RecuperacaoSenha)).one()

    assert token not in pedido.token_hash
    assert len(pedido.token_hash) == 64
    assert pedido.usado_em is None
    assert pedido.expira_em > datetime.now(UTC) + timedelta(minutes=59)


def test_conta_inexistente_ou_inativa_recebe_a_mesma_resposta_e_nada_e_enviado(
    api: TestClient, session: Session, enviados: list[dict[str, str]]
) -> None:
    cadastrar(api)
    existente = pedir(api)
    enviados.clear()
    session.execute(update(Usuario).values(ativo=False))
    session.execute(RecuperacaoSenha.__table__.delete())

    inativa = pedir(api)
    inexistente = pedir(api, "ninguem@exemplo.com")

    assert existente.json() == inativa.json() == inexistente.json()
    assert inativa.status_code == inexistente.status_code == 202
    assert enviados == []


def test_link_usado_expirado_ou_inventado_e_recusado(
    api: TestClient, session: Session, enviados: list[dict[str, str]]
) -> None:
    cadastrar(api)
    pedir(api)
    token = token_do_email(enviados[0])

    assert redefinir(api, token).status_code == 204
    reutilizado = redefinir(api, token, "outra-senha-2028")
    assert reutilizado.status_code == 400
    assert reutilizado.json()["detail"] == "Este link expirou ou já foi usado. Peça um novo link."
    assert entrar(api, NOVA_SENHA).status_code == 200

    session.execute(RecuperacaoSenha.__table__.delete())
    pedir(api)
    session.execute(
        update(RecuperacaoSenha).values(expira_em=datetime.now(UTC) - timedelta(seconds=1))
    )
    assert redefinir(api, token_do_email(enviados[1])).status_code == 400
    assert redefinir(api, "token-que-nunca-existiu").status_code == 400


def test_senha_curta_e_recusada_e_nao_gasta_o_link(
    api: TestClient, enviados: list[dict[str, str]]
) -> None:
    cadastrar(api)
    pedir(api)
    token = token_do_email(enviados[0])

    assert redefinir(api, token, "curta").status_code == 422
    assert redefinir(api, token).status_code == 204


def test_novo_pedido_encerra_o_link_anterior_e_respeita_o_intervalo(
    api: TestClient, session: Session, enviados: list[dict[str, str]]
) -> None:
    cadastrar(api)
    pedir(api)
    pedir(api)  # dentro do intervalo: não envia outro e-mail
    assert len(enviados) == 1

    session.execute(
        update(RecuperacaoSenha).values(criado_em=datetime.now(UTC) - timedelta(minutes=5))
    )
    pedir(api)

    assert len(enviados) == 2
    assert redefinir(api, token_do_email(enviados[0])).status_code == 400
    assert redefinir(api, token_do_email(enviados[1])).status_code == 204


def test_email_invalido_e_422(api: TestClient) -> None:
    assert api.post("/auth/forgot-password", json={"email": "sem-arroba"}).status_code == 422


def test_sem_smtp_o_email_vai_para_o_log(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(get_settings(), "brevo_api_key", None)
    monkeypatch.setattr(get_settings(), "smtp_host", None)

    with caplog.at_level(logging.WARNING, logger="moschos.email"):
        enviar_email("ana@exemplo.com", "Assunto", "corpo com link")

    assert "Envio de e-mail não configurado" in caplog.text
    assert "corpo com link" in caplog.text


def test_com_smtp_envia_pela_porta_configurada(monkeypatch: pytest.MonkeyPatch) -> None:
    chamadas: list[tuple] = []

    class FalsoSmtp:
        def __init__(self, host: str, port: int, timeout: int) -> None:
            chamadas.append(("conecta", host, port))

        def __enter__(self) -> Self:
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def starttls(self) -> None:
            chamadas.append(("starttls",))

        def login(self, usuario: str, senha: str) -> None:
            chamadas.append(("login", usuario))

        def send_message(self, mensagem) -> None:
            chamadas.append(("envia", mensagem["To"], mensagem["Subject"]))

    config = get_settings()
    monkeypatch.setattr(config, "brevo_api_key", None)
    monkeypatch.setattr(config, "smtp_host", "smtp.exemplo.com")
    monkeypatch.setattr(config, "smtp_user", "usuario")
    monkeypatch.setattr(config, "smtp_password", "segredo")
    monkeypatch.setattr(smtplib, "SMTP", FalsoSmtp)

    enviar_email("ana@exemplo.com", "Redefinir", "texto")

    assert chamadas == [
        ("conecta", "smtp.exemplo.com", 587),
        ("starttls",),
        ("login", "usuario"),
        ("envia", "ana@exemplo.com", "Redefinir"),
    ]


def test_falha_no_smtp_e_registrada_sem_derrubar_quem_chama(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def quebra(*args: object, **kwargs: object):
        raise OSError("sem rede")

    monkeypatch.setattr(get_settings(), "brevo_api_key", None)
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.exemplo.com")
    monkeypatch.setattr(smtplib, "SMTP", quebra)

    with caplog.at_level(logging.ERROR, logger="moschos.email"):
        enviar_email("ana@exemplo.com", "Redefinir", "texto")

    assert "Falha ao enviar o e-mail" in caplog.text


def test_com_brevo_envia_por_https_e_nao_usa_smtp(monkeypatch: pytest.MonkeyPatch) -> None:
    pedidos: list = []

    class Resposta:
        def __enter__(self) -> Self:
            return self

        def __exit__(self, *args: object) -> None:
            return None

    def abre(pedido, timeout: int):
        pedidos.append(pedido)
        return Resposta()

    config = get_settings()
    monkeypatch.setattr(config, "brevo_api_key", "chave-brevo")
    monkeypatch.setattr(config, "smtp_host", "smtp.exemplo.com")
    monkeypatch.setattr(urllib.request, "urlopen", abre)
    monkeypatch.setattr(smtplib, "SMTP", lambda *a, **k: pytest.fail("não devia usar SMTP"))

    enviar_email("ana@exemplo.com", "Redefinir", "texto com link")

    [pedido] = pedidos
    assert pedido.full_url == "https://api.brevo.com/v3/smtp/email"
    assert pedido.get_header("Api-key") == "chave-brevo"
    corpo = json.loads(pedido.data)
    assert corpo["to"] == [{"email": "ana@exemplo.com"}]
    assert corpo["subject"] == "Redefinir"
    assert corpo["textContent"] == "texto com link"
    assert corpo["sender"]["email"]


def test_falha_no_brevo_e_registrada_sem_derrubar_quem_chama(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def recusa(pedido, timeout: int):
        raise urllib.error.HTTPError(
            pedido.full_url, 403, "Forbidden", {}, io.BytesIO(b'{"message":"dominio"}')
        )

    monkeypatch.setattr(get_settings(), "brevo_api_key", "chave-brevo")
    monkeypatch.setattr(urllib.request, "urlopen", recusa)

    with caplog.at_level(logging.ERROR, logger="moschos.email"):
        enviar_email("ana@exemplo.com", "Redefinir", "texto")

    assert "Brevo recusou" in caplog.text
    assert "403" in caplog.text
