import { apiClient, baixarArquivo } from "@/shared/api/client";
import type {
  CorrecaoApi,
  CompradorApi,
  GtaApi,
  NovaSimulacaoApi,
  NovaVendaApi,
  SimulacaoApi,
  VendaApi,
} from "@/shared/api/contracts";

const base = (propriedadeId: string) => `/properties/${encodeURIComponent(propriedadeId)}`;

/** RF20: venda total ou parcial; sem a lista de animais, a API escolhe os primeiros em estoque (RN32). */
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

/** RF28 e RN29: estima a margem de uma venda; nada é gravado. */
export function simularVenda(
  propriedadeId: string,
  registroId: string,
  dados: NovaSimulacaoApi,
): Promise<SimulacaoApi> {
  return apiClient<SimulacaoApi>(
    `${base(propriedadeId)}/records/${encodeURIComponent(registroId)}/sale-simulations`,
    { method: "POST", body: dados },
  );
}

/** RF24: corrige a venda; a API recalcula o custo alocado e as margens do registro. */
export function editarVenda(
  propriedadeId: string,
  vendaId: string,
  dados: NovaVendaApi,
): Promise<VendaApi> {
  return apiClient<VendaApi>(`${base(propriedadeId)}/sales/${encodeURIComponent(vendaId)}`, {
    method: "PUT",
    body: dados,
  });
}

/** RF24 e RN34: os animais voltam ao saldo; a venda fica no histórico como estornada. */
/** RN34; em registro vendido por inteiro, só com a justificativa (RN05, A13). */
export function estornarVenda(
  propriedadeId: string,
  vendaId: string,
  justificativa?: string,
): Promise<VendaApi> {
  return apiClient<VendaApi>(
    `${base(propriedadeId)}/sales/${encodeURIComponent(vendaId)}/estorno`,
    { method: "POST", ...(justificativa ? { body: { justificativa } } : {}) },
  );
}

/** RN05 (A13): correções dos custos e das vendas do registro, da mais recente à mais antiga. */
export function listarCorrecoes(propriedadeId: string, registroId: string): Promise<CorrecaoApi[]> {
  return apiClient<CorrecaoApi[]>(
    `${base(propriedadeId)}/records/${encodeURIComponent(registroId)}/corrections`,
  );
}

export function listarVendas(propriedadeId: string, registroId?: string): Promise<VendaApi[]> {
  const filtro = registroId ? `?registro_id=${encodeURIComponent(registroId)}` : "";
  return apiClient<VendaApi[]>(`${base(propriedadeId)}/sales${filtro}`);
}

export function listarCompradores(propriedadeId: string): Promise<CompradorApi[]> {
  return apiClient<CompradorApi[]>(`${base(propriedadeId)}/buyers`);
}

// Guia de Trânsito Animal (GTA) da venda: imagem, PDF ou XML, opcional --------------------

const gtaDaVenda = (propriedadeId: string, vendaId: string) =>
  `${base(propriedadeId)}/sales/${encodeURIComponent(vendaId)}/gta`;

export function enviarGtaDaVenda(propriedadeId: string, vendaId: string, arquivo: File): Promise<GtaApi> {
  const formulario = new FormData();
  formulario.append("gta", arquivo, arquivo.name);
  return apiClient<GtaApi>(gtaDaVenda(propriedadeId, vendaId), { method: "PUT", body: formulario });
}

export async function removerGtaDaVenda(propriedadeId: string, vendaId: string): Promise<void> {
  await apiClient<void>(gtaDaVenda(propriedadeId, vendaId), { method: "DELETE" });
}

export function baixarGtaDaVenda(propriedadeId: string, vendaId: string): Promise<Blob> {
  return baixarArquivo(gtaDaVenda(propriedadeId, vendaId));
}
