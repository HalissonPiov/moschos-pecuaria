import type { VendaApi } from '@/shared/api/contracts'
import type { SaleRecord } from '@/shared/demo/data'
import { isoParaBr } from '@/features/herd/model'

/** Venda da API no formato das telas do protótipo. Os valores já vêm calculados (RN17 a RN25). */
export function paraSaleRecord(venda: VendaApi, saldoAtual?: number): SaleRecord {
  const despesas = Number(venda.despesas)
  // Cabeças antes da venda: o saldo logo depois dela (API) mais as vendidas.
  const antes =
    venda.saldo_apos !== null
      ? venda.saldo_apos + venda.quantidade
      : venda.animais.length
        ? Math.max(...venda.animais)
        : venda.quantidade
  return {
    id: String(venda.id),
    recordSlug: String(venda.registro_id),
    lot: venda.registro,
    date: isoParaBr(venda.data_venda),
    buyer: venda.comprador ?? 'Sem comprador',
    heads: venda.quantidade,
    headsBefore: antes,
    liveWeight: venda.peso_vivo_kg === null ? 0 : Number(venda.peso_vivo_kg),
    yieldRate: venda.rendimento_pct === null ? 0 : Number(venda.rendimento_pct),
    arrobas: Number(venda.arrobas),
    price: Number(venda.preco_arroba),
    revenue: Number(venda.receita),
    allocatedCost: Number(venda.custo_alocado),
    costPerHead: Number(venda.custo_por_cabeca),
    grossMargin: Number(venda.margem_bruta),
    expenses: despesas,
    expenseLines: despesas ? [{ name: venda.despesas_descricao || 'Despesas', value: despesas }] : [],
    netMargin: Number(venda.margem_liquida),
    costPerArroba: Number(venda.custo_por_arroba),
    breakEven: Number(venda.ponto_de_equilibrio),
    author: venda.autor ?? '—',
    gta: venda.gta ?? null,
    reversed: venda.estornada_em !== null,
    closesRecord: venda.saldo_apos !== null ? venda.saldo_apos === 0 : saldoAtual === 0,
  }
}

/** "#01, #02, #03": animais vendidos, pela ordem no registro (RN32). */
export function ordensDosAnimais(venda: Pick<VendaApi, 'animais'>) {
  return venda.animais.map((ordem) => `#${String(ordem).padStart(2, '0')}`).join(', ')
}
