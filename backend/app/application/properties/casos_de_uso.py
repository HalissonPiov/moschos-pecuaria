"""Cadastro, lista, edição e acesso às propriedades do usuário (RF32, RF33, RN31, RN35, RN36)."""

from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.costs.notas import validar_foto
from app.application.erros import NaoEncontrado
from app.domain.costs.categorias import CATEGORIAS_SUGERIDAS
from app.domain.properties.enums import PapelPropriedade
from app.domain.properties.regras import VERSAO_TERMO_ATUAL, Titularidade, titularidade
from app.infrastructure.database.models import Propriedade, UsuarioPropriedade
from app.infrastructure.repositories.propriedades import PropriedadeRepository
from app.infrastructure.storage.fotos import PhotoStorage

SEM_CAPA = "Esta propriedade não tem foto de capa."


class TermoDesatualizado(Exception):
    """O front-end mostrou uma versão do termo diferente da atual."""


@dataclass(frozen=True)
class NovaPropriedade:
    nome: str
    municipio: str
    uf: str
    area_hectares: Decimal | None
    titular_nome: str
    papel: PapelPropriedade
    versao_termo: str


@dataclass(frozen=True)
class PropriedadeDoUsuario:
    """A propriedade vista por um membro: com o papel dele e a titularidade (RN36)."""

    propriedade: Propriedade
    vinculo: UsuarioPropriedade
    titularidade: Titularidade


def cadastrar_propriedade(
    session: Session, usuario_id: int, dados: NovaPropriedade
) -> PropriedadeDoUsuario:
    """Cria a propriedade, o vínculo com o papel declarado e as categorias sugeridas (RF11)."""
    if dados.versao_termo != VERSAO_TERMO_ATUAL:
        raise TermoDesatualizado
    propriedade = Propriedade(
        nome=dados.nome,
        municipio=dados.municipio,
        uf=dados.uf,
        area_hectares=dados.area_hectares,
        titular_nome=dados.titular_nome,
        cadastrada_por=usuario_id,
    )
    vinculo = UsuarioPropriedade(
        usuario_id=usuario_id,
        papel=dados.papel,
        aceite_declaracao_em=datetime.now(UTC),
        versao_termo=dados.versao_termo,
    )
    PropriedadeRepository(session).adicionar(propriedade, vinculo, CATEGORIAS_SUGERIDAS)
    session.commit()
    session.refresh(propriedade)
    return PropriedadeDoUsuario(propriedade, vinculo, titularidade([dados.papel]))


def listar_propriedades(session: Session, usuario_id: int) -> list[PropriedadeDoUsuario]:
    """Propriedades ativas às quais o usuário está vinculado."""
    repositorio = PropriedadeRepository(session)
    linhas = repositorio.ativas_do_usuario(usuario_id)
    papeis = repositorio.papeis_dos_membros([p.id for p, _ in linhas])
    return [PropriedadeDoUsuario(p, v, titularidade(papeis[p.id])) for p, v in linhas]


def obter_propriedade(
    session: Session, usuario_id: int, propriedade_id: int
) -> PropriedadeDoUsuario | None:
    """A propriedade, se o usuário for membro e ela estiver ativa; senão None (ADR 0002)."""
    repositorio = PropriedadeRepository(session)
    linha = repositorio.vinculo_ativo(usuario_id, propriedade_id)
    if linha is None:
        return None
    propriedade, vinculo = linha
    papeis = repositorio.papeis_dos_membros([propriedade.id])
    return PropriedadeDoUsuario(propriedade, vinculo, titularidade(papeis[propriedade.id]))


@dataclass(frozen=True)
class Parametros:
    """A2: rendimento de carcaça (RN18), praça da cotação de referência (RN27) e dias de aviso
    de vencimento (RN13)."""

    rendimento_carcaca_pct: Decimal
    praca_padrao: str
    dias_alerta_vencimento: int


def alterar_parametros(
    session: Session, membro: PropriedadeDoUsuario, parametros: Parametros
) -> PropriedadeDoUsuario:
    """Vale daqui em diante: vendas já registradas guardam o rendimento usado (RN18)."""
    propriedade = membro.propriedade
    propriedade.rendimento_carcaca_pct = parametros.rendimento_carcaca_pct
    propriedade.praca_padrao = " ".join(parametros.praca_padrao.split())
    propriedade.dias_alerta_vencimento = parametros.dias_alerta_vencimento
    session.commit()
    session.refresh(propriedade)
    return membro


# Dados e capa da propriedade (pedido de 05/12/2026) ----------------------------------


@dataclass(frozen=True)
class DadosDaPropriedade:
    """Nome, município, UF e área. O titular muda com a gestão de membros (A5)."""

    nome: str
    municipio: str
    uf: str
    area_hectares: Decimal | None


def _salvar(session: Session, membro: PropriedadeDoUsuario) -> PropriedadeDoUsuario:
    session.commit()
    session.refresh(membro.propriedade)
    return membro


def editar_propriedade(
    session: Session, membro: PropriedadeDoUsuario, dados: DadosDaPropriedade
) -> PropriedadeDoUsuario:
    """Qualquer membro edita, como os parâmetros (A2): os dados não mudam cálculo nenhum."""
    propriedade = membro.propriedade
    propriedade.nome = dados.nome
    propriedade.municipio = dados.municipio
    propriedade.uf = dados.uf
    propriedade.area_hectares = dados.area_hectares
    return _salvar(session, membro)


def trocar_capa(
    session: Session,
    storage: PhotoStorage,
    membro: PropriedadeDoUsuario,
    conteudo: bytes,
    limite: int,
) -> PropriedadeDoUsuario:
    """Grava a nova capa e só então apaga a antiga, para não ficar sem nenhuma se algo falhar."""
    tipo = validar_foto(conteudo, limite, "a foto de capa")
    propriedade = membro.propriedade
    anterior = propriedade.capa_caminho
    chave = storage.save(propriedade.id, conteudo, tipo)
    try:
        propriedade.capa_caminho = chave
        propriedade.capa_mime = tipo
        _salvar(session, membro)
    except Exception:
        session.rollback()
        storage.delete(chave)
        raise
    if anterior:
        storage.delete(anterior)
    return membro


def remover_capa(
    session: Session, storage: PhotoStorage, membro: PropriedadeDoUsuario
) -> PropriedadeDoUsuario:
    propriedade = membro.propriedade
    anterior = propriedade.capa_caminho
    propriedade.capa_caminho = None
    propriedade.capa_mime = None
    _salvar(session, membro)
    if anterior:
        storage.delete(anterior)
    return membro


def abrir_capa(storage: PhotoStorage, membro: PropriedadeDoUsuario) -> tuple[bytes, str]:
    """Só membros da propriedade veem a capa (RNF06, ADR 0002)."""
    propriedade = membro.propriedade
    if not propriedade.capa_caminho:
        raise NaoEncontrado(SEM_CAPA)
    try:
        conteudo = storage.open(propriedade.capa_caminho)
    except FileNotFoundError:
        raise NaoEncontrado(SEM_CAPA) from None
    return conteudo, propriedade.capa_mime or "application/octet-stream"
