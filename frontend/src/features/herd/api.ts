import { apiClient, baixarArquivo } from "@/shared/api/client";
import type {
  AnimaisEmMassaApi,
  DadosDoAnimalEditadoApi,
  DadosDoRegistroApi,
  GtaApi,
  MovimentacaoApi,
  NovaBaixaApi,
  NovaPesagemApi,
  NovaEntradaApi,
  NovoRegistroApi,
  PastoApi,
  PesagemApi,
  RegistroApi,
  RegistroDetalheApi,
  SituacaoProducao,
} from "@/shared/api/contracts";

/** O registro no front-end: o id vira texto porque vem e vai pela rota. */
export type Registro = Omit<RegistroApi, "id"> & { id: string };
export type RegistroDetalhe = Omit<RegistroDetalheApi, "id"> & { id: string };

function doApi<T extends RegistroApi>(registro: T): Omit<T, "id"> & { id: string } {
  return { ...registro, id: String(registro.id) };
}

const caminho = (propriedadeId: string, registroId?: string) =>
  `/properties/${encodeURIComponent(propriedadeId)}/records${
    registroId === undefined ? "" : `/${encodeURIComponent(registroId)}`
  }`;

/** Todos os registros, inclusive inativos: busca e filtros da tela rodam no navegador. */
export async function listarRegistros(propriedadeId: string): Promise<Registro[]> {
  const lista = await apiClient<RegistroApi[]>(`${caminho(propriedadeId)}?incluir_inativos=true`);
  return lista.map(doApi);
}

export async function obterRegistro(
  propriedadeId: string,
  registroId: string,
): Promise<RegistroDetalhe> {
  return doApi(await apiClient<RegistroDetalheApi>(caminho(propriedadeId, registroId)));
}

export async function cadastrarRegistro(
  propriedadeId: string,
  dados: NovoRegistroApi,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(caminho(propriedadeId), { method: "POST", body: dados }),
  );
}

export async function editarRegistro(
  propriedadeId: string,
  registroId: string,
  dados: DadosDoRegistroApi,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(caminho(propriedadeId, registroId), {
      method: "PATCH",
      body: dados,
    }),
  );
}

export async function alterarSituacao(
  propriedadeId: string,
  registroId: string,
  situacao: SituacaoProducao,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(`${caminho(propriedadeId, registroId)}/situacao`, {
      method: "PUT",
      body: { situacao_producao: situacao },
    }),
  );
}

export async function alterarAtivo(
  propriedadeId: string,
  registroId: string,
  ativo: boolean,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(`${caminho(propriedadeId, registroId)}/ativo`, {
      method: "PUT",
      body: { ativo },
    }),
  );
}

export async function excluirRegistro(propriedadeId: string, registroId: string): Promise<void> {
  await apiClient<void>(caminho(propriedadeId, registroId), { method: "DELETE" });
}

// Dados dos animais (RF06) -------------------------------------------

export async function editarAnimal(
  propriedadeId: string,
  registroId: string,
  animalId: number,
  dados: DadosDoAnimalEditadoApi,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(`${caminho(propriedadeId, registroId)}/animals/${animalId}`, {
      method: "PUT",
      body: dados,
    }),
  );
}

export async function editarAnimaisEmMassa(
  propriedadeId: string,
  registroId: string,
  dados: AnimaisEmMassaApi,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(`${caminho(propriedadeId, registroId)}/animals`, {
      method: "PATCH",
      body: dados,
    }),
  );
}

// Pesagens do animal (RF08) ---------------------------------------------------------------

const caminhoPesagens = (propriedadeId: string, registroId: string, animalId: number, resto = "") =>
  `${caminho(propriedadeId, registroId)}/animals/${animalId}/weighings${resto}`;

export function listarPesagens(
  propriedadeId: string,
  registroId: string,
  animalId: number,
): Promise<PesagemApi[]> {
  return apiClient<PesagemApi[]>(caminhoPesagens(propriedadeId, registroId, animalId));
}

/** Devolve o registro com o peso atual e as arrobas do saldo recalculados. */
export async function registrarPesagem(
  propriedadeId: string,
  registroId: string,
  animalId: number,
  dados: NovaPesagemApi,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(caminhoPesagens(propriedadeId, registroId, animalId), {
      method: "POST",
      body: dados,
    }),
  );
}

export async function excluirPesagem(
  propriedadeId: string,
  registroId: string,
  animalId: number,
  pesagemId: number,
): Promise<RegistroDetalhe> {
  return doApi(
    await apiClient<RegistroDetalheApi>(
      caminhoPesagens(propriedadeId, registroId, animalId, `/${pesagemId}`),
      { method: "DELETE" },
    ),
  );
}

// Movimentações: entradas e baixas (RF07) ------------------------------------------------

const caminhoMovimentacoes = (propriedadeId: string, registroId: string, resto = "") =>
  `${caminho(propriedadeId, registroId)}/movements${resto}`;

export function listarMovimentacoes(
  propriedadeId: string,
  registroId: string,
): Promise<MovimentacaoApi[]> {
  return apiClient<MovimentacaoApi[]>(caminhoMovimentacoes(propriedadeId, registroId));
}

export function registrarEntrada(
  propriedadeId: string,
  registroId: string,
  dados: NovaEntradaApi,
): Promise<MovimentacaoApi> {
  return apiClient<MovimentacaoApi>(caminhoMovimentacoes(propriedadeId, registroId, "/entries"), {
    method: "POST",
    body: dados,
  });
}

export function registrarBaixa(
  propriedadeId: string,
  registroId: string,
  dados: NovaBaixaApi,
): Promise<MovimentacaoApi> {
  return apiClient<MovimentacaoApi>(caminhoMovimentacoes(propriedadeId, registroId, "/write-offs"), {
    method: "POST",
    body: dados,
  });
}

export function estornarMovimentacao(
  propriedadeId: string,
  registroId: string,
  movimentacaoId: number,
): Promise<MovimentacaoApi> {
  return apiClient<MovimentacaoApi>(
    caminhoMovimentacoes(propriedadeId, registroId, `/${movimentacaoId}/estorno`),
    { method: "POST" },
  );
}

// Pastos (RF06) -----------------------------------------------------------------------

const caminhoPastos = (propriedadeId: string, pastoId?: number) =>
  `/properties/${encodeURIComponent(propriedadeId)}/pastures${pastoId === undefined ? "" : `/${pastoId}`}`;

export async function listarPastos(propriedadeId: string): Promise<PastoApi[]> {
  return apiClient<PastoApi[]>(`${caminhoPastos(propriedadeId)}?incluir_inativos=true`);
}

export async function criarPasto(
  propriedadeId: string,
  dados: { nome: string; area_hectares: string | null },
): Promise<PastoApi> {
  return apiClient<PastoApi>(caminhoPastos(propriedadeId), { method: "POST", body: dados });
}

export async function editarPasto(
  propriedadeId: string,
  pastoId: number,
  dados: { nome: string; area_hectares: string | null },
): Promise<PastoApi> {
  return apiClient<PastoApi>(caminhoPastos(propriedadeId, pastoId), {
    method: "PATCH",
    body: dados,
  });
}

export async function alterarPastoAtivo(
  propriedadeId: string,
  pastoId: number,
  ativo: boolean,
): Promise<PastoApi> {
  return apiClient<PastoApi>(`${caminhoPastos(propriedadeId, pastoId)}/ativo`, {
    method: "PUT",
    body: { ativo },
  });
}

export async function excluirPasto(propriedadeId: string, pastoId: number): Promise<void> {
  await apiClient<void>(caminhoPastos(propriedadeId, pastoId), { method: "DELETE" });
}

// Guia de Trânsito Animal (GTA) do registro: imagem, PDF ou XML, opcional -----------------

export function enviarGtaDoRegistro(
  propriedadeId: string,
  registroId: string,
  arquivo: File,
): Promise<GtaApi> {
  const formulario = new FormData();
  formulario.append("gta", arquivo, arquivo.name);
  return apiClient<GtaApi>(`${caminho(propriedadeId, registroId)}/gta`, {
    method: "PUT",
    body: formulario,
  });
}

export async function removerGtaDoRegistro(propriedadeId: string, registroId: string): Promise<void> {
  await apiClient<void>(`${caminho(propriedadeId, registroId)}/gta`, { method: "DELETE" });
}

/** A GTA vem pela API autenticada (RNF06): um link comum não envia o token. */
export function baixarGtaDoRegistro(propriedadeId: string, registroId: string): Promise<Blob> {
  return baixarArquivo(`${caminho(propriedadeId, registroId)}/gta`);
}
