import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import { listarVendas, registrarVenda } from "@/features/sales/api";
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

    expect(listarVendas).toHaveBeenCalledWith("baixada");
    const venda = await screen.findByRole("button", { name: /lote safra 24\s*28\/10\/2026/i });
    expect(venda).toHaveTextContent("Frigorífico União");
    expect(screen.getAllByRole("tab").map((aba) => aba.textContent)).toEqual(["Registradas"]);
    // Cotação de referência chega com o pacote 8.
    expect(screen.queryByText(/cotação de referência/i)).not.toBeInTheDocument();
  });

  it("o detalhe mostra os números da venda e os animais, sem editar nem estornar (A1)", async () => {
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: /lote safra 24\s*28\/10\/2026/i }));
    const detalhe = within(await screen.findByRole("dialog", { name: "Venda de 28/10/2026" }));

    expect(detalhe.getByText("Custo alocado")).toBeInTheDocument();
    expect(detalhe.getByText("Ponto de equilíbrio da venda")).toBeInTheDocument();
    expect(detalhe.getByText(/#32, #33/)).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: /estornar|editar/i })).not.toBeInTheDocument();
  });

  it("venda de lote vendido fica travada, sem a correção justificada (A13)", async () => {
    const { user } = await abrir();

    await user.click(await screen.findByRole("button", { name: /lote recria 23\s*03\/06\/2026/i }));
    const detalhe = within(await screen.findByRole("dialog", { name: "Venda de 03/06/2026" }));
    expect(detalhe.getByText(/lote vendido\. os dados estão travados/i)).toBeInTheDocument();
    expect(detalhe.queryByRole("button", { name: /corrigir com justificativa/i })).not.toBeInTheDocument();
  });

  it("sem vendas, convida a registrar a primeira", async () => {
    vi.mocked(listarVendas).mockResolvedValueOnce([]);
    await abrir();

    expect(await screen.findByRole("heading", { name: "Nenhuma venda registrada" })).toBeInTheDocument();
  });

  it("simulador (A10) e ofertas (C2) ficam ocultos", async () => {
    await abrir("?aba=simulador");

    expect(screen.getByRole("tab", { name: "Registradas" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Simulação: não altera nenhum dado.")).not.toBeInTheDocument();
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

  it("o rendimento vem da propriedade e o preço não vem preenchido sem cotação (pacote 8)", async () => {
    const { painel, user } = await abrirRegistro("&lote=lote-bezerros-sul&passo=2");

    expect(painel.getByLabelText("Rendimento de carcaça")).toHaveValue(50);
    expect(painel.getByLabelText("Preço por arroba")).toHaveValue(0);
    expect(painel.queryByRole("button", { name: /usar a cotação de referência/i })).not.toBeInTheDocument();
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

describe("Vendas · simulador e ofertas (A10 e C2, quando ligados)", () => {
  comRecursos("simuladorDeVenda", "ofertasDeCompradores", "cotacaoNoLote");

  it("simulador não salva nada", async () => {
    await abrir("?aba=simulador");

    expect(await screen.findByText("Simulação: não altera nenhum dado.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /salvar simulação/i })).not.toBeInTheDocument();
  });

  it("ofertas aparecem com a comparação", async () => {
    await abrir("?aba=ofertas");

    expect(await screen.findByRole("heading", { name: "Frigorífico União" })).toBeInTheDocument();
  });
});
