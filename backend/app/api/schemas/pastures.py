from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.infrastructure.repositories.pastos import PastoComUso


class PastoIn(BaseModel):
    nome: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    area_hectares: Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=2)] | None = None


class PastoAtivoIn(BaseModel):
    ativo: bool


class PastoOut(BaseModel):
    id: int
    nome: str
    area_hectares: Decimal | None
    ativo: bool
    animais: int = Field(description="Animais em estoque neste pasto.")
    tem_historico: bool = Field(description="Já teve animais: só pode ser inativado.")

    @classmethod
    def de(cls, item: PastoComUso) -> "PastoOut":
        p = item.pasto
        return cls(
            id=p.id,
            nome=p.nome,
            area_hectares=p.area_hectares,
            ativo=p.ativo,
            animais=item.animais,
            tem_historico=item.tem_historico,
        )
