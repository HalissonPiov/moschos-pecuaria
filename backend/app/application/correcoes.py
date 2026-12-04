"""Correção justificada (RN05; A13): exige a justificativa e grava a correção.

Usado pelos casos de uso de custos e de vendas quando o registro foi todo vendido. A correção
é gravada na mesma transação da mudança, com os valores de antes.
"""

from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.application.erros import Conflito, NaoEncontrado
from app.domain.correcoes.regras import (
    Acao,
    Entidade,
    JustificativaObrigatoria,
    justificativa_valida,
)
from app.infrastructure.database.models import CorrecaoJustificada
from app.infrastructure.repositories.correcoes import CorrecaoDetalhada, CorrecaoRepository
from app.infrastructure.repositories.registros import RegistroRepository, RegistroResumo


def exigir_justificativa(resumo: RegistroResumo, justificativa: str | None) -> str | None:
    """A justificativa válida em registro vendido por inteiro; `None` fora da venda total."""
    try:
        return justificativa_valida(resumo.status, justificativa)
    except JustificativaObrigatoria as erro:
        raise Conflito(
            "justificativa",
            f"{resumo.registro.identificacao} foi todo vendido: para mudar, informe o motivo "
            f"da correção (RN05). {erro}",
        ) from None


def _json(valor: Any) -> Any:
    if isinstance(valor, Decimal):
        return str(valor)
    if isinstance(valor, date):
        return valor.isoformat()
    return valor


def registrar_correcao(
    session: Session,
    *,
    propriedade_id: int,
    usuario_id: int,
    entidade: Entidade,
    entidade_id: int,
    acao: Acao,
    justificativa: str,
    anteriores: dict[str, Any] | None,
) -> None:
    """Grava quem, quando, o quê e os valores de antes; o commit é do caso de uso."""
    dados = {"acao": acao.value}
    if anteriores is not None:
        dados["valores"] = {chave: _json(valor) for chave, valor in anteriores.items()}  # type: ignore[assignment]
    session.add(
        CorrecaoJustificada(
            propriedade_id=propriedade_id,
            usuario_id=usuario_id,
            entidade=entidade.value,
            entidade_id=entidade_id,
            justificativa=justificativa,
            dados_anteriores=dados,
        )
    )


def listar_correcoes(
    session: Session, propriedade_id: int, registro_id: int
) -> list[CorrecaoDetalhada]:
    if RegistroRepository(session).obter(propriedade_id, registro_id) is None:
        raise NaoEncontrado("Lote ou animal não encontrado.")
    return CorrecaoRepository(session).listar_do_registro(propriedade_id, registro_id)
