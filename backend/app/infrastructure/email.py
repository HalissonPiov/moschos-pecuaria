"""Envio de e-mail (RF02).

Ordem de escolha: Brevo (BREVO_API_KEY, por HTTPS, funciona em hospedagens que bloqueiam
as portas SMTP), depois SMTP (SMTP_HOST). Sem nenhum dos dois nada sai: o texto vai para o
log do servidor, o que basta para desenvolver e demonstrar a recuperação de senha.
"""

import json
import logging
import smtplib
import urllib.error
import urllib.request
from email.message import EmailMessage
from email.utils import parseaddr

from app.core.config import get_settings

log = logging.getLogger("moschos.email")

BREVO_URL = "https://api.brevo.com/v3/smtp/email"


def enviar_email(para: str, assunto: str, texto: str) -> None:
    """Envia um e-mail de texto. Falha de envio é registrada, nunca levantada: quem chama
    (tarefa em segundo plano) não tem a quem responder."""
    config = get_settings()
    if config.brevo_api_key:
        _enviar_pelo_brevo(para, assunto, texto)
        return
    if not config.smtp_host:
        log.warning(
            "Envio de e-mail não configurado; e-mail para %s não enviado.\n%s\n%s",
            para,
            assunto,
            texto,
        )
        return
    mensagem = EmailMessage()
    mensagem["From"] = config.smtp_from
    mensagem["To"] = para
    mensagem["Subject"] = assunto
    mensagem.set_content(texto)
    try:
        with smtplib.SMTP(config.smtp_host, config.smtp_port, timeout=15) as servidor:
            if config.smtp_starttls:
                servidor.starttls()
            if config.smtp_user and config.smtp_password:
                servidor.login(config.smtp_user, config.smtp_password)
            servidor.send_message(mensagem)
    except (OSError, smtplib.SMTPException):
        log.exception("Falha ao enviar o e-mail para %s.", para)


def _enviar_pelo_brevo(para: str, assunto: str, texto: str) -> None:
    config = get_settings()
    nome, endereco = parseaddr(config.smtp_from)
    remetente = {"email": endereco}
    if nome:
        remetente["name"] = nome
    corpo = json.dumps(
        {
            "sender": remetente,
            "to": [{"email": para}],
            "subject": assunto,
            "textContent": texto,
        }
    ).encode()
    pedido = urllib.request.Request(
        BREVO_URL,
        data=corpo,
        method="POST",
        headers={
            "api-key": config.brevo_api_key,
            "Content-Type": "application/json",
            "User-Agent": "moschos-pecuaria",
        },
    )
    try:
        with urllib.request.urlopen(pedido, timeout=15):
            pass
    except urllib.error.HTTPError as erro:
        log.error(
            "Brevo recusou o e-mail para %s: HTTP %s %s",
            para,
            erro.code,
            erro.read().decode(errors="replace"),
        )
    except OSError:
        log.exception("Falha ao enviar o e-mail para %s pelo Brevo.", para)
