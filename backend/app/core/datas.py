"""Data de negócio ("hoje") no fuso do produtor.

As regras de data (compra não futura, previsto futuro, vencimentos, Resumo do mês)
dependem do dia do calendário de quem usa o sistema, não do dia em UTC: depois das
21h de Brasília o UTC já está no dia seguinte. Timestamps de registro (``criado_em``,
``estornado_em`` etc.) continuam em UTC (``timestamptz``).
"""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from app.core.config import get_settings


def fuso_do_negocio() -> ZoneInfo:
    return ZoneInfo(get_settings().fuso_horario)


def hoje(agora: datetime | None = None) -> date:
    """O dia de ``agora`` (padrão: o instante atual) no fuso configurado (America/Sao_Paulo)."""
    fuso = fuso_do_negocio()
    return agora.astimezone(fuso).date() if agora is not None else datetime.now(fuso).date()
