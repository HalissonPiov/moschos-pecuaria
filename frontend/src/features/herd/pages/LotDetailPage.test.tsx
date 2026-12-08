import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import {
  alterarAtivo,
  alterarSituacao,
  editarAnimaisEmMassa,
  editarAnimal,
  estornarMovimentacao,
  excluirPesagem,
  listarPesagens,
  listarMovimentacoes,
  obterRegistro,
  registrarBaixa,
  registrarEntrada,
  registrarPesagem,
} from "@/features/herd/api";
import { listarCustos } from "@/features/costs/api";
import { listarCorrecoes, listarVendas } from "@/features/sales/api";
import { cotacaoDeReferencia } from "@/features/market/api";
import { hojeIso } from "@/features/herd/model";
import { comRecursos } from "@/test/recursos";
import { renderRoute } from "@/test/renderRoute";

const rebanho = "/fazenda/baixada/rebanho";

async function abrir(slug: string, nome: string, query = "") {
  const view = renderRoute(`${rebanho}/${slug}${query}`);
  await screen.findByRole("heading", { level: 1, name: nome });
  return view;
}

/** Valor de um dos números do topo, sem espaços (ex.: "R$84.251,84"). */
function numero(rotulo: string) {
  const span = screen.getByText(rotulo, { selector: ".lot-numbers span" });
  return span.parentElement?.querySelector("strong")?.textContent?.replace(/\s/g, "");
}

function abas() {
  return screen.getAllByRole("tab").map((aba) => aba.textContent);
}

describe("Detalhe do lote: dados da API (RF04)", () => {
  it("busca o registro da propriedade ativa e mostra modo, origem, status e saldo", async () => {
    await abrir("lote-safra-24", "Lote Safra 24");

    expect(obterRegistro).toHaveBeenCalledWith("baixada", "lote-safra-24");
    expect(screen.getByText("Formado em 18/01/2024")).toBeInTheDocument();
    expect(screen.getByText("Parcialmente vendido", { selector: ".status-badge" })).toBeInTheDocument();
    expect(screen.getByText("31", { selector: ".balance-tag strong" })).toBeInTheDocument();
    expect(screen.getByText(/de 38 animais/)).toBeInTheDocument();
  });

  it("Visão geral mostra raça, origem e custo de aquisição", async () => {
    await abrir("lote-safra-24", "Lote Safra 24");

    const fatos = within(screen.getByText("Resumo do lote").closest("section")!);
    expect(fatos.getByText("Nelore e cruzados")).toBeInTheDocument();
    expect(fatos.getByText("Compra")).toBeInTheDocument();
    expect(fatos.getByText("R$ 41.800,00")).toBeInTheDocument();
  });

  it("animal individual mostra os dados dele", async () => {
    const boi = await obterRegistro("baixada", "boi-047");
    vi.mocked(obterRegistro).mockClear();
    vi.mocked(obterRegistro).mockResolvedValueOnce({
      ...boi,
      animais: [
        {
          ...boi.animais[0],
          nome: "Mimoso",
          brinco: "0047",
          sexo: "macho",
          data_nascimento: "2024-04-15",
          nascimento_estimado: true,
        },
      ],
    });
    await abrir("boi-047", "Boi 047");

    const dados = within(screen.getByLabelText("Dados do animal"));
    expect(dados.getByText("Mimoso")).toBeInTheDocument();
    expect(dados.getByText("0047")).toBeInTheDocument();
    expect(dados.getByText("Macho")).toBeInTheDocument();
    expect(dados.getByText("2024 · aproximado")).toBeInTheDocument();
  });

  it("registro de outra propriedade ou inexistente mostra não encontrado", async () => {
    renderRoute(`${rebanho}/nao-existe`);

    expect(
      await screen.findByRole("heading", { name: "Lote ou animal não encontrado" }),
    ).toBeInTheDocument();
  });

  it("falha ao carregar mostra o erro e tenta de novo", async () => {
    vi.mocked(obterRegistro).mockRejectedValueOnce(new ApiError("Erro", 500));
    const { user } = renderRoute(`${rebanho}/lote-safra-24`);

    await user.click(await screen.findByRole("button", { name: /tentar de novo/i }));

    expect(await screen.findByRole("heading", { level: 1, name: "Lote Safra 24" })).toBeInTheDocument();
  });
});

describe("Detalhe do lote: custos (pacote 5, RF18)", () => {
  it("o topo mostra o custo acumulado e o custo por cabeça no saldo", async () => {
    await abrir("lote-safra-24", "Lote Safra 24");

    expect(numero("Custo acumulado")).toBe("R$84.251,84");
    expect(numero("Custo por cabeça no saldo")).toBe("R$2.230,14");
  });

  it("a aba Custos mostra a aquisição, as categorias e os lançamentos da API", async () => {
    await abrir("lote-safra-24", "Lote Safra 24", "?aba=custos");

    const tabela = within(screen.getByRole("table", { name: "Custos por categoria" }));
    expect(tabela.getByText("Aquisição dos animais")).toBeInTheDocument();
    expect(tabela.getByText("R$ 84.251,84")).toBeInTheDocument();
    expect(await screen.findByText("Últimos lançamentos")).toBeInTheDocument();
    // Só depois da lista: a chamada sai de um efeito e podia ainda não ter acontecido.
    expect(listarCustos).toHaveBeenCalledWith("baixada", "lote-safra-24");
    expect(screen.getByText(/sal mineral proteinado · lançado por joão batista/i)).toBeInTheDocument();
    // Lançamento estornado não aparece; o lançamento com nota leva à nota (pacote 6).
    expect(screen.queryByText(/locação de pasto · lançado/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ver a nota de agropecuária ponte nova/i })).toHaveAttribute(
      "href",
      "/fazenda/baixada/custos?aba=notas&nota=31",
    );
  });

  it("Registrar compra leva à compra com o lote já escolhido", async () => {
    const { user, pathname, router } = await abrir("lote-bezerros-sul", "Lote Bezerros Sul");

    await user.click(within(document.querySelector(".lot-fixed-actions") as HTMLElement).getByRole("button", { name: /registrar compra/i }));

    expect(pathname()).toBe("/fazenda/baixada/custos/nova-compra");
    expect(new URLSearchParams(router.state.location.search).get("lote")).toBe("lote-bezerros-sul");
  });
});

describe("Detalhe do lote: vendas e margens (pacote 7)", () => {
  it("o topo mostra a margem líquida parcial e o custo por arroba do saldo", async () => {
    await abrir("lote-safra-24", "Lote Safra 24");

    expect(numero("Margem líquida")).toBe("+R$21.501,33");
    expect(numero("Custo por @ do saldo")).toBe("R$132,48/@");
    expect(screen.getByText("parcial")).toBeInTheDocument();
  });

  it("a aba Vendas lista as vendas da API com receita, custo alocado e margem", async () => {
    await abrir("lote-safra-24", "Lote Safra 24", "?aba=vendas");

    expect(listarVendas).toHaveBeenCalledWith("baixada", "lote-safra-24");
    const venda = (await screen.findByText("VENDA EM 28/10/2026")).closest("section") as HTMLElement;
    expect(within(venda).getByText(/custo alocado/i)).toBeInTheDocument();
    expect(within(venda).getByText("Margem líquida")).toBeInTheDocument();
    expect(within(venda).getByText(/animais #32/)).toBeInTheDocument();
    // O simulador (A10) tem atalho; ofertas (C2) ficam de fora.
    expect(screen.getByRole("button", { name: /simular venda/i })).toBeInTheDocument();
    expect(screen.queryByText(/oferta de comprador/i)).not.toBeInTheDocument();
  });

  it("Registrar venda leva à venda com o lote já escolhido", async () => {
    const { user, pathname, router } = await abrir("lote-bezerros-sul", "Lote Bezerros Sul", "?aba=vendas");

    const vazio = (await screen.findByRole("heading", { name: "Nenhuma venda registrada" })).closest(
      ".state-view",
    ) as HTMLElement;
    await user.click(within(vazio).getByRole("button", { name: "Registrar venda" }));

    expect(pathname()).toBe("/fazenda/baixada/vendas");
    const busca = new URLSearchParams(router.state.location.search);
    expect(busca.get("acao")).toBe("registrar");
    expect(busca.get("lote")).toBe("lote-bezerros-sul");
  });

  it("o Painel mostra o ponto de equilíbrio do saldo comparado à cotação (8)", async () => {
    await abrir("lote-safra-24", "Lote Safra 24", "?aba=painel");

    expect(screen.getByText("Você precisa receber pelo menos")).toBeInTheDocument();
    expect(
      await screen.findByText(/cotação de referência: R\$ 318,00 \/ @ \(R\$ [\d.,]+ \/ @ (acima|abaixo)\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/despesas de venda \(frete, taxas\) ainda somam/i)).toBeInTheDocument();
  });
});

describe("Detalhe do lote: cotação de referência (pacote 8: RF27, RN27, RN28)", () => {
  it("o topo compara a cotação com o custo por arroba e o equilíbrio do saldo", async () => {
    await abrir("lote-safra-24", "Lote Safra 24");

    const comparativo = await screen.findByRole("region", {
      name: /comparativo com a cotação de referência/i,
    });
    expect(comparativo).toHaveTextContent("R$ 318,00 / @");
    expect(comparativo).toHaveTextContent("Ponto de equilíbrio do saldo");
  });

  it("a Visão geral mostra a cotação de referência com a data e o aviso de desatualizada", async () => {
    await abrir("lote-safra-24", "Lote Safra 24");

    expect(
      await screen.findByText(/Minas Gerais · R\$ 318,00 \/ @ · registrada em 06\/11\/2026, há 14 dias/),
    ).toBeInTheDocument();
    expect(screen.getByText("Pode estar desatualizada")).toBeInTheDocument();
  });

  it("sem cotação registrada, não há comparativo e a Visão geral convida a registrar", async () => {
    vi.mocked(cotacaoDeReferencia).mockResolvedValueOnce({
      praca: "Minas Gerais",
      cotacao: null,
      dias: null,
      desatualizada: false,
    });
    await abrir("lote-safra-24", "Lote Safra 24");

    expect(await screen.findByText(/Nenhuma cotação de Minas Gerais registrada/)).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: /comparativo com a cotação de referência/i }),
    ).not.toBeInTheDocument();
  });
});

describe("Detalhe do lote: abas e partes de outros pacotes", () => {
  it("lote tem as sete abas; uma aba desconhecida abre a Visão geral", async () => {
    await abrir("lote-safra-24", "Lote Safra 24", "?aba=pesagens");

    expect(abas()).toEqual([
      "Visão geral",
      "Animais",
      "Custos",
      "Painel",
      "Vendas",
      "Movimentações",
      "Histórico",
    ]);
    expect(screen.getByRole("tab", { name: "Visão geral" })).toHaveAttribute("aria-selected", "true");
  });

  it("animal individual não tem a aba Animais", async () => {
    await abrir("boi-047", "Boi 047", "?aba=animais");

    expect(abas()).toEqual(["Visão geral", "Custos", "Painel", "Vendas", "Movimentações", "Histórico"]);
  });

  it("mostra as observações e a atividade recente, sem características livres nem documentos", async () => {
    await abrir("lote-bezerros-sul", "Lote Bezerros Sul");

    expect(await screen.findByText(/últimos acontecimentos/i)).toBeInTheDocument();
    expect(screen.queryByText(/características livres|documentos anexos/i)).not.toBeInTheDocument();
    expect(screen.getByText("Observações")).toBeInTheDocument();
    expect(screen.getByText(/bezerros nascidos na propriedade, desmamados em agosto/i)).toBeInTheDocument();
  });
});

describe("Detalhe do lote: status (RF05, RN02)", () => {
  it("o produtor marca o lote como pronto para venda", async () => {
    const { user } = await abrir("lote-bezerros-sul", "Lote Bezerros Sul");

    expect(screen.getByText("Em produção", { selector: ".status-badge" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Marcar como pronto para venda" }));

    expect(alterarSituacao).toHaveBeenCalledWith("baixada", "lote-bezerros-sul", "pronto_para_venda");
    expect(await screen.findByText("Lote marcado como pronto para venda.")).toBeInTheDocument();
    expect(screen.getByText("Pronto para venda", { selector: ".status-badge" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar para em produção" })).toBeInTheDocument();
  });

  it("se a API recusa a troca, o status não muda e o motivo aparece", async () => {
    vi.mocked(alterarSituacao).mockRejectedValueOnce(
      new ApiError("Este status é automático e muda conforme as vendas ou baixas.", 409),
    );
    const { user } = await abrir("boi-047", "Boi 047");

    await user.click(screen.getByRole("button", { name: "Voltar para em produção" }));

    expect(await screen.findByText(/este status é automático/i)).toBeInTheDocument();
    expect(screen.queryByText("Animal voltou para em produção.")).not.toBeInTheDocument();
    expect(screen.getByText("Pronto para venda", { selector: ".status-badge" })).toBeInTheDocument();
  });

  it.each([
    ["lote-safra-24", "Lote Safra 24", "Parcialmente vendido"],
    ["lote-recria-23", "Lote Recria 23", "Vendido"],
    ["lote-descarte-22", "Lote Descarte 22", "Encerrado"],
  ])("%s tem status automático, sem ação manual", async (slug, nome, status) => {
    await abrir(slug, nome);

    expect(screen.getByText(status, { selector: ".status-badge" })).toBeInTheDocument();
    expect(screen.getByText(/este status é automático/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /pronto para venda|em produção/i }),
    ).not.toBeInTheDocument();
  });
});

describe("Detalhe do lote: venda travada e inativação (RN04)", () => {
  it("Lote Recria 23 vendido mostra a trava, sem editar e sem a correção justificada (A13)", async () => {
    await abrir("lote-recria-23", "Lote Recria 23");

    expect(screen.getByText(/lote vendido\. os dados estão travados/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /editar lote/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Corrigir com justificativa" })).not.toBeInTheDocument();
  });

  it("o cartão principal tem o status em destaque e não tem o menu de três pontos", async () => {
    await abrir("lote-bezerros-sul", "Lote Bezerros Sul");

    const cartao = within(screen.getByRole("heading", { name: "Lote Bezerros Sul", level: 1 }).closest("header")!);
    expect(cartao.getByRole("button", { name: "Marcar como pronto para venda" })).toBeInTheDocument();
    expect(cartao.getByText(/no saldo/, { selector: ".balance-tag span" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mais opções" })).not.toBeInTheDocument();
  });

  it("Lote Teste 21 inativo abre com aviso e pode ser reativado", async () => {
    const { user } = await abrir("lote-teste-21", "Lote Teste 21");

    expect(screen.getByText("Lote inativo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /editar lote/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reativar" }));

    expect(alterarAtivo).toHaveBeenCalledWith("baixada", "lote-teste-21", true);
    expect(await screen.findByText("Lote Teste 21 reativado.")).toBeInTheDocument();
    expect(screen.queryByText("Lote inativo")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /editar lote/i })).toBeInTheDocument();
  });
});

describe("Detalhe do lote: aba Animais (RN01, RN06)", () => {
  it("lista os animais #01 a #38 e conta os que têm dados", async () => {
    await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais");

    expect(
      screen.getByRole("heading", { name: "12 de 31 animais com dados individuais" }),
    ).toBeInTheDocument();
    const tabela = within(screen.getByRole("table", { name: "Animais do Lote Safra 24" }));
    expect(tabela.getByText("#01")).toBeInTheDocument();
    expect(tabela.getByText("#38")).toBeInTheDocument();
    expect(tabela.getAllByRole("row")).toHaveLength(39);
  });

  it("busca por nome ou brinco filtra a lista", async () => {
    const { user, router } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais");

    await user.type(screen.getByRole("textbox", { name: "Buscar por nome ou brinco" }), "471");

    expect(new URLSearchParams(router.state.location.search).get("buscaAnimal")).toBe("471");
    const tabela = within(screen.getByRole("table", { name: "Animais do Lote Safra 24" }));
    expect(tabela.getAllByRole("row")).toHaveLength(2);
    expect(tabela.getByText("Fortuna")).toBeInTheDocument();
  });

  it("com seleção, pasto e edição do animal (A3)", async () => {
    await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=01");

    expect(screen.getAllByRole("checkbox", { name: /selecionar/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("columnheader", { name: "Pasto" })).toBeInTheDocument();
    const dialogo = within(await screen.findByRole("dialog", { name: "#01 · Estrela" }));
    expect(dialogo.getByLabelText("Brinco (opcional)")).toBeEnabled();
    expect(dialogo.getByRole("button", { name: "Salvar dados do animal" })).toBeInTheDocument();
    expect(dialogo.getByLabelText("Pasto")).toBeInTheDocument();
  });

  it("editar selecionados aplica só os campos preenchidos aos animais escolhidos (A3)", async () => {
    const { user } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais");

    const caixas = screen.getAllByRole("checkbox", { name: /selecionar/i });
    await user.click(caixas[0]);
    await user.click(screen.getByRole("button", { name: "Editar selecionados" }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Editar animais selecionados" }));
    await user.selectOptions(dialogo.getByLabelText("Pasto"), "Piquete da Serra");
    await user.click(dialogo.getByRole("button", { name: /aplicar/i }));

    await waitFor(() => expect(editarAnimaisEmMassa).toHaveBeenCalled());
    const [propriedade, registro, dados] = vi.mocked(editarAnimaisEmMassa).mock.calls[0];
    expect([propriedade, registro]).toEqual(["baixada", "lote-safra-24"]);
    expect(dados).toMatchObject({ pasto_id: 1 });
    expect(dados.animais).toHaveLength(1);
    expect(dados).not.toHaveProperty("raca");
  });

  it("salvar dados do animal envia a edição (A3)", async () => {
    const { user } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=01");

    const dialogo = within(await screen.findByRole("dialog", { name: "#01 · Estrela" }));
    const brinco = dialogo.getByLabelText("Brinco (opcional)");
    await user.clear(brinco);
    await user.type(brinco, "999");
    await user.click(dialogo.getByRole("button", { name: "Salvar dados do animal" }));

    await waitFor(() => expect(editarAnimal).toHaveBeenCalled());
    expect(vi.mocked(editarAnimal).mock.calls[0].slice(0, 2)).toEqual(["baixada", "lote-safra-24"]);
    expect(vi.mocked(editarAnimal).mock.calls[0][3]).toMatchObject({ brinco: "999" });
  });

  it("animal vendido abre somente leitura", async () => {
    await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=32");

    const dialogo = within(await screen.findByRole("dialog", { name: /^#32/ }));
    expect(dialogo.getByText("Somente leitura")).toBeInTheDocument();
    expect(dialogo.getByLabelText("Brinco (opcional)")).toBeDisabled();
  });
});

describe("Detalhe do lote: edição dos animais e pesagens (A3 e C1, quando ligados)", () => {
  comRecursos("edicaoDosAnimais", "pesagens");

  it("brinco repetido mostra erro no campo", async () => {
    const { user } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=01");

    const dialogo = within(await screen.findByRole("dialog", { name: "#01 · Estrela" }));
    const brinco = dialogo.getByLabelText("Brinco (opcional)");
    await user.clear(brinco);
    await user.type(brinco, "471");

    expect(brinco).toHaveAccessibleDescription(/brinco 471 já está em uso pelo animal #02/i);
  });

  it("pesagens do animal vêm da API e uma nova é gravada com data, peso e observação", async () => {
    const { user } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=01");

    const detalhe = within(await screen.findByRole("dialog", { name: "#01 · Estrela" }));
    const pesagens = within(detalhe.getByRole("region", { name: "Pesagens" }));
    expect(await pesagens.findByText("18/06/2026")).toBeInTheDocument();
    await user.click(pesagens.getByRole("button", { name: "Registrar pesagem" }));
    const modal = within(await screen.findByRole("dialog", { name: "Registrar pesagem" }));
    await user.type(modal.getByLabelText("Peso"), "490,5");
    await user.type(modal.getByLabelText("Observação (opcional)"), "Após o pasto");
    await user.click(modal.getByRole("button", { name: "Registrar pesagem" }));

    expect(
      await screen.findByText("Pesagem registrada. O peso atual foi atualizado."),
    ).toBeInTheDocument();
    expect(registrarPesagem).toHaveBeenCalledWith(
      expect.any(String),
      "lote-safra-24",
      expect.any(Number),
      { data_pesagem: hojeIso(), peso_kg: "490.5", observacao: "Após o pasto" },
    );
  });

  it("peso zero é recusado antes de ir à API", async () => {
    const { user } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=01");

    const detalhe = within(await screen.findByRole("dialog", { name: "#01 · Estrela" }));
    await user.click(
      within(detalhe.getByRole("region", { name: "Pesagens" })).getByRole("button", {
        name: "Registrar pesagem",
      }),
    );
    const modal = within(await screen.findByRole("dialog", { name: "Registrar pesagem" }));
    await user.type(modal.getByLabelText("Peso"), "0");
    await user.click(modal.getByRole("button", { name: "Registrar pesagem" }));

    expect(modal.getByText("Informe um peso maior que zero, em kg.")).toBeInTheDocument();
    expect(registrarPesagem).not.toHaveBeenCalled();
  });

  it("recusa da API aparece no modal e a pesagem não é registrada", async () => {
    vi.mocked(registrarPesagem).mockRejectedValueOnce(
      new ApiError("A data da pesagem não pode ser futura.", 422),
    );
    const { user } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=01");

    const detalhe = within(await screen.findByRole("dialog", { name: "#01 · Estrela" }));
    await user.click(
      within(detalhe.getByRole("region", { name: "Pesagens" })).getByRole("button", {
        name: "Registrar pesagem",
      }),
    );
    const modal = within(await screen.findByRole("dialog", { name: "Registrar pesagem" }));
    await user.type(modal.getByLabelText("Peso"), "490");
    await user.click(modal.getByRole("button", { name: "Registrar pesagem" }));

    expect(await modal.findByRole("alert")).toHaveTextContent("A data da pesagem não pode ser futura.");
    expect(screen.queryByText("Pesagem registrada. O peso atual foi atualizado.")).not.toBeInTheDocument();
  });

  it("exclui uma pesagem e recarrega a lista", async () => {
    const { user } = await abrir("lote-safra-24", "Lote Safra 24", "?aba=animais&animal=01");

    const detalhe = within(await screen.findByRole("dialog", { name: "#01 · Estrela" }));
    const pesagens = within(detalhe.getByRole("region", { name: "Pesagens" }));
    await user.click(await pesagens.findByRole("button", { name: "Excluir a pesagem de 18/06/2026" }));

    expect(await screen.findByText("Pesagem excluída. O peso atual foi atualizado.")).toBeInTheDocument();
    expect(excluirPesagem).toHaveBeenCalledWith(expect.any(String), "lote-safra-24", expect.any(Number), 2);
    await waitFor(() => expect(listarPesagens).toHaveBeenCalledTimes(2));
  });
});

describe("Detalhe do lote: movimentações e histórico (A4: RF07)", () => {
  async function abrirMovimentacoes(slug: string, nome: string) {
    const view = await abrir(slug, nome, "?aba=movimentacoes");
    await screen.findByText(/não levam custo/i);
    return view;
  }

  it("lista a formação e as baixas vindas da API", async () => {
    await abrirMovimentacoes("lote-descarte-22", "Lote Descarte 22");

    expect(listarMovimentacoes).toHaveBeenCalledWith("baixada", "lote-descarte-22");
    expect(await screen.findByText("Formação do lote · 5 animais")).toBeInTheDocument();
    expect(screen.getByText("Baixa por descarte")).toBeInTheDocument();
    expect(screen.getByText(/lançado por Ana Batista/)).toBeInTheDocument();
  });

  it("registra uma entrada com custo e confirma pela API", async () => {
    const { user } = await abrirMovimentacoes("lote-bezerros-sul", "Lote Bezerros Sul");

    await user.click(await screen.findByRole("button", { name: /entrada de animais/i }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Entrada de animais" }));
    await user.click(dialogo.getByLabelText("Custo de aquisição (opcional)"));
    await user.paste("5.200,00");
    await user.click(dialogo.getByRole("button", { name: "Salvar entrada" }));

    await waitFor(() => expect(registrarEntrada).toHaveBeenCalled());
    expect(registrarEntrada).toHaveBeenCalledWith("baixada", "lote-bezerros-sul", {
      data_movimentacao: hojeIso(),
      quantidade: 5,
      custo_aquisicao: "5200.00",
      observacao: null,
    });
    expect(await screen.findByText("5 animais criados no lote.")).toBeInTheDocument();
  });

  it("entrada com dados de cada animal grava os dados nos animais criados", async () => {
    vi.mocked(registrarEntrada).mockResolvedValueOnce({
      id: 902,
      tipo: "entrada",
      data_movimentacao: hojeIso(),
      quantidade: 5,
      custo_aquisicao: "0.00",
      custo_perdido: "0.00",
      observacao: null,
      estornada_em: null,
      autor: "João Batista",
      animais: [1, 2, 3, 4, 5],
      criado_em: "2026-11-20T12:00:00Z",
    });
    const { user } = await abrirMovimentacoes("lote-bezerros-sul", "Lote Bezerros Sul");

    await user.click(await screen.findByRole("button", { name: /entrada de animais/i }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Entrada de animais" }));
    await user.click(dialogo.getByRole("radio", { name: /dados de cada animal/i }));
    const brincos = dialogo.getAllByLabelText("Brinco");
    expect(brincos).toHaveLength(5);
    await user.click(brincos[0]);
    await user.paste("777");
    await user.click(dialogo.getByRole("button", { name: "Salvar entrada" }));

    await waitFor(() => expect(editarAnimal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(editarAnimal).mock.calls[0][3]).toMatchObject({ brinco: "777" });
    expect(await screen.findByText("5 animais criados no lote.")).toBeInTheDocument();
  });

  it("entrada não existe para animal individual", async () => {
    await abrirMovimentacoes("boi-047", "Boi 047");

    expect(screen.queryByRole("button", { name: /entrada de animais/i })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /baixa de animal/i })).toBeInTheDocument();
  });

  it("baixa sem dados individuais escolhe os animais pela ordem de cadastro", async () => {
    const { user } = await abrirMovimentacoes("lote-bezerros-sul", "Lote Bezerros Sul");

    await user.click(await screen.findByRole("button", { name: /baixa de animais/i }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Baixa de animais" }));
    expect(dialogo.getByText(/pela ordem de cadastro/i)).toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Registrar baixa" }));

    await waitFor(() => expect(registrarBaixa).toHaveBeenCalled());
    expect(registrarBaixa).toHaveBeenCalledWith("baixada", "lote-bezerros-sul", {
      tipo: "morte",
      data_movimentacao: hojeIso(),
      quantidade: 1,
      animais: null,
      observacao: null,
    });
    expect(await screen.findByText(/baixa registrada/i)).toBeInTheDocument();
  });

  it("baixa de lote com dados individuais pede a escolha dos animais (RN32)", async () => {
    const { user } = await abrirMovimentacoes("lote-safra-24", "Lote Safra 24");

    await user.click(await screen.findByRole("button", { name: /baixa de animais/i }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Baixa de animais" }));
    expect(dialogo.getByText("0 de 1 selecionados")).toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Registrar baixa" }));
    expect(registrarBaixa).not.toHaveBeenCalled();
    expect(await dialogo.findByRole("alert")).toHaveTextContent(/selecione exatamente 1 animal/i);

    await user.click(dialogo.getAllByRole("checkbox")[0]);
    await user.click(dialogo.getByRole("button", { name: "Registrar baixa" }));

    await waitFor(() => expect(registrarBaixa).toHaveBeenCalled());
    const dados = vi.mocked(registrarBaixa).mock.calls[0][2];
    expect(dados.animais).toHaveLength(1);
  });

  it("a recusa da API aparece no campo e a baixa não some do formulário", async () => {
    vi.mocked(registrarBaixa).mockRejectedValueOnce(
      new ApiError("Na data desta baixa o registro tinha só 3 cabeças.", 422, "data_movimentacao"),
    );
    const { user } = await abrirMovimentacoes("lote-bezerros-sul", "Lote Bezerros Sul");

    await user.click(await screen.findByRole("button", { name: /baixa de animais/i }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Baixa de animais" }));
    await user.click(dialogo.getByRole("button", { name: "Registrar baixa" }));

    expect(await dialogo.findByText(/tinha só 3 cabeças/i)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Baixa de animais" })).toBeInTheDocument();
  });

  it("estorna a baixa e avisa que os animais voltaram ao saldo (RN34)", async () => {
    const { user } = await abrirMovimentacoes("lote-descarte-22", "Lote Descarte 22");

    await user.click(await screen.findByRole("button", { name: /estornar baixa/i }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Estornar esta baixa?" }));
    await user.click(dialogo.getByRole("button", { name: "Estornar baixa" }));

    await waitFor(() => expect(estornarMovimentacao).toHaveBeenCalledWith("baixada", "lote-descarte-22", 1));
    expect(await screen.findByText("Baixa estornada. Os animais voltaram ao saldo.")).toBeInTheDocument();
  });

  it("o histórico reúne formação, baixa e status vindos da API, com filtro por tipo", async () => {
    const { user } = await abrir("lote-descarte-22", "Lote Descarte 22", "?aba=historico");

    expect(await screen.findByText("Lote formado com 5 animais")).toBeInTheDocument();
    expect(screen.getByText("Baixa por descarte · 5 animais")).toBeInTheDocument();
    expect(screen.getByText(/encerrado: todos os animais saíram por baixa/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Tipo"), "Baixas");
    expect(screen.queryByText("Lote formado com 5 animais")).not.toBeInTheDocument();
    expect(screen.getByText("Baixa por descarte · 5 animais")).toBeInTheDocument();
  });
});

describe("Detalhe do lote: correções com justificativa (A13: RN05)", () => {
  it("lote vendido lista as correções da API com os valores de antes", async () => {
    vi.mocked(listarCorrecoes).mockResolvedValueOnce([
      {
        id: 1,
        entidade: "venda",
        entidade_id: 2320260603,
        acao: "edicao",
        justificativa: "Preço do romaneio lançado errado",
        autor: "João Batista",
        criado_em: "2026-11-19T12:00:00Z",
        valores_anteriores: { preco_arroba: "298.00", quantidade: 19 },
      },
    ]);
    await abrir("lote-recria-23", "Lote Recria 23");

    expect(listarCorrecoes).toHaveBeenCalledWith("baixada", "lote-recria-23");
    const secao = within(
      (await screen.findByRole("heading", { name: "Correções com justificativa" })).closest(
        "section",
      ) as HTMLElement,
    );
    expect(secao.getByText("Venda · Edição")).toBeInTheDocument();
    expect(secao.getByText(/19\/11\/2026 · por joão batista/i)).toBeInTheDocument();
    expect(secao.getByText("“Preço do romaneio lançado errado”")).toBeInTheDocument();
    expect(secao.getByText("Preço da @ antes").nextSibling).toHaveTextContent("R$ 298,00");
    expect(screen.getByText(/abra o custo ou a venda e use corrigir com justificativa/i)).toBeInTheDocument();
  });

  it("lote com saldo e sem correções não mostra a seção", async () => {
    await abrir("lote-safra-24", "Lote Safra 24");

    await vi.waitFor(() => expect(listarCorrecoes).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Correções com justificativa" })).not.toBeInTheDocument();
  });
});

describe("Detalhe do lote: ajuda do comparativo com a cotação", () => {
  it.each([
    ["Cotação de referência", "É o preço da arroba no mercado hoje."],
    ["Custo por arroba", "É quanto o lote custou, em média, para cada arroba"],
    ["Ponto de equilíbrio do saldo", "É o menor preço de arroba que você pode aceitar"],
    ["status da cotação", "Compara a cotação de referência com o seu ponto de equilíbrio."],
  ])("o botão de %s abre o Como calculamos com texto e exemplo", async (rotulo, texto) => {
    const { user } = await abrir("lote-safra-24", "Lote Safra 24");

    await user.click(await screen.findByRole("button", { name: `Como calculamos: ${rotulo}` }));

    const dialogo = within(await screen.findByRole("dialog", { name: "Como calculamos" }));
    expect(dialogo.getByText(new RegExp(texto.replace(/[()]/g, "\\$&")))).toBeInTheDocument();
    expect(dialogo.getByText("Exemplo prático")).toBeInTheDocument();
  });
});
