import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/costs/api");
const {
  alterarCategoriaAtiva,
  criarCategoria,
  editarCusto,
  estornarCusto,
  excluirCategoria,
  listarCategorias,
  listarCustos,
  listarFornecedores,
  registrarCompra,
  renomearCategoria,
} = await import("./api");

function chamadas(fetchMock: ReturnType<typeof vi.spyOn>) {
  return fetchMock.mock.calls.map((chamada: unknown[]) => {
    const [url, init] = chamada as [string, RequestInit];
    return {
      url,
      metodo: init.method ?? "GET",
      corpo: init.body ? JSON.parse(String(init.body)) : undefined,
    };
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adaptador de custos", () => {
  it("categorias: lista, cria, renomeia, inativa e exclui", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, init) =>
        init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({}),
      );

    await listarCategorias("12");
    await criarCategoria("12", "Ração");
    await renomearCategoria("12", 3, "Ração de engorda");
    await alterarCategoriaAtiva("12", 3, false);
    await excluirCategoria("12", 3);

    expect(chamadas(fetchMock)).toEqual([
      { url: "/properties/12/categories", metodo: "GET", corpo: undefined },
      { url: "/properties/12/categories", metodo: "POST", corpo: { nome: "Ração" } },
      { url: "/properties/12/categories/3", metodo: "PATCH", corpo: { nome: "Ração de engorda" } },
      { url: "/properties/12/categories/3/ativa", metodo: "PUT", corpo: { ativa: false } },
      { url: "/properties/12/categories/3", metodo: "DELETE", corpo: undefined },
    ]);
  });

  it("compra, lista com estornados, edita e estorna custos", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json([]));
    const compra = {
      fornecedor: "Vet Rural",
      data_compra: "2026-11-20",
      itens: [{ registro_id: 7, categoria_id: 2, descricao: "Vacina", valor: "100.00" }],
    };

    await registrarCompra("12", compra);
    await listarCustos("12");
    await listarCustos("12", "7");
    await listarFornecedores("12");
    await editarCusto("12", 40, { descricao: "Vacina", valor: "120.00", categoria_id: 2 });
    await estornarCusto("12", 40);

    expect(chamadas(fetchMock)).toEqual([
      { url: "/properties/12/purchases", metodo: "POST", corpo: compra },
      { url: "/properties/12/costs?incluir_estornados=true", metodo: "GET", corpo: undefined },
      {
        url: "/properties/12/costs?incluir_estornados=true&registro_id=7",
        metodo: "GET",
        corpo: undefined,
      },
      { url: "/properties/12/suppliers", metodo: "GET", corpo: undefined },
      {
        url: "/properties/12/costs/40",
        metodo: "PATCH",
        corpo: { descricao: "Vacina", valor: "120.00", categoria_id: 2 },
      },
      { url: "/properties/12/costs/40/estorno", metodo: "POST", corpo: undefined },
    ]);
  });
});
