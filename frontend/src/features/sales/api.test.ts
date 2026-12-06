import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/sales/api");
const { editarVenda, estornarVenda, listarCompradores, listarVendas, registrarVenda } = await import("./api");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adaptador de vendas", () => {
  it("registra a venda no registro e lista as vendas e os compradores", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json([]));
    const venda = {
      data_venda: "2026-11-20",
      quantidade: 3,
      preco_arroba: "318.00",
      peso_vivo_kg: "1350.00",
      arrobas_carcaca: null,
      rendimento_pct: "50.00",
      comprador: "Frigorífico União",
      despesas: "200.00",
      despesas_descricao: "Frete",
      observacao: null,
    };

    await registrarVenda("12", "7", venda);
    await editarVenda("12", "40", venda);
    await estornarVenda("12", "40");
    await listarVendas("12");
    await listarVendas("12", "7");
    await listarCompradores("12");

    const chamadas = fetchMock.mock.calls.map((chamada: unknown[]) => {
      const [url, init] = chamada as [string, RequestInit];
      return [init.method ?? "GET", url, init.body ? JSON.parse(String(init.body)) : undefined];
    });
    expect(chamadas).toEqual([
      ["POST", "/properties/12/records/7/sales", venda],
      ["PUT", "/properties/12/sales/40", venda],
      ["POST", "/properties/12/sales/40/estorno", undefined],
      ["GET", "/properties/12/sales", undefined],
      ["GET", "/properties/12/sales?registro_id=7", undefined],
      ["GET", "/properties/12/buyers", undefined],
    ]);
  });
});
