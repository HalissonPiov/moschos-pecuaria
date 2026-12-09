from pydantic import BaseModel

from app.application.gta import ComGta


class GtaOut(BaseModel):
    """A GTA anexada: o arquivo é baixado pela rota /gta do registro ou da venda."""

    nome: str
    tipo: str

    @classmethod
    def de(cls, alvo: ComGta) -> "GtaOut":
        return cls(nome=alvo.gta_nome or "gta", tipo=alvo.gta_mime or "application/octet-stream")

    @classmethod
    def ou_nada(cls, alvo: ComGta) -> "GtaOut | None":
        return cls.de(alvo) if alvo.gta_caminho else None
