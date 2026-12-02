import { apiClient } from "@/shared/api/client";
import type { ResumoApi } from "@/shared/api/contracts";

/** RF30: totais da propriedade ativa para o Resumo. */
export function obterResumo(propriedadeId: string): Promise<ResumoApi> {
  return apiClient<ResumoApi>(`/properties/${encodeURIComponent(propriedadeId)}/summary`);
}
