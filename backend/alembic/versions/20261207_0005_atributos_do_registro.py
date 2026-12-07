"""Características livres do registro (RF06, pacote A3).

Tabela `atributo_registro`: nome e valor, com mais de um valor por nome (RN06). Já constava no
modelo da versão 1 dos requisitos e foi retirada da migration inicial; volta com o A3.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-07 10:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "atributo_registro",
        sa.Column("id", sa.Integer(), sa.Identity(always=False), primary_key=True),
        sa.Column("registro_estoque_id", sa.Integer(), nullable=False),
        sa.Column("nome", sa.String(length=60), nullable=False),
        sa.Column("valor", sa.String(length=120), nullable=False),
        sa.ForeignKeyConstraint(["registro_estoque_id"], ["registro_estoque.id"]),
        sa.UniqueConstraint("registro_estoque_id", "nome", "valor"),
    )


def downgrade() -> None:
    op.drop_table("atributo_registro")
