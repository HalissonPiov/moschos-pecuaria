import { vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import type {
  AnimalApi,
  MovimentacaoApi,
  CategoriaApi,
  PastoApi,
  CompraApi,
  CorrecaoApi,
  ConfirmacaoApi,
  CustoApi,
  DadosDaPropriedadeApi,
  DadosDoRegistroApi,
  EdicaoDeCustoApi,
  EdicaoDePrevistoApi,
  EdicaoDeRecorrenciaApi,
  ProjecaoApi,
  PuloApi,
  RecorrenciaApi,
  SaidaApi,
  EdicaoDeNotaApi,
  NotaApi,
  NotaCriadaApi,
  NovaNotaApi,
  NovoPrevistoApi,
  NovaPropriedadeApi,
  NovaSimulacaoApi,
  NovaVendaApi,
  NovaBaixaApi,
  NovaEntradaApi,
  NovaPesagemApi,
  ConsultaRelatorioApi,
  RelatorioApi,
  PesagemApi,
  SimulacaoApi,
  VendaApi,
  CotacaoApi,
  CotacaoRegistradaApi,
  NovaCotacaoApi,
  ReferenciaApi,
  ResumoApi,
  PagamentoApi,
  ParametrosApi,
  NovoRegistroApi,
  SituacaoProducao,
  StatusRegistro,
  Usuario,
} from "@/shared/api/contracts";
import {
  getRecord,
  propertyTotalsFor,
  isPropertyId,
  listableProperties,
  properties,
  recordsForProperty,
  sales,
  salesForRecord,
  type LivestockRecord,
  type PropertyInfo,
  type RecordStatus,
} from "@/shared/demo/data";
import { safraAnimals, type LotAnimal } from "@/shared/demo/livestock";
import type { Propriedade, PropriedadeCriada } from "@/features/properties/api";
import type { Registro, RegistroDetalhe } from "@/features/herd/api";

/**
 * Adaptadores falsos usados por todos os testes de tela (registrados em setup.ts).
 * Devolvem as propriedades de demonstração no formato da API, com os mesmos ids (slugs),
 * para os cenários das telas que ainda não foram integradas continuarem valendo.
 * Cada teste pode trocar uma resposta com vi.mocked(...).mockResolvedValueOnce(...).
 */

export const usuarioDemo: Usuario = {
  id: 1,
  nome: "João Batista",
  email: "joao@fazendadabaixada.com.br",
};

export const CATEGORIAS_SUGERIDAS = ["Alimentação", "Sanidade", "Suplementos", "Locação", "Manutenção"];

export function demoParaPropriedade(info: PropertyInfo): Propriedade {
  const area = info.area.match(/^([\d.,]+)\s*ha$/)?.[1];
  return {
    id: info.id,
    nome: info.name,
    municipio: info.municipality,
    uf: info.uf,
    area_hectares: area ? Number(area.replace(/\./g, "").replace(",", ".")).toFixed(2) : null,
    titular_nome: info.owner,
    titularidade: info.confirmed ? "confirmada" : "declarada_por_gestor",
    papel: info.role === "Proprietário" ? "proprietario" : "gestor",
    aceite_declaracao_em: "2024-01-18T12:00:00Z",
    versao_termo: "1.0",
    rendimento_carcaca_pct: "50.00",
    praca_padrao: "Minas Gerais",
    dias_alerta_vencimento: 7,
    // A Baixada tem capa nos testes; as outras não.
    tem_capa: Boolean(info.cover),
  };
}

export function fakeAuthApi() {
  return {
    criarConta: vi.fn(async (dados: { nome: string; email: string }) => ({
      id: 2,
      nome: dados.nome,
      email: dados.email,
    })),
    entrar: vi.fn(async () => usuarioDemo),
    pedirRedefinicao: vi.fn(async () => undefined),
    redefinirSenha: vi.fn(async () => undefined),
    retomarSessao: vi.fn(async (): Promise<Usuario | null> => null),
    sair: vi.fn(async () => undefined),
  };
}

export function fakePropertiesApi() {
  return {
    listarPropriedades: vi.fn(async () => listableProperties.map(demoParaPropriedade)),
    fazendaDeTesteEmCriacao: vi.fn(async () => false),
    obterPropriedade: vi.fn(async (id: string) => {
      if (!isPropertyId(id)) throw new ApiError("Propriedade não encontrada.", 404);
      return demoParaPropriedade(properties[id]);
    }),
    cadastrarPropriedade: vi.fn(
      async (dados: NovaPropriedadeApi): Promise<PropriedadeCriada> => ({
        ...demoParaPropriedade(properties["nova-propriedade"]),
        nome: dados.nome,
        municipio: dados.municipio,
        uf: dados.uf,
        area_hectares: dados.area_hectares,
        titular_nome: dados.titular_nome,
        papel: dados.papel,
        titularidade: dados.papel === "proprietario" ? "confirmada" : "declarada_por_gestor",
        categorias_criadas: CATEGORIAS_SUGERIDAS,
      }),
    ),
    editarPropriedade: vi.fn(async (id: string, dados: DadosDaPropriedadeApi) => ({
      ...demoParaPropriedade(properties[id as keyof typeof properties]),
      ...dados,
    })),
    enviarCapa: vi.fn(async (id: string) => ({
      ...demoParaPropriedade(properties[id as keyof typeof properties]),
      tem_capa: true,
    })),
    removerCapa: vi.fn(async (id: string) => ({
      ...demoParaPropriedade(properties[id as keyof typeof properties]),
      tem_capa: false,
    })),
    baixarCapa: vi.fn(async () => new Blob(["capa"], { type: "image/jpeg" })),
    alterarParametros: vi.fn(async (id: string, dados: ParametrosApi) => ({
      ...demoParaPropriedade(properties[id as keyof typeof properties]),
      ...dados,
    })),
  };
}

// Rebanho -----------------------------------------------------------------------------

const statusDaApi: Record<RecordStatus, StatusRegistro> = {
  "Em produção": "em_producao",
  "Pronto para venda": "pronto_para_venda",
  "Parcialmente vendido": "parcialmente_vendido",
  Vendido: "vendido",
  Encerrado: "encerrado",
};

const situacaoDaApi: Record<LotAnimal["situation"], AnimalApi["situacao"]> = {
  "Em estoque": "em_estoque",
  Vendido: "vendido",
  "Baixado (morte)": "baixado_morte",
  "Baixado (descarte)": "baixado_descarte",
};

/** Animais de demonstração do registro: só o Lote Safra 24 tem dados individuais. */
function animaisDemo(record: LivestockRecord): AnimalApi[] {
  const situacao: AnimalApi["situacao"] =
    record.status === "Vendido" ? "vendido" : record.status === "Encerrado" ? "baixado_descarte" : "em_estoque";
  if (record.slug === "lote-safra-24") {
    return safraAnimals.map((animal, indice) => ({
      id: 1000 + indice,
      ordem: indice + 1,
      nome: animal.name || null,
      brinco: animal.tag || null,
      sexo: animal.sex === "Macho" ? "macho" : animal.sex === "Fêmea" ? "femea" : null,
      raca: animal.breed || null,
      cor: animal.color || null,
      data_nascimento: animal.birthDate || null,
      nascimento_estimado: animal.approximateDate,
      peso_inicial_kg: animal.initialWeight === null ? null : animal.initialWeight.toFixed(2),
      peso_atual_kg: animal.currentWeight === null ? null : animal.currentWeight.toFixed(2),
      pasto_id: null,
      observacao: animal.note || null,
      situacao: situacaoDaApi[animal.situation],
    }));
  }
  return Array.from({ length: record.original }, (_, indice) => ({
    id: 2000 + indice,
    ordem: indice + 1,
    nome: null,
    brinco: null,
    sexo: null,
    raca: null,
    cor: null,
    data_nascimento: null,
    nascimento_estimado: false,
    peso_inicial_kg: null,
    peso_atual_kg: null,
    pasto_id: null,
    observacao: null,
    situacao: indice < record.balance ? "em_estoque" : situacao === "em_estoque" ? "vendido" : situacao,
  }));
}

/** Margens e equilíbrio do registro de demonstração, a partir das vendas dele. */
function indicadoresDemo(record: LivestockRecord) {
  const vendas = salesForRecord(record.slug).filter((venda) => !venda.reversed);
  const soma = (campo: "revenue" | "grossMargin") => vendas.reduce((total, venda) => total + venda[campo], 0);
  return {
    receita: soma("revenue").toFixed(2),
    margem_bruta: vendas.length ? soma("grossMargin").toFixed(2) : null,
    margem_liquida: record.netMargin === null ? null : record.netMargin.toFixed(2),
    margem_parcial: record.marginPartial,
    rendimento_pct: "50.00",
    arrobas_saldo: record.balance > 0 ? record.balanceArrobas.toFixed(2) : null,
    custo_por_arroba_saldo: record.costPerArroba === null ? null : record.costPerArroba.toFixed(2),
    ponto_de_equilibrio_saldo: record.breakEven === null ? null : record.breakEven.toFixed(2),
    // RF27: comparado à cotação de referência dos fakes (R$ 318,00).
    diferenca_cotacao: record.breakEven === null ? null : (318 - record.breakEven).toFixed(2),
    abaixo_do_equilibrio: record.breakEven !== null && record.breakEven > 318,
  };
}

/** Registro de demonstração no formato da API, com o slug como id. */
export function demoParaRegistro(record: LivestockRecord): RegistroDetalhe {
  return {
    id: record.slug,
    identificacao: record.name,
    modo_registro: record.kind === "Lote" ? "lote" : "individual",
    origem: record.origin === "Aquisição" ? "aquisicao" : "nascimento",
    data_formacao: record.formationDate.split("/").reverse().join("-"),
    custo_aquisicao: record.acquisitionCost.toFixed(2),
    situacao_producao: record.status === "Pronto para venda" ? "pronto_para_venda" : "em_producao",
    status: statusDaApi[record.status],
    ativo: !record.inactive,
    cabecas_total: record.original,
    saldo: record.balance,
    tem_venda: record.hasSale,
    racas: record.breed === "—" ? [] : [record.breed],
    pastos: record.pasture === "—" ? [] : [record.pasture],
    peso_medio_kg: record.avgWeightKg === null ? null : record.avgWeightKg.toFixed(2),
    tem_vinculos: record.costsByCategory.length > 0 || record.hasSale || record.writeOffs.length > 0,
    criado_em: "2026-01-01T12:00:00Z",
    custo_acumulado: record.accumulatedCost.toFixed(2),
    custo_alocado: record.allocatedCost.toFixed(2),
    perda_por_mortes: (record.deathLoss ?? 0).toFixed(2),
    custo_por_cabeca: record.balance > 0 ? record.costPerHead.toFixed(2) : null,
    ...indicadoresDemo(record),
    observacao: record.notes || null,
    animais: animaisDemo(record),
    aquisicao: record.acquisitionCost.toFixed(2),
    custos_por_categoria: record.costsByCategory
      .filter((linha) => linha.kind === "custo")
      .map((linha) => ({ categoria: linha.category, valor: linha.value.toFixed(2) })),
  };
}

function registroDemo(propriedadeId: string, registroId: string) {
  const record = getRecord(registroId);
  if (!record || record.propertyId !== propriedadeId) {
    throw new ApiError("Lote ou animal não encontrado.", 404);
  }
  return demoParaRegistro(record);
}

/** Baixas de exemplo do registro, como a API as devolve. */
export function movimentacoesDemo(record: LivestockRecord): MovimentacaoApi[] {
  return record.writeOffs.map((baixa, indice) => ({
    id: indice + 1,
    tipo: baixa.type === "Morte" ? "baixa_morte" : "baixa_descarte",
    data_movimentacao: baixa.date.split("/").reverse().join("-"),
    quantidade: baixa.heads,
    custo_aquisicao: "0.00",
    custo_perdido: baixa.type === "Morte" ? "150.00" : "0.00",
    observacao: null,
    estornada_em: null,
    autor: "Ana Batista",
    animais: [],
    criado_em: "2026-01-01T12:00:00Z",
  }));
}

export function fakeHerdApi() {
  return {
    enviarGtaDoRegistro: vi.fn(async (_p: string, _r: string, arquivo: File) => ({
      nome: arquivo.name,
      tipo: arquivo.type || "application/pdf",
    })),
    removerGtaDoRegistro: vi.fn(async () => {}),
    baixarGtaDoRegistro: vi.fn(async () => new Blob(["%PDF-1.7"], { type: "application/pdf" })),
    listarRegistros: vi.fn(async (propriedadeId: string): Promise<Registro[]> =>
      recordsForProperty(propriedadeId, { includeInactive: true }).map(demoParaRegistro),
    ),
    obterRegistro: vi.fn(async (propriedadeId: string, registroId: string) =>
      registroDemo(propriedadeId, registroId),
    ),
    cadastrarRegistro: vi.fn(
      async (_propriedadeId: string, dados: NovoRegistroApi): Promise<RegistroDetalhe> => ({
        id: "novo-registro",
        identificacao: dados.identificacao,
        modo_registro: dados.modo_registro,
        origem: dados.origem,
        data_formacao: dados.data_formacao,
        custo_aquisicao: dados.custo_aquisicao,
        situacao_producao: "em_producao",
        status: "em_producao",
        ativo: true,
        cabecas_total: dados.quantidade,
        saldo: dados.quantidade,
        tem_venda: false,
        racas: dados.animal?.raca ? [dados.animal.raca] : [],
        pastos: [],
        peso_medio_kg: dados.peso_inicial_kg,
        tem_vinculos: false,
        criado_em: "2026-11-20T12:00:00Z",
        custo_acumulado: dados.custo_aquisicao,
        custo_alocado: "0.00",
        perda_por_mortes: "0.00",
        custo_por_cabeca: (Number(dados.custo_aquisicao) / dados.quantidade).toFixed(2),
        receita: "0.00",
        margem_bruta: null,
        margem_liquida: null,
        margem_parcial: false,
        rendimento_pct: "50.00",
        arrobas_saldo: null,
        custo_por_arroba_saldo: null,
        ponto_de_equilibrio_saldo: null,
        diferenca_cotacao: null,
        abaixo_do_equilibrio: false,
        animais: [],
        observacao: dados.observacao ?? null,
        aquisicao: dados.custo_aquisicao,
        custos_por_categoria: [],
      }),
    ),
    editarRegistro: vi.fn(
      async (propriedadeId: string, registroId: string, dados: DadosDoRegistroApi) => ({
        ...registroDemo(propriedadeId, registroId),
        ...dados,
      }),
    ),
    alterarSituacao: vi.fn(
      async (propriedadeId: string, registroId: string, situacao: SituacaoProducao) => ({
        ...registroDemo(propriedadeId, registroId),
        situacao_producao: situacao,
        status: situacao,
      }),
    ),
    alterarAtivo: vi.fn(async (propriedadeId: string, registroId: string, ativo: boolean) => ({
      ...registroDemo(propriedadeId, registroId),
      ativo,
    })),
    excluirRegistro: vi.fn(async () => undefined),
    editarAnimal: vi.fn(async (propriedadeId: string, registroId: string) =>
      registroDemo(propriedadeId, registroId),
    ),
    listarPesagens: vi.fn(
      async (): Promise<PesagemApi[]> => [
        { id: 1, data_pesagem: "2026-02-15", peso_kg: "418.00", observacao: "Pesagem após manejo." },
        { id: 2, data_pesagem: "2026-06-18", peso_kg: "452.00", observacao: null },
        { id: 3, data_pesagem: "2026-11-05", peso_kg: "472.00", observacao: "Última pesagem." },
      ],
    ),
    registrarPesagem: vi.fn(
      async (propriedadeId: string, registroId: string, _animalId: number, _dados: NovaPesagemApi) =>
        registroDemo(propriedadeId, registroId),
    ),
    excluirPesagem: vi.fn(async (propriedadeId: string, registroId: string) =>
      registroDemo(propriedadeId, registroId),
    ),
    editarAnimaisEmMassa: vi.fn(async (propriedadeId: string, registroId: string) =>
      registroDemo(propriedadeId, registroId),
    ),
    listarMovimentacoes: vi.fn(async (propriedadeId: string, registroId: string) => {
      registroDemo(propriedadeId, registroId);
      return movimentacoesDemo(getRecord(registroId)!);
    }),
    registrarEntrada: vi.fn(
      async (_p: string, _r: string, dados: NovaEntradaApi): Promise<MovimentacaoApi> => ({
        id: 900,
        tipo: "entrada",
        data_movimentacao: dados.data_movimentacao,
        quantidade: dados.quantidade,
        custo_aquisicao: dados.custo_aquisicao,
        custo_perdido: "0.00",
        observacao: dados.observacao,
        estornada_em: null,
        autor: "João Batista",
        animais: [],
        criado_em: "2026-11-20T12:00:00Z",
      }),
    ),
    registrarBaixa: vi.fn(
      async (_p: string, _r: string, dados: NovaBaixaApi): Promise<MovimentacaoApi> => ({
        id: 901,
        tipo: dados.tipo === "morte" ? "baixa_morte" : "baixa_descarte",
        data_movimentacao: dados.data_movimentacao,
        quantidade: dados.quantidade,
        custo_aquisicao: "0.00",
        custo_perdido: dados.tipo === "morte" ? "150.00" : "0.00",
        observacao: dados.observacao,
        estornada_em: null,
        autor: "João Batista",
        animais: [],
        criado_em: "2026-11-20T12:00:00Z",
      }),
    ),
    estornarMovimentacao: vi.fn(async (_p: string, _r: string, id: number): Promise<MovimentacaoApi> => ({
      ...movimentacoesDemo(getRecord("lote-descarte-22")!)[0],
      id,
      estornada_em: "2026-11-20T12:00:00Z",
    })),
    listarPastos: vi.fn(async (): Promise<PastoApi[]> => pastosDemo.map((pasto) => ({ ...pasto }))),
    criarPasto: vi.fn(
      async (_p: string, dados: { nome: string; area_hectares: string | null }): Promise<PastoApi> => ({
        id: 99,
        nome: dados.nome,
        area_hectares: dados.area_hectares,
        ativo: true,
        animais: 0,
        tem_historico: false,
      }),
    ),
    editarPasto: vi.fn(
      async (_p: string, id: number, dados: { nome: string; area_hectares: string | null }) => ({
        ...pastosDemo.find((pasto) => pasto.id === id)!,
        ...dados,
      }),
    ),
    alterarPastoAtivo: vi.fn(async (_p: string, id: number, ativo: boolean) => ({
      ...pastosDemo.find((pasto) => pasto.id === id)!,
      ativo,
    })),
    excluirPasto: vi.fn(async () => undefined),
  };
}

export const pastosDemo: PastoApi[] = [
  { id: 1, nome: "Piquete da Serra", area_hectares: "18.00", ativo: true, animais: 31, tem_historico: true },
  { id: 2, nome: "Pasto do Córrego", area_hectares: "24.50", ativo: true, animais: 0, tem_historico: true },
  { id: 3, nome: "Pasto Novo", area_hectares: null, ativo: true, animais: 0, tem_historico: false },
];

// Custos ------------------------------------------------------------------------------

export const categoriasDemo: CategoriaApi[] = [
  { id: 1, nome: "Alimentação", sugerida: true, ativa: true, lancamentos: 2 },
  { id: 2, nome: "Sanidade", sugerida: true, ativa: true, lancamentos: 1 },
  { id: 3, nome: "Suplementos", sugerida: true, ativa: true, lancamentos: 0 },
  { id: 4, nome: "Locação", sugerida: true, ativa: false, lancamentos: 1 },
];

function custoDemo(dados: Partial<CustoApi> & Pick<CustoApi, "id" | "descricao" | "valor">): CustoApi {
  const previsto = dados.natureza === "previsto";
  return {
    recorrencia_id: null,
    periodicidade: null,
    situacao_previsto: previsto ? (dados.estornado_em ? "cancelado" : "pendente") : null,
    natureza: "realizado",
    data_compra: "2026-11-05",
    categoria_id: 1,
    categoria: "Alimentação",
    fornecedor: "Agropecuária Ponte Nova",
    registro_id: 0,
    registro: "Lote Safra 24",
    autor: "João Batista",
    nota_fiscal_id: null,
    situacao_pagamento: "pago",
    data_vencimento: null,
    data_pagamento: dados.data_compra ?? "2026-11-05",
    estornado_em: null,
    criado_em: "2026-11-05T12:00:00Z",
    bloqueado: false,
    ...dados,
  };
}

/** Lançamentos da Fazenda da Baixada nos testes de tela (o destino é o nome do registro). */
export const custosDemo: CustoApi[] = [
  custoDemo({
    id: 11,
    descricao: "Sal mineral proteinado",
    valor: "2184.70",
    categoria_id: 3,
    categoria: "Suplementos",
    nota_fiscal_id: 31,
  }),
  custoDemo({
    id: 12,
    descricao: "Ração de crescimento",
    valor: "2150.00",
    data_compra: "2026-11-14",
    registro: "Lote Bezerros Sul",
    fornecedor: "Casa do Criador",
    // A pagar, vence em 5 dias (hoje nos testes: 20/11/2026).
    situacao_pagamento: "a_pagar",
    data_vencimento: "2026-11-25",
    data_pagamento: null,
  }),
  custoDemo({
    id: 13,
    descricao: "Vacina contra clostridiose",
    valor: "786.45",
    data_compra: "2026-10-22",
    categoria_id: 2,
    categoria: "Sanidade",
    fornecedor: "Vet Rural",
    // Vencido há 2 dias.
    situacao_pagamento: "a_pagar",
    data_vencimento: "2026-11-18",
    data_pagamento: null,
  }),
  custoDemo({
    id: 14,
    descricao: "Ração de recria",
    valor: "1180.00",
    data_compra: "2026-05-20",
    registro: "Lote Recria 23",
    bloqueado: true,
  }),
  custoDemo({
    id: 15,
    descricao: "Locação de pasto",
    valor: "3250.00",
    data_compra: "2026-10-06",
    categoria_id: 4,
    categoria: "Locação",
    fornecedor: "Carlos Andrade",
    estornado_em: "2026-10-10T12:00:00Z",
  }),
];

/** Previstos da Baixada (A6; hoje nos testes: 20/11/2026): um já chegou à data, um futuro
 * e um cancelado. Não têm situação de pagamento (RN12). */
export const previstosDemo: CustoApi[] = [
  custoDemo({
    id: 21,
    natureza: "previsto",
    descricao: "Ração mensal",
    valor: "4680.00",
    data_compra: "2026-11-18",
    situacao_pagamento: null,
    data_pagamento: null,
  }),
  custoDemo({
    id: 22,
    natureza: "previsto",
    descricao: "Manutenção do curral",
    valor: "850.00",
    data_compra: "2026-12-15",
    categoria_id: 2,
    categoria: "Sanidade",
    fornecedor: null,
    registro: "Lote Bezerros Sul",
    situacao_pagamento: null,
    data_pagamento: null,
  }),
  custoDemo({
    id: 23,
    natureza: "previsto",
    descricao: "Vermífugo",
    valor: "300.00",
    data_compra: "2026-12-01",
    categoria_id: 2,
    categoria: "Sanidade",
    situacao_pagamento: null,
    data_pagamento: null,
    estornado_em: "2026-11-19T12:00:00Z",
  }),
  custoDemo({
    id: 24,
    natureza: "previsto",
    descricao: "Sal mineral",
    valor: "400.00",
    data_compra: "2026-12-05",
    categoria_id: 3,
    categoria: "Suplementos",
    situacao_pagamento: null,
    data_pagamento: null,
    recorrencia_id: 7,
    periodicidade: "mensal",
  }),
];

/** A recorrência do sal mineral (A7): o previsto 24 é o pendente. */
export function recorrenciaDemo(): RecorrenciaApi {
  return {
    id: 7,
    descricao: "Sal mineral",
    valor: "400.00",
    periodicidade: "mensal",
    proxima_data: "2026-12-05",
    ativa: true,
    encerrada_em: null,
    categoria_id: 3,
    categoria: "Suplementos",
    fornecedor: "Agropecuária Ponte Nova",
    registro_id: 0,
    registro: "Lote Safra 24",
    previsto_id: 24,
  };
}

/** Projeção da Baixada (A8; hoje nos testes: 20/11/2026), de novembro em diante. */
export function projecaoDemo(meses = 6, registroId?: number): ProjecaoApi {
  const saida = (dados: Partial<SaidaApi> & Pick<SaidaApi, "tipo" | "descricao" | "valor" | "data" | "mes">): SaidaApi => ({
    atrasada: false,
    registro_id: 7,
    registro: "Lote Safra 24",
    categoria: "Alimentação",
    custo_id: null,
    recorrencia_id: null,
    periodicidade: null,
    ...dados,
  });
  const todas: SaidaApi[] = [
    saida({ tipo: "a_pagar", descricao: "Vacina contra clostridiose", valor: "1200.00", data: "2026-11-10", mes: "2026-11-01", atrasada: true, custo_id: 3, categoria: "Sanidade" }),
    saida({ tipo: "previsto", descricao: "Ração mensal", valor: "4680.00", data: "2026-11-18", mes: "2026-11-01", atrasada: true, custo_id: 21 }),
    saida({ tipo: "previsto", descricao: "Sal mineral", valor: "400.00", data: "2026-12-05", mes: "2026-12-01", custo_id: 24, recorrencia_id: 7, periodicidade: "mensal", categoria: "Suplementos" }),
    saida({ tipo: "previsto", descricao: "Manutenção do curral", valor: "850.00", data: "2026-12-15", mes: "2026-12-01", custo_id: 22, registro_id: 8, registro: "Lote Bezerros Sul", categoria: "Sanidade" }),
    saida({ tipo: "estimado", descricao: "Sal mineral", valor: "400.00", data: "2027-01-05", mes: "2027-01-01", recorrencia_id: 7, periodicidade: "mensal", categoria: "Suplementos" }),
    saida({ tipo: "estimado", descricao: "Sal mineral", valor: "400.00", data: "2027-02-05", mes: "2027-02-01", recorrencia_id: 7, periodicidade: "mensal", categoria: "Suplementos" }),
  ];
  const meses_ = Array.from({ length: meses }, (_, i) => {
    const data = new Date(2026, 10 + i, 1);
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const saidas = todas.filter((s) => meses_.includes(s.mes) && (!registroId || s.registro_id === registroId));
  const soma = (lista: SaidaApi[]) => lista.reduce((t, s) => t + Number(s.valor), 0).toFixed(2);
  const linhas = meses_.map((mes) => {
    const doMes = saidas.filter((s) => s.mes === mes);
    return {
      mes,
      previsto: soma(doMes.filter((s) => s.tipo === "previsto")),
      a_pagar: soma(doMes.filter((s) => s.tipo === "a_pagar")),
      estimado: soma(doMes.filter((s) => s.tipo === "estimado")),
      total: soma(doMes),
    };
  });
  return { total: soma(saidas), meses: linhas, saidas };
}

/** Notas da Fazenda da Baixada: uma com lançamento ativo (o sal mineral) e uma sem. */
export const notasDemo: NotaApi[] = [
  {
    id: 31,
    fornecedor: "Agropecuária Ponte Nova",
    numero_documento: "18492",
    data_compra: "2026-11-05",
    valor_total: "2400.00",
    autor: "João Batista",
    lancamentos_ativos: 1,
    soma_lancamentos: "2184.70",
    diferenca: "215.30",
    criado_em: "2026-11-05T12:00:00Z",
  },
  {
    id: 32,
    fornecedor: "Vet Rural",
    numero_documento: null,
    data_compra: "2026-10-10",
    valor_total: "320.00",
    autor: "Ana Batista",
    lancamentos_ativos: 0,
    soma_lancamentos: "0.00",
    diferenca: "320.00",
    criado_em: "2026-10-10T12:00:00Z",
  },
];

export function fakeCostsApi() {
  const categoria = (id: number) => categoriasDemo.find((c) => c.id === id) ?? categoriasDemo[0];
  return {
    listarCategorias: vi.fn(async () => categoriasDemo.map((c) => ({ ...c }))),
    criarCategoria: vi.fn(async (_p: string, nome: string): Promise<CategoriaApi> => ({
      id: 99,
      nome,
      sugerida: false,
      ativa: true,
      lancamentos: 0,
    })),
    renomearCategoria: vi.fn(async (_p: string, id: number, nome: string) => ({ ...categoria(id), nome })),
    alterarCategoriaAtiva: vi.fn(async (_p: string, id: number, ativa: boolean) => ({ ...categoria(id), ativa })),
    excluirCategoria: vi.fn(async () => undefined),
    listarFornecedores: vi.fn(async () => [
      { id: 1, nome: "Agropecuária Ponte Nova" },
      { id: 2, nome: "Vet Rural" },
    ]),
    obterSugestaoDoFornecedor: vi.fn(async (_p: string, nome: string) =>
      nome === "Vet Rural"
        ? { descricao: "Sal mineral proteinado", categoria_id: 1, categoria: "Suplementos" }
        : null,
    ),
    registrarCompra: vi.fn(async (_p: string, compra: CompraApi) =>
      compra.itens.map((item, indice) =>
        custoDemo({
          id: 500 + indice,
          descricao: item.descricao,
          valor: item.valor,
          data_compra: compra.data_compra,
          categoria_id: item.categoria_id,
          registro_id: item.registro_id,
          fornecedor: compra.fornecedor,
        }),
      ),
    ),
    listarCustos: vi.fn(async (_p: string, registroId?: string) =>
      registroId ? custosDemo.filter((custo) => custo.registro === getRecord(registroId)?.name) : custosDemo,
    ),
    editarCusto: vi.fn(async (_p: string, id: number, dados: EdicaoDeCustoApi) => {
      const atual = custosDemo.find((custo) => custo.id === id)!;
      return {
        ...atual,
        descricao: dados.descricao,
        valor: dados.valor,
        categoria_id: dados.categoria_id,
        categoria: categoria(dados.categoria_id).nome,
      };
    }),
    alterarPagamento: vi.fn(async (_p: string, id: number, pagamento: PagamentoApi): Promise<CustoApi> => ({
      ...custosDemo.find((custo) => custo.id === id)!,
      situacao_pagamento: pagamento.situacao,
      data_vencimento: pagamento.data_vencimento ?? null,
      data_pagamento: pagamento.situacao === "pago" ? (pagamento.data_pagamento ?? "2026-11-20") : null,
    })),
    estornarCusto: vi.fn(async (_p: string, id: number) => ({
      ...custosDemo.find((custo) => custo.id === id)!,
      estornado_em: "2026-11-20T12:00:00Z",
    })),
    listarNotas: vi.fn(async () => notasDemo.map((nota) => ({ ...nota }))),
    listarPrevistos: vi.fn(async () => previstosDemo.map((custo) => ({ ...custo }))),
    lancarPrevisto: vi.fn(async (_p: string, previsto: NovoPrevistoApi) =>
      custoDemo({
        id: 600,
        natureza: "previsto",
        descricao: previsto.descricao,
        valor: previsto.valor,
        data_compra: previsto.data_prevista,
        categoria_id: previsto.categoria_id,
        categoria: categoria(previsto.categoria_id).nome,
        registro_id: previsto.registro_id,
        fornecedor: previsto.fornecedor ?? null,
        situacao_pagamento: null,
        data_pagamento: null,
      }),
    ),
    editarPrevisto: vi.fn(async (_p: string, id: number, dados: EdicaoDePrevistoApi) => ({
      ...previstosDemo.find((custo) => custo.id === id)!,
      descricao: dados.descricao,
      valor: dados.valor,
      data_compra: dados.data_prevista,
    })),
    cancelarPrevisto: vi.fn(async (_p: string, id: number) => ({
      ...previstosDemo.find((custo) => custo.id === id)!,
      estornado_em: "2026-11-20T12:00:00Z",
      situacao_previsto: "cancelado" as const,
    })),
    confirmarPrevisto: vi.fn(async (_p: string, id: number, dados: ConfirmacaoApi): Promise<CustoApi> => ({
      ...previstosDemo.find((custo) => custo.id === id)!,
      natureza: "realizado",
      valor: dados.valor,
      data_compra: dados.data_compra,
      situacao_pagamento: dados.pagamento.situacao,
      data_vencimento: dados.pagamento.data_vencimento ?? null,
      data_pagamento:
        dados.pagamento.situacao === "pago" ? (dados.pagamento.data_pagamento ?? dados.data_compra) : null,
    })),
    pularPrevisto: vi.fn(async (_p: string, id: number): Promise<PuloApi> => {
      const custo = previstosDemo.find((item) => item.id === id)!;
      return {
        pulado: { ...custo, estornado_em: "2026-11-20T12:00:00Z", situacao_previsto: "pulado" },
        seguinte: { ...custo, id: 700, data_compra: "2027-01-05" },
      };
    }),
    listarRecorrencias: vi.fn(async () => [recorrenciaDemo()]),
    obterProjecao: vi.fn(async (_p: string, meses: number, registroId?: number) => projecaoDemo(meses, registroId)),
    alterarRecorrencia: vi.fn(async (_p: string, _id: number, dados: EdicaoDeRecorrenciaApi) => ({
      ...recorrenciaDemo(),
      ...dados,
    })),
    encerrarRecorrencia: vi.fn(async () => ({
      ...recorrenciaDemo(),
      ativa: false,
      encerrada_em: "2026-11-20",
      previsto_id: null,
    })),
    baixarFotoDaNota: vi.fn(async () => new Blob(["foto"], { type: "image/jpeg" })),
    registrarNota: vi.fn(
      async (_p: string, dados: NovaNotaApi): Promise<NotaCriadaApi> => ({
        ...notasDemo[0],
        id: 40,
        fornecedor: dados.fornecedor,
        numero_documento: dados.numero_documento,
        data_compra: dados.data_compra,
        valor_total: dados.valor_total,
        custos: [],
      }),
    ),
    editarNota: vi.fn(async (_p: string, id: number, dados: EdicaoDeNotaApi) => ({
      ...notasDemo.find((nota) => nota.id === id)!,
      ...dados,
    })),
    trocarFotoDaNota: vi.fn(async (_p: string, id: number) => notasDemo.find((nota) => nota.id === id)!),
    excluirNota: vi.fn(async () => undefined),
  };
}

// Vendas ------------------------------------------------------------------------------

/** Venda de demonstração no formato da API (o registro é o slug, como nos outros fakes). */
export function demoParaVenda(venda: (typeof sales)[number]): VendaApi {
  return {
    id: Number(venda.id.replace(/\D/g, "")) || 1,
    registro_id: venda.recordSlug as unknown as number,
    registro: venda.lot,
    data_venda: venda.date.split("/").reverse().join("-"),
    quantidade: venda.heads,
    comprador: venda.buyer,
    peso_vivo_kg: venda.liveWeight ? venda.liveWeight.toFixed(2) : null,
    arrobas_carcaca_informadas: null,
    rendimento_pct: venda.yieldRate ? venda.yieldRate.toFixed(2) : null,
    arrobas: venda.arrobas.toFixed(2),
    preco_arroba: venda.price.toFixed(2),
    receita: venda.revenue.toFixed(2),
    custo_alocado: venda.allocatedCost.toFixed(2),
    custo_por_cabeca: venda.costPerHead.toFixed(2),
    margem_bruta: venda.grossMargin.toFixed(2),
    despesas: venda.expenses.toFixed(2),
    despesas_descricao: venda.expenseLines.map((linha) => linha.name).join(", ") || null,
    margem_liquida: venda.netMargin.toFixed(2),
    custo_por_arroba: venda.costPerArroba.toFixed(2),
    ponto_de_equilibrio: venda.breakEven.toFixed(2),
    animais: Array.from({ length: venda.heads }, (_, i) => venda.headsBefore - venda.heads + i + 1),
    autor: venda.author,
    observacao: null,
    estornada_em: venda.reversed ? "2026-11-01T12:00:00Z" : null,
    saldo_apos: venda.reversed ? null : venda.headsBefore - venda.heads,
    criado_em: "2026-11-01T12:00:00Z",
  };
}

/** A10: a conta da API em versão simples, para as telas (custo do saldo: R$ 600 por cabeça). */
export function simulacaoDemo(registroId: string, dados: NovaSimulacaoApi): SimulacaoApi {
  const rendimento = Number(dados.rendimento_pct ?? 50);
  const arrobas = dados.arrobas_carcaca ? Number(dados.arrobas_carcaca) : (Number(dados.peso_vivo_kg) * rendimento) / 100 / 15;
  const receita = arrobas * Number(dados.preco_arroba);
  const custo = 600 * dados.quantidade;
  const despesas = Number(dados.despesas) + (receita * Number(dados.despesas_pct)) / 100;
  const dinheiro = (valor: number) => valor.toFixed(2);
  return {
    estimativa: true,
    registro_id: Number(registroId),
    registro: "Lote Safra 24",
    saldo: 7,
    quantidade: dados.quantidade,
    data_venda: dados.data_venda,
    arrobas: dinheiro(arrobas),
    rendimento_pct: dados.arrobas_carcaca ? null : dinheiro(rendimento),
    preco_arroba: dados.preco_arroba,
    receita: dinheiro(receita),
    custo_previsto: "0.00",
    previstos: 0,
    custo_alocado: dinheiro(custo),
    custo_por_cabeca: "600.00",
    despesas: dinheiro(despesas),
    margem_bruta: dinheiro(receita - custo),
    margem_liquida: dinheiro(receita - custo - despesas),
    custo_por_arroba: dinheiro(custo / arrobas),
    ponto_de_equilibrio: dinheiro((custo + despesas) / arrobas),
  };
}

export function fakeSalesApi() {
  return {
    enviarGtaDaVenda: vi.fn(async (_p: string, _v: string, arquivo: File) => ({
      nome: arquivo.name,
      tipo: arquivo.type || "application/pdf",
    })),
    removerGtaDaVenda: vi.fn(async () => {}),
    baixarGtaDaVenda: vi.fn(async () => new Blob(["%PDF-1.7"], { type: "application/pdf" })),
    listarVendas: vi.fn(async (propriedadeId: string, registroId?: string) => {
      const slugs = new Set(recordsForProperty(propriedadeId, { includeInactive: true }).map((r) => r.slug));
      return sales
        .filter((venda) => slugs.has(venda.recordSlug) && (!registroId || venda.recordSlug === registroId))
        .map(demoParaVenda);
    }),
    listarCompradores: vi.fn(async () => [
      { id: 1, nome: "Frigorífico União" },
      { id: 2, nome: "José Carlos" },
    ]),
    listarCorrecoes: vi.fn(async (): Promise<CorrecaoApi[]> => []),
    simularVenda: vi.fn(async (_p: string, registroId: string, dados: NovaSimulacaoApi) => simulacaoDemo(registroId, dados)),
    editarVenda: vi.fn(async (_p: string, vendaId: string, dados: NovaVendaApi): Promise<VendaApi> => {
      const venda = sales.map(demoParaVenda).find((item) => String(item.id) === vendaId) ?? demoParaVenda(sales[0]);
      return { ...venda, quantidade: dados.quantidade, preco_arroba: dados.preco_arroba, comprador: dados.comprador };
    }),
    estornarVenda: vi.fn(async (_p: string, vendaId: string): Promise<VendaApi> => {
      const venda = sales.map(demoParaVenda).find((item) => String(item.id) === vendaId) ?? demoParaVenda(sales[0]);
      return { ...venda, animais: [], estornada_em: "2026-11-20T12:00:00Z" };
    }),
    registrarVenda: vi.fn(async (_p: string, registroId: string, dados: NovaVendaApi): Promise<VendaApi> => {
      const record = getRecord(registroId);
      const arrobas = dados.arrobas_carcaca ?? (Number(dados.peso_vivo_kg) * 0.5 / 15).toFixed(2);
      return {
        ...demoParaVenda(sales[0]),
        id: 900,
        registro_id: registroId as unknown as number,
        registro: record?.name ?? "Lote",
        data_venda: dados.data_venda,
        quantidade: dados.quantidade,
        comprador: dados.comprador,
        arrobas,
        preco_arroba: dados.preco_arroba,
        receita: (Number(arrobas) * Number(dados.preco_arroba)).toFixed(2),
      };
    }),
  };
}

/** Cotações da Baixada: a de referência é Minas Gerais, R$ 318,00 em 06/11/2026 (há 14 dias). */
export const cotacoesDemo: CotacaoApi[] = [
  { id: 3, data_cotacao: "2026-11-06", praca: "Minas Gerais", sub_praca: null, valor_arroba: "318.00", fonte: "Escritório local", criado_em: "2026-11-06T12:00:00Z" },
  { id: 2, data_cotacao: "2026-10-28", praca: "Minas Gerais", sub_praca: null, valor_arroba: "312.00", fonte: "Frigorífico", criado_em: "2026-10-28T12:00:00Z" },
  { id: 1, data_cotacao: "2026-10-14", praca: "Minas Gerais", sub_praca: "Triângulo Mineiro", valor_arroba: "315.50", fonte: "Sindicato rural", criado_em: "2026-10-14T12:00:00Z" },
];

export function fakeMarketApi() {
  return {
    listarCotacoes: vi.fn(async (): Promise<CotacaoApi[]> => cotacoesDemo),
    cotacaoDeReferencia: vi.fn(
      async (): Promise<ReferenciaApi> => ({
        praca: "Minas Gerais",
        cotacao: cotacoesDemo[0],
        dias: 14,
        desatualizada: true,
      }),
    ),
    registrarCotacao: vi.fn(async (_p: string, dados: NovaCotacaoApi) => salvarCotacaoFalsa(null, dados)),
    editarCotacao: vi.fn(async (_p: string, id: string, dados: NovaCotacaoApi) => salvarCotacaoFalsa(Number(id), dados)),
    excluirCotacao: vi.fn(async () => undefined),
  };
}

/** RN26 nos fakes: mesma data, praça, sub-praça e fonte pede confirmação. */
function salvarCotacaoFalsa(id: number | null, dados: NovaCotacaoApi): CotacaoRegistradaApi {
  const igual = (a: string | null, b: string | null) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
  const repetida = cotacoesDemo.find(
    (c) =>
      c.id !== id &&
      c.data_cotacao === dados.data_cotacao &&
      igual(c.praca, dados.praca) &&
      igual(c.sub_praca, dados.sub_praca) &&
      igual(c.fonte, dados.fonte),
  );
  if (repetida && !dados.substituir) {
    throw new ApiError(
      `Já existe uma cotação de ${repetida.praca} em 06/11/2026 pela fonte ${repetida.fonte} (R$ 318,00 / @). Substituir pelo novo valor?`,
      409,
      "duplicada",
    );
  }
  return {
    id: id ?? repetida?.id ?? 99,
    data_cotacao: dados.data_cotacao,
    praca: dados.praca,
    sub_praca: dados.sub_praca,
    valor_arroba: dados.valor_arroba,
    fonte: dados.fonte,
    criado_em: "2026-11-20T12:00:00Z",
    substituida: Boolean(repetida),
  };
}

/** Resumo da Baixada a partir dos dados de demonstração (54 cabeças, R$ 122.372,48). */
export function fakeDashboardApi() {
  return {
    obterResumo: vi.fn(async (propriedadeId: string): Promise<ResumoApi> => {
      const totais = propertyTotalsFor(propriedadeId);
      const ativos = recordsForProperty(propriedadeId);
      const comSaldo = ativos.filter((r) => r.balance > 0);
      const categorias = new Map<string, number>();
      comSaldo.forEach((r) =>
        r.costsByCategory
          .filter((linha) => linha.kind === "custo")
          .forEach((linha) => categorias.set(linha.category, (categorias.get(linha.category) ?? 0) + linha.value)),
      );
      const contar = (status: StatusRegistro) =>
        ativos.filter((r) => statusDaApi[r.status] === status).length;
      return {
        cabecas_em_estoque: totais.stockHeads,
        registros_com_saldo: comSaldo.length,
        registros_por_status: {
          em_producao: contar("em_producao"),
          pronto_para_venda: contar("pronto_para_venda"),
          parcialmente_vendido: contar("parcialmente_vendido"),
          vendido: contar("vendido"),
          encerrado: contar("encerrado"),
        },
        custos_do_mes: { inicio: "2026-11-01", total: "2184.70", quantidade: 1 },
        custo_acumulado: totais.accumulatedCost.toFixed(2),
        margem_liquida: totais.salesCount ? totais.salesNetMargin.toFixed(2) : null,
        margem_parcial: ativos.some((r) => r.hasSale && r.balance > 0),
        custos_por_categoria: Array.from(categorias.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([categoria, valor]) => ({ categoria, valor: valor.toFixed(2) })),
        dias_de_aviso: 7,
        vencimentos: [
          { custo_id: 13, descricao: "Vacina contra clostridiose", registro: "Lote Safra 24", valor: "786.45", data_vencimento: "2026-11-18", dias_para_vencer: -2 },
          { custo_id: 12, descricao: "Ração de crescimento", registro: "Lote Bezerros Sul", valor: "2150.00", data_vencimento: "2026-11-25", dias_para_vencer: 5 },
        ],
        previstos: [
          { custo_id: 21, descricao: "Ração mensal", categoria: "Alimentação", registro: "Lote Safra 24", valor: "4680.00", data_prevista: "2026-11-18", a_confirmar: true },
          { custo_id: 22, descricao: "Manutenção do curral", categoria: "Sanidade", registro: "Lote Bezerros Sul", valor: "850.00", data_prevista: "2026-12-15", a_confirmar: false },
        ],
      };
    }),
  };
}

/** Relatório de demonstração: dois registros, com custos e margens. */
export function relatorioDemo(consulta: ConsultaRelatorioApi): RelatorioApi {
  if (consulta.tipo === "margens") {
    return {
      tipo: "margens",
      titulo: "Margens por registro",
      de: consulta.de,
      ate: consulta.ate,
      colunas: [
        { chave: "registro", rotulo: "Registro", formato: "texto" },
        { chave: "vendas", rotulo: "Vendas", formato: "inteiro" },
        { chave: "cabecas", rotulo: "Cabeças vendidas", formato: "inteiro" },
        { chave: "receita", rotulo: "Receita", formato: "dinheiro" },
        { chave: "custo_alocado", rotulo: "Custo alocado", formato: "dinheiro" },
        { chave: "margem_bruta", rotulo: "Margem bruta", formato: "dinheiro" },
        { chave: "despesas", rotulo: "Despesas de venda", formato: "dinheiro" },
        { chave: "margem_liquida", rotulo: "Margem líquida", formato: "dinheiro" },
      ],
      linhas: [
        {
          registro: "Lote Safra 24",
          vendas: 1,
          cabecas: 3,
          receita: "14310.00",
          custo_alocado: "3150.00",
          margem_bruta: "11160.00",
          despesas: "100.00",
          margem_liquida: "11060.00",
        },
      ],
      totais: {
        vendas: 1,
        cabecas: 3,
        receita: "14310.00",
        custo_alocado: "3150.00",
        margem_bruta: "11160.00",
        despesas: "100.00",
        margem_liquida: "11060.00",
      },
    };
  }
  return {
    tipo: "custos",
    titulo: "Custos por registro",
    de: consulta.de,
    ate: consulta.ate,
    colunas: [
      { chave: "registro", rotulo: "Registro", formato: "texto" },
      { chave: "modo", rotulo: "Modo", formato: "texto" },
      { chave: "status", rotulo: "Status", formato: "texto" },
      { chave: "saldo", rotulo: "Saldo (cabeças)", formato: "inteiro" },
      { chave: "aquisicao", rotulo: "Aquisição no período", formato: "dinheiro" },
      { chave: "custos", rotulo: "Custos no período", formato: "dinheiro" },
      { chave: "total", rotulo: "Total no período", formato: "dinheiro" },
      { chave: "acumulado", rotulo: "Custo acumulado", formato: "dinheiro" },
      { chave: "por_cabeca", rotulo: "Custo por cabeça", formato: "dinheiro" },
    ],
    linhas: [
      {
        registro: "Lote Safra 24",
        modo: "Lote",
        status: "Em produção",
        saldo: 10,
        aquisicao: "10000.00",
        custos: "500.00",
        total: "10500.00",
        acumulado: "10500.00",
        por_cabeca: "1050.00",
      },
      {
        registro: "Boi 047",
        modo: "Individual",
        status: "Em produção",
        saldo: 1,
        aquisicao: "0.00",
        custos: "200.00",
        total: "200.00",
        acumulado: "200.00",
        por_cabeca: null,
      },
    ],
    totais: { aquisicao: "10000.00", custos: "700.00", total: "10700.00" },
  };
}

export function fakeReportsApi() {
  return {
    obterRelatorio: vi.fn(async (_propriedadeId: string, consulta: ConsultaRelatorioApi) =>
      relatorioDemo(consulta),
    ),
    baixarRelatorio: vi.fn(async () => new Blob(["Registro;Modo"], { type: "text/csv" })),
  };
}
