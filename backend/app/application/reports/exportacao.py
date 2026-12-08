"""Exportação do relatório (RF30): CSV para planilha em português e PDF."""

import csv
import io
from decimal import Decimal

from fpdf import FPDF
from fpdf.fonts import FontFace

from app.application.reports.relatorios import Relatorio


def formatar(valor: object, formato: str) -> str:
    """Valor como o produtor lê: 1.234,56 e inteiros sem casas; vazio quando não há valor."""
    if valor is None:
        return ""
    if formato == "dinheiro":
        texto = f"{Decimal(valor):,.2f}"  # type: ignore[arg-type]
        return texto.replace(",", "_").replace(".", ",").replace("_", ".")
    return str(valor)


def _linhas_formatadas(relatorio: Relatorio) -> list[list[str]]:
    return [
        [formatar(linha.get(c.chave), c.formato) for c in relatorio.colunas]
        for linha in relatorio.linhas
    ]


def _linha_de_totais(relatorio: Relatorio) -> list[str]:
    totais = relatorio.totais
    return [
        "Total" if indice == 0 else formatar(totais.get(c.chave), c.formato)
        for indice, c in enumerate(relatorio.colunas)
    ]


def nome_do_arquivo(relatorio: Relatorio, extensao: str) -> str:
    return f"relatorio-{relatorio.tipo.value}-{relatorio.de.isoformat()}-{relatorio.ate.isoformat()}.{extensao}"


def para_csv(relatorio: Relatorio) -> bytes:
    """Ponto e vírgula, vírgula decimal e BOM, para o Excel em português abrir direto. Todos os
    campos vão entre aspas: quem importa com a vírgula também como separador não quebra "1.234,56"."""
    saida = io.StringIO()
    escritor = csv.writer(saida, delimiter=";", quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    escritor.writerow([c.rotulo for c in relatorio.colunas])
    escritor.writerows(_linhas_formatadas(relatorio))
    if relatorio.linhas:
        escritor.writerow(_linha_de_totais(relatorio))
    return saida.getvalue().encode("utf-8-sig")


def _latin1(texto: str) -> str:
    return texto.encode("latin-1", "replace").decode("latin-1")


def para_pdf(relatorio: Relatorio, propriedade: str, emitido_em: str) -> bytes:
    pdf = FPDF(orientation="L", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 9, _latin1(relatorio.titulo), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    periodo = f"{relatorio.de.strftime('%d/%m/%Y')} a {relatorio.ate.strftime('%d/%m/%Y')}"
    pdf.cell(
        0,
        6,
        _latin1(f"{propriedade} | Período: {periodo} | Emitido em {emitido_em}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(3)
    if not relatorio.linhas:
        pdf.ln(2)
        pdf.cell(0, 8, "Nenhum dado neste período.", new_x="LMARGIN", new_y="NEXT")
        return bytes(pdf.output())
    pdf.set_font("Helvetica", "", 8)
    with pdf.table(
        col_widths=_pesos(relatorio),
        text_align=tuple("LEFT" if c.formato == "texto" else "RIGHT" for c in relatorio.colunas),
        line_height=6,
        padding=1,
    ) as tabela:
        cabecalho = tabela.row()
        for coluna in relatorio.colunas:
            cabecalho.cell(_latin1(coluna.rotulo), style=FontFace(emphasis="BOLD"))
        for linha in _linhas_formatadas(relatorio):
            registro = tabela.row()
            for texto in linha:
                registro.cell(_latin1(texto))
        totais = tabela.row()
        for texto in _linha_de_totais(relatorio):
            totais.cell(_latin1(texto), style=FontFace(emphasis="BOLD"))
    return bytes(pdf.output())


def _pesos(relatorio: Relatorio) -> tuple[float, ...]:
    return tuple(2.4 if c.formato == "texto" else 1.5 for c in relatorio.colunas)
