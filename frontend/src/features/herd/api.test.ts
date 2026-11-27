import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/herd/api");
const {
  alterarAtivo,
  alterarSituacao,
  cadastrarRegistro,
  editarRegistro,
  excluirRegistro,
  listarRegistros,
  obterRegistro,
} = await import("./api");

const daApi = {
  id: 7,
  identificacao: "Lote Safra 25",
  modo_registro: "lote",
  origem: "aquisicao",
  data_formacao: "2026-10-01",
  custo_aquisicao: "41800.00",
  situacao_producao: "em_producao",
  status: "em_producao",
  ativo: true,
  cabecas_total: 10,
  saldo: 10,
  tem_venda: false,
  racas: [],
  peso_medio_kg: "320.00",
  tem_vinculos: false,
  criado_em: "2026-11-20T12:00:00Z",
  animais: [],
};

function chamada(fetchMock: ReturnType<typeof vi.spyOn>, indice = 0) {
  const [url, init] = fetchMock.mock.calls[indice] as [string, RequestInit];
  return { url, metodo: init.method ?? "GET", corpo: init.body ? JSON.parse(String(init.body)) : undefined };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adaptador do rebanho", () => {
  it("lista todos os registros, inclusive inativos, com o id como texto", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([daApi]));

    const [registro] = await listarRegistros("12");

    expect(chamada(fetchMock).url).toBe("/api/v1/properties/12/records?incluir_inativos=true");
    expect(registro.id).toBe("7");
  });

  it("consulta o registro pelos ids da rota, sem deixar o texto mudar o caminho", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(daApi));

    await obterRegistro("12", "7/../9");

    expect(chamada(fetchMock).url).toBe("/api/v1/properties/12/records/7%2F..%2F9");
  });

  it("cadastra com POST e edita com PATCH", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(daApi));
    const dados = {
      identificacao: "Lote Safra 25",
      data_formacao: "2026-10-01",
      origem: "aquisicao" as const,
      custo_aquisicao: "41800.00",
    };

    await cadastrarRegistro("12", { ...dados, modo_registro: "lote", quantidade: 10, peso_inicial_kg: null });
    await editarRegistro("12", "7", dados);

    expect(chamada(fetchMock, 0)).toMatchObject({
      url: "/api/v1/properties/12/records",
      metodo: "POST",
      corpo: { modo_registro: "lote", quantidade: 10 },
    });
    expect(chamada(fetchMock, 1)).toMatchObject({
      url: "/api/v1/properties/12/records/7",
      metodo: "PATCH",
      corpo: dados,
    });
  });

  it("muda o status e o ativo com PUT e exclui com DELETE", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, init) =>
        init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(daApi),
      );

    await alterarSituacao("12", "7", "pronto_para_venda");
    await alterarAtivo("12", "7", false);
    await excluirRegistro("12", "7");

    expect(chamada(fetchMock, 0)).toMatchObject({
      url: "/api/v1/properties/12/records/7/situacao",
      metodo: "PUT",
      corpo: { situacao_producao: "pronto_para_venda" },
    });
    expect(chamada(fetchMock, 1)).toMatchObject({
      url: "/api/v1/properties/12/records/7/ativo",
      metodo: "PUT",
      corpo: { ativo: false },
    });
    expect(chamada(fetchMock, 2)).toMatchObject({ url: "/api/v1/properties/12/records/7", metodo: "DELETE" });
  });
});
