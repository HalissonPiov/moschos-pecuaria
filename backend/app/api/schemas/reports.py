from datetime import date

from pydantic import BaseModel

from app.application.reports.relatorios import Relatorio, TipoRelatorio


class ColunaOut(BaseModel):
    chave: str
    rotulo: str
    formato: str


class RelatorioOut(BaseModel):
    """Tabela pronta para a prévia: dinheiro e inteiros vêm como texto, sem formatação."""

    tipo: TipoRelatorio
    titulo: str
    de: date
    ate: date
    colunas: list[ColunaOut]
    linhas: list[dict[str, str | int | None]]
    totais: dict[str, str | int | None]

    @classmethod
    def de_relatorio(cls, relatorio: Relatorio) -> "RelatorioOut":
        formatos = {c.chave: c.formato for c in relatorio.colunas}

        def valor(chave: str, bruto: object) -> str | int | None:
            if bruto is None:
                return None
            if formatos.get(chave) == "dinheiro":
                return f"{bruto:.2f}"
            return bruto  # type: ignore[return-value]

        return cls(
            tipo=relatorio.tipo,
            titulo=relatorio.titulo,
            de=relatorio.de,
            ate=relatorio.ate,
            colunas=[
                ColunaOut(chave=c.chave, rotulo=c.rotulo, formato=c.formato)
                for c in relatorio.colunas
            ],
            linhas=[{k: valor(k, v) for k, v in linha.items()} for linha in relatorio.linhas],
            totais={k: valor(k, v) for k, v in relatorio.totais.items()},
        )
