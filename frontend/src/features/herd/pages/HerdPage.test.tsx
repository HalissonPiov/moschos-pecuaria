import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alterarAtivo, listarRegistros } from "@/features/herd/api";
import { comRecursos } from "@/test/recursos";
import { renderRoute } from "@/test/renderRoute";

const rebanho = "/fazenda/baixada/rebanho";

beforeEach(() => {
  // "Este ano" e "Últimos 30 dias" contam a partir de hoje: 20/11/2026, como no protótipo.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00"));
});
afterEach(() => {
  vi.useRealTimers();
});

async function abrir(query = "") {
  const view = renderRoute(`${rebanho}${query}`);
  await screen.findByRole("heading", { level: 1, name: /^rebanho$/i });
  await screen.findByText(/resultados?$|cadastre seu primeiro/i);
  return view;
}

/** Nomes dos cartões visíveis, na ordem da tela. */
function cartoes() {
  return screen
    .queryAllByRole("article")
    .map((card) => within(card).getByRole("heading", { level: 2 }).textContent);
}

function cartao(nome: string) {
  const titulo = screen.getByRole("heading", { level: 2, name: nome });
  const card = titulo.closest("article");
  if (!card) throw new Error(`Cartão de ${nome} não encontrado`);
  return within(card);
}

describe("Rebanho: lista vinda da API (RF04)", () => {
  it("busca os registros da propriedade ativa, inclusive os inativos", async () => {
    await abrir();

    expect(listarRegistros).toHaveBeenCalledWith("baixada");
  });

  it("filtro de status oferece só os cinco status atuais", async () => {
    await abrir();

    const status = screen.getByRole("combobox", { name: /filtrar por status/i });
    const opcoes = within(status)
      .getAllByRole("option")
      .map((opcao) => opcao.textContent);
    expect(opcoes).toEqual([
      "Status: todos",
      "Em produção",
      "Pronto para venda",
      "Parcialmente vendido",
      "Vendido",
      "Encerrado",
    ]);
  });

  it("mostra os cinco registros ativos pela formação mais recente, sem o inativo", async () => {
    await abrir();

    expect(cartoes()).toEqual([
      "Lote Bezerros Sul",
      "Boi 047",
      "Lote Safra 24",
      "Lote Recria 23",
      "Lote Descarte 22",
    ]);
    expect(screen.queryByText("Lote Teste 21")).not.toBeInTheDocument();
  });

  it("cartão mostra modo, status, saldo, origem e raça", async () => {
    await abrir();

    const safra = cartao("Lote Safra 24");
    expect(safra.getByText("Lote")).toBeInTheDocument();
    expect(safra.getByText("Parcialmente vendido")).toBeInTheDocument();
    expect(safra.getByText("31 de 38")).toBeInTheDocument();
    expect(safra.getByText("Aquisição")).toBeInTheDocument();
    expect(safra.getByText("Nelore e cruzados")).toBeInTheDocument();
  });

  it("lista vazia convida a cadastrar o primeiro lote", async () => {
    vi.mocked(listarRegistros).mockResolvedValueOnce([]);
    const { user, pathname } = await abrir();

    await user.click(screen.getByRole("button", { name: "Cadastrar no rebanho" }));

    expect(pathname()).toBe("/fazenda/baixada/rebanho/novo");
  });

  it("falha ao carregar mostra o erro e tenta de novo", async () => {
    vi.mocked(listarRegistros).mockRejectedValueOnce(new Error("rede"));
    const { user } = renderRoute(rebanho);

    await user.click(await screen.findByRole("button", { name: /tentar de novo/i }));

    expect(await screen.findByRole("heading", { level: 2, name: "Lote Safra 24" })).toBeInTheDocument();
    expect(listarRegistros).toHaveBeenCalledTimes(2);
  });
});

describe("Rebanho: custos no cartão (pacote 5)", () => {
  it("o cartão mostra o custo por cabeça e a ação Custos", async () => {
    const { user, pathname, router } = await abrir();

    const safra = cartao("Lote Safra 24");
    expect(safra.getByText("Custo por cabeça")).toBeInTheDocument();
    expect(safra.getByText("2.230,14")).toBeInTheDocument();
    await user.click(safra.getByRole("button", { name: /custos/i }));

    expect(pathname()).toBe("/fazenda/baixada/rebanho/lote-safra-24");
    expect(new URLSearchParams(router.state.location.search).get("aba")).toBe("custos");
  });

  it("ordena pelo maior custo acumulado", async () => {
    await abrir("?ordem=custo");

    expect(cartoes()[0]).toBe("Lote Safra 24");
  });
});

describe("Rebanho: cotação no cartão (pacote 8: RF27, RN28)", () => {
  it("o cartão mostra a diferença entre a cotação e o equilíbrio, vinda da API", async () => {
    vi.mocked(listarRegistros).mockImplementationOnce(async (propriedadeId: string) => {
      const lista = await vi.mocked(listarRegistros).getMockImplementation()!(propriedadeId);
      return lista.map((registro) =>
        registro.identificacao === "Boi 047"
          ? { ...registro, diferenca_cotacao: "-12.40", abaixo_do_equilibrio: true }
          : registro.identificacao === "Lote Safra 24"
            ? { ...registro, diferenca_cotacao: "85.30", abaixo_do_equilibrio: false }
            : registro,
      );
    });
    await abrir();

    expect(cartao("Boi 047").getByText("R$ 12,40 / @ abaixo do equilíbrio")).toBeInTheDocument();
    expect(cartao("Lote Safra 24").getByText("R$ 85,30 / @ acima do equilíbrio")).toBeInTheDocument();
  });

  it("sem cotação, o cartão não mostra comparação", async () => {
    vi.mocked(listarRegistros).mockImplementationOnce(async (propriedadeId: string) => {
      const lista = await vi.mocked(listarRegistros).getMockImplementation()!(propriedadeId);
      return lista.map((registro) => ({ ...registro, diferenca_cotacao: null, abaixo_do_equilibrio: false }));
    });
    await abrir();

    expect(cartao("Boi 047").queryByText(/equilíbrio/i)).not.toBeInTheDocument();
  });
});

describe("Rebanho: pasto (A3) e partes de outros pacotes", () => {
  it("cartão tem Painel e Vender (7) e mostra o pasto (A3)", async () => {
    const { user, pathname, router } = await abrir();

    const boi = cartao("Boi 047");
    expect(boi.getByText("Piquete 3")).toBeInTheDocument();
    expect(boi.getByRole("button", { name: /painel/i })).toBeInTheDocument();
    await user.click(boi.getByRole("button", { name: /vender/i }));

    expect(pathname()).toBe("/fazenda/baixada/vendas");
    expect(new URLSearchParams(router.state.location.search).get("lote")).toBe("boi-047");
  });

  it("registro vendido leva às vendas dele", async () => {
    await abrir("?status=Vendido");

    expect(cartao("Lote Recria 23").getByRole("button", { name: /vendas/i })).toBeInTheDocument();
  });

  it("pastos: botão, filtro e tela de pastos (A3)", async () => {
    await abrir("?pastos=1");

    expect(screen.getByRole("combobox", { name: /filtrar por pasto/i })).toBeInTheDocument();
    const dialogo = within(await screen.findByRole("dialog"));
    expect(await dialogo.findByText("Piquete da Serra")).toBeInTheDocument();
    expect(dialogo.getByText("Pasto do Córrego")).toBeInTheDocument();
  });
});

describe("Rebanho: filtros na URL", () => {
  it("abrir com ?status= mantém o filtro aplicado", async () => {
    await abrir("?status=Vendido");

    expect(screen.getByRole("combobox", { name: /filtrar por status/i })).toHaveValue("Vendido");
    expect(cartoes()).toEqual(["Lote Recria 23"]);
  });

  it("escolher um filtro grava o valor na URL", async () => {
    const { user, router } = await abrir();

    await user.selectOptions(
      screen.getByRole("combobox", { name: /filtrar por origem/i }),
      "Nascimento",
    );

    expect(new URLSearchParams(router.state.location.search).get("origem")).toBe("Nascimento");
    expect(cartoes()).toEqual(["Lote Bezerros Sul", "Lote Descarte 22"]);
  });

  it.each([
    ["?modo=Individual", ["Boi 047"]],
    ["?busca=angus", ["Lote Recria 23"]],
    ["?origem=Aquisi%C3%A7%C3%A3o&status=Em%20produ%C3%A7%C3%A3o", []],
    ["?periodo=Este%20ano&inativos=1", ["Lote Teste 21"]],
  ])("%s filtra os registros", async (query, esperado) => {
    await abrir(query);

    expect(cartoes()).toEqual(esperado);
    if (esperado.length === 0) {
      expect(screen.getByRole("heading", { name: /nenhum resultado para o filtro/i })).toBeInTheDocument();
    }
  });

  it("Limpar filtros volta a mostrar todos os registros", async () => {
    const { user, router } = await abrir("?status=Vendido&modo=Lote");

    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));

    expect(router.state.location.search).toBe("");
    expect(cartoes()).toHaveLength(5);
  });
});

describe("Rebanho: inativos (RN04)", () => {
  it("Mostrar inativos revela o Lote Teste 21, que pode ser reativado", async () => {
    const { user, router } = await abrir();

    await user.click(screen.getByRole("checkbox", { name: /mostrar inativos/i }));

    expect(new URLSearchParams(router.state.location.search).get("inativos")).toBe("1");
    const teste = cartao("Lote Teste 21");
    expect(teste.getByText("Inativo")).toBeInTheDocument();

    await user.click(teste.getByRole("button", { name: /reativar/i }));

    expect(alterarAtivo).toHaveBeenCalledWith("baixada", "lote-teste-21", true);
    expect(await screen.findByText("Lote Teste 21 reativado.")).toBeInTheDocument();
    expect(cartao("Lote Teste 21").queryByText("Inativo")).not.toBeInTheDocument();
  });
});

describe("Rebanho: com pastos (A3) ligados", () => {
  comRecursos("pastos");

  it("volta o botão Pastos", async () => {
    await abrir();

    expect(screen.getByRole("button", { name: "Pastos" })).toBeInTheDocument();
  });
});
