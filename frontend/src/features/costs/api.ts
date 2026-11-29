import { apiClient } from "@/shared/api/client";
import type {
  CategoriaApi,
  CompraApi,
  CustoApi,
  EdicaoDeCustoApi,
  FornecedorApi,
} from "@/shared/api/contracts";

const base = (propriedadeId: string) => `/properties/${encodeURIComponent(propriedadeId)}`;

// Categorias (RF11) -----------------------------------------------------------------

export function listarCategorias(propriedadeId: string): Promise<CategoriaApi[]> {
  return apiClient<CategoriaApi[]>(`${base(propriedadeId)}/categories`);
}

export function criarCategoria(propriedadeId: string, nome: string): Promise<CategoriaApi> {
  return apiClient<CategoriaApi>(`${base(propriedadeId)}/categories`, {
    method: "POST",
    body: { nome },
  });
}

export function renomearCategoria(
  propriedadeId: string,
  categoriaId: number,
  nome: string,
): Promise<CategoriaApi> {
  return apiClient<CategoriaApi>(`${base(propriedadeId)}/categories/${categoriaId}`, {
    method: "PATCH",
    body: { nome },
  });
}

export function alterarCategoriaAtiva(
  propriedadeId: string,
  categoriaId: number,
  ativa: boolean,
): Promise<CategoriaApi> {
  return apiClient<CategoriaApi>(`${base(propriedadeId)}/categories/${categoriaId}/ativa`, {
    method: "PUT",
    body: { ativa },
  });
}

export async function excluirCategoria(propriedadeId: string, categoriaId: number): Promise<void> {
  await apiClient<void>(`${base(propriedadeId)}/categories/${categoriaId}`, { method: "DELETE" });
}

export function listarFornecedores(propriedadeId: string): Promise<FornecedorApi[]> {
  return apiClient<FornecedorApi[]>(`${base(propriedadeId)}/suppliers`);
}

// Compras e custos (RF10, RF16) -------------------------------------------------------

export function registrarCompra(propriedadeId: string, compra: CompraApi): Promise<CustoApi[]> {
  return apiClient<CustoApi[]>(`${base(propriedadeId)}/purchases`, { method: "POST", body: compra });
}

/** Custos realizados, inclusive estornados; de um registro só, se informado. */
export function listarCustos(propriedadeId: string, registroId?: string): Promise<CustoApi[]> {
  const filtros = new URLSearchParams({ incluir_estornados: "true" });
  if (registroId) filtros.set("registro_id", registroId);
  return apiClient<CustoApi[]>(`${base(propriedadeId)}/costs?${filtros}`);
}

export function editarCusto(
  propriedadeId: string,
  custoId: number,
  dados: EdicaoDeCustoApi,
): Promise<CustoApi> {
  return apiClient<CustoApi>(`${base(propriedadeId)}/costs/${custoId}`, {
    method: "PATCH",
    body: dados,
  });
}

export function estornarCusto(propriedadeId: string, custoId: number): Promise<CustoApi> {
  return apiClient<CustoApi>(`${base(propriedadeId)}/costs/${custoId}/estorno`, { method: "POST" });
}
