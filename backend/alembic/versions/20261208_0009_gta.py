"""Guia de Trânsito Animal (GTA) no cadastro e na venda.

Cada registro e cada venda podem guardar uma GTA opcional (imagem, PDF ou XML). O arquivo fica
no armazenamento privado das fotos; o banco guarda a chave, o tipo e o nome original.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-08 22:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABELAS = ("registro_estoque", "venda")


def upgrade() -> None:
    for tabela in TABELAS:
        op.add_column(tabela, sa.Column("gta_caminho", sa.String(500), nullable=True))
        op.add_column(tabela, sa.Column("gta_mime", sa.String(60), nullable=True))
        op.add_column(tabela, sa.Column("gta_nome", sa.String(200), nullable=True))


def downgrade() -> None:
    for tabela in TABELAS:
        op.drop_column(tabela, "gta_nome")
        op.drop_column(tabela, "gta_mime")
        op.drop_column(tabela, "gta_caminho")
