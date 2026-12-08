import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/herd/api");
const {
  alterarAtivo,
  alterarSituacao,
  alterarPastoAtivo,
  cadastrarRegistro,
  criarPasto,
  editarAnimal,
  editarAnimaisEmMassa,
  editarPasto,
  editarRegistro,
  excluirPasto,
  excluirPesagem,
  listarPesagens,
  registrarPesagem,
  listarPastos,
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
  observacao: null,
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

    expect(chamada(fetchMock).url).toBe("/properties/12/records?incluir_inativos=true");
    expect(registro.id).toBe("7");
  });

  it("consulta o registro pelos ids da rota, sem deixar o texto mudar o caminho", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(daApi));

    await obterRegistro("12", "7/../9");

    expect(chamada(fetchMock).url).toBe("/properties/12/records/7%2F..%2F9");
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
      url: "/properties/12/records",
      metodo: "POST",
      corpo: { modo_registro: "lote", quantidade: 10 },
    });
    expect(chamada(fetchMock, 1)).toMatchObject({
      url: "/properties/12/records/7",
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
      url: "/properties/12/records/7/situacao",
      metodo: "PUT",
      corpo: { situacao_producao: "pronto_para_venda" },
    });
    expect(chamada(fetchMock, 1)).toMatchObject({
      url: "/properties/12/records/7/ativo",
      metodo: "PUT",
      corpo: { ativo: false },
    });
    expect(chamada(fetchMock, 2)).toMatchObject({ url: "/properties/12/records/7", metodo: "DELETE" });
  });
});

describe("adaptador do rebanho: animais, características e pastos (A3)", () => {
  it("edita um animal com PUT e vários com PATCH", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(daApi));

    await editarAnimal("12", "7", 31, { brinco: "471", sexo: "macho", pasto_id: 2 } as never);
    await editarAnimaisEmMassa("12", "7", { animais: [1, 2], raca: "Nelore" });

    expect(chamada(fetchMock, 0)).toMatchObject({
      url: "/properties/12/records/7/animals/31",
      metodo: "PUT",
      corpo: { brinco: "471", sexo: "macho", pasto_id: 2 },
    });
    expect(chamada(fetchMock, 1)).toMatchObject({
      url: "/properties/12/records/7/animals",
      metodo: "PATCH",
      corpo: { animais: [1, 2], raca: "Nelore" },
    });
  });

  it("lista, cria, edita, inativa e exclui pastos", async () => {
    const pasto = { id: 3, nome: "Pasto Novo", area_hectares: null, ativo: true, animais: 0, tem_historico: false };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, init) =>
        init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(pasto),
      );

    await listarPastos("12");
    await criarPasto("12", { nome: "Pasto Novo", area_hectares: null });
    await editarPasto("12", 3, { nome: "Pasto Velho", area_hectares: "10.00" });
    await alterarPastoAtivo("12", 3, false);
    await excluirPasto("12", 3);

    expect(chamada(fetchMock, 0)).toMatchObject({ url: "/properties/12/pastures?incluir_inativos=true", metodo: "GET" });
    expect(chamada(fetchMock, 1)).toMatchObject({ url: "/properties/12/pastures", metodo: "POST" });
    expect(chamada(fetchMock, 2)).toMatchObject({ url: "/properties/12/pastures/3", metodo: "PATCH" });
    expect(chamada(fetchMock, 3)).toMatchObject({
      url: "/properties/12/pastures/3/ativo",
      metodo: "PUT",
      corpo: { ativo: false },
    });
    expect(chamada(fetchMock, 4)).toMatchObject({ url: "/properties/12/pastures/3", metodo: "DELETE" });
  });
});

describe("adaptador do rebanho: pesagens do animal (C1)", () => {
  it("lista com GET, registra com POST e exclui com DELETE", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(daApi));

    await listarPesagens("12", "7", 31);
    const nova = { data_pesagem: "2026-11-05", peso_kg: "472.5", observacao: null };
    await registrarPesagem("12", "7", 31, nova);
    await excluirPesagem("12", "7", 31, 9);

    expect(chamada(fetchMock, 0)).toMatchObject({
      url: "/properties/12/records/7/animals/31/weighings",
      metodo: "GET",
    });
    expect(chamada(fetchMock, 1)).toMatchObject({
      url: "/properties/12/records/7/animals/31/weighings",
      metodo: "POST",
      corpo: nova,
    });
    expect(chamada(fetchMock, 2)).toMatchObject({
      url: "/properties/12/records/7/animals/31/weighings/9",
      metodo: "DELETE",
    });
  });
});
