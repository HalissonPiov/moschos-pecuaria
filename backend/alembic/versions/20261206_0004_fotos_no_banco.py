"""Fotos no banco (ADR 0008).

Cria a tabela ``foto`` (conteúdo em ``bytea``). As colunas ``imagem_caminho`` e ``capa_caminho``
continuam guardando a chave, que no armazenamento em banco é o ``id`` da foto.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-06 10:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "foto",
        sa.Column("id", sa.Integer(), sa.Identity(), primary_key=True),
        sa.Column("propriedade_id", sa.Integer(), sa.ForeignKey("propriedade.id"), nullable=False),
        sa.Column("mime", sa.String(length=60), nullable=False),
        sa.Column("conteudo", sa.LargeBinary(), nullable=False),
        sa.Column(
            "criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_table("foto")
