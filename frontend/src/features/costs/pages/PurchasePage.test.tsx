import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import { criarCategoria, obterSugestaoDoFornecedor, registrarCompra, registrarNota } from "@/features/costs/api";
import { comprimirImagem } from "@/shared/media/comprimirImagem";
import { listarRegistros } from "@/features/herd/api";
import { demoParaRegistro } from "@/test/fakes";
import { getRecord } from "@/shared/demo/data";
import { renderRoute } from "@/test/renderRoute";

vi.mock("@/shared/media/comprimirImagem", async (original) => ({
  ...(await original<typeof import("@/shared/media/comprimirImagem")>()),
  comprimirImagem: vi.fn(),
}));

const compra = "/fazenda/baixada/custos/nova-compra";
type Usuario = ReturnType<typeof renderRoute>["user"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00"));
});
afterEach(() => {
  vi.useRealTimers();
});

/** Abre a compra sem nota (os testes com foto usam abrirEscolha). */
async function abrir(query = "") {
  const filtros = new URLSearchParams(query);
  if (!filtros.has("origem")) filtros.set("origem", "sem-nota");
  const tela = renderRoute(`${compra}?${filtros}`);
  await screen.findByRole("heading", { level: 1, name: /registrar compra/i });
  await screen.findByRole("heading", { name: /dados da compra/i });
  return tela;
}

async function preencher(user: Usuario, campo: HTMLElement, texto: string) {
  await user.clear(campo);
  await user.click(campo);
  await user.paste(texto);
}

/** Registros com id numérico, como a API devolve, para conferir o corpo da compra. */
function registrosComId() {
  return ["lote-safra-24", "lote-bezerros-sul", "boi-047"].map((slug, indice) => ({
    ...demoParaRegistro(getRecord(slug)!),
    id: String(indice + 7),
  }));
}

async function irParaItens(user: Usuario) {
  await user.click(screen.getByRole("button", { name: /continuar/i }));
  return screen.findByRole("heading", { name: /itens e custos/i });
}

const PAGO = { situacao: "pago", data_pagamento: null };

describe("Registrar compra — recorrência (A7: RF13)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T12:00:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a compra recorrente leva a periodicidade e a próxima data à API", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(registrosComId());
    const { user } = await abrir();
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "400,00");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.selectOptions(screen.getByLabelText("Destino"), "Lote Safra 24");

    await user.click(screen.getByRole("checkbox", { name: /compra recorrente/i }));
    expect(screen.getByLabelText("Próxima data prevista")).toHaveValue("2026-12-20");
    await user.selectOptions(screen.getByLabelText("Periodicidade"), "Quinzenal");
    expect(screen.getByLabelText("Próxima data prevista")).toHaveValue("2026-12-05");
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    expect(await screen.findByText("Quinzenal · próxima 05/12/2026")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /salvar compra/i }));

    expect(registrarCompra).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({
        itens: [
          expect.objectContaining({
            registro_id: 7,
            recorrencia: { periodicidade: "quinzenal", proxima_data: "2026-12-05" },
          }),
        ],
      }),
    );
    expect(await screen.findByText("Próximo previsto em 05/12/2026")).toBeInTheDocument();
  });

  it("a próxima data precisa ser depois da compra", async () => {
    const { user } = await abrir();
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "400,00");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.click(screen.getByRole("checkbox", { name: /compra recorrente/i }));
    fireEvent.change(screen.getByLabelText("Próxima data prevista"), { target: { value: "2026-11-20" } });

    await user.click(screen.getByRole("button", { name: /revisar compra/i }));

    expect(screen.getByLabelText("Próxima data prevista")).toHaveAccessibleDescription(
      "A próxima data precisa ser depois da compra",
    );
    expect(registrarCompra).not.toHaveBeenCalled();
  });
});

describe("Registrar compra — pagamento (A2: RF15)", () => {
  it("a compra a pagar leva o vencimento a todos os itens", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(registrosComId());
    const { user } = await abrir();

    await user.click(screen.getByRole("radio", { name: /a pagar/i }));
    await user.click(screen.getByRole("button", { name: /continuar/i }));
    expect(await screen.findByText("Informe o vencimento")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Vencimento"), { target: { value: "2026-12-10" } });
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "500");
    await user.click(screen.getByRole("button", { name: "Alimentação" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    expect(registrarCompra).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({
        itens: [
          expect.objectContaining({
            valor: "500.00",
            pagamento: { situacao: "a_pagar", data_vencimento: "2026-12-10" },
          }),
        ],
      }),
    );
  });
});

describe("Registrar compra — sem nota", () => {
  it("lançar sem nota vai aos dados da compra, com o pagamento (A2) e a opção de anexar a foto", async () => {
    await abrir();

    expect(screen.getByText(/etapa 1 de 3/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /anexar foto agora/i })).toBeInTheDocument();
    expect(screen.getByText(/como foi pago/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Data da compra")).toHaveValue("2026-11-20");
    expect(screen.getByLabelText("Fornecedor (opcional)")).toBeInTheDocument();
  });

  it("data futura oferece Lançar previsto (A6) e não avança", async () => {
    const { user } = await abrir();

    fireEvent.change(screen.getByLabelText("Data da compra"), { target: { value: "2026-11-25" } });

    expect(screen.getByLabelText("Data da compra")).toHaveAccessibleDescription(
      "A compra ainda não aconteceu? Use Lançar previsto.",
    );
    expect(screen.getByRole("button", { name: /continuar/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /lançar previsto/i }));
    expect(await screen.findByRole("dialog", { name: "Lançar previsto" })).toBeInTheDocument();
  });

  it("os fornecedores já usados aparecem como sugestão", async () => {
    await abrir();

    const opcoes = Array.from(document.querySelectorAll("#purchase-suppliers option")).map(
      (opcao) => (opcao as HTMLOptionElement).value,
    );
    expect(opcoes).toEqual(["Agropecuária Ponte Nova", "Vet Rural"]);
  });
});

describe("Registrar compra — itens (RF10, RN07, RN08)", () => {
  it("o destino lista os ativos; o vendido aparece marcado, para a correção (A13)", async () => {
    const { user } = await abrir();
    await irParaItens(user);

    const destinos = within(screen.getByLabelText("Destino"))
      .getAllByRole("option")
      .map((opcao) => opcao.textContent);
    expect(destinos.sort()).toEqual([
      "Boi 047",
      "Lote Bezerros Sul",
      "Lote Recria 23 (vendido)",
      "Lote Safra 24",
    ]);
    expect(destinos[destinos.length - 1]).toBe("Lote Safra 24");
    expect(screen.getByText(/o custo fica no lote/i)).toBeInTheDocument();
  });

  it("?lote= já escolhe o destino", async () => {
    const { user } = await abrir("?lote=boi-047");
    await irParaItens(user);

    expect(screen.getByLabelText("Destino")).toHaveValue("Boi 047");
  });

  it("as categorias vêm da API, só as ativas, e a categoria é obrigatória", async () => {
    const { user } = await abrir();
    await irParaItens(user);

    const categorias = within(screen.getByRole("group", { name: "Categoria" }));
    expect(categorias.getByRole("button", { name: "Alimentação" })).toBeInTheDocument();
    expect(categorias.queryByRole("button", { name: "Locação" })).not.toBeInTheDocument();
    await preencher(user, screen.getByLabelText("Valor"), "100");
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));

    expect(screen.getByRole("alert")).toHaveTextContent("Escolha a categoria");
  });

  it("com recorrência (A7) e sem sugestão para fornecedor novo (A12), nem boleto; o pagamento pode mudar por item (A2)", async () => {
    const { user } = await abrir();
    await preencher(user, screen.getByLabelText(/fornecedor/i), "Agropecuária Ponte Nova");
    await irParaItens(user);

    expect(screen.getByText(/compra recorrente/i)).toBeInTheDocument();
    expect(screen.queryByText(/sugerido pela última compra/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /definir por item/i })).toBeInTheDocument();
    expect(screen.queryByText(/boleto/i)).not.toBeInTheDocument();
  });

  it("sugere descrição e categoria pelo último lançamento do fornecedor e só aplica ao aceitar (A12: RF12)", async () => {
    const { user } = await abrir();
    await preencher(user, screen.getByLabelText(/fornecedor/i), "Vet Rural");
    await irParaItens(user);

    expect(await screen.findByText(/sugerido pela última compra de vet rural/i)).toBeInTheDocument();
    expect(obterSugestaoDoFornecedor).toHaveBeenCalledWith("baixada", "Vet Rural");
    expect(screen.getByLabelText("Descrição do item")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Suplementos", pressed: true })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /usar sugestão/i }));

    expect(screen.getByLabelText("Descrição do item")).toHaveValue("Sal mineral proteinado");
    expect(await screen.findByRole("button", { name: "Suplementos", pressed: true })).toBeInTheDocument();
    expect(registrarCompra).not.toHaveBeenCalled();
  });

  it("nova categoria é criada na API e já fica escolhida", async () => {
    const { user } = await abrir();
    await irParaItens(user);

    await user.click(screen.getByRole("button", { name: /nova categoria/i }));
    await preencher(user, screen.getByLabelText("Nome da nova categoria"), "Ração");
    await user.click(screen.getByRole("button", { name: "Criar e usar" }));

    expect(criarCategoria).toHaveBeenCalledWith("baixada", "Ração");
    expect(await screen.findByRole("button", { name: "Ração", pressed: true })).toBeInTheDocument();
  });

  it("avisa quando os itens não somam o total informado, sem impedir (RN08)", async () => {
    const { user } = await abrir();
    await preencher(user, screen.getByLabelText("Valor total (opcional)"), "2.400,00");
    await irParaItens(user);

    await preencher(user, screen.getByLabelText("Valor"), "2.184,70");

    expect(screen.getByText("Falta lançar R$ 215,30")).toBeInTheDocument();
    expect(screen.getByText("Isso não impede salvar")).toBeInTheDocument();
  });

  it("sem total informado, não há aviso de soma", async () => {
    const { user } = await abrir();
    await irParaItens(user);

    await preencher(user, screen.getByLabelText("Valor"), "100");

    expect(screen.queryByText(/falta lançar/i)).not.toBeInTheDocument();
  });
});

describe("Registrar compra — lote vendido (A13: RN05)", () => {
  it("custo em lote vendido pede a justificativa na revisão e a envia", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(
      ["lote-safra-24", "lote-recria-23"].map((slug, indice) => ({
        ...demoParaRegistro(getRecord(slug)!),
        id: String(indice + 7),
      })),
    );
    const { user } = await abrir();
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "300,00");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.selectOptions(screen.getByLabelText("Destino"), "Lote Recria 23");
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));

    expect(await screen.findByText(/lote recria 23 já foi vendido por inteiro/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /salvar compra/i }));
    expect(registrarCompra).not.toHaveBeenCalled();
    await preencher(user, screen.getByLabelText("Por que esta correção?"), "Nota fiscal lançada com o valor errado");
    await user.click(screen.getByRole("button", { name: /salvar compra/i }));

    expect(registrarCompra).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({
        itens: [expect.objectContaining({ registro_id: 8, valor: "300.00" })],
        justificativa: "Nota fiscal lançada com o valor errado",
      }),
    );
  });
});

describe("Registrar compra — salvar", () => {
  it("cria um custo por item e por lote dividido, na API, e confirma", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(registrosComId());
    const { user, pathname } = await abrir();

    await preencher(user, screen.getByLabelText(/fornecedor/i), "Agropecuária Ponte Nova");
    await irParaItens(user);
    // Item 1: sal mineral no Lote Safra 24.
    await preencher(user, screen.getByLabelText("Descrição do item"), "Sal mineral proteinado");
    await preencher(user, screen.getByLabelText("Valor"), "2.184,70");
    await user.selectOptions(screen.getByLabelText("Destino"), "Lote Safra 24");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    // Item 2: vacina dividida entre os dois lotes (60% e 40%).
    await user.click(screen.getByRole("button", { name: /adicionar outro item/i }));
    const item2 = within(screen.getByRole("region", { name: "ITEM 02" }));
    await preencher(user, item2.getByLabelText("Valor"), "100,01");
    await user.click(item2.getByRole("button", { name: "Sanidade" }));
    await user.click(item2.getByRole("button", { name: /dividir entre lotes/i }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));

    expect(await screen.findByRole("heading", { name: /revise e salve/i })).toBeInTheDocument();
    expect(screen.getAllByText("Não recorrente")).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: /salvar compra/i }));

    expect(registrarCompra).toHaveBeenCalledWith("baixada", {
      fornecedor: "Agropecuária Ponte Nova",
      data_compra: "2026-11-20",
      // RF15: sem mudar, a compra é "Pago" na data da compra (a API usa a data da compra).
      itens: [
        { registro_id: 7, categoria_id: 3, descricao: "Sal mineral proteinado", valor: "2184.70", pagamento: PAGO, recorrencia: null },
        // Sem descrição, vale o nome da categoria; o último lote fica com o centavo que sobra.
        { registro_id: 7, categoria_id: 2, descricao: "Sanidade", valor: "60.01", pagamento: PAGO, recorrencia: null },
        { registro_id: 8, categoria_id: 2, descricao: "Sanidade", valor: "40.00", pagamento: PAGO, recorrencia: null },
      ],
      justificativa: null,
    });
    expect(await screen.findByRole("heading", { name: /tudo certo por aqui/i })).toBeInTheDocument();
    expect(screen.queryByText(/a nota está guardada/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /ver lançamentos/i }));
    expect(pathname()).toBe("/fazenda/baixada/custos");
  });

  it("se a API recusa, mostra o motivo e continua na revisão", async () => {
    vi.mocked(registrarCompra).mockRejectedValueOnce(
      new ApiError("Lote vendido: os custos estão travados para manter o resultado correto.", 409),
    );
    const { user } = await abrir();
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "100");
    await user.click(screen.getByRole("button", { name: "Alimentação" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    expect(await screen.findByText(/os custos estão travados/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /revise e salve/i })).toBeInTheDocument();
  });

  it("sem lote ou animal para receber o custo, convida a cadastrar", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce([]);
    renderRoute(`${compra}?origem=sem-nota`);

    expect(await screen.findByRole("heading", { name: /cadastre um lote ou animal antes/i })).toBeInTheDocument();
  });

  it.each([
    ["2.400,00", /faltam r\$ 215,30 para os itens chegarem ao valor total informado/i],
    ["2.000,00", /os itens passam o valor total informado em r\$ 184,70/i],
  ])("com total %s diferente dos itens, pede confirmação antes de salvar", async (total, aviso) => {
    const { user } = await abrir();
    await preencher(user, screen.getByLabelText("Valor total (opcional)"), total);
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "2.184,70");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    const confirmar = within(await screen.findByRole("dialog", { name: /os itens não fecham com o total/i }));
    expect(confirmar.getByText(aviso)).toBeInTheDocument();
    expect(registrarCompra).not.toHaveBeenCalled();

    await user.click(confirmar.getByRole("button", { name: /salvar mesmo assim/i }));

    expect(registrarCompra).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("heading", { name: /tudo certo por aqui/i })).toBeInTheDocument();
  });

  it("na confirmação, voltar leva aos itens sem salvar", async () => {
    const { user, router } = await abrir();
    await preencher(user, screen.getByLabelText("Valor total (opcional)"), "2.400,00");
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "2.184,70");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: /voltar e ajustar os itens/i }),
    );

    expect(await screen.findByRole("heading", { name: /itens e custos/i })).toBeInTheDocument();
    expect(new URLSearchParams(router.state.location.search).get("etapa")).toBe("3");
    expect(registrarCompra).not.toHaveBeenCalled();
  });

  it("com o total igual à soma dos itens, salva sem perguntar", async () => {
    const { user } = await abrir();
    await preencher(user, screen.getByLabelText("Valor total (opcional)"), "2.184,70");
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "2.184,70");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    expect(registrarCompra).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Registrar compra — com a foto da nota (RF09, RNF06, RNF07)", () => {
  const foto = new File(["foto-original"], "IMG_0001.jpg", { type: "image/jpeg" });
  const reduzida = new Blob(["foto-reduzida"], { type: "image/jpeg" });

  beforeEach(() => {
    vi.mocked(comprimirImagem).mockResolvedValue(reduzida);
  });

  async function abrirEscolha() {
    const tela = renderRoute(compra);
    await screen.findByRole("heading", { name: /a nota ajuda você a guardar cada detalhe/i });
    return tela;
  }

  async function escolherFoto(user: Usuario) {
    await user.upload(screen.getByLabelText("Escolher a foto da nota na galeria"), foto);
    return screen.findByRole("heading", { name: /confira a foto/i });
  }

  it("começa pela escolha, avisa que só os membros veem as fotos e não lê a nota sozinho", async () => {
    await abrirEscolha();

    expect(screen.getByRole("button", { name: /tirar foto da nota/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /escolher da galeria/i })).toBeInTheDocument();
    expect(screen.getByText(/só os membros desta propriedade veem as fotos das notas/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ler nota automaticamente/i })).toBeDisabled();
    // A câmera do celular abre direto pelo campo com capture.
    expect(screen.getByLabelText("Tirar foto da nota com a câmera")).toHaveAttribute("capture", "environment");
  });

  it("reduz a foto no aparelho e mostra a foto durante o lançamento", async () => {
    const { user } = await abrirEscolha();

    await escolherFoto(user);

    expect(comprimirImagem).toHaveBeenCalledWith(foto);
    expect(screen.getByText(/etapa 1 de 4/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /usar esta foto/i }));
    expect(await screen.findByRole("heading", { name: /dados da nota/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ampliar a foto da nota/i })).toContainElement(
      screen.getAllByAltText("Foto da nota")[0],
    );
  });

  it("com foto, fornecedor e total são obrigatórios", async () => {
    const { user } = await abrirEscolha();
    await escolherFoto(user);
    await user.click(screen.getByRole("button", { name: /usar esta foto/i }));

    await user.click(await screen.findByRole("button", { name: /continuar/i }));

    expect(screen.getByLabelText("Fornecedor")).toHaveAccessibleDescription("Informe o fornecedor da nota");
    expect(screen.getByLabelText("Valor total")).toHaveAccessibleDescription(/informe o valor total da nota/i);
  });

  it("salva a nota com a foto reduzida e os itens", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(registrosComId());
    const { user } = await abrirEscolha();
    await escolherFoto(user);
    await user.click(screen.getByRole("button", { name: /usar esta foto/i }));
    await preencher(user, await screen.findByLabelText("Fornecedor"), "Agropecuária Ponte Nova");
    await preencher(user, screen.getByLabelText("Número da nota (opcional)"), "18492");
    await preencher(user, screen.getByLabelText("Valor total"), "2.184,70");
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "2.184,70");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    expect(registrarNota).toHaveBeenCalledWith(
      "baixada",
      {
        fornecedor: "Agropecuária Ponte Nova",
        numero_documento: "18492",
        data_compra: "2026-11-20",
        valor_total: "2184.70",
        itens: [{ registro_id: 7, categoria_id: 3, descricao: "Suplementos", valor: "2184.70", pagamento: PAGO, recorrencia: null }],
        justificativa: null,
      },
      reduzida,
    );
    expect(registrarCompra).not.toHaveBeenCalled();
    expect(await screen.findByText(/a nota está guardada com segurança/i)).toBeInTheDocument();
  });

  it("arquivo que não é foto mostra o motivo e não avança", async () => {
    vi.mocked(comprimirImagem).mockRejectedValueOnce(new Error("Escolha uma foto em JPEG, PNG ou WebP."));
    const { user } = await abrirEscolha();

    await user.upload(screen.getByLabelText("Escolher a foto da nota na galeria"), foto);

    expect(await screen.findByText("Escolha uma foto em JPEG, PNG ou WebP.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /a nota ajuda você a guardar cada detalhe/i })).toBeInTheDocument();
  });

  it("refazer volta à escolha e descarta a foto", async () => {
    const { user } = await abrirEscolha();
    await escolherFoto(user);

    // Há "Refazer" ao lado da foto e na etapa; os dois descartam a foto.
    await user.click(screen.getAllByRole("button", { name: /refazer/i }).at(-1)!);

    expect(await screen.findByRole("heading", { name: /a nota ajuda você a guardar cada detalhe/i })).toBeInTheDocument();
  });
});

describe("Registrar compra — resiliência (A14: RNF10)", () => {
  const chaveDoRascunho = "moschos:rascunho-compra:baixada";

  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("guarda o que foi digitado e oferece continuar ao voltar; a foto não entra", async () => {
    const primeira = await abrir();
    await preencher(primeira.user, screen.getByLabelText(/fornecedor/i), "Vet Rural");
    await waitFor(() => expect(localStorage.getItem(chaveDoRascunho)).toContain("Vet Rural"));
    expect(localStorage.getItem(chaveDoRascunho)).not.toContain("foto-");
    primeira.unmount();

    const { user } = await abrir();
    expect(await screen.findByText(/continuar a compra iniciada hoje às/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/fornecedor/i)).toHaveValue("");

    const faixa = screen.getByText(/continuar a compra iniciada/i).closest("aside")!;
    await user.click(within(faixa).getByRole("button", { name: "Continuar" }));

    expect(screen.getByLabelText(/fornecedor/i)).toHaveValue("Vet Rural");
    expect(screen.queryByText(/continuar a compra iniciada/i)).not.toBeInTheDocument();
  });

  it("descartar apaga o rascunho", async () => {
    localStorage.setItem(
      chaveDoRascunho,
      JSON.stringify({
        salvoEm: new Date().toISOString(),
        etapa: 2,
        teveFoto: false,
        nota: { supplier: "Vet Rural", number: "", date: "2026-11-20", total: "", payment: { mode: "paid", paidDate: "", dueDate: "" } },
        itens: [],
      }),
    );
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: "Descartar" }));

    expect(localStorage.getItem(chaveDoRascunho)).toBeNull();
    expect(screen.getByLabelText(/fornecedor/i)).toHaveValue("");
  });

  it("salvar a compra apaga o rascunho", async () => {
    const { user } = await abrir();
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "100");
    await user.click(screen.getByRole("button", { name: "Alimentação" }));
    await waitFor(() => expect(localStorage.getItem(chaveDoRascunho)).not.toBeNull());
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    await screen.findByRole("heading", { name: /tudo certo por aqui/i });
    expect(localStorage.getItem(chaveDoRascunho)).toBeNull();
  });

  it("avisa quando a conexão cai, não envia e some quando ela volta", async () => {
    const { user } = await abrir();
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "100");
    await user.click(screen.getByRole("button", { name: "Alimentação" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await screen.findByRole("button", { name: /salvar compra/i });

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(await screen.findByText(/sem conexão\. nada do que você preencheu foi perdido/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /salvar compra/i }));
    expect(registrarCompra).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() =>
      expect(screen.queryByText(/nada do que você preencheu foi perdido/i)).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: /salvar compra/i }));
    await waitFor(() => expect(registrarCompra).toHaveBeenCalledTimes(1));
  });

  it("falha de rede no envio da foto: os dados ficam e 'Enviar a foto de novo' repete só o envio", async () => {
    const foto = new File(["foto-original"], "IMG_0001.jpg", { type: "image/jpeg" });
    vi.mocked(comprimirImagem).mockResolvedValue(new Blob(["foto-reduzida"], { type: "image/jpeg" }));
    vi.mocked(listarRegistros).mockResolvedValueOnce(registrosComId());
    vi.mocked(registrarNota).mockRejectedValueOnce(new ApiError("Sem conexão com o servidor.", 0));
    const tela = renderRoute(compra);
    await screen.findByRole("heading", { name: /a nota ajuda você a guardar cada detalhe/i });
    const { user } = tela;
    await user.upload(screen.getByLabelText("Escolher a foto da nota na galeria"), foto);
    await screen.findByRole("heading", { name: /confira a foto/i });
    await user.click(screen.getByRole("button", { name: /usar esta foto/i }));
    await preencher(user, await screen.findByLabelText("Fornecedor"), "Agropecuária Ponte Nova");
    await preencher(user, screen.getByLabelText("Valor total"), "100,00");
    await irParaItens(user);
    await preencher(user, screen.getByLabelText("Valor"), "100,00");
    await user.click(screen.getByRole("button", { name: "Suplementos" }));
    await user.click(screen.getByRole("button", { name: /revisar compra/i }));
    await user.click(await screen.findByRole("button", { name: /salvar compra/i }));

    expect(await screen.findByText("Não conseguimos enviar a foto.")).toBeInTheDocument();
    expect(registrarNota).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Enviar a foto de novo" }));

    await waitFor(() => expect(registrarNota).toHaveBeenCalledTimes(2));
    expect(vi.mocked(registrarNota).mock.calls[1][1]).toEqual(vi.mocked(registrarNota).mock.calls[0][1]);
    expect(await screen.findByRole("heading", { name: /tudo certo por aqui/i })).toBeInTheDocument();
    expect(screen.queryByText("Não conseguimos enviar a foto.")).not.toBeInTheDocument();
  });
});
