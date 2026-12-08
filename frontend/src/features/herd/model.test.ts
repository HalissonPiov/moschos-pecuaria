import { describe, expect, it } from "vitest";
import type { AnimalApi } from "@/shared/api/contracts";
import {
  decimalParaApi,
  decimalParaCampo,
  descreverRacas,
  hojeIso,
  idade,
  padraoDecimal,
  paraLivestockRecord,
  paraLotAnimal,
} from "./model";
import type { Registro } from "./api";

const registro: Registro = {
  id: "7",
  identificacao: "Lote Safra 25",
  modo_registro: "lote",
  origem: "aquisicao",
  data_formacao: "2026-10-01",
  custo_aquisicao: "41800.00",
  situacao_producao: "pronto_para_venda",
  status: "parcialmente_vendido",
  ativo: false,
  cabecas_total: 10,
  saldo: 7,
  tem_venda: true,
  racas: ["Nelore"],
  observacao: null,
  pastos: [],
  peso_medio_kg: "320.00",
  tem_vinculos: true,
  criado_em: "2026-11-20T12:00:00Z",
  custo_acumulado: "48000.00",
  custo_alocado: "12000.00",
  perda_por_mortes: "0.00",
  custo_por_cabeca: "5142.86",
  receita: "60000.00",
  margem_bruta: "48000.00",
  margem_liquida: "47500.00",
  margem_parcial: true,
  rendimento_pct: "50.00",
  arrobas_saldo: "105.00",
  custo_por_arroba_saldo: "342.86",
  ponto_de_equilibrio_saldo: "342.86",
  diferenca_cotacao: "-24.86",
  abaixo_do_equilibrio: true,
};

describe("modelo do rebanho", () => {
  it("converte o registro da API para as telas, com status e origem por extenso", () => {
    const record = paraLivestockRecord(registro, "12");

    expect(record).toMatchObject({
      slug: "7",
      name: "Lote Safra 25",
      kind: "Lote",
      status: "Parcialmente vendido",
      origin: "Aquisição",
      formationDate: "01/10/2026",
      balance: 7,
      original: 10,
      inactive: true,
      breed: "Nelore",
      avgWeightKg: 320,
      locked: false,
      accumulatedCost: 48000,
      allocatedCost: 12000,
      balanceCost: 36000,
      costPerHead: 5142.86,
      costsByCategory: [],
      netMargin: 47500,
      marginPartial: true,
      balanceArrobas: 105,
      costPerArroba: 342.86,
      breakEven: 342.86,
      // RF27: cotação de referência menos o equilíbrio do saldo.
      quoteDifference: -24.86,
    });
    expect(paraLivestockRecord({ ...registro, status: "vendido" }, "12").locked).toBe(true);
  });

  it("converte o animal, com a ordem no lote e a situação por extenso", () => {
    const animal: AnimalApi = {
      id: 1042,
      ordem: 7,
      nome: null,
      brinco: "0471",
      sexo: "femea",
      raca: null,
      cor: null,
      data_nascimento: null,
      nascimento_estimado: false,
      peso_inicial_kg: "320.00",
      peso_atual_kg: "335.50",
      pasto_id: null,
      observacao: null,
      situacao: "baixado_morte",
    };

    expect(paraLotAnimal(animal)).toMatchObject({
      id: 1042,
      order: "#07",
      name: "",
      tag: "0471",
      sex: "Fêmea",
      currentWeight: 335.5,
      situation: "Baixado (morte)",
    });
  });

  it.each([
    [[], "—"],
    [["Nelore"], "Nelore"],
    [["Angus", "Nelore"], "2 raças"],
  ])("descreve as raças %j como %s", (racas, texto) => {
    expect(descreverRacas(racas)).toBe(texto);
  });

  it("valida e converte valores em reais e kg", () => {
    expect(padraoDecimal.test("41.800,00")).toBe(true);
    expect(padraoDecimal.test("41800,5")).toBe(true);
    expect(padraoDecimal.test("41,800.00")).toBe(false);
    expect(decimalParaApi("41.800,00")).toBe("41800.00");
    expect(decimalParaApi("320")).toBe("320.00");
    expect(decimalParaCampo("41800.00")).toBe("41.800,00");
  });

  it("calcula a idade e a data de hoje no fuso local", () => {
    expect(hojeIso(new Date(2026, 10, 20, 23, 30))).toBe("2026-11-20");
    expect(idade("2024-04-15", "2026-11-20")).toBe("2 anos e 7 meses");
    expect(idade("2026-11-02", "2026-11-20")).toBe("menos de 1 mês");
    expect(idade(null)).toBe("");
  });
});
