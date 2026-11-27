"""Regras do registro de estoque (RF03 a RF05, RN01 a RN03, ADR 0003)."""

from enum import StrEnum

from app.domain.herd.enums import ModoRegistro, SituacaoProducao

# Limite de cabeças por cadastro: cada cabeça vira uma linha em animal (RN01).
MAX_CABECAS_POR_REGISTRO = 2000


class StatusRegistro(StrEnum):
    """Status exibido (RN02 e premissa "Encerrado"). Só a decisão do produtor é gravada."""

    EM_PRODUCAO = "em_producao"
    PRONTO_PARA_VENDA = "pronto_para_venda"
    PARCIALMENTE_VENDIDO = "parcialmente_vendido"
    VENDIDO = "vendido"
    ENCERRADO = "encerrado"


class SituacaoAnimal(StrEnum):
    EM_ESTOQUE = "em_estoque"
    VENDIDO = "vendido"
    BAIXADO_MORTE = "baixado_morte"
    BAIXADO_DESCARTE = "baixado_descarte"


def status_do_registro(saldo: int, tem_venda: bool, situacao: SituacaoProducao) -> StatusRegistro:
    """Tabela da ADR 0003: o status vem do saldo e da existência de venda não estornada."""
    if tem_venda:
        return StatusRegistro.VENDIDO if saldo == 0 else StatusRegistro.PARCIALMENTE_VENDIDO
    if saldo == 0:
        return StatusRegistro.ENCERRADO
    return StatusRegistro(situacao.value)


def status_manual(status: StatusRegistro) -> bool:
    """O produtor só decide entre "Em produção" e "Pronto para venda" (RN02)."""
    return status in (StatusRegistro.EM_PRODUCAO, StatusRegistro.PRONTO_PARA_VENDA)


def erro_de_quantidade(modo: ModoRegistro, quantidade: int) -> str | None:
    """RN01: o individual tem um animal; o lote, um animal por cabeça (pelo menos 2)."""
    if modo is ModoRegistro.INDIVIDUAL:
        return None if quantidade == 1 else "Um registro individual tem exatamente 1 animal."
    if quantidade < 2:
        return "Um lote precisa ter pelo menos 2 cabeças."
    if quantidade > MAX_CABECAS_POR_REGISTRO:
        return f"Um lote pode ter no máximo {MAX_CABECAS_POR_REGISTRO} cabeças por cadastro."
    return None
