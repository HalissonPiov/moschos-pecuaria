"""Simulação de venda (RF28, RN29; A10): estima a margem sem gravar nada.

Usa as mesmas regras da venda real: arrobas pela RN18, custo alocado pela RN17 e o resultado
pelas RN19 a RN25. Ao custo ainda não alocado somam-se os previstos e as ocorrências estimadas
das recorrências até a data simulada, pela mesma conta da projeção de saídas (A8; decidido em
04/12). A sessão não recebe nenhuma alteração.
"""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.orm import Session

from app.application.costs.projecao import projetar_saidas
from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado
from app.application.sales.casos_de_uso import REGISTRO_NAO_ENCONTRADO, _arrobas
from app.domain.costs.projecao import TipoDeSaida, inicio_do_mes
from app.domain.herd.regras import StatusRegistro
from app.domain.sales.regras import (
    ResultadoDaVenda,
    SaldoInsuficiente,
    custo_alocado_simulado,
    resultado_da_venda,
)
from app.infrastructure.repositories.registros import RegistroRepository
from app.infrastructure.repositories.vendas import VendaRepository

MESES_A_FRENTE = 24
CENTAVO = Decimal("0.01")


@dataclass(frozen=True)
class NovaSimulacao:
    quantidade: int
    preco_arroba: Decimal
    data_venda: date
    peso_vivo_kg: Decimal | None = None
    arrobas_carcaca: Decimal | None = None
    rendimento_pct: Decimal | None = None
    despesas: Decimal = Decimal(0)
    """Despesas em reais (frete, taxas)."""
    despesas_pct: Decimal = Decimal(0)
    """Despesas proporcionais à receita (comissão), em %."""


@dataclass(frozen=True)
class Simulacao:
    registro_id: int
    registro: str
    saldo: int
    quantidade: int
    data_venda: date
    arrobas: Decimal
    rendimento_pct: Decimal | None
    preco_arroba: Decimal
    custo_previsto: Decimal
    """Previstos e recorrências estimadas até a data, somados ao custo do saldo."""
    previstos: int
    despesas: Decimal
    custo_alocado: Decimal
    resultado: ResultadoDaVenda


def _meses_ate(hoje: date, data: date) -> int:
    inicio, fim = inicio_do_mes(hoje), inicio_do_mes(data)
    return (fim.year - inicio.year) * 12 + fim.month - inicio.month + 1


def simular_venda(
    session: Session, propriedade_id: int, registro_id: int, dados: NovaSimulacao, hoje: date
) -> Simulacao:
    resumo = RegistroRepository(session).obter(propriedade_id, registro_id)
    if resumo is None:
        raise NaoEncontrado(REGISTRO_NAO_ENCONTRADO)
    registro = resumo.registro
    if not registro.ativo:
        raise Conflito(None, f"{registro.identificacao} está inativo.")
    if resumo.status is StatusRegistro.VENDIDO or resumo.saldo == 0:
        raise Conflito(None, f"{registro.identificacao} não tem animais no saldo.")
    if dados.quantidade > resumo.saldo:
        raise DadosInvalidos(
            "quantidade",
            f"O saldo de {registro.identificacao} é de {resumo.saldo} "
            f"{'animal' if resumo.saldo == 1 else 'animais'}.",
        )
    meses = _meses_ate(hoje, dados.data_venda)
    if dados.data_venda < hoje:
        raise DadosInvalidos("data_venda", "A data simulada não pode ser passada.")
    if meses > MESES_A_FRENTE:
        raise DadosInvalidos("data_venda", "Simule uma venda de até dois anos à frente.")
    arrobas, rendimento = _arrobas(dados, resumo.rendimento_pct)  # type: ignore[arg-type]
    arrobas = arrobas.quantize(CENTAVO, rounding=ROUND_HALF_UP)
    if rendimento is not None:
        rendimento = rendimento.quantize(CENTAVO)

    projecao = projetar_saidas(session, propriedade_id, hoje, meses=meses, registro_id=registro_id)
    previstos = [
        saida
        for saida in projecao.saidas
        if saida.tipo is not TipoDeSaida.A_PAGAR and saida.data <= dados.data_venda
    ]
    custo_previsto = sum((saida.valor for saida in previstos), Decimal("0.00"))

    iniciais, eventos = VendaRepository(session).eventos(registro)
    try:
        custo_alocado = custo_alocado_simulado(iniciais, eventos, custo_previsto, dados.quantidade)
    except SaldoInsuficiente as erro:  # pragma: no cover - o saldo já foi conferido
        raise DadosInvalidos("quantidade", f"O saldo é de {erro.cabecas} cabeças.") from None

    receita = (arrobas * dados.preco_arroba).quantize(CENTAVO, rounding=ROUND_HALF_UP)
    despesas = (dados.despesas + receita * dados.despesas_pct / 100).quantize(
        CENTAVO, rounding=ROUND_HALF_UP
    )
    return Simulacao(
        registro_id=registro.id,
        registro=registro.identificacao,
        saldo=resumo.saldo,
        quantidade=dados.quantidade,
        data_venda=dados.data_venda,
        arrobas=arrobas,
        rendimento_pct=rendimento,
        preco_arroba=dados.preco_arroba,
        custo_previsto=custo_previsto,
        previstos=len(previstos),
        despesas=despesas,
        custo_alocado=custo_alocado,
        resultado=resultado_da_venda(
            arrobas, dados.preco_arroba, custo_alocado, despesas, dados.quantidade
        ),
    )
