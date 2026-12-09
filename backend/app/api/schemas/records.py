from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.api.schemas.gta import GtaOut
from app.application.herd.casos_de_uso import RegistroComAnimais
from app.domain.costs.regras import custo_do_saldo, custo_por_cabeca
from app.domain.herd.enums import ModoRegistro, OrigemRegistro, Sexo, SituacaoProducao
from app.domain.herd.regras import SituacaoAnimal, StatusRegistro
from app.domain.market.regras import comparar_com_cotacao
from app.domain.sales.regras import indicadores_do_saldo
from app.infrastructure.repositories.registros import AnimalDoRegistro, RegistroResumo


def _texto(tamanho: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=tamanho)


def _opcional(tamanho: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, max_length=tamanho)


Dinheiro = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
Peso = Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=2)]


class DadosDoAnimalIn(BaseModel):
    """RN06: todos opcionais. Texto vazio vale como não informado."""

    nome: Annotated[str, _opcional(80)] | None = None
    brinco: Annotated[str, _opcional(40)] | None = None
    sexo: Sexo | None = None
    raca: Annotated[str, _opcional(60)] | None = None
    cor: Annotated[str, _opcional(40)] | None = None
    data_nascimento: date | None = None
    nascimento_estimado: bool = False
    pasto_id: int | None = Field(default=None, gt=0)
    observacao: Annotated[str, _opcional(1000)] | None = None


class AnimalIn(BaseModel):
    """RF06: edição dos dados individuais de um animal. Texto vazio vale como não informado."""

    nome: Annotated[str, _opcional(80)] | None = None
    brinco: Annotated[str, _opcional(40)] | None = None
    sexo: Sexo | None = None
    raca: Annotated[str, _opcional(60)] | None = None
    cor: Annotated[str, _opcional(40)] | None = None
    data_nascimento: date | None = None
    nascimento_estimado: bool = False
    peso_inicial_kg: Peso | None = None
    pasto_id: int | None = Field(default=None, gt=0)
    observacao: Annotated[str, _opcional(1000)] | None = None


class PesagemIn(BaseModel):
    """RF08: uma pesagem do animal."""

    data_pesagem: date
    peso_kg: Peso
    observacao: Annotated[str, _opcional(200)] | None = None


class PesagemOut(BaseModel):
    id: int
    data_pesagem: date
    peso_kg: Decimal
    observacao: str | None


class AnimaisEmMassaIn(BaseModel):
    """RF06: preenche vários animais de uma vez. Só os campos enviados mudam; nome e brinco
    são de cada animal e não entram aqui."""

    animais: Annotated[list[int], Field(min_length=1, max_length=500)]
    sexo: Sexo | None = None
    raca: Annotated[str, _opcional(60)] | None = None
    cor: Annotated[str, _opcional(40)] | None = None
    data_nascimento: date | None = None
    nascimento_estimado: bool = False
    peso_inicial_kg: Peso | None = None
    pasto_id: int | None = Field(default=None, gt=0)
    observacao: Annotated[str, _opcional(1000)] | None = None


class DadosDoRegistroIn(BaseModel):
    identificacao: Annotated[str, _texto(80)]
    data_formacao: date
    origem: OrigemRegistro
    custo_aquisicao: Dinheiro = Decimal(0)
    observacao: Annotated[str, _opcional(1000)] | None = None


class NovoRegistroIn(DadosDoRegistroIn):
    """RF03: modo, quantidade e, no individual, os dados opcionais do animal."""

    modo_registro: ModoRegistro
    quantidade: Annotated[int, Field(ge=1)]
    peso_inicial_kg: Peso | None = None
    animal: DadosDoAnimalIn | None = None


class SituacaoIn(BaseModel):
    situacao_producao: SituacaoProducao


class AtivoIn(BaseModel):
    ativo: bool


class RegistroOut(BaseModel):
    id: int
    identificacao: str
    modo_registro: ModoRegistro
    origem: OrigemRegistro
    data_formacao: date
    custo_aquisicao: Decimal
    situacao_producao: SituacaoProducao
    status: StatusRegistro
    ativo: bool
    cabecas_total: int
    saldo: int
    tem_venda: bool
    racas: list[str]
    pastos: list[str] = Field(description="Pastos dos animais em estoque (RF06).")
    peso_medio_kg: Decimal | None
    tem_vinculos: bool = Field(
        description="Com custos, vendas ou movimentações: só inativa (RN04)."
    )
    observacao: str | None = Field(description="Texto livre do registro (até 1000 caracteres).")
    criado_em: datetime
    custo_acumulado: Decimal = Field(
        description="Aquisição + custos realizados não estornados (RN16)."
    )
    custo_alocado: Decimal = Field(
        description="Custo que saiu com as vendas não estornadas (RN17)."
    )
    perda_por_mortes: Decimal = Field(
        description="RF07: custo das cabeças que morreram (baixas por morte não estornadas)."
    )
    custo_por_cabeca: Decimal | None = Field(description="Custo do saldo ÷ cabeças no saldo.")
    receita: Decimal = Field(description="Soma das receitas das vendas não estornadas (RN19).")
    margem_bruta: Decimal | None = Field(description="RN20 e RN23; nula sem venda.")
    margem_liquida: Decimal | None = Field(description="RN21 e RN23; nula sem venda.")
    margem_parcial: bool = Field(description="RN23: há venda e ainda há saldo.")
    rendimento_pct: Decimal = Field(description="Rendimento de carcaça da propriedade (ADR 0007).")
    arrobas_saldo: Decimal | None = Field(description="RN18: arrobas estimadas do saldo.")
    custo_por_arroba_saldo: Decimal | None = Field(description="RN24.")
    ponto_de_equilibrio_saldo: Decimal | None = Field(description="RN25, sem as despesas.")
    diferenca_cotacao: Decimal | None = Field(
        description="RF27: cotação de referência menos o equilíbrio do saldo, em R$ / @."
    )
    abaixo_do_equilibrio: bool = Field(
        description="RN28: a cotação de referência está abaixo do equilíbrio do saldo."
    )

    @classmethod
    def de(cls, resumo: RegistroResumo, cotacao: Decimal | None) -> "RegistroOut":
        r = resumo.registro
        bruta = resumo.receita - resumo.custo_alocado if resumo.tem_venda else None
        saldo = (
            indicadores_do_saldo(
                custo_do_saldo(resumo.custo_acumulado, resumo.custo_alocado),
                resumo.peso_saldo_kg,
                resumo.rendimento_pct,
            )
            if resumo.saldo > 0
            else None
        )
        comparacao = comparar_com_cotacao(cotacao, saldo.ponto_de_equilibrio if saldo else None)
        return cls(
            id=r.id,
            identificacao=r.identificacao,
            modo_registro=r.modo_registro,
            origem=r.origem,
            data_formacao=r.data_formacao,
            custo_aquisicao=r.custo_aquisicao,
            situacao_producao=r.situacao_producao,
            status=resumo.status,
            ativo=r.ativo,
            cabecas_total=resumo.cabecas_total,
            saldo=resumo.saldo,
            tem_venda=resumo.tem_venda,
            racas=resumo.racas,
            pastos=resumo.pastos,
            peso_medio_kg=resumo.peso_medio_kg,
            tem_vinculos=resumo.tem_vinculos,
            observacao=r.observacao,
            criado_em=r.criado_em,
            custo_acumulado=resumo.custo_acumulado,
            custo_alocado=resumo.custo_alocado,
            perda_por_mortes=resumo.perda_por_mortes,
            custo_por_cabeca=custo_por_cabeca(
                resumo.custo_acumulado, resumo.custo_alocado, resumo.saldo
            ),
            receita=resumo.receita,
            margem_bruta=bruta,
            margem_liquida=None if bruta is None else bruta - resumo.despesas_venda,
            margem_parcial=resumo.tem_venda and resumo.saldo > 0,
            rendimento_pct=resumo.rendimento_pct,
            arrobas_saldo=saldo.arrobas if saldo else None,
            custo_por_arroba_saldo=saldo.custo_por_arroba if saldo else None,
            ponto_de_equilibrio_saldo=saldo.ponto_de_equilibrio if saldo else None,
            diferenca_cotacao=comparacao.diferenca if comparacao else None,
            abaixo_do_equilibrio=comparacao.abaixo_do_equilibrio if comparacao else False,
        )


class AnimalOut(BaseModel):
    id: int
    ordem: int
    nome: str | None
    brinco: str | None
    sexo: Sexo | None
    raca: str | None
    cor: str | None
    data_nascimento: date | None
    nascimento_estimado: bool
    peso_inicial_kg: Decimal | None
    peso_atual_kg: Decimal | None = Field(description="Última pesagem ou, sem ela, o peso inicial.")
    pasto_id: int | None
    observacao: str | None
    situacao: SituacaoAnimal

    @classmethod
    def de(cls, item: AnimalDoRegistro) -> "AnimalOut":
        a = item.animal
        return cls(
            id=a.id,
            ordem=item.ordem,
            nome=a.nome,
            brinco=a.brinco,
            sexo=a.sexo,
            raca=a.raca,
            cor=a.cor,
            data_nascimento=a.data_nascimento,
            nascimento_estimado=a.nascimento_estimado,
            peso_inicial_kg=a.peso_inicial_kg,
            peso_atual_kg=item.peso_atual_kg,
            pasto_id=a.pasto_id,
            observacao=a.observacao,
            situacao=item.situacao,
        )


class CustoPorCategoriaOut(BaseModel):
    categoria: str
    valor: Decimal


class RegistroDetalheOut(RegistroOut):
    animais: list[AnimalOut]
    aquisicao: Decimal = Field(description="Custo de aquisição da formação e das entradas.")
    custos_por_categoria: list[CustoPorCategoriaOut] = Field(description="RF18, sem a aquisição.")
    gta: GtaOut | None = Field(default=None, description="GTA do cadastro, se anexada.")

    @classmethod
    def com_animais(
        cls, dados: RegistroComAnimais, cotacao: Decimal | None
    ) -> "RegistroDetalheOut":
        resumo = dados.resumo
        return cls(
            **RegistroOut.de(resumo, cotacao).model_dump(),
            animais=[AnimalOut.de(item) for item in dados.animais],
            aquisicao=resumo.registro.custo_aquisicao + resumo.aquisicao_entradas,
            custos_por_categoria=[
                CustoPorCategoriaOut(categoria=linha.categoria, valor=linha.valor)
                for linha in dados.custos_por_categoria
            ],
            gta=GtaOut.ou_nada(resumo.registro),
        )
