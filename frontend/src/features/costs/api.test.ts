import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/costs/api");
const {
  alterarCategoriaAtiva,
  criarCategoria,
  baixarFotoDaNota,
  editarCusto,
  editarNota,
  estornarCusto,
  excluirNota,
  listarNotas,
  registrarNota,
  trocarFotoDaNota,
  excluirCategoria,
  listarCategorias,
  listarCustos,
  listarFornecedores,
  obterSugestaoDoFornecedor,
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
    await obterSugestaoDoFornecedor("12", "Vet Rural & Cia");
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
        url: "/properties/12/suppliers/suggestion?name=Vet%20Rural%20%26%20Cia",
        metodo: "GET",
        corpo: undefined,
      },
      {
        url: "/properties/12/costs/40",
        metodo: "PATCH",
        corpo: { descricao: "Vacina", valor: "120.00", categoria_id: 2 },
      },
      { url: "/properties/12/costs/40/estorno", metodo: "POST", corpo: undefined },
    ]);
  });

  it("notas: envia a foto com os dados e baixa a foto pela API autenticada", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, init) =>
        init?.method === "DELETE"
          ? new Response(null, { status: 204 })
          : String(url).endsWith("/photo") && !init?.method
            ? new Response("foto", { headers: { "Content-Type": "image/jpeg" } })
            : Response.json({}),
      );
    const foto = new Blob(["foto"], { type: "image/jpeg" });
    const dados = {
      fornecedor: "Vet Rural",
      numero_documento: null,
      data_compra: "2026-11-20",
      valor_total: "100.00",
      itens: [{ registro_id: 7, categoria_id: 2, descricao: "Vacina", valor: "100.00" }],
    };

    await registrarNota("12", dados, foto);
    await listarNotas("12");
    await baixarFotoDaNota("12", 31);
    await editarNota("12", 31, { fornecedor: "Vet Rural", numero_documento: "9" });
    await trocarFotoDaNota("12", 31, foto);
    await excluirNota("12", 31);

    const urls = fetchMock.mock.calls.map((chamada: unknown[]) => {
      const [url, init] = chamada as [string, RequestInit | undefined];
      return `${init?.method ?? "GET"} ${url}`;
    });
    expect(urls).toEqual([
      "POST /properties/12/invoices",
      "GET /properties/12/invoices",
      "GET /properties/12/invoices/31/photo",
      "PATCH /properties/12/invoices/31",
      "PUT /properties/12/invoices/31/photo",
      "DELETE /properties/12/invoices/31",
    ]);
    const envio = (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as FormData;
    expect(envio.get("foto")).toBeInstanceOf(Blob);
    expect(JSON.parse(String(envio.get("dados")))).toEqual(dados);
  });
});
