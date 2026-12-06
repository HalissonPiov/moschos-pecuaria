"""Arquivos guardados no banco: fotos das notas e capas (ADR 0008)."""

from datetime import datetime

from sqlalchemy import ForeignKey, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.infrastructure.database.base import Base, criado_em
from app.infrastructure.database.models._comum import pk_id


class Foto(Base):
    """Conteúdo de uma foto. A chave que o restante do sistema guarda é o ``id`` em texto."""

    __tablename__ = "foto"

    id: Mapped[int] = pk_id()
    propriedade_id: Mapped[int] = mapped_column(ForeignKey("propriedade.id"))
    mime: Mapped[str] = mapped_column(String(60))
    conteudo: Mapped[bytes] = mapped_column(LargeBinary)
    criado_em: Mapped[datetime] = criado_em()
