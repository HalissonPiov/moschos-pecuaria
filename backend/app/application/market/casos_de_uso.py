"""Mercado: cotações e cotação de referência (RF25, RF27, RN26, RN27).

Editar, excluir e sub-praças entraram pela mudança de escopo de 02/12/2026.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.domain.market.regras import duplicada, escolher_referencia
from app.infrastructure.database.models import Cotacao, Propriedade
from app.infrastructure.repositories.cotacoes import CotacaoRepository

COTACAO_NAO_ENCONTRADA = "Cotação não encontrada."


def _texto(valor: str) -> str:
    return " ".join(valor.split())


def _reais(valor: Decimal) -> str:
    inteiro, centavos = f"{valor:.2f}".split(".")
    return f"R$ {int(inteiro):,}".replace(",", ".") + f",{centavos}"


def nome_da_praca(praca: str, sub_praca: str) -> str:
    return f"{praca} › {sub_praca}" if sub_praca else praca


@dataclass(frozen=True)
class DadosDaCotacao:
    data_cotacao: date
    praca: str
    valor_arroba: Decimal
    fonte: str
    sub_praca: str = ""


def _gravar(
    session: Session,
    propriedade_id: int,
    cotacao: Cotacao | None,
    dados: DadosDaCotacao,
    substituir: bool,
    hoje: date,
) -> tuple[Cotacao, bool]:
    """Cria (cotacao None) ou altera a cotação. RN26: a outra da mesma chave só sai com confirmação."""
    if dados.data_cotacao > hoje:
        raise DadosInvalidos("data_cotacao", "A data da cotação não pode ser depois de hoje.")
    praca, sub_praca, fonte = _texto(dados.praca), _texto(dados.sub_praca), _texto(dados.fonte)
    repositorio = CotacaoRepository(session)
    existente = duplicada(
        repositorio.da_data(propriedade_id, dados.data_cotacao),
        dados.data_cotacao,
        praca,
        sub_praca,
        fonte,
        ignorar_id=None if cotacao is None else cotacao.id,
    )
    if existente is not None and not substituir:
        raise Conflito(
            "duplicada",
            f"Já existe uma cotação de {nome_da_praca(existente.praca, existente.sub_praca)} em "
            f"{existente.data_cotacao:%d/%m/%Y} pela fonte {existente.fonte} "
            f"({_reais(existente.valor_arroba)} / @). Substituir pelo novo valor?",
        )
    if cotacao is None:
        # Na criação, a substituição reaproveita a cotação repetida.
        cotacao = existente or Cotacao(propriedade_id=propriedade_id)
        session.add(cotacao)
    elif existente is not None:
        # Na edição, a cotação editada fica e a repetida sai.
        session.delete(existente)
        session.flush()
    cotacao.data_cotacao = dados.data_cotacao
    cotacao.praca, cotacao.sub_praca, cotacao.fonte = praca, sub_praca, fonte
    cotacao.valor_arroba = dados.valor_arroba
    session.commit()
    session.refresh(cotacao)
    return cotacao, existente is not None


def registrar_cotacao(
    session: Session,
    propriedade_id: int,
    dados: DadosDaCotacao,
    substituir: bool,
    hoje: date,
) -> tuple[Cotacao, bool]:
    """RF25. Devolve a cotação e se ela substituiu outra da mesma chave (RN26)."""
    return _gravar(session, propriedade_id, None, dados, substituir, hoje)


def _obter(session: Session, propriedade_id: int, cotacao_id: int) -> Cotacao:
    cotacao = CotacaoRepository(session).obter(propriedade_id, cotacao_id)
    if cotacao is None:
        raise NaoEncontrado(COTACAO_NAO_ENCONTRADA)
    return cotacao


def editar_cotacao(
    session: Session,
    propriedade_id: int,
    cotacao_id: int,
    dados: DadosDaCotacao,
    substituir: bool,
    hoje: date,
) -> tuple[Cotacao, bool]:
    """Corrige data, praça, sub-praça, valor ou fonte. Vendas já registradas não mudam."""
    cotacao = _obter(session, propriedade_id, cotacao_id)
    return _gravar(session, propriedade_id, cotacao, dados, substituir, hoje)


def excluir_cotacao(session: Session, propriedade_id: int, cotacao_id: int) -> None:
    """Tira a cotação do histórico; a referência passa a ser a anterior (RN27)."""
    session.delete(_obter(session, propriedade_id, cotacao_id))
    session.commit()


def listar_cotacoes(session: Session, propriedade_id: int) -> list[Cotacao]:
    return CotacaoRepository(session).listar(propriedade_id)


def cotacao_de_referencia(session: Session, propriedade: Propriedade) -> Cotacao | None:
    """RN27: a geral mais recente da praça configurada; sem nenhuma, a regional mais recente."""
    repositorio = CotacaoRepository(session)
    praca = propriedade.praca_padrao
    return escolher_referencia(
        repositorio.mais_recente(propriedade.id, praca, geral=True),
        repositorio.mais_recente(propriedade.id, praca, geral=False),
    )
