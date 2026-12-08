import { apiClient, baixarArquivo } from "@/shared/api/client";
import type {
  DadosDaPropriedadeApi,
  NovaPropriedadeApi,
  ParametrosApi,
  PropriedadeApi,
  PropriedadeCriadaApi,
} from "@/shared/api/contracts";

/** A propriedade no front-end: o id vira texto porque vem e vai pela rota. */
export type Propriedade = Omit<PropriedadeApi, "id"> & { id: string };
export type PropriedadeCriada = Propriedade & { categorias_criadas: string[] };

function doApi<T extends PropriedadeApi>(propriedade: T): Omit<T, "id"> & { id: string } {
  return { ...propriedade, id: String(propriedade.id) };
}

export async function listarPropriedades(): Promise<Propriedade[]> {
  const lista = await apiClient<PropriedadeApi[]>("/properties");
  return lista.map(doApi);
}

/** A fazenda de teste da conta nova ainda está sendo montada no servidor. */
export async function fazendaDeTesteEmCriacao(): Promise<boolean> {
  const status = await apiClient<{ criando: boolean }>("/properties/fazenda-de-teste");
  return status.criando;
}

export async function obterPropriedade(id: string): Promise<Propriedade> {
  return doApi(await apiClient<PropriedadeApi>(`/properties/${encodeURIComponent(id)}`));
}

export async function cadastrarPropriedade(dados: NovaPropriedadeApi): Promise<PropriedadeCriada> {
  return doApi(
    await apiClient<PropriedadeCriadaApi>("/properties", { method: "POST", body: dados }),
  );
}

/** A2: rendimento de carcaça (RN18), praça da cotação (RN27) e dias de aviso (RN13). */
export async function alterarParametros(id: string, dados: ParametrosApi): Promise<Propriedade> {
  return doApi(
    await apiClient<PropriedadeApi>(`/properties/${encodeURIComponent(id)}/parametros`, {
      method: "PUT",
      body: dados,
    }),
  );
}

const caminho = (id: string) => `/properties/${encodeURIComponent(id)}`;

/** Nome, município, UF e área da propriedade. */
export async function editarPropriedade(id: string, dados: DadosDaPropriedadeApi): Promise<Propriedade> {
  return doApi(await apiClient<PropriedadeApi>(caminho(id), { method: "PATCH", body: dados }));
}

/** Foto de capa (já reduzida no aparelho); troca a anterior, se houver. */
export async function enviarCapa(id: string, foto: Blob): Promise<Propriedade> {
  const formulario = new FormData();
  formulario.append("foto", foto, "capa.jpg");
  return doApi(
    await apiClient<PropriedadeApi>(`${caminho(id)}/cover`, { method: "PUT", body: formulario }),
  );
}

export async function removerCapa(id: string): Promise<Propriedade> {
  return doApi(await apiClient<PropriedadeApi>(`${caminho(id)}/cover`, { method: "DELETE" }));
}

/** A capa vem pela API autenticada (RNF06): o <img> não envia o token. */
export function baixarCapa(id: string): Promise<Blob> {
  return baixarArquivo(`${caminho(id)}/cover`);
}
