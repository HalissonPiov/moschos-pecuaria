"""Correção justificada (RN05; A13).

Depois da venda total, custos e vendas do registro só mudam com uma justificativa, e cada
correção guarda quem fez, quando, o que mudou e os valores anteriores. Fora da venda total
nada muda: editar e estornar seguem sem justificativa.
"""

from enum import StrEnum

from app.domain.herd.regras import StatusRegistro

JUSTIFICATIVA_MINIMA = 10


class Entidade(StrEnum):
    CUSTO = "custo"
    VENDA = "venda"


class Acao(StrEnum):
    LANCAMENTO = "lancamento"
    """Custo novo em registro vendido por inteiro (decidido em 04/12)."""
    EDICAO = "edicao"
    ESTORNO = "estorno"


class JustificativaObrigatoria(ValueError):
    pass


def exige_justificativa(status: StatusRegistro) -> bool:
    """RN05: só a venda total trava custos e vendas."""
    return status is StatusRegistro.VENDIDO


def justificativa_valida(status: StatusRegistro, justificativa: str | None) -> str | None:
    """A justificativa limpa, quando o registro foi todo vendido; fora disso, nenhuma.

    Levanta `JustificativaObrigatoria` se o registro foi todo vendido e o texto tem menos de
    `JUSTIFICATIVA_MINIMA` caracteres.
    """
    if not exige_justificativa(status):
        return None
    texto = (justificativa or "").strip()
    if len(texto) < JUSTIFICATIVA_MINIMA:
        raise JustificativaObrigatoria(
            f"Explique a correção em pelo menos {JUSTIFICATIVA_MINIMA} caracteres."
        )
    return texto
