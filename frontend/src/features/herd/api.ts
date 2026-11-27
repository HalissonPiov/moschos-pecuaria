import { apiClient } from "@/shared/api/client";
import type {
  AnimalApi,
  DadosDoRegistroApi,
  NovoRegistroApi,
  RegistroApi,
  RegistroDetalheApi,
  SituacaoProducao,
} from "@/shared/api/contracts";

/** O registro no front-end: o id vira texto porque vem e vai pela rota. */
export type Registro = Omit<RegistroApi, "id"> & { id: string };
export type RegistroDetalhe = Registro & { animais: AnimalApi[] };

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
