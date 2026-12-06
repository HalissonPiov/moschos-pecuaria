import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/market/api");
const { cotacaoDeReferencia, editarCotacao, excluirCotacao, listarCotacoes, registrarCotacao } =
  await import("./api");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adaptador de cotações", () => {
  it("registra, lista e busca a cotação de referência da propriedade", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json([]));
    const cotacao = {
      data_cotacao: "2026-11-20",
      praca: "Minas Gerais",
      sub_praca: "Triângulo Mineiro",
      valor_arroba: "318.00",
      fonte: "Escritório local",
      substituir: true,
    };

    await registrarCotacao("12", cotacao);
    await editarCotacao("12", "4", cotacao);
    await excluirCotacao("12", "4");
    await listarCotacoes("12");
    await cotacaoDeReferencia("12");

    const chamadas = fetchMock.mock.calls.map((chamada: unknown[]) => {
      const [url, init] = chamada as [string, RequestInit];
      return [init.method ?? "GET", url, init.body ? JSON.parse(String(init.body)) : undefined];
    });
    expect(chamadas).toEqual([
      ["POST", "/properties/12/quotes", cotacao],
      ["PUT", "/properties/12/quotes/4", cotacao],
      ["DELETE", "/properties/12/quotes/4", undefined],
      ["GET", "/properties/12/quotes", undefined],
      ["GET", "/properties/12/quotes/reference", undefined],
    ]);
  });
});
