from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.domain.market.regras import idade_da_cotacao
from app.infrastructure.database.models import Cotacao


def _texto(tamanho: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=tamanho)


def _opcional(tamanho: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, max_length=tamanho)


class CotacaoIn(BaseModel):
    data_cotacao: date
    praca: Annotated[str, _texto(60)]
    sub_praca: Annotated[str, _opcional(60)] | None = Field(
        default=None, description="Região dentro da praça; vazia é a cotação geral."
    )
    valor_arroba: Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=2)]
    fonte: Annotated[str, _texto(80)]
    substituir: bool = Field(
        default=False,
        description="RN26: confirma a troca da cotação da mesma data, praça, sub-praça e fonte.",
    )


class CotacaoOut(BaseModel):
    id: int
    data_cotacao: date
    praca: str
    sub_praca: str | None
    valor_arroba: Decimal
    fonte: str
    criado_em: datetime

    @classmethod
    def de(cls, cotacao: Cotacao) -> "CotacaoOut":
        return cls(
            id=cotacao.id,
            data_cotacao=cotacao.data_cotacao,
            praca=cotacao.praca,
            sub_praca=cotacao.sub_praca or None,
            valor_arroba=cotacao.valor_arroba,
            fonte=cotacao.fonte,
            criado_em=cotacao.criado_em,
        )


class CotacaoRegistradaOut(CotacaoOut):
    substituida: bool = Field(
        description="Substituiu a da mesma data, praça, sub-praça e fonte (RN26)."
    )


class ReferenciaOut(BaseModel):
    praca: str = Field(description="Praça configurada na propriedade (RN27).")
    cotacao: CotacaoOut | None
    dias: int | None = Field(description="Dias desde a data da cotação.")
    desatualizada: bool = Field(description="Mais de 7 dias: a tela avisa (RN27).")

    @classmethod
    def de(cls, praca: str, cotacao: Cotacao | None, hoje: date) -> "ReferenciaOut":
        if cotacao is None:
            return cls(praca=praca, cotacao=None, dias=None, desatualizada=False)
        idade = idade_da_cotacao(cotacao.data_cotacao, hoje)
        return cls(
            praca=praca,
            cotacao=CotacaoOut.de(cotacao),
            dias=idade.dias,
            desatualizada=idade.desatualizada,
        )
