"""Autor da movimentação de estoque (RF07, pacote A4).

Registra quem lançou a entrada ou a baixa, para o histórico do lote ("lançado por").

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-08 12:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("movimentacao_estoque", sa.Column("criado_por", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_movimentacao_estoque_criado_por_usuario",
        "movimentacao_estoque",
        "usuario",
        ["criado_por"],
        ["id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_movimentacao_estoque_criado_por_usuario", "movimentacao_estoque", type_="foreignkey"
    )
    op.drop_column("movimentacao_estoque", "criado_por")
