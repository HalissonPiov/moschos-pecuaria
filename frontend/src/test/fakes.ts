import { vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import type {
  AnimalApi,
  DadosDoRegistroApi,
  NovaPropriedadeApi,
  NovoRegistroApi,
  SituacaoProducao,
  StatusRegistro,
  Usuario,
} from "@/shared/api/contracts";
import {
  getRecord,
  isPropertyId,
  listableProperties,
  properties,
  recordsForProperty,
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
    retomarSessao: vi.fn(async (): Promise<Usuario | null> => null),
    sair: vi.fn(async () => undefined),
  };
}

export function fakePropertiesApi() {
  return {
    listarPropriedades: vi.fn(async () => listableProperties.map(demoParaPropriedade)),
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
    observacao: null,
    situacao: indice < record.balance ? "em_estoque" : situacao === "em_estoque" ? "vendido" : situacao,
  }));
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
    peso_medio_kg: record.avgWeightKg === null ? null : record.avgWeightKg.toFixed(2),
    tem_vinculos: record.costsByCategory.length > 0 || record.hasSale || record.writeOffs.length > 0,
    criado_em: "2026-01-01T12:00:00Z",
    animais: animaisDemo(record),
  };
}

function registroDemo(propriedadeId: string, registroId: string) {
  const record = getRecord(registroId);
  if (!record || record.propertyId !== propriedadeId) {
    throw new ApiError("Lote ou animal não encontrado.", 404);
  }
  return demoParaRegistro(record);
}

export function fakeHerdApi() {
  return {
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
        peso_medio_kg: dados.peso_inicial_kg,
        tem_vinculos: false,
        criado_em: "2026-11-20T12:00:00Z",
        animais: [],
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
  };
}
