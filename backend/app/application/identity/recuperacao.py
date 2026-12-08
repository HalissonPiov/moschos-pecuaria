"""Recuperação de senha por link de uso único com prazo (RF02).

O token é aleatório e só o hash SHA-256 fica no banco (o token tem entropia alta, então um hash
rápido basta). O pedido responde sempre igual, exista ou não a conta, para não revelar quem
tem cadastro.
"""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import gerar_hash_senha
from app.domain.identity.regras import normalizar_email
from app.infrastructure.database.models import RecuperacaoSenha
from app.infrastructure.repositories.usuarios import UsuarioRepository

# Um novo pedido para a mesma conta só vale depois deste intervalo (evita encher a caixa de e-mail).
INTERVALO_ENTRE_PEDIDOS = timedelta(seconds=60)


class LinkInvalido(Exception):
    """Token inexistente, expirado ou já usado: a resposta é a mesma."""


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def pedir_redefinicao(session: Session, email: str) -> tuple[str, str] | None:
    """Cria o link e devolve (nome, token) para o envio; None se não há o que enviar."""
    usuario = UsuarioRepository(session).por_email(normalizar_email(email))
    if usuario is None or not usuario.ativo:
        return None
    agora = datetime.now(UTC)
    recente = session.scalar(
        select(RecuperacaoSenha.id).where(
            RecuperacaoSenha.usuario_id == usuario.id,
            RecuperacaoSenha.criado_em > agora - INTERVALO_ENTRE_PEDIDOS,
        )
    )
    if recente is not None:
        return None
    # Só o link mais novo vale: os anteriores ainda abertos são encerrados.
    session.execute(
        update(RecuperacaoSenha)
        .where(RecuperacaoSenha.usuario_id == usuario.id, RecuperacaoSenha.usado_em.is_(None))
        .values(usado_em=agora)
    )
    token = secrets.token_urlsafe(32)
    session.add(
        RecuperacaoSenha(
            usuario_id=usuario.id,
            token_hash=_hash(token),
            expira_em=agora + timedelta(minutes=get_settings().reset_token_minutes),
        )
    )
    session.commit()
    return usuario.nome, token


def redefinir_senha(session: Session, token: str, nova_senha: str) -> None:
    pedido = session.scalar(
        select(RecuperacaoSenha).where(RecuperacaoSenha.token_hash == _hash(token))
    )
    agora = datetime.now(UTC)
    if pedido is None or pedido.usado_em is not None or pedido.expira_em <= agora:
        raise LinkInvalido
    usuario = UsuarioRepository(session).por_id(pedido.usuario_id)
    if usuario is None or not usuario.ativo:
        raise LinkInvalido
    usuario.senha_hash = gerar_hash_senha(nova_senha)
    session.execute(
        update(RecuperacaoSenha)
        .where(RecuperacaoSenha.usuario_id == usuario.id, RecuperacaoSenha.usado_em.is_(None))
        .values(usado_em=agora)
    )
    session.commit()


def montar_email(nome: str, token: str) -> tuple[str, str]:
    """Assunto e texto do e-mail com o link de redefinição."""
    config = get_settings()
    link = f"{config.public_url.rstrip('/')}/entrar?tela=new-password&token={token}"
    texto = (
        f"Olá, {nome.split()[0]}.\n\n"
        "Recebemos um pedido para redefinir a senha da sua conta no Mo$chos Pecuária. "
        f"Abra o link abaixo para escolher uma nova senha. Ele vale por {config.reset_token_minutes} "
        "minutos e só pode ser usado uma vez:\n\n"
        f"{link}\n\n"
        "Se não foi você, ignore este e-mail: a sua senha continua a mesma.\n"
    )
    return "Redefinir a sua senha", texto
