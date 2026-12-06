import { describe, expect, it } from "vitest";
import type { VendaApi } from "@/shared/api/contracts";
import { ordensDosAnimais, paraSaleRecord } from "./model";

const venda: VendaApi = {
  id: 9,
  registro_id: 7,
  registro: "Lote Safra 25",
  data_venda: "2026-11-19",
  quantidade: 3,
  comprador: null,
  peso_vivo_kg: "1350.00",
  arrobas_carcaca_informadas: null,
  rendimento_pct: "50.00",
  arrobas: "45.00",
  preco_arroba: "318.00",
  receita: "14310.00",
  custo_alocado: "1500.00",
  custo_por_cabeca: "500.00",
  margem_bruta: "12810.00",
  despesas: "200.00",
  despesas_descricao: "Frete",
  margem_liquida: "12610.00",
  custo_por_arroba: "33.33",
  ponto_de_equilibrio: "37.78",
  animais: [1, 2, 3],
  autor: "João",
  observacao: null,
  estornada_em: null,
  saldo_apos: 7,
  criado_em: "2026-11-19T12:00:00Z",
};

describe("modelo de vendas", () => {
  it("converte a venda da API para as telas, com os valores calculados pela API", () => {
    expect(paraSaleRecord(venda, 7)).toMatchObject({
      id: "9",
      recordSlug: "7",
      date: "19/11/2026",
      buyer: "Sem comprador",
      heads: 3,
      arrobas: 45,
      revenue: 14310,
      allocatedCost: 1500,
      grossMargin: 12810,
      netMargin: 12610,
      expenseLines: [{ name: "Frete", value: 200 }],
      breakEven: 37.78,
      // RF22: 7 cabeças ficaram depois da venda de 3; o detalhe mostra "7 animais".
      headsBefore: 10,
      closesRecord: false,
    });
    expect(paraSaleRecord({ ...venda, saldo_apos: 0 }).closesRecord).toBe(true);
    // Estornada: sem saldo após; vale o saldo atual do registro.
    expect(paraSaleRecord({ ...venda, saldo_apos: null }, 0).closesRecord).toBe(true);
  });

  it("mostra os animais vendidos pela ordem no registro", () => {
    expect(ordensDosAnimais(venda)).toBe("#01, #02, #03");
  });
});
