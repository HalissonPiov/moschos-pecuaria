import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderRoute } from "@/test/renderRoute";
import { comRecursos } from "@/test/recursos";
import { sair } from "@/features/auth/api";
import { baixarRelatorio, obterRelatorio } from "@/features/reports/api";
import { hojeIso } from "@/features/herd/model";
import { relatorioDemo } from "@/test/fakes";
import { ApiError } from "@/shared/api/client";
import { alterarParametros, editarPropriedade } from "@/features/properties/api";

const configuracoes = "/fazenda/baixada/configuracoes";

async function abrirConfiguracoes(path = configuracoes) {
  const view = renderRoute(path);
  await screen.findByRole("heading", { level: 1, name: "Configurações" });
  return view;
}

function secao(nome: string) {
  return screen.getByRole("region", { name: nome });
}

describe("Configurações · v1.0 (pacote 3)", () => {
  it("só mostra as seções já integradas", async () => {
    await abrirConfiguracoes();
    const nav = screen.getByRole("navigation", { name: "Seções de Configurações" });

    expect(within(nav).getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Sua conta",
      "Propriedade ativa",
      "Parâmetros",
      "Relatórios",
      "Como calculamos",
      "Em breve",
    ]);
    for (const oculta of ["Cadastros", "Membros e convites"]) {
      expect(screen.queryByRole("region", { name: oculta })).not.toBeInTheDocument();
    }
  });

  it("Sua conta mostra o usuário da sessão, sem troca de senha nem edição de perfil", async () => {
    await abrirConfiguracoes();
    const conta = secao("Sua conta");

    expect(conta).toHaveTextContent("João Batista");
    expect(conta).toHaveTextContent("joao@fazendadabaixada.com.br");
    expect(within(conta).queryByText("Trocar senha")).not.toBeInTheDocument();
    expect(within(conta).queryByLabelText("Editar perfil")).not.toBeInTheDocument();
  });

  it("Propriedade ativa mostra titular e termo, sem alterar titular nem inativar (A5)", async () => {
    await abrirConfiguracoes();
    const propriedade = secao("Propriedade ativa");

    expect(propriedade).toHaveTextContent("Titular: João Batista e Maria Aparecida Batista");
    expect(within(propriedade).queryByRole("button", { name: "Alterar titular" })).not.toBeInTheDocument();
    expect(within(propriedade).queryByText("Inativar propriedade")).not.toBeInTheDocument();
  });

  it("editar os dados da propriedade ativa grava na API e atualiza a tela", async () => {
    const { user } = await abrirConfiguracoes();
    const propriedade = secao("Propriedade ativa");

    await user.click(within(propriedade).getByRole("button", { name: /fazenda da baixada/i }));
    const modal = within(await screen.findByRole("dialog", { name: "Editar dados da propriedade" }));
    await user.clear(modal.getByLabelText("Município"));
    await user.type(modal.getByLabelText("Município"), "Ponte Nova");
    await user.click(modal.getByRole("button", { name: "Salvar alterações" }));

    expect(editarPropriedade).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({ nome: "Fazenda da Baixada", municipio: "Ponte Nova", area_hectares: "70.00" }),
    );
    expect(await within(secao("Propriedade ativa")).findByText(/ponte nova\/mg · 70 ha/i)).toBeInTheDocument();
  });

  it("Sair encerra a sessão", async () => {
    const { user, pathname } = await abrirConfiguracoes();

    await user.click(within(secao("Sua conta")).getByRole("button", { name: /sair/i }));

    expect(await screen.findByRole("heading", { name: /entre na sua fazenda/i })).toBeInTheDocument();
    expect(pathname()).toBe("/entrar");
    expect(sair).toHaveBeenCalledTimes(1);
  });
});

describe("Configurações · parâmetros e termo", () => {

  it("mostra os parâmetros padrão da propriedade", async () => {
    await abrirConfiguracoes();
    const parametros = secao("Parâmetros da propriedade");

    expect(within(parametros).getByLabelText("Rendimento de carcaça padrão (%)")).toHaveValue("50");
    expect(within(parametros).getByLabelText("Praça padrão de cotação")).toHaveValue("Minas Gerais");
    expect(within(parametros).getByLabelText("Dias de aviso antes do vencimento")).toHaveValue("7");
  });

  it("valida o rendimento entre 1 e 100 e os dias de aviso entre 0 e 90", async () => {
    const { user } = await abrirConfiguracoes();
    const parametros = secao("Parâmetros da propriedade");
    const rendimento = within(parametros).getByLabelText("Rendimento de carcaça padrão (%)");
    const dias = within(parametros).getByLabelText("Dias de aviso antes do vencimento");
    const salvar = within(parametros).getByRole("button", { name: "Salvar parâmetros" });

    await user.clear(rendimento);
    await user.type(rendimento, "101");
    await user.clear(dias);
    await user.type(dias, "91");
    await user.click(salvar);
    expect(rendimento).toHaveAccessibleDescription(/informe um rendimento entre 1% e 100%/i);
    expect(dias).toHaveAccessibleDescription(/número inteiro de dias entre 0 e 90/i);
    expect(alterarParametros).not.toHaveBeenCalled();

    await user.clear(rendimento);
    await user.type(rendimento, "0");
    await user.click(salvar);
    expect(rendimento).toHaveAccessibleDescription(/informe um rendimento entre 1% e 100%/i);

    await user.clear(rendimento);
    await user.type(rendimento, "100");
    await user.clear(dias);
    await user.type(dias, "10");
    await user.click(salvar);
    expect(alterarParametros).toHaveBeenCalledWith("baixada", {
      rendimento_carcaca_pct: "100.00",
      praca_padrao: "Minas Gerais",
      dias_alerta_vencimento: 10,
    });
    expect(
      await screen.findByText("Parâmetros da propriedade atualizados. Vendas já registradas não mudam."),
    ).toBeInTheDocument();
    expect(rendimento).not.toHaveAccessibleDescription();
  });

  it("a praça pode ser outra, digitada, e não pode ficar vazia", async () => {
    const { user } = await abrirConfiguracoes();
    const parametros = secao("Parâmetros da propriedade");
    const praca = within(parametros).getByLabelText("Praça padrão de cotação");
    const salvar = within(parametros).getByRole("button", { name: "Salvar parâmetros" });

    await user.clear(praca);
    await user.click(salvar);
    expect(praca).toHaveAccessibleDescription(/informe a praça/i);

    await user.type(praca, "Triângulo Mineiro");
    await user.click(salvar);
    expect(alterarParametros).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({ praca_padrao: "Triângulo Mineiro" }),
    );
  });

  it("mostra o papel, a data e a versão do termo aceito", async () => {
    await abrirConfiguracoes();
    const propriedade = secao("Propriedade ativa");

    expect(propriedade).toHaveTextContent("Seu papel: Proprietário");
    expect(propriedade).toHaveTextContent("Termo aceito em 18/01/2024 (versão 1.0)");
    expect(within(propriedade).getByRole("button", { name: "Ver termo" })).toBeInTheDocument();
  });
});

describe("Configurações · cadastros e em breve", () => {
  comRecursos("cadastrosDaPropriedade");

  it("tem abas de pastos, fornecedores, compradores e categorias", async () => {
    const { user } = await abrirConfiguracoes();
    const cadastros = secao("Cadastros");
    const abas = within(cadastros).getByRole("group", { name: "Tipo de cadastro" });

    expect(cadastros).toHaveTextContent("Piquete da Serra");
    await user.click(within(abas).getByRole("button", { name: "Fornecedores" }));
    expect(cadastros).toHaveTextContent("Agropecuária Ponte Nova");
    await user.click(within(abas).getByRole("button", { name: "Categorias" }));
    expect(cadastros).toHaveTextContent("Locação de pasto");
    await user.click(within(abas).getByRole("button", { name: "Compradores" }));
    expect(cadastros).toHaveTextContent("Frigorífico União");
    expect(cadastros).toHaveTextContent("José Carlos");
  });

  it("só exclui cadastro sem vínculo; com vínculo, inativa", async () => {
    const { user } = await abrirConfiguracoes(`${configuracoes}?cadastro=comprador`);
    const cadastros = secao("Cadastros");

    expect(within(cadastros).getByRole("button", { name: "Inativar Frigorífico União" })).toBeInTheDocument();
    await user.click(within(cadastros).getByRole("button", { name: "Excluir José Carlos" }));

    const excluir = await screen.findByRole("dialog", { name: "Excluir cadastro?" });
    await user.click(within(excluir).getByRole("button", { name: "Excluir" }));

    expect(await screen.findByText("José Carlos excluído.")).toBeInTheDocument();
    expect(cadastros).not.toHaveTextContent("José Carlos");
  });

  it("não aceita dois cadastros com o mesmo nome", async () => {
    const { user } = await abrirConfiguracoes(`${configuracoes}?cadastro=comprador`);

    await user.click(within(secao("Cadastros")).getByRole("button", { name: "Adicionar comprador" }));
    const form = await screen.findByRole("dialog", { name: "Adicionar comprador" });
    await user.type(within(form).getByLabelText("Nome"), "frigorífico união");
    await user.click(within(form).getByRole("button", { name: "Salvar" }));

    expect(within(form).getByLabelText("Nome")).toHaveAccessibleDescription(
      /já existe um comprador com este nome/i,
    );
  });

  it("boleto pela linha digitável e convite por e-mail aparecem como \"Em breve\"", async () => {
    await abrirConfiguracoes();

    for (const item of ["Registro de boleto pela linha digitável", "Convite por e-mail"]) {
      const linha = screen.getByText(item).closest("li")!;
      expect(within(linha).getByText("Em breve")).toBeInTheDocument();
    }
  });
});

describe("Configurações · membros e convites", () => {
  comRecursos("gestaoDeMembros");

  it("o proprietário remove um gestor e o último membro fica protegido", async () => {
    const { user } = await abrirConfiguracoes();
    const membros = secao("Membros e convites");

    expect(membros).toHaveTextContent("João Batista Você");
    expect(membros).toHaveTextContent("Proprietário");
    expect(membros).toHaveTextContent("ana@fazendadabaixada.com.br · Gestor");

    await user.click(within(membros).getByRole("button", { name: "Remover Ana Batista" }));
    const remover = await screen.findByRole("dialog", { name: "Remover membro?" });
    await user.click(within(remover).getByRole("button", { name: "Remover membro" }));

    expect(await screen.findByText("Ana Batista foi removido da propriedade.")).toBeInTheDocument();
    for (const sair of within(membros).getAllByRole("button", { name: "Sair desta propriedade" })) {
      expect(sair).toBeDisabled();
    }
    expect(
      within(membros).getAllByText("A propriedade precisa de pelo menos um membro.").length,
    ).toBeGreaterThan(0);
  });

  it("gestor não remove o proprietário e vê o motivo", async () => {
    await abrirConfiguracoes("/fazenda/cedro-alto/configuracoes");
    const membros = secao("Membros e convites");

    expect(within(membros).getByRole("button", { name: "Remover Lúcia Andrade" })).toBeDisabled();
    expect(membros).toHaveTextContent("Só o proprietário pode remover membros.");
    for (const sair of within(membros).getAllByRole("button", { name: "Sair desta propriedade" })) {
      expect(sair).toBeEnabled();
    }
  });

  it("convite: escolhe papel e validade, mostra o link uma vez e permite copiar e enviar", async () => {
    const { user } = await abrirConfiguracoes();
    const copiar = vi.spyOn(navigator.clipboard, "writeText");

    await user.click(screen.getByRole("button", { name: "Convidar pessoa" }));
    let convite = await screen.findByRole("dialog", { name: "Convidar pessoa" });
    await user.selectOptions(within(convite).getByLabelText("Papel"), "Proprietário");
    await user.selectOptions(within(convite).getByLabelText("Validade"), "30");
    await user.click(within(convite).getByRole("button", { name: "Gerar link de uso único" }));

    expect(convite).toHaveTextContent("por segurança, este link não aparece de novo");
    const link = within(convite).getByText(/\/convite\/baixada-proprietario-30d-/).textContent!;

    await user.click(within(convite).getByRole("button", { name: "Copiar link" }));
    expect(copiar).toHaveBeenCalledWith(link);
    expect(await screen.findByText("Link copiado.")).toBeInTheDocument();

    const whatsapp = within(convite).getByRole("link", { name: "Enviar pelo WhatsApp" });
    expect(whatsapp.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(decodeURIComponent(whatsapp.getAttribute("href")!)).toContain(link);

    await user.click(within(convite).getByRole("button", { name: "Fechar" }));
    expect(secao("Membros e convites")).toHaveTextContent("Proprietário · Pendente");

    await user.click(screen.getByRole("button", { name: "Convidar pessoa" }));
    convite = await screen.findByRole("dialog", { name: "Convidar pessoa" });
    expect(within(convite).queryByText(link)).not.toBeInTheDocument();
    expect(within(convite).getByRole("button", { name: "Gerar link de uso único" })).toBeInTheDocument();
  });

  it("revoga um convite pendente", async () => {
    const { user } = await abrirConfiguracoes();
    const membros = secao("Membros e convites");

    expect(membros).toHaveTextContent("Gestor · Pendente");
    await user.click(within(membros).getByRole("button", { name: "Revogar" }));
    const revogar = await screen.findByRole("dialog", { name: "Revogar convite?" });
    await user.click(within(revogar).getByRole("button", { name: "Revogar" }));

    expect(await screen.findByText("Convite revogado.")).toBeInTheDocument();
    expect(membros).toHaveTextContent("Nenhum convite pendente.");
    expect(membros).toHaveTextContent("Gestor · Revogado");
  });
});

describe("Configurações · relatórios (RF30)", () => {
  it("mostra a prévia do relatório de custos com os totais, vinda da API", async () => {
    await abrirConfiguracoes();
    const relatorios = secao("Relatórios");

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
    const { user } = await abrirConfiguracoes();
    const relatorios = secao("Relatórios");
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
    const { user } = await abrirConfiguracoes();
    const relatorios = secao("Relatórios");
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
    await abrirConfiguracoes();
    const relatorios = secao("Relatórios");

    expect(await within(relatorios).findByText("Nenhum dado neste período")).toBeInTheDocument();
    expect(within(relatorios).queryByRole("table")).not.toBeInTheDocument();
    expect(within(relatorios).getByRole("button", { name: "Baixar CSV" })).toBeDisabled();
  });

  it("falha na API permite tentar de novo", async () => {
    vi.mocked(obterRelatorio).mockRejectedValueOnce(new ApiError("Sem conexão", 0));
    const { user } = await abrirConfiguracoes();
    const relatorios = secao("Relatórios");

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
    await abrirConfiguracoes();

    expect(await within(secao("Relatórios")).findByRole("alert")).toHaveTextContent(
      "A data inicial não pode ser depois da final.",
    );
  });
});
