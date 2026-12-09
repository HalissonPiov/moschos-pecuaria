import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import {
  editarVenda,
  enviarGtaDaVenda,
  estornarVenda,
  listarVendas,
  registrarVenda,
  simularVenda,
} from "@/features/sales/api";
import { listarCotacoes } from "@/features/market/api";
import { baixarRelatorio, obterRelatorio } from "@/features/reports/api";
import { hojeIso } from "@/features/herd/model";
import { relatorioDemo } from "@/test/fakes";
import { comRecursos } from "@/test/recursos";
import { renderRoute } from "@/test/renderRoute";

const vendas = "/fazenda/baixada/vendas";
type Usuario = ReturnType<typeof renderRoute>["user"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00"));
});
afterEach(() => {
  vi.useRealTimers();
});

async function abrir(query = "") {
  const tela = renderRoute(`${vendas}${query}`);
  await screen.findByRole("heading", { level: 1, name: /^vendas$/i });
  return tela;
}

async function abrirRegistro(query = "") {
  const tela = renderRoute(`${vendas}?acao=registrar${query}`);
  const painel = within(await screen.findByRole("dialog", { name: "Registrar venda" }));
  return { ...tela, painel };
}

async function preencher(user: Usuario, campo: HTMLElement, texto: string) {
  await user.clear(campo);
  await user.click(campo);
  await user.paste(texto);
}

describe("Vendas · registradas (RF22)", () => {
  it("lista as vendas da API com receita, comprador e margem, só na aba Registradas", async () => {
    await abrir();

    const venda = await screen.findByRole("button", { name: /lote safra 24\s*28\/10\/2026/i });
    expect(listarVendas).toHaveBeenCalledWith("baixada");
    expect(venda).toHaveTextContent("Frigorífico União");
    expect(screen.getAllByRole("tab").map((aba) => aba.textContent)).toEqual(["Registradas", "Simulador", "Relatórios"]);
    // RN27: a cotação de referência da praça configurada, com a data.
    expect(screen.getByText(/Minas Gerais · R\$ 318,00 \/ @ · registrada em 06\/11\/2026/)).toBeInTheDocument();
  });

  it("o detalhe mostra os números da venda, os animais e as ações Editar e Estornar (A1)", async () => {
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: /lote safra 24\s*28\/10\/2026/i }));
    const detalhe = within(await screen.findByRole("dialog", { name: "Venda de 28/10/2026" }));

    expect(detalhe.getByText("Custo alocado")).toBeInTheDocument();
    expect(detalhe.getByText("Ponto de equilíbrio da venda")).toBeInTheDocument();
    expect(detalhe.getByText(/#32, #33/)).toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: "Estornar" })).toBeInTheDocument();
  });

  it("venda de lote vendido só muda com correção justificada (A13)", async () => {
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: /lote recria 23\s*03\/06\/2026/i }));
    const detalhe = within(await screen.findByRole("dialog", { name: "Venda de 03/06/2026" }));
    expect(detalhe.getByText(/lote vendido\. os dados estão travados/i)).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
    expect(detalhe.getByRole("button", { name: /corrigir com justificativa/i })).toBeInTheDocument();
  });

  it("corrigir a venda de lote vendido pede a justificativa e a envia (A13)", async () => {
    const { user } = await abrir();
    await user.click(await screen.findByRole("button", { name: /lote recria 23\s*03\/06\/2026/i }));
    await user.click(screen.getByRole("button", { name: /corrigir com justificativa/i }));
    const painel = within(await screen.findByRole("dialog", { name: "Corrigir venda de 03/06/2026" }));
    await user.click(painel.getByRole("button", { name: /continuar/i }));

    await user.click(await painel.findByRole("button", { name: "Salvar correção" }));
    expect(editarVenda).not.toHaveBeenCalled();
    await user.type(painel.getByLabelText("Por que esta correção?"), "Nota fiscal lançada com o valor errado");
    await user.click(painel.getByRole("button", { name: "Salvar correção" }));

    expect(editarVenda).toHaveBeenCalledWith(
      "baixada",
      "2320260603",
      expect.objectContaining({ quantidade: 19, justificativa: "Nota fiscal lançada com o valor errado" }),
    );
  });

  it("estornar a venda de lote vendido envia a justificativa (A13)", async () => {
    const { user } = await abrir();
    await user.click(await screen.findByRole("button", { name: /lote recria 23\s*03\/06\/2026/i }));
    await user.click(screen.getByRole("button", { name: /estornar com justificativa/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Estornar venda?" }));

    await user.click(modal.getByRole("button", { name: /estornar com justificativa/i }));
    expect(estornarVenda).not.toHaveBeenCalled();
    await user.type(modal.getByLabelText("Por que esta correção?"), "Nota fiscal lançada com o valor errado");
    await user.click(modal.getByRole("button", { name: /estornar com justificativa/i }));

    expect(estornarVenda).toHaveBeenCalledWith("baixada", "2320260603", "Nota fiscal lançada com o valor errado");
  });

  it("sem vendas, convida a registrar a primeira", async () => {
    vi.mocked(listarVendas).mockResolvedValueOnce([]);
    await abrir();

    expect(await screen.findByRole("heading", { name: "Nenhuma venda registrada" })).toBeInTheDocument();
  });

  it("ofertas (C2) ficam ocultas", async () => {
    await abrir("?aba=ofertas");

    expect(screen.getByRole("tab", { name: "Registradas" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Ofertas" })).not.toBeInTheDocument();
  });
});

describe("Vendas · editar e estornar (A1: RF24, RN05, RN34)", () => {
  async function abrirDetalhe(user: Usuario) {
    await user.click(await screen.findByRole("button", { name: /lote safra 24\s*28\/10\/2026/i }));
    return within(await screen.findByRole("dialog", { name: "Venda de 28/10/2026" }));
  }

  it("estornar pede confirmação, chama a API e recarrega as vendas", async () => {
    const { user } = await abrir();
    const detalhe = await abrirDetalhe(user);

    await user.click(detalhe.getByRole("button", { name: "Estornar" }));
    const confirmar = within(await screen.findByRole("dialog", { name: "Estornar venda?" }));
    expect(confirmar.getByText(/voltam ao saldo do lote safra 24/i)).toBeInTheDocument();
    await user.click(confirmar.getByRole("button", { name: "Estornar venda" }));

    expect(estornarVenda).toHaveBeenCalledWith("baixada", "2420261028", undefined);
    expect(await screen.findByText(/venda estornada\. os \d+ animais voltaram ao saldo do lote safra 24/i)).toBeInTheDocument();
    expect(listarVendas).toHaveBeenCalledTimes(2);
  });

  it("se a API recusa o estorno, mostra o motivo", async () => {
    vi.mocked(estornarVenda).mockRejectedValueOnce(
      new ApiError("Lote Safra 24 está inativo. Reative para corrigir.", 409),
    );
    const { user } = await abrir();
    const detalhe = await abrirDetalhe(user);

    await user.click(detalhe.getByRole("button", { name: "Estornar" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Estornar venda?" })).getByRole("button", {
        name: "Estornar venda",
      }),
    );

    expect(await screen.findByText(/reative para corrigir/i)).toBeInTheDocument();
    expect(listarVendas).toHaveBeenCalledTimes(1);
  });

  it("editar abre a venda preenchida e salva na API", async () => {
    const { user } = await abrir();
    const detalhe = await abrirDetalhe(user);

    await user.click(detalhe.getByRole("button", { name: "Editar" }));
    const painel = within(await screen.findByRole("dialog", { name: "Editar venda de 28/10/2026" }));
    expect(painel.getByLabelText("Lote ou animal")).toBeDisabled();
    expect(painel.getByLabelText("Data da venda")).toHaveValue("2026-10-28");
    expect(painel.getByText(/#32, #33/)).toBeInTheDocument();
    await user.click(painel.getByRole("button", { name: /continuar/i }));
    await preencher(user, painel.getByLabelText("Preço por arroba"), "330");
    await user.click(painel.getByRole("button", { name: "Salvar alterações" }));

    expect(editarVenda).toHaveBeenCalledWith(
      "baixada",
      "2420261028",
      expect.objectContaining({ data_venda: "2026-10-28", preco_arroba: "330.00" }),
    );
    expect(registrarVenda).not.toHaveBeenCalled();
    expect(await screen.findByText(/venda atualizada:/i)).toBeInTheDocument();
  });

  it("mudar a quantidade explica quais animais entram ou voltam", async () => {
    const { user } = await abrir();
    const detalhe = await abrirDetalhe(user);

    await user.click(detalhe.getByRole("button", { name: "Editar" }));
    const painel = within(await screen.findByRole("dialog", { name: "Editar venda de 28/10/2026" }));
    const quantidade = painel.getByLabelText("Quantidade de cabeças");
    const atual = Number((quantidade as HTMLInputElement).value);

    await preencher(user, quantidade, String(atual - 1));
    expect(painel.getByText("Voltam ao saldo os 1 últimos desta venda.")).toBeInTheDocument();
    await preencher(user, quantidade, String(atual + 2));
    expect(painel.getByText(/e os próximos 2 em estoque\./)).toBeInTheDocument();
  });

  it("venda estornada mostra o selo e não tem saldo após a venda", async () => {
    vi.mocked(listarVendas).mockImplementationOnce(async () => {
      const lista = await vi.mocked(listarVendas).getMockImplementation()!("baixada");
      return lista.map((venda) => ({ ...venda, estornada_em: "2026-11-01T12:00:00Z", saldo_apos: null, animais: [] }));
    });
    const { user } = await abrir("?estornadas=1");

    await user.click(await screen.findByRole("button", { name: /lote safra 24\s*28\/10\/2026/i }));
    const detalhe = within(await screen.findByRole("dialog", { name: "Venda de 28/10/2026" }));

    expect(detalhe.getByText("Venda estornada: os animais voltaram ao saldo")).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: /editar|estornar/i })).not.toBeInTheDocument();
  });

  it("venda estornada não abre para edição", async () => {
    vi.mocked(listarVendas).mockImplementationOnce(async () => {
      const lista = await vi.mocked(listarVendas).getMockImplementation()!("baixada");
      return lista.map((venda) => ({ ...venda, estornada_em: "2026-11-01T12:00:00Z" }));
    });
    await abrir("?acao=editar&venda=2420261028");

    expect(screen.queryByRole("dialog", { name: /editar venda/i })).not.toBeInTheDocument();
  });
});

describe("Vendas · registrar venda (RF20, RF21, RN32)", () => {
  it("só oferece lotes e animais ativos com saldo e não vendidos", async () => {
    const { painel } = await abrirRegistro();

    const opcoes = painel
      .getAllByRole("option")
      .map((opcao) => opcao.textContent?.replace(/ — saldo \d+/, ""));
    expect(opcoes.sort()).toEqual(["Boi 047", "Lote Bezerros Sul", "Lote Safra 24"]);
  });

  it("a venda parcial vincula os primeiros animais em estoque, na ordem de cadastro", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul");

    await preencher(user, painel.getByLabelText("Quantidade de cabeças"), "5");

    expect(painel.getByText("Os 5 primeiros em estoque, na ordem de cadastro.")).toBeInTheDocument();
  });

  it("o rendimento vem da propriedade e o preço, da última cotação salva", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&passo=2");

    expect(listarCotacoes).toHaveBeenCalledWith("baixada");
    expect(painel.getByLabelText("Rendimento de carcaça")).toHaveValue(50);
    expect(painel.getByLabelText("Preço por arroba")).toHaveValue(318);
    expect(painel.getByText(/cotação usada:/i)).toHaveTextContent(
      "Cotação usada: 06/11/2026 · Minas Gerais · Escritório local",
    );
    // As outras cotações ficam recolhidas até o produtor pedir.
    expect(painel.queryByRole("menu")).not.toBeInTheDocument();
    await preencher(user, painel.getByLabelText("Peso vivo total"), "2250");
    expect(painel.getByText(/2\.250 kg × 50% ÷ 15 =/)).toHaveTextContent("75,00 @");
  });

  it("registra a venda pelo peso vivo na API, com comprador e despesas", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul");

    await preencher(user, painel.getByLabelText("Quantidade de cabeças"), "5");
    await user.click(painel.getByRole("button", { name: /continuar/i }));
    await preencher(user, painel.getByLabelText("Peso vivo total"), "2250");
    await preencher(user, painel.getByLabelText("Preço por arroba"), "320");
    await preencher(user, painel.getByLabelText("Comprador (opcional)"), "Frigorífico Novo");
    expect(painel.getByText(/novo comprador: “frigorífico novo” será adicionado/i)).toBeInTheDocument();
    await preencher(user, painel.getAllByLabelText(/valor/i)[0], "300");
    await user.click(painel.getByRole("button", { name: "Salvar venda" }));

    expect(registrarVenda).toHaveBeenCalledWith("baixada", "lote-bezerros-sul", {
      data_venda: "2026-11-20",
      quantidade: 5,
      preco_arroba: "320.00",
      peso_vivo_kg: "2250.00",
      arrobas_carcaca: null,
      rendimento_pct: "50.00",
      comprador: "Frigorífico Novo",
      despesas: "300.00",
      despesas_descricao: "Frete",
      observacao: null,
      justificativa: null,
    });
    expect(await screen.findByText(/venda registrada: 5 animais do lote bezerros sul/i)).toBeInTheDocument();
  });

  it("aceita arrobas de carcaça do romaneio no lugar do peso vivo", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&qtd=5&passo=2");

    await user.click(painel.getByRole("radio", { name: "Por arrobas de carcaça" }));
    await preencher(user, painel.getByLabelText("Arrobas informadas pelo frigorífico"), "52.4");
    await preencher(user, painel.getByLabelText("Preço por arroba"), "318");
    await user.click(painel.getByRole("button", { name: "Salvar venda" }));

    expect(registrarVenda).toHaveBeenCalledWith(
      "baixada",
      "lote-bezerros-sul",
      expect.objectContaining({ peso_vivo_kg: null, arrobas_carcaca: "52.40", rendimento_pct: null }),
    );
  });

  it("Documentação: a GTA da venda é opcional e vai depois de salvar a venda", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&qtd=5&passo=2");

    expect(painel.getByRole("heading", { name: "Documentação" })).toBeInTheDocument();
    const gta = new File(["<?xml version='1.0'?><gta/>"], "gta-venda.xml", { type: "text/xml" });
    await user.upload(painel.getByLabelText("Arquivo da GTA"), gta);
    expect(painel.getByText("gta-venda.xml")).toBeInTheDocument();
    await preencher(user, painel.getByLabelText("Peso vivo total"), "2250");
    await preencher(user, painel.getByLabelText("Preço por arroba"), "320");
    await user.click(painel.getByRole("button", { name: "Salvar venda" }));

    await waitFor(() => expect(enviarGtaDaVenda).toHaveBeenCalledWith("baixada", expect.any(String), gta));
    expect(await screen.findByText(/venda registrada: 5 animais/i)).toBeInTheDocument();
  });

  it("vender todo o saldo pede confirmação, porque encerra o lote", async () => {
    const { painel, user } = await abrirRegistro("&lote=boi-047&passo=2");

    await preencher(user, painel.getByLabelText("Peso vivo total"), "480");
    await preencher(user, painel.getByLabelText("Preço por arroba"), "318");
    await user.click(painel.getByRole("button", { name: "Salvar venda" }));

    const confirmar = within(await screen.findByRole("dialog", { name: "Esta venda encerra o lote" }));
    expect(registrarVenda).not.toHaveBeenCalled();
    await user.click(confirmar.getByRole("button", { name: "Confirmar e encerrar" }));
    expect(registrarVenda).toHaveBeenCalledTimes(1);
  });

  it("se a API recusa, mostra o motivo e não fecha", async () => {
    vi.mocked(registrarVenda).mockRejectedValueOnce(
      new ApiError("Na data desta venda o registro tinha só 2 cabeças.", 422, "data_venda"),
    );
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&qtd=5&passo=2");

    await preencher(user, painel.getByLabelText("Peso vivo total"), "2250");
    await preencher(user, painel.getByLabelText("Preço por arroba"), "320");
    await user.click(painel.getByRole("button", { name: "Salvar venda" }));

    // Erro na data: a venda volta ao passo 1, onde está o campo, com o motivo.
    expect(await painel.findByLabelText("Data da venda")).toBeInTheDocument();
    expect(painel.getByRole("alert")).toHaveTextContent(/o registro tinha só 2 cabeças/i);
    expect(screen.getByRole("dialog", { name: "Registrar venda" })).toBeInTheDocument();
  });
});

describe("Vendas · preço pelas cotações salvas em Mercado", () => {
  async function abrirMenu(painel: ReturnType<typeof within>, user: Usuario) {
    await user.click(painel.getByRole("button", { name: "Usar outra cotação salva" }));
    return within(painel.getByRole("menu", { name: "Cotações salvas em Mercado" }));
  }

  it("o menu sobreposto troca o preço e a legenda, inclusive por uma sub-praça", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&passo=2");

    const menu = await abrirMenu(painel, user);
    expect(menu.getAllByRole("menuitemradio")).toHaveLength(3);
    expect(menu.getByRole("menuitemradio", { checked: true })).toHaveTextContent("06/11/2026");
    await user.click(menu.getByRole("menuitemradio", { name: /Triângulo Mineiro/ }));

    expect(painel.getByLabelText("Preço por arroba")).toHaveValue(315.5);
    expect(painel.getByText(/cotação usada:/i)).toHaveTextContent(
      "14/10/2026 · Minas Gerais › Triângulo Mineiro · Sindicato rural",
    );
    expect(painel.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("Esc fecha só o menu, sem mudar o preço nem fechar a venda", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&passo=2");

    await abrirMenu(painel, user);
    await user.keyboard("{ArrowDown}{Escape}");

    expect(painel.queryByRole("menu")).not.toBeInTheDocument();
    expect(painel.getByLabelText("Preço por arroba")).toHaveValue(318);
    expect(screen.getByRole("dialog", { name: "Registrar venda" })).toBeInTheDocument();
    expect(painel.getByRole("button", { name: "Usar outra cotação salva" })).toHaveFocus();
  });

  it("digitar o preço troca a legenda para preço digitado", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&passo=2");

    await preencher(user, painel.getByLabelText("Preço por arroba"), "300");

    expect(painel.getByText("Preço digitado, sem cotação salva.")).toBeInTheDocument();
  });

  it("a última cotação vale mesmo sendo de uma sub-praça", async () => {
    vi.mocked(listarCotacoes).mockResolvedValueOnce([
      { id: 8, data_cotacao: "2026-11-19", praca: "Minas Gerais", sub_praca: "Zona da Mata", valor_arroba: "309.90", fonte: "Frigorífico", criado_em: "2026-11-19T12:00:00Z" },
      { id: 3, data_cotacao: "2026-11-06", praca: "Minas Gerais", sub_praca: null, valor_arroba: "318.00", fonte: "Escritório local", criado_em: "2026-11-06T12:00:00Z" },
    ]);
    const { painel } = await abrirRegistro("&lote=lote-bezerros-sul&passo=2");

    expect(painel.getByLabelText("Preço por arroba")).toHaveValue(309.9);
    expect(painel.getByText(/cotação usada:/i)).toHaveTextContent("Minas Gerais › Zona da Mata");
  });

  it("sem cotações salvas, o preço começa vazio e não há legenda nem menu", async () => {
    vi.mocked(listarCotacoes).mockResolvedValueOnce([]);
    const { painel } = await abrirRegistro("&lote=lote-bezerros-sul&passo=2");

    expect(painel.getByLabelText("Preço por arroba")).toHaveValue(0);
    expect(painel.queryByRole("button", { name: "Usar outra cotação salva" })).not.toBeInTheDocument();
    expect(painel.queryByText(/cotação usada/i)).not.toBeInTheDocument();
  });
});

describe("Vendas · simulador (A10: RF28, RN29)", () => {
  async function abrirSimulador(query = "") {
    const tela = await abrir(`?aba=simulador${query}`);
    await screen.findByText("Estimativa — não altera os dados.");
    return tela;
  }

  it("simula na API com o saldo, o peso, o rendimento e a cotação de referência", async () => {
    await abrirSimulador();

    await waitFor(() => expect(simularVenda).toHaveBeenCalled());
    const [propriedade, registro, dados] = vi.mocked(simularVenda).mock.calls[0];
    expect(propriedade).toBe("baixada");
    expect(dados).toMatchObject({ preco_arroba: "318.00", data_venda: "2026-12-20", despesas: "0.00", despesas_pct: "0.00" });
    expect(Number(dados.quantidade)).toBeGreaterThan(0);
    expect(registro).toBeTruthy();
    expect(await screen.findByText("Margem líquida · sobre custos diretos")).toBeInTheDocument();
  });

  it("o preço do atalho de Mercado e a mudança de preço refazem a simulação", async () => {
    const { user } = await abrirSimulador("&preco=300");

    await waitFor(() =>
      expect(simularVenda).toHaveBeenLastCalledWith("baixada", expect.anything(), expect.objectContaining({ preco_arroba: "300.00" })),
    );
    const preco = screen.getByLabelText("Preço da @");
    await user.clear(preco);
    await user.type(preco, "280");

    await waitFor(() =>
      expect(simularVenda).toHaveBeenLastCalledWith("baixada", expect.anything(), expect.objectContaining({ preco_arroba: "280.00" })),
    );
  });

  it("a recusa da API aparece no resultado", async () => {
    vi.mocked(simularVenda).mockRejectedValue(new ApiError("O saldo do Lote Safra 24 é de 7 animais.", 422));
    await abrirSimulador();

    expect(await screen.findByRole("alert")).toHaveTextContent("O saldo do Lote Safra 24 é de 7 animais.");
  });

  it("Transformar em venda abre o registro preenchido", async () => {
    const { user, router } = await abrirSimulador("&preco=300");
    await waitFor(() => expect(simularVenda).toHaveBeenCalled());

    await user.click(screen.getByRole("button", { name: /transformar em venda/i }));

    const busca = new URLSearchParams(router.state.location.search);
    expect(busca.get("acao")).toBe("registrar");
    expect(busca.get("preco")).toBe("300");
  });
});

describe("Vendas · simulador e ofertas (A10 e C2, quando ligados)", () => {
  comRecursos("simuladorDeVenda", "ofertasDeCompradores");

  it("simulador não salva nada", async () => {
    await abrir("?aba=simulador");

    expect(await screen.findByText("Estimativa — não altera os dados.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /salvar simulação/i })).not.toBeInTheDocument();
  });

  it("ofertas aparecem com a comparação", async () => {
    await abrir("?aba=ofertas");

    expect(await screen.findByRole("heading", { name: "Frigorífico União" })).toBeInTheDocument();
  });
});

async function abrirRelatorios() {
  const tela = await abrir("?aba=relatorios");
  return tela;
}

function painelRelatorios() {
  return document.body;
}

describe("Vendas · relatórios (RF30)", () => {
  it("mostra a prévia do relatório de custos com os totais, vinda da API", async () => {
    await abrirRelatorios();
    const relatorios = painelRelatorios();

    const previa = await within(relatorios).findByRole("table", {
      name: "Prévia do relatório custos por registro",
    });
    expect(within(previa).getByRole("rowheader", { name: "Lote Safra 24" })).toBeInTheDocument();
    expect(within(previa).getByRole("rowheader", { name: "Boi 047" })).toBeInTheDocument();
    expect(within(previa).getAllByText("R$ 10.500,00")).toHaveLength(2); // total e acumulado
    expect(within(previa).getByRole("row", { name: /^Total/ })).toHaveTextContent("R$ 10.700,00");
    expect(relatorios).toHaveTextContent("Este ano: aquisição e custos lançados no período");
    const consulta = vi.mocked(obterRelatorio).mock.calls.at(-1)!;
    expect(consulta[0]).toBe("baixada");
    expect(consulta[1]).toMatchObject({ tipo: "custos", de: `${hojeIso().slice(0, 4)}-01-01` });
  });

  it("trocar tipo, período e registro refaz a consulta", async () => {
    const { user } = await abrirRelatorios();
    const relatorios = painelRelatorios();
    await within(relatorios).findByRole("table");

    await user.selectOptions(within(relatorios).getByLabelText("Tipo"), "margens");
    const margens = await within(relatorios).findByRole("table", {
      name: "Prévia do relatório margens por registro",
    });
    expect(margens).toHaveTextContent("R$ 11.060,00");

    await user.selectOptions(within(relatorios).getByLabelText("Período"), "Ano passado");
    await user.selectOptions(within(relatorios).getByLabelText("Registros"), "lote-safra-24");

    await waitFor(() =>
      expect(vi.mocked(obterRelatorio).mock.calls.at(-1)![1]).toMatchObject({
        tipo: "margens",
        de: `${Number(hojeIso().slice(0, 4)) - 1}-01-01`,
        ate: `${Number(hojeIso().slice(0, 4)) - 1}-12-31`,
        registro_id: expect.any(Number),
      }),
    );
  });

  it("baixa o arquivo no formato escolhido", async () => {
    const criar = vi.fn(() => "blob:relatorio");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: criar, revokeObjectURL: vi.fn() }));
    const { user } = await abrirRelatorios();
    const relatorios = painelRelatorios();
    await within(relatorios).findByRole("table");

    await user.selectOptions(within(relatorios).getByLabelText("Formato"), "PDF");
    await user.click(within(relatorios).getByRole("button", { name: "Baixar PDF" }));

    expect(await screen.findByText("Relatório baixado (PDF).")).toBeInTheDocument();
    expect(baixarRelatorio).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({ tipo: "custos" }),
      "pdf",
    );
    expect(criar).toHaveBeenCalled();
  });

  it("sem dados mostra \"Nenhum dado neste período\" e não deixa baixar", async () => {
    vi.mocked(obterRelatorio).mockResolvedValueOnce({
      ...relatorioDemo({ tipo: "custos", de: "2026-01-01", ate: "2026-12-31" }),
      linhas: [],
      totais: {},
    });
    await abrirRelatorios();
    const relatorios = painelRelatorios();

    expect(await within(relatorios).findByText("Nenhum dado neste período")).toBeInTheDocument();
    expect(within(relatorios).queryByRole("table")).not.toBeInTheDocument();
    expect(within(relatorios).getByRole("button", { name: "Baixar CSV" })).toBeDisabled();
  });

  it("falha na API permite tentar de novo", async () => {
    vi.mocked(obterRelatorio).mockRejectedValueOnce(new ApiError("Sem conexão", 0));
    const { user } = await abrirRelatorios();
    const relatorios = painelRelatorios();

    expect(await within(relatorios).findByRole("alert")).toHaveTextContent(
      "Não foi possível gerar o relatório",
    );
    await user.click(within(relatorios).getByRole("button", { name: "Tentar de novo" }));

    expect(await within(relatorios).findByRole("table")).toBeInTheDocument();
  });

  it("período inválido recusado pela API mostra a mensagem dela", async () => {
    vi.mocked(obterRelatorio).mockRejectedValueOnce(
      new ApiError("A data inicial não pode ser depois da final.", 422),
    );
    await abrirRelatorios();

    expect(await within(painelRelatorios()).findByRole("alert")).toHaveTextContent(
      "A data inicial não pode ser depois da final.",
    );
  });
});
