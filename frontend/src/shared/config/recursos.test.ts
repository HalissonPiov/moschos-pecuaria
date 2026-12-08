import { describe, expect, it } from "vitest";
import { recursos } from "./recursos";

describe("recursos da v1.0 (risco R13)", () => {
  it("só vêm ligadas as funções dos pacotes já integrados", () => {
    const ligados = Object.entries(recursos)
      .filter(([, ligado]) => ligado)
      .map(([nome]) => nome);

    expect(ligados).toEqual([
      "graficoDeCotacoes",
      "pastos",
      "edicaoDosAnimais",
      "movimentacoes",
      "custosPrevistos",
      "recorrencia",
      "projecaoDeSaidas",
      "filtrosDeCustos",
      "sugestaoPorFornecedor",
      "rascunhoDaCompra",
      "correcaoJustificada",
      "simuladorDeVenda",
      "pesagens",
      "relatorios",
      "recuperacaoDeSenha",
      "edicaoDaPropriedade",
    ]);
  });
});
