"""Foto de capa da propriedade (pedido de 05/12/2026).

A capa fica no mesmo armazenamento das fotos das notas (ADR 0006); a tabela guarda só a chave
e o tipo. Sem capa, as duas colunas ficam nulas.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-05 10:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("propriedade", sa.Column("capa_caminho", sa.String(length=500), nullable=True))
    op.add_column("propriedade", sa.Column("capa_mime", sa.String(length=60), nullable=True))


def downgrade() -> None:
    op.drop_column("propriedade", "capa_mime")
    op.drop_column("propriedade", "capa_caminho")
