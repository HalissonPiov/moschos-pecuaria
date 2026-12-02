import { apiClient } from "@/shared/api/client";
import type { CompradorApi, NovaVendaApi, VendaApi } from "@/shared/api/contracts";

const base = (propriedadeId: string) => `/properties/${encodeURIComponent(propriedadeId)}`;

/** RF20: venda total ou parcial; a API escolhe os animais na ordem de cadastro (RN32). */
export function registrarVenda(
  propriedadeId: string,
  registroId: string,
  dados: NovaVendaApi,
): Promise<VendaApi> {
  return apiClient<VendaApi>(
    `${base(propriedadeId)}/records/${encodeURIComponent(registroId)}/sales`,
    { method: "POST", body: dados },
  );
}

export function listarVendas(propriedadeId: string, registroId?: string): Promise<VendaApi[]> {
  const filtro = registroId ? `?registro_id=${encodeURIComponent(registroId)}` : "";
  return apiClient<VendaApi[]>(`${base(propriedadeId)}/sales${filtro}`);
}

export function listarCompradores(propriedadeId: string): Promise<CompradorApi[]> {
  return apiClient<CompradorApi[]>(`${base(propriedadeId)}/buyers`);
}
