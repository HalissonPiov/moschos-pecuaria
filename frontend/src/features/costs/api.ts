import { apiClient, baixarArquivo } from "@/shared/api/client";
import type {
  CategoriaApi,
  CompraApi,
  ConfirmacaoApi,
  CustoApi,
  EdicaoDePrevistoApi,
  EdicaoDeCustoApi,
  EdicaoDeRecorrenciaApi,
  EdicaoDeNotaApi,
  FornecedorApi,
  SugestaoDoFornecedorApi,
  NotaApi,
  NotaCriadaApi,
  NovaNotaApi,
  NovoPrevistoApi,
  PagamentoApi,
  ProjecaoApi,
  PuloApi,
  RecorrenciaApi,
} from "@/shared/api/contracts";

const base = (propriedadeId: string) =>
  `/properties/${encodeURIComponent(propriedadeId)}`;

// Categorias (RF11) -----------------------------------------------------------------

export function listarCategorias(
  propriedadeId: string,
): Promise<CategoriaApi[]> {
  return apiClient<CategoriaApi[]>(`${base(propriedadeId)}/categories`);
}

export function criarCategoria(
  propriedadeId: string,
  nome: string,
): Promise<CategoriaApi> {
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
  return apiClient<CategoriaApi>(
    `${base(propriedadeId)}/categories/${categoriaId}`,
    {
      method: "PATCH",
      body: { nome },
    },
  );
}

export function alterarCategoriaAtiva(
  propriedadeId: string,
  categoriaId: number,
  ativa: boolean,
): Promise<CategoriaApi> {
  return apiClient<CategoriaApi>(
    `${base(propriedadeId)}/categories/${categoriaId}/ativa`,
    {
      method: "PUT",
      body: { ativa },
    },
  );
}

export async function excluirCategoria(
  propriedadeId: string,
  categoriaId: number,
): Promise<void> {
  await apiClient<void>(`${base(propriedadeId)}/categories/${categoriaId}`, {
    method: "DELETE",
  });
}

export function listarFornecedores(
  propriedadeId: string,
): Promise<FornecedorApi[]> {
  return apiClient<FornecedorApi[]>(`${base(propriedadeId)}/suppliers`);
}

/** RF12: sem lançamento anterior do fornecedor, a API devolve null. */
export function obterSugestaoDoFornecedor(
  propriedadeId: string,
  nome: string,
): Promise<SugestaoDoFornecedorApi | null> {
  return apiClient<SugestaoDoFornecedorApi | null>(
    `${base(propriedadeId)}/suppliers/suggestion?name=${encodeURIComponent(nome)}`,
  );
}

// Compras e custos (RF10, RF16) -------------------------------------------------------

export function registrarCompra(
  propriedadeId: string,
  compra: CompraApi,
): Promise<CustoApi[]> {
  return apiClient<CustoApi[]>(`${base(propriedadeId)}/purchases`, {
    method: "POST",
    body: compra,
  });
}

/** Custos realizados, inclusive estornados; de um registro só, se informado. */
export function listarCustos(
  propriedadeId: string,
  registroId?: string,
): Promise<CustoApi[]> {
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

/** RF15: pago ou a pagar com vencimento; não muda o custo acumulado (RN12). */
export function alterarPagamento(
  propriedadeId: string,
  custoId: number,
  pagamento: PagamentoApi,
): Promise<CustoApi> {
  return apiClient<CustoApi>(
    `${base(propriedadeId)}/costs/${custoId}/pagamento`,
    {
      method: "PUT",
      body: pagamento,
    },
  );
}

/** RF16; em registro vendido por inteiro, só com a justificativa (RN05, A13). */
export function estornarCusto(
  propriedadeId: string,
  custoId: number,
  justificativa?: string,
): Promise<CustoApi> {
  return apiClient<CustoApi>(
    `${base(propriedadeId)}/costs/${custoId}/estorno`,
    {
      method: "POST",
      ...(justificativa ? { body: { justificativa } } : {}),
    },
  );
}

// Custos previstos (RF14, RN11; A6) ---------------------------------------------------

export function lancarPrevisto(
  propriedadeId: string,
  previsto: NovoPrevistoApi,
): Promise<CustoApi> {
  return apiClient<CustoApi>(`${base(propriedadeId)}/planned-costs`, {
    method: "POST",
    body: previsto,
  });
}

/** Previstos do mais próximo ao mais distante, inclusive os cancelados. */
export function listarPrevistos(propriedadeId: string): Promise<CustoApi[]> {
  return apiClient<CustoApi[]>(
    `${base(propriedadeId)}/planned-costs?incluir_cancelados=true`,
  );
}

export function editarPrevisto(
  propriedadeId: string,
  custoId: number,
  dados: EdicaoDePrevistoApi,
): Promise<CustoApi> {
  return apiClient<CustoApi>(
    `${base(propriedadeId)}/planned-costs/${custoId}`,
    {
      method: "PATCH",
      body: dados,
    },
  );
}

export function cancelarPrevisto(
  propriedadeId: string,
  custoId: number,
): Promise<CustoApi> {
  return apiClient<CustoApi>(
    `${base(propriedadeId)}/planned-costs/${custoId}/cancelamento`,
    {
      method: "POST",
    },
  );
}

/** O previsto passa a realizado com o valor, a data e o pagamento efetivos (RN11). */
export function confirmarPrevisto(
  propriedadeId: string,
  custoId: number,
  confirmacao: ConfirmacaoApi,
): Promise<CustoApi> {
  return apiClient<CustoApi>(
    `${base(propriedadeId)}/planned-costs/${custoId}/confirmacao`,
    {
      method: "POST",
      body: confirmacao,
    },
  );
}

/** RN14: o previsto da recorrência sai de A confirmar e o seguinte é gerado. */
export function pularPrevisto(
  propriedadeId: string,
  custoId: number,
): Promise<PuloApi> {
  return apiClient<PuloApi>(
    `${base(propriedadeId)}/planned-costs/${custoId}/pulo`,
    {
      method: "POST",
    },
  );
}

// Recorrências (RF13, RN14; A7) -------------------------------------------------------

export function listarRecorrencias(
  propriedadeId: string,
): Promise<RecorrenciaApi[]> {
  return apiClient<RecorrenciaApi[]>(
    `${base(propriedadeId)}/recurrences?incluir_encerradas=true`,
  );
}

/** RN14: muda o previsto pendente e as próximas ocorrências, nunca os realizados. */
export function alterarRecorrencia(
  propriedadeId: string,
  recorrenciaId: number,
  dados: EdicaoDeRecorrenciaApi,
): Promise<RecorrenciaApi> {
  return apiClient<RecorrenciaApi>(
    `${base(propriedadeId)}/recurrences/${recorrenciaId}`,
    {
      method: "PATCH",
      body: dados,
    },
  );
}

export function encerrarRecorrencia(
  propriedadeId: string,
  recorrenciaId: number,
): Promise<RecorrenciaApi> {
  return apiClient<RecorrenciaApi>(
    `${base(propriedadeId)}/recurrences/${recorrenciaId}/encerramento`,
    {
      method: "POST",
    },
  );
}

// Projeção de saídas (RF19; A8) -------------------------------------------------------

/** Previstos, contas a pagar e recorrências estimadas, mês a mês, a partir do mês corrente. */
export function obterProjecao(
  propriedadeId: string,
  meses: number,
  registroId?: number,
): Promise<ProjecaoApi> {
  const params = new URLSearchParams({ meses: String(meses) });
  if (registroId) params.set("registro_id", String(registroId));
  return apiClient<ProjecaoApi>(
    `${base(propriedadeId)}/cost-projection?${params}`,
  );
}

// Notas fiscais com foto (RF09, RF16, RNF06) ------------------------------------------

function comFoto(foto: Blob, campos: Record<string, string> = {}) {
  const formulario = new FormData();
  formulario.append("foto", foto, "nota.jpg");
  Object.entries(campos).forEach(([nome, valor]) =>
    formulario.append(nome, valor),
  );
  return formulario;
}

/** A nota, a foto e os custos dela são gravados juntos. */
export function registrarNota(
  propriedadeId: string,
  dados: NovaNotaApi,
  foto: Blob,
): Promise<NotaCriadaApi> {
  return apiClient<NotaCriadaApi>(`${base(propriedadeId)}/invoices`, {
    method: "POST",
    body: comFoto(foto, { dados: JSON.stringify(dados) }),
  });
}

export function listarNotas(propriedadeId: string): Promise<NotaApi[]> {
  return apiClient<NotaApi[]>(`${base(propriedadeId)}/invoices`);
}

export function baixarFotoDaNota(
  propriedadeId: string,
  notaId: number,
): Promise<Blob> {
  return baixarArquivo(`${base(propriedadeId)}/invoices/${notaId}/photo`);
}

export function editarNota(
  propriedadeId: string,
  notaId: number,
  dados: EdicaoDeNotaApi,
): Promise<NotaApi> {
  return apiClient<NotaApi>(`${base(propriedadeId)}/invoices/${notaId}`, {
    method: "PATCH",
    body: dados,
  });
}

export function trocarFotoDaNota(
  propriedadeId: string,
  notaId: number,
  foto: Blob,
): Promise<NotaApi> {
  return apiClient<NotaApi>(`${base(propriedadeId)}/invoices/${notaId}/photo`, {
    method: "PUT",
    body: comFoto(foto),
  });
}

export async function excluirNota(
  propriedadeId: string,
  notaId: number,
): Promise<void> {
  await apiClient<void>(`${base(propriedadeId)}/invoices/${notaId}`, {
    method: "DELETE",
  });
}
