import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import {
  alterarCategoriaAtiva,
  alterarPagamento,
  baixarFotoDaNota,
  criarCategoria,
  editarCusto,
  editarNota,
  estornarCusto,
  excluirCategoria,
  excluirNota,
  listarCustos,
  listarNotas,
  renomearCategoria,
} from "@/features/costs/api";
import { renderRoute } from "@/test/renderRoute";

const custos = "/fazenda/baixada/custos";

async function abrir(query = "") {
  const tela = renderRoute(`${custos}${query}`);
  await screen.findByRole("heading", { level: 1, name: /^custos$/i });
  await screen.findByRole("tablist", { name: /áreas de custos/i });
  return tela;
}

async function linha(nome: RegExp) {
  return screen.findByRole("button", { name: nome });
}

describe("Custos — Lançamentos (RF10, RF16)", () => {
  it("lista os lançamentos da API com categoria, destino e autor, sem os estornados", async () => {
    await abrir();

    expect(listarCustos).toHaveBeenCalledWith("baixada");
    const sal = await linha(/sal mineral proteinado/i);
    expect(sal).toHaveTextContent("Suplementos");
    expect(sal).toHaveTextContent("Lote Safra 24");
    expect(sal).toHaveTextContent(/por joão batista/i);
    expect(screen.queryByRole("button", { name: /locação de pasto/i })).not.toBeInTheDocument();
    // Total dos 4 lançamentos que contam: 2.184,70 + 2.150,00 + 786,45 + 1.180,00.
    expect(screen.getByText("Total no filtro").parentElement).toHaveTextContent("6.301,15");
  });

  it("Mostrar estornados revela o estornado, marcado na linha", async () => {
    const { user } = await abrir();

    await user.click(await screen.findByRole("checkbox", { name: /mostrar estornados/i }));

    const locacao = await linha(/locação de pasto/i);
    expect(locacao).toHaveTextContent(/estornado em 10\/10/i);
    expect(locacao).toHaveClass("is-reversed");
  });

  it("o detalhe mostra quem lançou, Estornar e Editar, nunca Excluir", async () => {
    const { user } = await abrir();

    await user.click(await linha(/vacina contra clostridiose/i));
    const detalhe = within(await screen.findByRole("dialog", { name: /detalhe do lançamento/i }));

    expect(detalhe.getByText(/lançado por joão batista/i)).toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: /estornar/i })).toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: /editar/i })).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: /excluir/i })).not.toBeInTheDocument();
    // A2: a vacina está a pagar.
    expect(detalhe.getByRole("button", { name: /marcar como pago/i })).toBeInTheDocument();
  });

  it("estornar pede confirmação e chama a API", async () => {
    const { user } = await abrir();

    await user.click(await linha(/vacina contra clostridiose/i));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /estornar/i }));
    const confirmar = within(await screen.findByRole("dialog", { name: /estornar este lançamento/i }));
    expect(confirmar.getByText(/continua no histórico/i)).toBeInTheDocument();
    await user.click(confirmar.getByRole("button", { name: /^estornar$/i }));

    expect(estornarCusto).toHaveBeenCalledWith("baixada", 13);
    expect(await screen.findByText(/lançamento estornado/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /vacina contra clostridiose/i })).not.toBeInTheDocument();
  });

  it("se a API recusa o estorno (lote vendido), o motivo aparece", async () => {
    vi.mocked(estornarCusto).mockRejectedValueOnce(
      new ApiError("Lote vendido: os custos estão travados para manter o resultado correto.", 409),
    );
    const { user } = await abrir();

    await user.click(await linha(/sal mineral proteinado/i));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /estornar/i }));
    await user.click(
      within(await screen.findByRole("dialog", { name: /estornar este lançamento/i })).getByRole("button", {
        name: /^estornar$/i,
      }),
    );

    expect(await screen.findByText(/os custos estão travados/i)).toBeInTheDocument();
  });

  it("editar muda descrição, valor e categoria pela API", async () => {
    const { user } = await abrir();

    await user.click(await linha(/sal mineral proteinado/i));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /editar/i }));
    const modal = within(await screen.findByRole("dialog", { name: /editar lançamento/i }));
    const valor = modal.getByLabelText("Valor");
    await user.clear(valor);
    await user.type(valor, "2.200,00");
    await user.selectOptions(modal.getByLabelText("Categoria"), "Alimentação");
    // Categoria inativa não é oferecida.
    expect(modal.queryByRole("option", { name: "Locação" })).not.toBeInTheDocument();
    await user.click(modal.getByRole("button", { name: /salvar alterações/i }));

    expect(editarCusto).toHaveBeenCalledWith("baixada", 11, {
      descricao: "Sal mineral proteinado",
      valor: "2200.00",
      categoria_id: 1,
    });
    expect(await screen.findByText(/lançamento atualizado/i)).toBeInTheDocument();
  });

  it("lançamento de lote vendido fica somente leitura, sem correção justificada (A13)", async () => {
    const { user } = await abrir();

    const recria = await linha(/ração de recria/i);
    expect(recria).toHaveTextContent(/somente leitura/i);
    await user.click(recria);
    const detalhe = within(await screen.findByRole("dialog", { name: /detalhe do lançamento/i }));
    expect(detalhe.getByText(/lote vendido\. os dados estão travados/i)).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: /estornar|editar|corrigir/i })).not.toBeInTheDocument();
  });

  it("busca e filtro de categoria rodam sobre os lançamentos da API", async () => {
    const { user } = await abrir();

    await user.selectOptions(await screen.findByLabelText("Categoria"), "Sanidade");

    expect(document.querySelectorAll(".entry-row")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /vacina contra clostridiose/i })).toBeInTheDocument();
  });

  it("propriedade sem custos convida a registrar a primeira compra", async () => {
    vi.mocked(listarCustos).mockResolvedValueOnce([]);
    const { user, pathname } = await abrir();

    const vazio = (await screen.findByRole("heading", { name: /ainda não há custos/i })).closest(
      ".state-view",
    ) as HTMLElement;
    await user.click(within(vazio).getByRole("button", { name: "Registrar compra" }));

    expect(pathname()).toBe("/fazenda/baixada/custos/nova-compra");
  });

  it("falha ao carregar mostra o erro e tenta de novo", async () => {
    vi.mocked(listarCustos).mockRejectedValueOnce(new Error("rede"));
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: /tentar de novo/i }));

    expect(await linha(/sal mineral proteinado/i)).toBeInTheDocument();
  });
});

describe("Custos — situação de pagamento (A2: RF15, RN12, RN13)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T12:00:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a lista mostra pago, a pagar e vencido, pela data real", async () => {
    await abrir();

    expect(await linha(/vacina contra clostridiose/i)).toHaveTextContent("Vencido há 2 dias");
    expect(await linha(/ração de crescimento/i)).toHaveTextContent("A pagar · vence 25/11");
    expect(await linha(/sal mineral proteinado/i)).toHaveTextContent("Pago");
  });

  it("custo de antes do A2 aparece como pagamento não informado e pode ser marcado como pago", async () => {
    vi.mocked(listarCustos).mockImplementationOnce(async (propriedadeId: string) => {
      const lista = await vi.mocked(listarCustos).getMockImplementation()!(propriedadeId);
      return lista.map((custo) => ({ ...custo, situacao_pagamento: null, data_pagamento: null, data_vencimento: null }));
    });
    const { user } = await abrir();

    const sal = await linha(/sal mineral proteinado/i);
    expect(sal).toHaveTextContent("Pagamento não informado");
    await user.click(sal);
    const detalhe = within(await screen.findByRole("dialog", { name: /detalhe do lançamento/i }));
    expect(detalhe.getByText("Não informado")).toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: /marcar como pago/i })).toBeInTheDocument();
  });

  it("a aba A pagar agrupa vencidos e os que vencem nos dias de aviso", async () => {
    await abrir("?aba=pagar");

    const vencidos = await screen.findByRole("region", { name: "Vencidos" });
    expect(vencidos).toHaveTextContent("Vacina contra clostridiose");
    expect(screen.getByRole("region", { name: "Vencem em até 7 dias" })).toHaveTextContent(
      "Ração de crescimento",
    );
    expect(screen.getByText("Próximos 7 dias")).toBeInTheDocument();
  });

  it("marcar como pago grava na API e não muda o custo", async () => {
    const { user } = await abrir("?aba=pagar");

    const vencidos = within(await screen.findByRole("region", { name: "Vencidos" }));
    await user.click(vencidos.getByRole("button", { name: /marcar como pago/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Marcar como pago" }));
    expect(modal.getByLabelText("Data do pagamento")).toHaveValue("2026-11-20");
    await user.click(modal.getByRole("button", { name: /marcar como pago/i }));

    expect(alterarPagamento).toHaveBeenCalledWith("baixada", 13, {
      situacao: "pago",
      data_pagamento: "2026-11-20",
    });
    expect(await screen.findByText(/pagamento registrado em 20\/11\/2026\. o custo do lote não muda/i)).toBeInTheDocument();
  });

  it("o filtro Vence em breve usa os dias de aviso da propriedade", async () => {
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: "Vence em até 7 dias" }));

    expect(await linha(/ração de crescimento/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sal mineral proteinado/i })).not.toBeInTheDocument();
  });
});

describe("Custos — partes de outros pacotes ficam ocultas", () => {
  it("há Lançamentos, Notas, A pagar (A2) e Categorias; aba oculta na URL abre Lançamentos", async () => {
    await abrir("?aba=confirmar");

    // "A pagar" traz a contagem das contas em aberto.
    const abas = screen.getAllByRole("tab").map((aba) => aba.textContent?.replace(/\d+$/, ""));
    expect(abas).toEqual(["Lançamentos", "Notas", "A pagar", "Categorias"]);
    expect(screen.getByRole("tab", { name: "Lançamentos" })).toHaveAttribute("aria-selected", "true");
  });

  it("sem Lançar previsto (A6) nem filtros por período, pagamento, fornecedor e destino (A9)", async () => {
    await abrir("?novo=previsto");

    await linha(/sal mineral proteinado/i);
    expect(screen.queryByRole("button", { name: /lançar previsto/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    for (const filtro of ["Período", "Pagamento", "Fornecedor", "Destino"]) {
      expect(screen.queryByLabelText(filtro)).not.toBeInTheDocument();
    }
  });
});

describe("Custos — Categorias (RF11)", () => {
  async function abrirCategorias() {
    const tela = await abrir("?aba=categorias");
    await screen.findByRole("heading", { name: /categorias de custo/i });
    return tela;
  }

  function cartao(nome: string) {
    return within(screen.getByText(nome, { selector: "strong" }).closest("div") as HTMLElement);
  }

  it("lista as categorias da API com o selo Sugerida e o uso, sem cor (M6)", async () => {
    await abrirCategorias();

    expect(screen.getAllByText("Sugerida").length).toBeGreaterThan(0);
    expect(cartao("Alimentação").getByText(/2 lançamentos · ativa/i)).toBeInTheDocument();
    expect(screen.queryByText("Locação")).not.toBeInTheDocument();
    expect(document.querySelector(".category-color")).toBeNull();
  });

  it("cria uma categoria nova", async () => {
    const { user } = await abrirCategorias();

    await user.click(screen.getByRole("button", { name: /nova categoria/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Nova categoria" }));
    await user.type(modal.getByLabelText("Nome da categoria"), "Ração");
    expect(modal.queryByRole("group", { name: "Cor" })).not.toBeInTheDocument();
    await user.click(modal.getByRole("button", { name: "Salvar" }));

    expect(criarCategoria).toHaveBeenCalledWith("baixada", "Ração");
    expect(await screen.findByText("Categoria criada.")).toBeInTheDocument();
    expect(screen.getByText("Ração", { selector: "strong" })).toBeInTheDocument();
  });

  it("nome repetido não chega à API", async () => {
    const { user } = await abrirCategorias();

    await user.click(screen.getByRole("button", { name: /nova categoria/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Nova categoria" }));
    await user.type(modal.getByLabelText("Nome da categoria"), "sanidade");
    await user.click(modal.getByRole("button", { name: "Salvar" }));

    expect(modal.getByLabelText("Nome da categoria")).toHaveAccessibleDescription(/já existe uma categoria/i);
    expect(criarCategoria).not.toHaveBeenCalled();
  });

  it("renomeia uma categoria", async () => {
    const { user } = await abrirCategorias();

    await user.click(cartao("Sanidade").getByRole("button", { name: /editar/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Editar categoria" }));
    const nome = modal.getByLabelText("Nome da categoria");
    await user.clear(nome);
    await user.type(nome, "Sanidade animal");
    await user.click(modal.getByRole("button", { name: "Salvar" }));

    expect(renomearCategoria).toHaveBeenCalledWith("baixada", 2, "Sanidade animal");
    expect(await screen.findByText("Sanidade animal", { selector: "strong" })).toBeInTheDocument();
  });

  it("categoria com lançamentos é inativada e volta com Reativar", async () => {
    const { user } = await abrirCategorias();

    await user.click(cartao("Alimentação").getByRole("button", { name: "Inativar" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Inativar Alimentação?" })).getByRole("button", {
        name: "Inativar",
      }),
    );

    expect(alterarCategoriaAtiva).toHaveBeenCalledWith("baixada", 1, false);
    expect(await screen.findByText("Categoria Alimentação inativada.")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /mostrar inativas/i }));
    await user.click(cartao("Locação").getByRole("button", { name: "Reativar" }));
    expect(alterarCategoriaAtiva).toHaveBeenCalledWith("baixada", 4, true);
  });

  it("categoria sem lançamentos pode ser excluída", async () => {
    const { user } = await abrirCategorias();

    await user.click(cartao("Suplementos").getByRole("button", { name: "Excluir" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Excluir Suplementos?" })).getByRole("button", {
        name: "Excluir",
      }),
    );

    expect(excluirCategoria).toHaveBeenCalledWith("baixada", 3);
    expect(await screen.findByText("Categoria Suplementos excluída.")).toBeInTheDocument();
    expect(screen.queryByText("Suplementos", { selector: "strong" })).not.toBeInTheDocument();
  });
});

describe("Custos — Notas (RF09, RF16, RN08, RN09)", () => {
  async function abrirNotas(query = "") {
    const tela = await abrir(`?aba=notas${query}`);
    await screen.findByRole("heading", { name: /suas notas em um só lugar/i });
    return tela;
  }

  it("lista as notas da API com a foto baixada pela API autenticada", async () => {
    await abrirNotas();

    expect(listarNotas).toHaveBeenCalledWith("baixada");
    const nota = screen.getByRole("button", { name: /abrir a nota de agropecuária ponte nova de 05\/11\/2026/i });
    expect(nota).toHaveTextContent("1 lançamento ativo");
    const imagem = await within(nota).findByAltText(/nota de agropecuária ponte nova/i);
    expect(imagem.getAttribute("src")).toMatch(/^blob:/);
    expect(baixarFotoDaNota).toHaveBeenCalledWith("baixada", 31);
    // A2: as notas podem ser filtradas pela situação dos lançamentos.
    expect(screen.getByLabelText(/pagamento dos lançamentos/i)).toBeInTheDocument();
  });

  it("o detalhe avisa a diferença entre a nota e os lançamentos (RN08) e não deixa excluir", async () => {
    await abrirNotas("&nota=31");

    const detalhe = within(await screen.findByRole("dialog", { name: "Nota da compra" }));
    expect(detalhe.getByRole("note")).toHaveTextContent(/faltam r\$ 215,30 para o total da nota/i);
    expect(detalhe.getByText(/estorne os lançamentos antes de excluir a nota/i)).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: /excluir nota/i })).not.toBeInTheDocument();
  });

  it("edita o fornecedor e o número da nota", async () => {
    const { user } = await abrirNotas("&nota=31");

    const detalhe = within(await screen.findByRole("dialog", { name: "Nota da compra" }));
    await user.click(detalhe.getByRole("button", { name: /editar dados/i }));
    const fornecedor = detalhe.getByLabelText("Fornecedor");
    await user.clear(fornecedor);
    await user.type(fornecedor, "Casa do Criador");
    await user.click(detalhe.getByRole("button", { name: /salvar dados/i }));

    expect(editarNota).toHaveBeenCalledWith("baixada", 31, {
      fornecedor: "Casa do Criador",
      numero_documento: "18492",
    });
    expect(await screen.findByText("Dados da nota atualizados.")).toBeInTheDocument();
  });

  it("nota sem lançamentos ativos pode ser excluída", async () => {
    const { user } = await abrirNotas("&nota=32");

    await user.click(
      within(await screen.findByRole("dialog", { name: "Nota da compra" })).getByRole("button", {
        name: /excluir nota/i,
      }),
    );
    await user.click(
      within(await screen.findByRole("dialog", { name: "Excluir esta nota?" })).getByRole("button", {
        name: /excluir nota/i,
      }),
    );

    expect(excluirNota).toHaveBeenCalledWith("baixada", 32);
    expect(await screen.findByText("Nota excluída.")).toBeInTheDocument();
  });

  it("o lançamento com nota leva à nota", async () => {
    const { user, router } = await abrir("?lancamento=11");

    const detalhe = within(await screen.findByRole("dialog", { name: /detalhe do lançamento/i }));
    await user.click(detalhe.getByRole("button", { name: /ver a nota desta compra/i }));

    const busca = new URLSearchParams(router.state.location.search);
    expect(busca.get("aba")).toBe("notas");
    expect(busca.get("nota")).toBe("31");
  });
});
