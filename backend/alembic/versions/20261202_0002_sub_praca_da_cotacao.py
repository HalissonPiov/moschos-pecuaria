"""Sub-praça da cotação (mudança de escopo de 02/12/2026).

A cotação passa a poder ser de uma região dentro da praça (ex.: Minas Gerais › Triângulo
Mineiro). Texto vazio é a cotação geral da praça. A unicidade da RN26 inclui a sub-praça.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-02 10:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "cotacao",
        sa.Column("sub_praca", sa.String(length=60), server_default="", nullable=False),
    )
    op.drop_constraint(op.f("uq_cotacao_data_praca_fonte"), "cotacao", type_="unique")
    op.create_unique_constraint(
        op.f("uq_cotacao_data_praca_sub_praca_fonte"),
        "cotacao",
        ["propriedade_id", "data_cotacao", "praca", "sub_praca", "fonte"],
    )


def downgrade() -> None:
    op.drop_constraint(op.f("uq_cotacao_data_praca_sub_praca_fonte"), "cotacao", type_="unique")
    # Cotações regionais sairiam duplicadas na unicidade antiga: só a geral volta.
    op.execute("DELETE FROM cotacao WHERE sub_praca <> ''")
    op.create_unique_constraint(
        op.f("uq_cotacao_data_praca_fonte"),
        "cotacao",
        ["propriedade_id", "data_cotacao", "praca", "fonte"],
    )
    op.drop_column("cotacao", "sub_praca")
