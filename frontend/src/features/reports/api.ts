import { apiClient, baixarArquivo } from "@/shared/api/client";
import type { ConsultaRelatorioApi, RelatorioApi } from "@/shared/api/contracts";

export type FormatoRelatorio = "csv" | "pdf";

function caminho(propriedadeId: string, consulta: ConsultaRelatorioApi, formato?: FormatoRelatorio) {
  const parametros = new URLSearchParams({ tipo: consulta.tipo, de: consulta.de, ate: consulta.ate });
  if (consulta.registro_id !== undefined) parametros.set("registro_id", String(consulta.registro_id));
  if (formato) parametros.set("formato", formato);
  return `/properties/${encodeURIComponent(propriedadeId)}/reports?${parametros}`;
}

/** Prévia em tela (RF30). */
export function obterRelatorio(
  propriedadeId: string,
  consulta: ConsultaRelatorioApi,
): Promise<RelatorioApi> {
  return apiClient<RelatorioApi>(caminho(propriedadeId, consulta));
}

/** O mesmo relatório como arquivo, para baixar. */
export function baixarRelatorio(
  propriedadeId: string,
  consulta: ConsultaRelatorioApi,
  formato: FormatoRelatorio,
): Promise<Blob> {
  return baixarArquivo(caminho(propriedadeId, consulta, formato));
}
