import { apiClient } from "@/shared/api/client";
import type {
  CotacaoApi,
  CotacaoRegistradaApi,
  NovaCotacaoApi,
  ReferenciaApi,
} from "@/shared/api/contracts";

const base = (propriedadeId: string) =>
  `/properties/${encodeURIComponent(propriedadeId)}/quotes`;

/**
 * RF25. Na mesma data, praça, sub-praça e fonte a API responde 409 com campo "duplicada"
 * (RN26); reenviar com substituir troca o valor.
 */
export function registrarCotacao(
  propriedadeId: string,
  dados: NovaCotacaoApi,
): Promise<CotacaoRegistradaApi> {
  return apiClient<CotacaoRegistradaApi>(base(propriedadeId), { method: "POST", body: dados });
}

/** Corrige a cotação; se colidir com outra da mesma chave, a outra só sai com substituir. */
export function editarCotacao(
  propriedadeId: string,
  cotacaoId: string,
  dados: NovaCotacaoApi,
): Promise<CotacaoRegistradaApi> {
  return apiClient<CotacaoRegistradaApi>(`${base(propriedadeId)}/${encodeURIComponent(cotacaoId)}`, {
    method: "PUT",
    body: dados,
  });
}

export function excluirCotacao(propriedadeId: string, cotacaoId: string): Promise<void> {
  return apiClient<void>(`${base(propriedadeId)}/${encodeURIComponent(cotacaoId)}`, {
    method: "DELETE",
  });
}

export function listarCotacoes(propriedadeId: string): Promise<CotacaoApi[]> {
  return apiClient<CotacaoApi[]>(base(propriedadeId));
}

/** RN27: a geral mais recente da praça configurada; sem nenhuma, a regional mais recente. */
export function cotacaoDeReferencia(propriedadeId: string): Promise<ReferenciaApi> {
  return apiClient<ReferenciaApi>(`${base(propriedadeId)}/reference`);
}
