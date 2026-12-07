import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import {
  alterarCategoriaAtiva,
  alterarPagamento,
  alterarRecorrencia,
  baixarFotoDaNota,
  cancelarPrevisto,
  confirmarPrevisto,
  criarCategoria,
  editarCusto,
  editarNota,
  editarPrevisto,
  encerrarRecorrencia,
  estornarCusto,
  excluirCategoria,
  excluirNota,
  lancarPrevisto,
  listarCustos,
  listarNotas,
  listarPrevistos,
  obterProjecao,
  pularPrevisto,
  renomearCategoria,
} from "@/features/costs/api";
import { listarRegistros } from "@/features/herd/api";
import { demoParaRegistro, previstosDemo } from "@/test/fakes";
import { getRecord } from "@/shared/demo/data";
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

    expect(estornarCusto).toHaveBeenCalledWith("baixada", 13, undefined);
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
      justificativa: null,
    });
    expect(await screen.findByText(/lançamento atualizado/i)).toBeInTheDocument();
  });

  it("lançamento de lote vendido só muda com correção justificada (A13)", async () => {
    const { user } = await abrir();

    const recria = await linha(/ração de recria/i);
    expect(recria).toHaveTextContent(/somente leitura/i);
    await user.click(recria);
    const detalhe = within(await screen.findByRole("dialog", { name: /detalhe do lançamento/i }));
    expect(detalhe.getByText(/lote vendido\. os dados estão travados/i)).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: /^editar$|^estornar$/i })).not.toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: "Corrigir com justificativa" })).toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: /estornar com justificativa/i })).toBeInTheDocument();
  });

  it("corrigir o custo de lote vendido exige a justificativa e a envia à API (A13)", async () => {
    const { user } = await abrir();
    await user.click(await linha(/ração de recria/i));
    await user.click(screen.getByRole("button", { name: "Corrigir com justificativa" }));
    const modal = within(await screen.findByRole("dialog", { name: "Corrigir com justificativa" }));
    await user.clear(modal.getByLabelText("Valor"));
    await user.type(modal.getByLabelText("Valor"), "1200,00");

    await user.click(modal.getByRole("button", { name: "Salvar correção" }));
    expect(modal.getByLabelText("Por que esta correção?")).toHaveAccessibleDescription(
      /pelo menos 10 caracteres/i,
    );
    expect(editarCusto).not.toHaveBeenCalled();

    await user.type(modal.getByLabelText("Por que esta correção?"), "Nota fiscal lançada com o valor errado");
    await user.click(modal.getByRole("button", { name: "Salvar correção" }));

    expect(editarCusto).toHaveBeenCalledWith("baixada", 14, {
      descricao: "Ração de recria",
      valor: "1200.00",
      categoria_id: 1,
      justificativa: "Nota fiscal lançada com o valor errado",
    });
    expect(await screen.findByText(/correção salva com a justificativa/i)).toBeInTheDocument();
  });

  it("estornar o custo de lote vendido envia a justificativa (A13)", async () => {
    const { user } = await abrir();
    await user.click(await linha(/ração de recria/i));
    await user.click(screen.getByRole("button", { name: /estornar com justificativa/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Estornar este lançamento?" }));

    await user.type(modal.getByLabelText("Por que esta correção?"), "Nota fiscal lançada com o valor errado");
    await user.click(modal.getByRole("button", { name: /estornar com justificativa/i }));

    expect(estornarCusto).toHaveBeenCalledWith("baixada", 14, "Nota fiscal lançada com o valor errado");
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
  it("há Lançamentos, Notas, A confirmar (A6), A pagar (A2), Projeção (A8) e Categorias; aba desconhecida abre Lançamentos", async () => {
    await abrir("?aba=ofertas");

    // "A confirmar" e "A pagar" trazem a contagem dos itens em aberto.
    const abas = screen.getAllByRole("tab").map((aba) => aba.textContent?.replace(/\d+$/, ""));
    expect(abas).toEqual(["Lançamentos", "Notas", "A confirmar", "A pagar", "Projeção", "Categorias"]);
    expect(screen.getByRole("tab", { name: "Lançamentos" })).toHaveAttribute("aria-selected", "true");
  });

});

describe("Custos — filtros dos lançamentos (A9: RF17)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T12:00:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const presente = (nome: RegExp) => screen.queryByRole("button", { name: nome });

  it("mostra os seletores de período, pagamento, fornecedor, categoria e destino", async () => {
    await abrir();

    await linha(/sal mineral proteinado/i);
    for (const filtro of ["Período", "Pagamento", "Fornecedor", "Categoria", "Destino"]) {
      expect(screen.getByLabelText(filtro)).toBeInTheDocument();
    }
  });

  it("Este mês e Últimos 30 dias usam a data de hoje, não a do protótipo", async () => {
    const { user } = await abrir();
    await linha(/sal mineral proteinado/i);

    await user.selectOptions(screen.getByLabelText("Período"), "mes");
    expect(presente(/sal mineral proteinado/i)).toBeInTheDocument();
    expect(presente(/ração de crescimento/i)).toBeInTheDocument();
    expect(presente(/vacina contra clostridiose/i)).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Período"), "30");
    expect(presente(/vacina contra clostridiose/i)).toBeInTheDocument();
    expect(presente(/ração de recria/i)).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Período"), "ano");
    expect(presente(/ração de recria/i)).toBeInTheDocument();
  });

  it("filtra por fornecedor e por pagamento, e Limpar filtros volta tudo", async () => {
    const { user } = await abrir();
    await linha(/sal mineral proteinado/i);

    await user.selectOptions(screen.getByLabelText("Fornecedor"), "Vet Rural");
    expect(presente(/vacina contra clostridiose/i)).toBeInTheDocument();
    expect(presente(/sal mineral proteinado/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    await user.selectOptions(screen.getByLabelText("Pagamento"), "vencido");
    expect(presente(/vacina contra clostridiose/i)).toBeInTheDocument();
    expect(presente(/ração de crescimento/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    expect(presente(/ração de crescimento/i)).toBeInTheDocument();
  });
});

describe("Custos — previstos (A6: RF14, RN11)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T12:00:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function abrirAConfirmar() {
    const tela = await abrir("?aba=confirmar");
    await screen.findByText(/previstos só entram no custo depois que você confirma/i);
    return tela;
  }

  function cartao(titulo: string) {
    return within(screen.getByRole("heading", { name: titulo }).closest("article") as HTMLElement);
  }

  it("lista os previstos da API, sem os cancelados, com a contagem na aba", async () => {
    await abrirAConfirmar();

    expect(screen.getByRole("tab", { name: /a confirmar/i })).toHaveTextContent("A confirmar3");
    expect(cartao("Ração mensal").getByText("Previsto avulso", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Manutenção do curral" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Vermífugo" })).not.toBeInTheDocument();
    // Pular e encerrar são só do previsto recorrente (A7).
    expect(cartao("Ração mensal").queryByRole("button", { name: /pular desta vez/i })).not.toBeInTheDocument();
    expect(cartao("Sal mineral").getByText(/recorrente · mensal/i)).toBeInTheDocument();
  });

  it("Mostrar cancelados revela o cancelado no histórico", async () => {
    const { user } = await abrirAConfirmar();

    await user.click(screen.getByRole("checkbox", { name: "Mostrar pulados, cancelados e encerrados" }));

    expect(cartao("Vermífugo").getByText("Cancelado")).toBeInTheDocument();
    expect(cartao("Vermífugo").queryByRole("button", { name: /confirmar/i })).not.toBeInTheDocument();
  });

  it("lança um previsto com lote, categoria e data futura da API", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(
      ["lote-safra-24", "lote-bezerros-sul"].map((slug, indice) => ({
        ...demoParaRegistro(getRecord(slug)!),
        id: String(indice + 7),
      })),
    );
    const { user } = await abrir("?novo=previsto");
    const modal = within(await screen.findByRole("dialog", { name: "Lançar previsto" }));
    await modal.findByRole("option", { name: "Lote Bezerros Sul" });

    await user.type(modal.getByLabelText("Descrição"), "Sal mineral");
    await user.type(modal.getByLabelText("Valor previsto"), "300,00");
    await user.type(modal.getByLabelText("Data prevista"), "2026-11-20");
    await user.selectOptions(modal.getByLabelText("Categoria"), "Suplementos");
    await user.selectOptions(modal.getByLabelText("Destino"), "Lote Bezerros Sul");
    // Sem marcar "Repetir" (A7), o previsto é avulso.
    expect(modal.getByLabelText("Repetir")).not.toBeChecked();
    await user.click(modal.getByRole("button", { name: "Lançar previsto" }));

    expect(modal.getByLabelText("Data prevista")).toHaveAccessibleDescription("A data prevista precisa ser futura");
    expect(lancarPrevisto).not.toHaveBeenCalled();

    await user.clear(modal.getByLabelText("Data prevista"));
    await user.type(modal.getByLabelText("Data prevista"), "2026-11-30");
    await user.click(modal.getByRole("button", { name: "Lançar previsto" }));

    expect(lancarPrevisto).toHaveBeenCalledWith("baixada", {
      registro_id: 8,
      categoria_id: 3,
      descricao: "Sal mineral",
      valor: "300.00",
      data_prevista: "2026-11-30",
      fornecedor: null,
      periodicidade: null,
    });
    expect(await screen.findByText(/previsto lançado para 30\/11\/2026/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a recusa da API aparece no formulário do previsto", async () => {
    vi.mocked(lancarPrevisto).mockRejectedValueOnce(
      new ApiError("Lote Safra 24 está inativo.", 409),
    );
    const { user } = await abrir("?novo=previsto");
    const modal = within(await screen.findByRole("dialog", { name: "Lançar previsto" }));
    await modal.findByRole("option", { name: "Lote Safra 24" });

    await user.type(modal.getByLabelText("Descrição"), "Sal mineral");
    await user.type(modal.getByLabelText("Valor previsto"), "300,00");
    await user.type(modal.getByLabelText("Data prevista"), "2026-11-30");
    await user.selectOptions(modal.getByLabelText("Categoria"), "Alimentação");
    await user.click(modal.getByRole("button", { name: "Lançar previsto" }));

    expect(await modal.findByRole("alert")).toHaveTextContent("Lote Safra 24 está inativo.");
  });

  it("confirma com valor, data e pagamento efetivos e o custo entra em Lançamentos", async () => {
    const { user } = await abrirAConfirmar();

    await user.click(cartao("Ração mensal").getByRole("button", { name: "Confirmar" }));
    const modal = within(await screen.findByRole("dialog", { name: "Confirmar Ração mensal" }));
    // A data efetiva começa na prevista, que já passou.
    expect(modal.getByLabelText("Data efetiva")).toHaveValue("2026-11-18");
    await user.clear(modal.getByLabelText("Valor efetivo"));
    await user.type(modal.getByLabelText("Valor efetivo"), "4.700,00");
    await user.click(modal.getByRole("radio", { name: /a pagar/i }));
    await user.type(modal.getByLabelText("Data de vencimento"), "2026-11-30");
    await user.click(modal.getByRole("button", { name: "Confirmar" }));

    expect(confirmarPrevisto).toHaveBeenCalledWith("baixada", 21, {
      valor: "4700.00",
      data_compra: "2026-11-18",
      pagamento: { situacao: "a_pagar", data_vencimento: "2026-11-30" },
    });
    expect(await screen.findByText(/confirmado\. o valor entrou no custo do lote safra 24/i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ração mensal" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /lançamentos/i }));
    expect(await linha(/ração mensal/i)).toHaveTextContent("A pagar · vence 30/11");
  });

  it("a data efetiva não pode ser futura", async () => {
    const { user } = await abrirAConfirmar();

    await user.click(cartao("Manutenção do curral").getByRole("button", { name: "Confirmar" }));
    const modal = within(await screen.findByRole("dialog", { name: "Confirmar Manutenção do curral" }));
    // Previsto de data futura: a data efetiva começa hoje.
    expect(modal.getByLabelText("Data efetiva")).toHaveValue("2026-11-20");
    fireEvent.change(modal.getByLabelText("Data efetiva"), { target: { value: "2026-11-21" } });
    await user.click(modal.getByRole("button", { name: "Confirmar" }));

    expect(modal.getByLabelText("Data efetiva")).toHaveAccessibleDescription(
      "A data efetiva não pode ser futura. Se ainda não aconteceu, deixe como previsto.",
    );
    expect(confirmarPrevisto).not.toHaveBeenCalled();
  });

  it("edita valor e data e cancela pela API", async () => {
    const { user } = await abrirAConfirmar();

    await user.click(cartao("Manutenção do curral").getByRole("button", { name: /editar valor\/data/i }));
    const edicao = within(await screen.findByRole("dialog", { name: "Editar valor/data" }));
    await user.clear(edicao.getByLabelText("Valor desta ocorrência"));
    await user.type(edicao.getByLabelText("Valor desta ocorrência"), "900,00");
    await user.click(edicao.getByRole("button", { name: "Salvar" }));

    expect(editarPrevisto).toHaveBeenCalledWith("baixada", 22, {
      descricao: "Manutenção do curral",
      valor: "900.00",
      categoria_id: 2,
      data_prevista: "2026-12-15",
    });
    expect(await screen.findByText("Previsto atualizado.")).toBeInTheDocument();

    await user.click(cartao("Ração mensal").getByRole("button", { name: /cancelar previsto/i }));
    const cancelar = within(await screen.findByRole("dialog", { name: "Cancelar previsto?" }));
    await user.click(cancelar.getByRole("button", { name: /cancelar previsto/i }));

    expect(cancelarPrevisto).toHaveBeenCalledWith("baixada", 21);
    expect(await screen.findByText(/previsto cancelado/i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ração mensal" })).not.toBeInTheDocument();
  });

  it("previsto de lote vendido só pode ser cancelado (RN05)", async () => {
    vi.mocked(listarPrevistos).mockImplementationOnce(async () => [
      { ...(await vi.mocked(listarPrevistos).getMockImplementation()!("baixada"))[0], bloqueado: true },
    ]);
    await abrirAConfirmar();

    const racao = cartao("Ração mensal");
    expect(racao.getByText(/lote vendido/i)).toBeInTheDocument();
    expect(racao.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument();
    expect(racao.getByRole("button", { name: /cancelar previsto/i })).toBeInTheDocument();
  });
});

describe("Custos — recorrência (A7: RF13, RN14)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T12:00:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function abrirAConfirmar() {
    const tela = await abrir("?aba=confirmar");
    await screen.findByText(/previstos só entram no custo depois que você confirma/i);
    return tela;
  }

  function sal() {
    return within(screen.getByRole("heading", { name: "Sal mineral" }).closest("article") as HTMLElement);
  }

  it("o previsto recorrente pula, altera as próximas e encerra; não se cancela", async () => {
    await abrirAConfirmar();

    expect(sal().getByRole("button", { name: /pular desta vez/i })).toBeInTheDocument();
    expect(sal().getByRole("button", { name: /alterar próximas ocorrências/i })).toBeInTheDocument();
    expect(sal().getByRole("button", { name: /encerrar recorrência/i })).toBeInTheDocument();
    expect(sal().queryByRole("button", { name: /cancelar previsto/i })).not.toBeInTheDocument();
  });

  it("pular desta vez grava na API e mostra o seguinte", async () => {
    const { user } = await abrirAConfirmar();

    await user.click(sal().getByRole("button", { name: /pular desta vez/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Pular desta vez?" }));
    expect(modal.getByText(/a próxima continua prevista para 05\/01\/2027/i)).toBeInTheDocument();
    await user.click(modal.getByRole("button", { name: /pular desta vez/i }));

    expect(pularPrevisto).toHaveBeenCalledWith("baixada", 24);
    expect(
      await screen.findByText("Sal mineral de 05/12 pulada. A próxima ficou prevista para 05/01/2027."),
    ).toBeInTheDocument();
    expect(sal().getByText("05/01")).toBeInTheDocument();
  });

  it("alterar as próximas ocorrências muda valor e periodicidade na API", async () => {
    vi.mocked(listarPrevistos)
      .mockImplementationOnce(async () => previstosDemo.map((custo) => ({ ...custo })))
      .mockImplementationOnce(async () =>
        previstosDemo.map((custo) => (custo.id === 24 ? { ...custo, valor: "450.00" } : { ...custo })),
      );
    const { user } = await abrirAConfirmar();

    await user.click(sal().getByRole("button", { name: /alterar próximas ocorrências/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Alterar próximas ocorrências" }));
    await user.clear(modal.getByLabelText("Novo valor"));
    await user.type(modal.getByLabelText("Novo valor"), "450,00");
    await user.selectOptions(modal.getByLabelText("Periodicidade"), "Bimestral");
    await user.click(modal.getByRole("button", { name: "Salvar" }));

    expect(alterarRecorrencia).toHaveBeenCalledWith("baixada", 7, {
      valor: "450.00",
      periodicidade: "bimestral",
    });
    expect(await screen.findByText(/próximas ocorrências alteradas/i)).toBeInTheDocument();
    expect(sal().getByText("R$ 450,00")).toBeInTheDocument();
  });

  it("encerrar a recorrência tira o pendente da lista", async () => {
    vi.mocked(listarPrevistos)
      .mockImplementationOnce(async () => previstosDemo.map((custo) => ({ ...custo })))
      .mockImplementationOnce(async () =>
        previstosDemo.map((custo) =>
          custo.id === 24
            ? { ...custo, estornado_em: "2026-11-20T12:00:00Z", situacao_previsto: "encerrado" as const }
            : { ...custo },
        ),
      );
    const { user } = await abrirAConfirmar();

    await user.click(sal().getByRole("button", { name: /encerrar recorrência/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Encerrar recorrência?" }));
    await user.click(modal.getByRole("button", { name: /encerrar recorrência/i }));

    expect(encerrarRecorrencia).toHaveBeenCalledWith("baixada", 7);
    expect(await screen.findByText("Recorrência encerrada em 20/11/2026.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sal mineral" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /mostrar pulados/i }));
    expect(sal().getByText("Encerrada em 20/11/2026")).toBeInTheDocument();
  });

  it("confirmar o recorrente lê a lista de novo e avisa o próximo", async () => {
    vi.mocked(listarPrevistos)
      .mockImplementationOnce(async () => previstosDemo.map((custo) => ({ ...custo })))
      .mockImplementationOnce(async () => [
        ...previstosDemo.filter((custo) => custo.id !== 24),
        { ...previstosDemo.find((custo) => custo.id === 24)!, id: 701, data_compra: "2027-01-05" },
      ]);
    const { user } = await abrirAConfirmar();

    await user.click(sal().getByRole("button", { name: "Confirmar" }));
    const modal = within(await screen.findByRole("dialog", { name: "Confirmar Sal mineral" }));
    await user.click(modal.getByRole("button", { name: "Confirmar" }));

    expect(confirmarPrevisto).toHaveBeenCalledWith("baixada", 24, expect.anything());
    expect(
      await screen.findByText(/confirmado\. .* o próximo ficou previsto para 05\/01\/2027/i),
    ).toBeInTheDocument();
    expect(sal().getByText("05/01")).toBeInTheDocument();
  });

  it("Repetir lança o previsto como o primeiro de uma recorrência", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(
      ["lote-safra-24"].map((slug) => ({ ...demoParaRegistro(getRecord(slug)!), id: "7" })),
    );
    const { user } = await abrir("?novo=previsto");
    const modal = within(await screen.findByRole("dialog", { name: "Lançar previsto" }));
    await modal.findByRole("option", { name: "Lote Safra 24" });

    await user.type(modal.getByLabelText("Descrição"), "Sal mineral");
    await user.type(modal.getByLabelText("Valor previsto"), "400,00");
    await user.type(modal.getByLabelText("Data prevista"), "2026-12-05");
    await user.selectOptions(modal.getByLabelText("Categoria"), "Suplementos");
    await user.click(modal.getByLabelText("Repetir"));
    await user.selectOptions(modal.getByLabelText("Periodicidade"), "Trimestral");
    await user.click(modal.getByRole("button", { name: "Lançar previsto" }));

    expect(lancarPrevisto).toHaveBeenCalledWith("baixada", expect.objectContaining({ periodicidade: "trimestral" }));
  });

  it("o lançamento mostra a recorrência de onde veio", async () => {
    vi.mocked(listarCustos).mockImplementationOnce(async () => [
      { ...(await vi.mocked(listarCustos).getMockImplementation()!("baixada"))[0], periodicidade: "mensal", recorrencia_id: 7 },
    ]);
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: /sal mineral/i }));

    expect(await screen.findByText("Mensal")).toBeInTheDocument();
  });
});

describe("Custos — projeção de saídas (A8: RF19)", () => {
  async function abrirProjecao(query = "") {
    const tela = await abrir(`?aba=projecao${query}`);
    await screen.findByText(/projeção · próximos/i);
    return tela;
  }

  function grupo(titulo: string) {
    return within(screen.getByRole("heading", { name: titulo }).closest("section") as HTMLElement);
  }

  it("mostra o total e cada mês pela API, com os atrasados no mês corrente", async () => {
    await abrirProjecao();

    expect(obterProjecao).toHaveBeenCalledWith("baixada", 6, undefined);
    expect(screen.getByRole("heading", { level: 2, name: /r\$\s*7\.930,00/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /nov\/2026: a pagar r\$\s*1\.200,00; previsto r\$\s*4\.680,00; estimado r\$\s*0,00/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /jan\/2027: .* estimado r\$\s*400,00/i })).toBeInTheDocument();
    expect(grupo("Contas a pagar").getByText(/atrasado · 10\/11\/2026/i)).toBeInTheDocument();
    expect(grupo("Previstos e estimados").getAllByText(/estimado · 0[5]\/0[12]\/2027/i)).toHaveLength(2);
    expect(grupo("Recorrências ativas").getByText(/mensal · próxima 05\/12 · lote safra 24/i)).toBeInTheDocument();
  });

  it("um mês tocado filtra a lista; tocado de novo, volta a todos", async () => {
    const { user } = await abrirProjecao();

    await user.click(screen.getByRole("button", { name: /dez\/2026/i }));

    expect(screen.getByRole("button", { name: /dez\/2026/i })).toHaveAttribute("aria-pressed", "true");
    expect(grupo("Previstos e estimados").getByText("Manutenção do curral")).toBeInTheDocument();
    expect(grupo("Previstos e estimados").queryByText("Ração mensal")).not.toBeInTheDocument();
    expect(grupo("Contas a pagar").getByText("Nada neste grupo.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /dez\/2026/i }));
    expect(grupo("Previstos e estimados").getByText("Ração mensal")).toBeInTheDocument();
  });

  it("muda o período e filtra pelo lote na API", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce(
      ["lote-safra-24", "lote-bezerros-sul"].map((slug, indice) => ({
        ...demoParaRegistro(getRecord(slug)!),
        id: String(indice + 7),
      })),
    );
    const { user } = await abrirProjecao();

    await user.click(screen.getByRole("button", { name: "12 meses" }));
    expect(obterProjecao).toHaveBeenLastCalledWith("baixada", 12, undefined);
    await user.selectOptions(await screen.findByLabelText("Lote"), "Lote Bezerros Sul");

    expect(obterProjecao).toHaveBeenLastCalledWith("baixada", 12, 8);
    expect(await screen.findByRole("heading", { level: 2, name: /r\$\s*850,00/i })).toBeInTheDocument();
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
