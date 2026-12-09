"""Fazenda de teste por conta: um modelo montado uma vez e copiado a cada cadastro.

Montar a fazenda pela API leva minutos com pouca CPU (fazenda_de_teste.py). Então ela é montada
uma vez só, como modelo inativo de um usuário interno sem acesso, e cada conta nova recebe uma
cópia feita direto no banco, numa transação: as linhas do modelo são lidas, os ids são trocados
pelos novos e as datas andam para hoje. Copiar leva menos de um segundo.

A cópia é da conta (RNF05): o que a pessoa fizer nela não afeta o modelo nem outra conta. O
modelo segue o esquema atual porque a cópia percorre as tabelas do metadata. Se o conteúdo da
fazenda mudar em fazenda_de_teste.py, suba VERSAO_DO_MODELO para montar um modelo novo.

Também pode ser copiada para uma conta existente, a partir de backend/:

    python -m app.application.demo.modelo --email voce@exemplo.com
"""

import argparse
import logging
import secrets
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import Table, func, insert, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.application.demo.fazenda_de_teste import NOME_DA_FAZENDA, criar_fazenda_de_teste
from app.core.config import get_settings
from app.core.datas import fuso_do_negocio, hoje
from app.core.security import gerar_hash_senha
from app.infrastructure.database.base import Base
from app.infrastructure.database.models import (
    CorrecaoJustificada,
    NotaFiscal,
    Propriedade,
    Usuario,
)
from app.infrastructure.database.session import SessionLocal

log = logging.getLogger("moschos.fazenda_de_teste")

VERSAO_DO_MODELO = 2
NOME_DO_MODELO = f"Fazenda da Baixada (modelo v{VERSAO_DO_MODELO})"
# Domínio .invalid: nenhum e-mail chega lá, nem o de recuperação de senha.
EMAIL_DO_MODELO = "modelo-da-fazenda-de-teste@moschos.invalid"

# Fora da cópia: contas e acessos, a própria propriedade (copiada à parte), as fotos (copiadas
# pelo armazenamento, que pode ser disco ou banco) e as correções (o id delas é genérico).
_FORA_DA_COPIA = {
    "usuario",
    "propriedade",
    "convite_propriedade",
    "recuperacao_senha",
    "foto",
    "correcao_justificada",
}

_trava_do_modelo = threading.Lock()


def _app():
    from app.main import app  # aqui: app.main importa as rotas, que importam este módulo

    return app


@contextmanager
def _sessao() -> Iterator[Session]:
    """A sessão do banco; nos testes, a mesma que a API usa (dependency_overrides)."""
    from app.infrastructure.database.session import get_db

    sobreposta = _app().dependency_overrides.get(get_db)
    if sobreposta is not None:
        yield sobreposta()
        return
    with SessionLocal() as db:
        yield db


def _armazenamento(db: Session):
    from app.api.deps import get_storage

    sobreposto = _app().dependency_overrides.get(get_storage)
    return sobreposto() if sobreposto is not None else get_storage(db)


def _modelo_pronto(db: Session) -> int | None:
    return db.scalar(
        select(Propriedade.id)
        .join(Usuario, Usuario.id == Propriedade.cadastrada_por)
        .where(
            Usuario.email == EMAIL_DO_MODELO,
            Propriedade.nome == NOME_DO_MODELO,
            Propriedade.ativa.is_(False),
        )
        .order_by(Propriedade.id.desc())
        .limit(1)
    )


def garantir_modelo() -> int:
    """Devolve o id do modelo, montando-o pela API se ainda não existir (demora minutos)."""
    with _trava_do_modelo:
        with _sessao() as db:
            pronto = _modelo_pronto(db)
            if pronto is not None:
                return pronto
            usuario = db.scalar(select(Usuario).where(Usuario.email == EMAIL_DO_MODELO))
            if usuario is None:
                usuario = Usuario(
                    nome="Modelo da fazenda de teste",
                    email=EMAIL_DO_MODELO,
                    senha_hash=gerar_hash_senha(secrets.token_urlsafe(32)),
                )
                db.add(usuario)
            # A API só atende usuário ativo; ele fica ativo só enquanto o modelo é montado.
            usuario.ativo = True
            db.commit()
            usuario_id = usuario.id

        log.warning("Montando o modelo da fazenda de teste (só na primeira vez).")
        try:
            fazenda_id = criar_fazenda_de_teste(usuario_id)
        finally:
            with _sessao() as db:
                db.execute(update(Usuario).where(Usuario.id == usuario_id).values(ativo=False))
                db.commit()

        with _sessao() as db:
            db.execute(
                update(Propriedade)
                .where(Propriedade.id == fazenda_id)
                .values(nome=NOME_DO_MODELO, ativa=False)
            )
            db.commit()
        log.warning("Modelo da fazenda de teste pronto (propriedade %s).", fazenda_id)
        return fazenda_id


def _referencia(coluna) -> str | None:
    """Tabela para onde a coluna aponta pelo id; None se não for chave estrangeira por id."""
    for chave in coluna.foreign_keys:
        if chave.column.name == "id":
            return chave.column.table.name
    return None


def copiar_modelo(modelo_id: int, usuario_id: int) -> int:
    """Copia o modelo para o usuário, numa transação, e devolve o id da propriedade nova."""
    with _sessao() as db:
        armazenamento = _armazenamento(db)
        modelo = db.get(Propriedade, modelo_id)
        if modelo is None:
            raise LookupError(f"Modelo {modelo_id} não encontrado.")
        agora = datetime.now(UTC)
        # As datas andam os dias desde a montagem; os instantes, o tempo exato.
        dias = timedelta(days=(hoje() - modelo.criado_em.astimezone(fuso_do_negocio()).date()).days)
        tempo = agora - modelo.criado_em

        def mover(valor: Any) -> Any:
            if isinstance(valor, datetime):
                return valor + tempo
            if isinstance(valor, date):
                return valor + dias
            return valor

        propriedades: Table = Propriedade.__table__
        linha = dict(
            db.execute(select(propriedades).where(propriedades.c.id == modelo_id)).mappings().one()
        )
        linha.pop("id")
        linha.update(
            nome=NOME_DA_FAZENDA,
            ativa=True,
            cadastrada_por=usuario_id,
            capa_caminho=None,
            capa_mime=None,
            criado_em=agora,
        )
        nova_id = db.execute(insert(propriedades).returning(propriedades.c.id), linha).scalar_one()
        if modelo.capa_caminho and modelo.capa_mime:
            chave = armazenamento.save(
                nova_id, armazenamento.open(modelo.capa_caminho), modelo.capa_mime
            )
            db.execute(
                update(propriedades)
                .where(propriedades.c.id == nova_id)
                .values(capa_caminho=chave, capa_mime=modelo.capa_mime)
            )

        mapas: dict[str, dict[int, int]] = {"propriedade": {modelo_id: nova_id}}
        for tabela in Base.metadata.sorted_tables:
            if tabela.name in _FORA_DA_COPIA:
                continue
            if "propriedade_id" in tabela.c:
                filtro = tabela.c.propriedade_id == modelo_id
            else:
                coluna = next(
                    (
                        c
                        for c in tabela.c
                        if _referencia(c) in mapas and _referencia(c) != "propriedade"
                    ),
                    None,
                )
                if coluna is None or not mapas[_referencia(coluna)]:
                    continue
                filtro = coluna.in_(list(mapas[_referencia(coluna)]))
            ordem = [tabela.c.id] if "id" in tabela.c else []
            linhas = db.execute(select(tabela).where(filtro).order_by(*ordem)).mappings().all()
            if not linhas:
                continue

            novas = []
            for antiga in linhas:
                nova = {}
                for coluna in tabela.c:
                    if coluna.name == "id":
                        continue
                    valor = antiga[coluna.name]
                    alvo = _referencia(coluna)
                    if valor is None:
                        pass
                    elif coluna.name == "propriedade_id":
                        valor = nova_id
                    elif alvo == "usuario":
                        valor = usuario_id
                    elif alvo in mapas:
                        valor = mapas[alvo][valor]
                    else:
                        valor = mover(valor)
                    nova[coluna.name] = valor
                if "gta_caminho" in nova:
                    nova.update(gta_caminho=None, gta_mime=None, gta_nome=None)
                if tabela.name == NotaFiscal.__tablename__:
                    nova["imagem_caminho"] = armazenamento.save(
                        nova_id,
                        armazenamento.open(antiga["imagem_caminho"]),
                        antiga["imagem_mime"] or "image/jpeg",
                    )
                novas.append(nova)

            if "id" in tabela.c:
                ids = db.execute(
                    insert(tabela).returning(tabela.c.id, sort_by_parameter_order=True), novas
                ).scalars()
                mapas[tabela.name] = dict(zip([a["id"] for a in linhas], ids, strict=True))
            else:
                db.execute(insert(tabela), novas)

        # Correções: o id aponta para a entidade corrigida (custo ou venda).
        correcoes: Table = CorrecaoJustificada.__table__
        for antiga in db.execute(
            select(correcoes).where(correcoes.c.propriedade_id == modelo_id)
        ).mappings():
            nova = dict(antiga)
            nova.pop("id")
            nova.update(
                propriedade_id=nova_id,
                usuario_id=usuario_id,
                entidade_id=mapas.get(antiga["entidade"], {}).get(antiga["entidade_id"]),
                criado_em=mover(antiga["criado_em"]),
            )
            if nova["entidade_id"] is not None:
                db.execute(insert(correcoes), nova)

        db.commit()
        return nova_id


def ja_tem_fazenda_de_teste(db: Session, usuario_id: int) -> bool:
    return (
        db.scalar(
            select(func.count())
            .select_from(Propriedade)
            .where(Propriedade.cadastrada_por == usuario_id, Propriedade.nome == NOME_DA_FAZENDA)
        )
        > 0
    )


# Contas com a fazenda de teste sendo criada, para a tela mostrar a espera. Fica na memória do
# processo: a API roda num processo só (Render gratuita). Se ele reiniciar no meio, a marca some.
_em_criacao: set[int] = set()
_trava = threading.Lock()


def agendar_no_cadastro(usuario_id: int) -> None:
    """Marca a conta antes da resposta do cadastro, para a primeira consulta já ver a espera."""
    with _trava:
        _em_criacao.add(usuario_id)


def em_criacao(usuario_id: int) -> bool:
    with _trava:
        return usuario_id in _em_criacao


def criar_no_cadastro(usuario_id: int) -> None:
    """Tarefa em segundo plano do cadastro: a falha é registrada e não afeta a conta."""
    try:
        fazenda_id = copiar_modelo(garantir_modelo(), usuario_id)
    except Exception:
        log.exception("Falha ao criar a fazenda de teste do usuário %s.", usuario_id)
    else:
        log.info("Fazenda de teste %s criada para o usuário %s.", fazenda_id, usuario_id)
    finally:
        with _trava:
            _em_criacao.discard(usuario_id)


def preparar_modelo_em_segundo_plano() -> None:
    """Na subida da API: monta o modelo antes do primeiro cadastro, sem segurar a subida."""

    def preparar() -> None:
        try:
            garantir_modelo()
        except Exception:
            log.exception("Falha ao montar o modelo da fazenda de teste.")

    threading.Thread(target=preparar, name="modelo-fazenda-de-teste", daemon=True).start()


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--email", required=True, help="E-mail da conta que receberá a fazenda de teste."
    )
    args = parser.parse_args()

    config = get_settings()
    destino = make_url(config.database_url)
    print(f"Banco: {destino.host}/{destino.database} · fotos: {config.photo_storage}")
    with SessionLocal() as db:
        usuario = db.scalar(select(Usuario).where(func.lower(Usuario.email) == args.email.lower()))
        if usuario is None:
            sys.exit(f"Nenhuma conta com o e-mail {args.email} neste banco.")
        if ja_tem_fazenda_de_teste(db, usuario.id):
            sys.exit("A conta já tem a fazenda de teste. Nada foi criado.")
        usuario_id = usuario.id
    fazenda_id = copiar_modelo(garantir_modelo(), usuario_id)
    print(f"Pronto: {NOME_DA_FAZENDA} (id {fazenda_id}) criada para {args.email}.")


if __name__ == "__main__":
    main()
