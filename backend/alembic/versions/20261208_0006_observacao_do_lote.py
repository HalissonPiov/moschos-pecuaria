"""Observação do lote no lugar das características livres (RF06).

Remove `atributo_registro`, acrescenta `registro_estoque.observacao` e amplia
`animal.observacao` de 200 para 1000 caracteres, para textos maiores.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-08 10:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("atributo_registro")
    op.add_column("registro_estoque", sa.Column("observacao", sa.String(length=1000)))
    op.alter_column(
        "animal",
        "observacao",
        existing_type=sa.String(length=200),
        type_=sa.String(length=1000),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "animal",
        "observacao",
        existing_type=sa.String(length=1000),
        type_=sa.String(length=200),
        existing_nullable=True,
        postgresql_using="left(observacao, 200)",
    )
    op.drop_column("registro_estoque", "observacao")
    op.create_table(
        "atributo_registro",
        sa.Column("id", sa.Integer(), sa.Identity(always=False), primary_key=True),
        sa.Column("registro_estoque_id", sa.Integer(), nullable=False),
        sa.Column("nome", sa.String(length=60), nullable=False),
        sa.Column("valor", sa.String(length=120), nullable=False),
        sa.ForeignKeyConstraint(["registro_estoque_id"], ["registro_estoque.id"]),
        sa.UniqueConstraint("registro_estoque_id", "nome", "valor"),
    )
