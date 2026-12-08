"""Perda por morte (RF07, pacote A4).

Grava o custo que fica perdido em cada baixa por morte, recalculado junto com o custo alocado
(ADR 0004), para o resumo do lote mostrar o prejuízo das mortes.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-08 18:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "movimentacao_estoque",
        sa.Column("custo_perdido", sa.Numeric(12, 2), server_default=sa.text("0"), nullable=False),
    )
    op.create_check_constraint(
        "ck_movimentacao_custo_perdido", "movimentacao_estoque", "custo_perdido >= 0"
    )
    op.create_check_constraint(
        "ck_movimentacao_perda_so_morte",
        "movimentacao_estoque",
        "tipo = 'baixa_morte' OR custo_perdido = 0",
    )


def downgrade() -> None:
    op.drop_constraint("ck_movimentacao_perda_so_morte", "movimentacao_estoque", type_="check")
    op.drop_constraint("ck_movimentacao_custo_perdido", "movimentacao_estoque", type_="check")
    op.drop_column("movimentacao_estoque", "custo_perdido")
