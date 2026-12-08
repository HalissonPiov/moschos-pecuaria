"""Relatórios de custos e margens por registro e por período (RF30)."""

from datetime import date
from enum import StrEnum
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import CurrentMembership, DbSession
from app.api.erros import executar
from app.api.schemas.reports import RelatorioOut
from app.application.reports.exportacao import nome_do_arquivo, para_csv, para_pdf
from app.application.reports.relatorios import TipoRelatorio, gerar_relatorio
from app.core.datas import hoje

router = APIRouter(prefix="/properties/{property_id}")


class Formato(StrEnum):
    JSON = "json"
    CSV = "csv"
    PDF = "pdf"


@router.get(
    "/reports",
    summary="Relatório de custos ou de margens por registro, em tela, CSV ou PDF (RF30)",
    response_model=RelatorioOut,
    responses={
        200: {
            "content": {"text/csv": {}, "application/pdf": {}},
            "description": "JSON (prévia), CSV ou PDF, conforme `formato`.",
        }
    },
)
def get_report(
    membro: CurrentMembership,
    db: DbSession,
    tipo: TipoRelatorio,
    de: date,
    ate: date,
    registro_id: Annotated[int | None, Query(gt=0)] = None,
    formato: Formato = Formato.JSON,
):
    dia = hoje()
    relatorio = executar(
        lambda: gerar_relatorio(db, membro.propriedade.id, tipo, de, ate, registro_id, dia)
    )
    if formato is Formato.CSV:
        conteudo, tipo_midia, extensao = para_csv(relatorio), "text/csv; charset=utf-8", "csv"
    elif formato is Formato.PDF:
        conteudo = para_pdf(relatorio, membro.propriedade.nome, dia.strftime("%d/%m/%Y"))
        tipo_midia, extensao = "application/pdf", "pdf"
    else:
        return RelatorioOut.de_relatorio(relatorio)
    return Response(
        conteudo,
        media_type=tipo_midia,
        headers={
            "Content-Disposition": f'attachment; filename="{nome_do_arquivo(relatorio, extensao)}"'
        },
    )
