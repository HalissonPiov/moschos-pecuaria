from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.domain.herd.enums import TipoMovimentacao
from app.infrastructure.repositories.movimentacoes import MovimentacaoDetalhada

Observacao = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class EntradaIn(BaseModel):
    data_movimentacao: date
    quantidade: Annotated[int, Field(ge=1, le=1000)]
    custo_aquisicao: Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)] = Decimal(0)
    observacao: Observacao | None = None


class BaixaIn(BaseModel):
    tipo: Literal["morte", "descarte"]
    data_movimentacao: date
    quantidade: Annotated[int, Field(ge=1, le=1000)]
    animais: Annotated[list[int], Field(max_length=1000)] | None = Field(
        default=None, description="RN32: ids dos animais que saíram; vazio escolhe pela ordem."
    )
    observacao: Observacao | None = None

    @property
    def tipo_movimentacao(self) -> TipoMovimentacao:
        return (
            TipoMovimentacao.BAIXA_MORTE
            if self.tipo == "morte"
            else TipoMovimentacao.BAIXA_DESCARTE
        )


class MovimentacaoOut(BaseModel):
    id: int
    tipo: TipoMovimentacao
    data_movimentacao: date
    quantidade: int
    custo_aquisicao: Decimal
    custo_perdido: Decimal = Field(description="Baixa por morte: custo que ficou perdido.")
    observacao: str | None
    estornada_em: datetime | None
    autor: str | None
    animais: list[int] = Field(description="Ordem no registro dos animais ligados (#01, #02…).")
    criado_em: datetime

    @classmethod
    def de(cls, item: MovimentacaoDetalhada) -> "MovimentacaoOut":
        m = item.movimentacao
        return cls(
            id=m.id,
            tipo=m.tipo,
            data_movimentacao=m.data_movimentacao,
            quantidade=m.quantidade,
            custo_aquisicao=m.custo_aquisicao,
            custo_perdido=m.custo_perdido,
            observacao=m.observacao,
            estornada_em=m.estornada_em,
            autor=item.autor,
            animais=item.animais,
            criado_em=m.criado_em,
        )
