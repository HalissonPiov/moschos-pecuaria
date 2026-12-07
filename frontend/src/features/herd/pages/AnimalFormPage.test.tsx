import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import {
  alterarAtivo,
  cadastrarRegistro,
  definirAtributos,
  editarAnimaisEmMassa,
  editarRegistro,
  listarPastos,
  excluirRegistro,
  obterRegistro,
} from "@/features/herd/api";
import { demoParaRegistro } from "@/test/fakes";
import { getRecord } from "@/shared/demo/data";
import { renderRoute } from "@/test/renderRoute";

const rebanho = "/fazenda/baixada/rebanho";
type Usuario = ReturnType<typeof renderRoute>["user"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00"));
});
afterEach(() => {
  vi.useRealTimers();
});

async function abrirNovo(query = "") {
  const view = renderRoute(`${rebanho}/novo${query}`);
  await screen.findByRole("heading", { level: 1, name: /cadastrar no rebanho/i });
  return view;
}

/** Preenche de uma vez (clicar e colar), como nos testes da tela de acesso. */
async function preencher(user: Usuario, campo: HTMLElement, texto: string) {
  await user.click(campo);
  await user.paste(texto);
}

function passos() {
  return within(screen.getByRole("list", { name: /^etapa/i }))
    .getAllByRole("listitem")
    .map((item) => item.querySelector("b")?.textContent);
}

/** O registro criado ou editado, como a API devolve, para a tela de detalhe abrir. */
function registroSalvo(dados: Partial<ReturnType<typeof demoParaRegistro>> = {}) {
  return { ...demoParaRegistro(getRecord("lote-bezerros-sul")!), id: "novo-registro", ...dados };
}

describe("Cadastro no rebanho (RF03, RN01)", () => {
  it("começa em lote com 10 cabeças, em quatro passos, e leva o passo para a URL", async () => {
    const { user, router } = await abrirNovo();

    expect(screen.getByRole("radio", { name: /um lote de animais/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByLabelText("Quantas cabeças?")).toHaveValue("10");
    // Características livres (A3); documentos e anotações (M4 e M5) ficam fora da v1.0.
    expect(passos()).toEqual(["Como acompanha", "Dados", "Detalhes", "Revisar"]);

    await user.click(screen.getByRole("button", { name: "Continuar" }));

    expect(await screen.findByRole("heading", { name: /dados do registro/i })).toBeInTheDocument();
    expect(new URLSearchParams(router.state.location.search).get("passo")).toBe("2");
  });

  it("lote com menos de 2 cabeças não avança", async () => {
    const { user, router } = await abrirNovo();

    const quantidade = screen.getByLabelText("Quantas cabeças?");
    await user.clear(quantidade);
    await user.type(quantidade, "1");
    await user.click(screen.getByRole("button", { name: "Continuar" }));

    expect(screen.getByText(/um lote precisa ter pelo menos 2 cabeças/i)).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
  });

  it("data de formação não pode ser futura", async () => {
    const { user, router } = await abrirNovo("?passo=2");

    const data = screen.getByLabelText("Data de formação");
    expect(data).toHaveAttribute("max", "2026-11-20");
    fireEvent.change(data, { target: { value: "2026-12-01" } });

    expect(data).toHaveAccessibleDescription(/a data de formação não pode ser futura/i);
    await preencher(user, screen.getByLabelText("Identificação"), "Lote Safra 25");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(new URLSearchParams(router.state.location.search).get("passo")).toBe("2");
  });

  it("custo de aquisição só aparece quando a origem é compra", async () => {
    const { user } = await abrirNovo("?passo=2");

    expect(screen.getByLabelText("Custo de aquisição (opcional)")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /nascimento na propriedade/i }));
    expect(screen.queryByLabelText("Custo de aquisição (opcional)")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^compra/i }));
    expect(screen.getByLabelText("Custo de aquisição (opcional)")).toBeInTheDocument();
  });

  it("o lote preenche raça, sexo e pasto de todos os animais (A3)", async () => {
    await abrirNovo("?passo=2");

    expect(screen.getByLabelText("Peso médio inicial (opcional)")).toBeInTheDocument();
    expect(screen.getByText("Para todos os animais (opcional)")).toBeInTheDocument();
    expect(await screen.findByRole("option", { name: "Piquete da Serra" })).toBeInTheDocument();
  });

  it("depois de criar o lote, aplica os dados de todos os animais e grava as características (A3)", async () => {
    vi.mocked(cadastrarRegistro).mockResolvedValueOnce({
      ...registroSalvo({ identificacao: "Lote Safra 25", cabecas_total: 2, saldo: 2 }),
      animais: [
        { id: 11, ordem: 1 },
        { id: 12, ordem: 2 },
      ] as never,
    });
    vi.mocked(editarAnimaisEmMassa).mockResolvedValueOnce(registroSalvo());
    vi.mocked(definirAtributos).mockResolvedValueOnce(registroSalvo());
    vi.mocked(obterRegistro).mockResolvedValueOnce(registroSalvo());
    const { user } = await abrirNovo();

    const quantidade = screen.getByLabelText("Quantas cabeças?");
    await user.clear(quantidade);
    await user.type(quantidade, "2");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await preencher(user, await screen.findByLabelText("Identificação"), "Lote Safra 25");
    await user.selectOptions(await screen.findByLabelText("Raça"), "Nelore");
    await user.selectOptions(screen.getByLabelText("Pasto"), "Piquete da Serra");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(screen.getByRole("button", { name: "Adicionar característica" }));
    await preencher(user, screen.getByLabelText("Nome"), "Marca");
    await preencher(user, screen.getByLabelText("Valor"), "FB 25");
    await user.click(screen.getByRole("button", { name: "Revisar" }));
    await user.click(await screen.findByRole("button", { name: "Cadastrar lote" }));

    await waitFor(() => expect(cadastrarRegistro).toHaveBeenCalled());
    await waitFor(() => expect(definirAtributos).toHaveBeenCalled());
    expect(editarAnimaisEmMassa).toHaveBeenCalledWith("baixada", "novo-registro", {
      animais: [11, 12],
      raca: "Nelore",
      pasto_id: 1,
    });
    expect(definirAtributos).toHaveBeenCalledWith("baixada", "novo-registro", [
      { nome: "Marca", valor: "FB 25" },
    ]);
  });

  it("sem pastos cadastrados, avisa e abre a criação sem sair do cadastro (A3)", async () => {
    vi.mocked(listarPastos).mockResolvedValueOnce([]);
    const { user } = await abrirNovo("?passo=2");

    const criar = await screen.findByRole("button", { name: "Criar pasto" });
    expect(criar.closest("p")).toHaveTextContent(/nenhum pasto cadastrado/i);
    await user.click(criar);

    expect(await screen.findByRole("dialog", { name: "Pastos" })).toBeInTheDocument();
  });

  it("documentos e anotações continuam fora do passo de detalhes (M4, M5)", async () => {
    await abrirNovo("?passo=3");

    expect(await screen.findByRole("button", { name: "Adicionar característica" })).toBeInTheDocument();
    expect(screen.queryByText("Anexar documento")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Anotações")).not.toBeInTheDocument();
  });

  it("cadastra o lote na API e abre o detalhe com o aviso dos animais criados", async () => {
    vi.mocked(obterRegistro).mockResolvedValueOnce(
      registroSalvo({ identificacao: "Lote Safra 25", cabecas_total: 12, saldo: 12 }),
    );
    const { user, pathname } = await abrirNovo();

    const quantidade = screen.getByLabelText("Quantas cabeças?");
    await user.clear(quantidade);
    await user.type(quantidade, "12");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await preencher(user, await screen.findByLabelText("Identificação"), "Lote Safra 25");
    await preencher(user, screen.getByLabelText("Custo de aquisição (opcional)"), "41.800,00");
    await preencher(user, screen.getByLabelText("Peso médio inicial (opcional)"), "320");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(await screen.findByRole("button", { name: "Revisar" }));

    expect(await screen.findByText("Vamos criar 12 animais neste lote.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cadastrar lote" }));

    expect(cadastrarRegistro).toHaveBeenCalledWith("baixada", {
      identificacao: "Lote Safra 25",
      data_formacao: "2026-11-20",
      origem: "aquisicao",
      custo_aquisicao: "41800.00",
      modo_registro: "lote",
      quantidade: 12,
      peso_inicial_kg: "320.00",
    });
    expect(await screen.findByText("Lote cadastrado. 12 animais criados.")).toBeInTheDocument();
    expect(pathname()).toBe("/fazenda/baixada/rebanho/novo-registro");
  });

  it("um animal envia os dados opcionais dele junto com o cadastro", async () => {
    vi.mocked(obterRegistro).mockResolvedValueOnce(
      registroSalvo({ modo_registro: "individual", cabecas_total: 1, saldo: 1 }),
    );
    const { user } = await abrirNovo("?modo=animal");

    expect(screen.queryByLabelText("Quantas cabeças?")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await preencher(user, await screen.findByLabelText("Identificação"), "Boi 048");
    await user.click(screen.getByRole("radio", { name: /nascimento na propriedade/i }));
    await preencher(user, screen.getByLabelText("Nome"), "Mimoso");
    await preencher(user, screen.getByLabelText("Brinco"), "0048");
    await user.selectOptions(screen.getByLabelText("Sexo"), "Macho");
    await user.selectOptions(screen.getByLabelText("Raça"), "Nelore");
    fireEvent.change(screen.getByLabelText("Data de nascimento"), { target: { value: "2024-04-15" } });
    await user.click(screen.getByRole("checkbox", { name: /data aproximada/i }));
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(await screen.findByRole("button", { name: "Revisar" }));
    await user.click(await screen.findByRole("button", { name: "Cadastrar animal" }));

    expect(cadastrarRegistro).toHaveBeenCalledWith("baixada", {
      identificacao: "Boi 048",
      data_formacao: "2026-11-20",
      origem: "nascimento",
      custo_aquisicao: "0.00",
      modo_registro: "individual",
      quantidade: 1,
      peso_inicial_kg: null,
      animal: {
        nome: "Mimoso",
        brinco: "0048",
        sexo: "macho",
        raca: "Nelore",
        cor: "",
        data_nascimento: "2024-04-15",
        nascimento_estimado: true,
        observacao: "",
        pasto_id: null,
      },
    });
    expect(await screen.findByText("Animal cadastrado.")).toBeInTheDocument();
  });

  it.each([
    ["identificacao", "Identificação", "Já existe um lote ou animal com este nome nesta propriedade."],
    ["brinco", "Brinco", "Este brinco já está em uso nesta propriedade."],
  ])("conflito em %s volta aos dados com o erro no campo", async (campo, rotulo, mensagem) => {
    vi.mocked(cadastrarRegistro).mockRejectedValueOnce(new ApiError(mensagem, 409, campo));
    const { user, router } = await abrirNovo("?modo=animal");

    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await preencher(user, await screen.findByLabelText("Identificação"), "Boi 047");
    await preencher(user, screen.getByLabelText("Brinco"), "0047");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(await screen.findByRole("button", { name: "Revisar" }));
    await user.click(await screen.findByRole("button", { name: "Cadastrar animal" }));

    expect(await screen.findByLabelText(rotulo)).toHaveAccessibleDescription(mensagem);
    expect(new URLSearchParams(router.state.location.search).get("passo")).toBe("2");
  });

  it("erro inesperado mostra um aviso sem a mensagem técnica", async () => {
    vi.mocked(cadastrarRegistro).mockRejectedValueOnce(new ApiError("Internal Server Error", 500));
    const { user } = await abrirNovo();

    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await preencher(user, await screen.findByLabelText("Identificação"), "Lote Safra 25");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(await screen.findByRole("button", { name: "Revisar" }));
    await user.click(await screen.findByRole("button", { name: "Cadastrar lote" }));

    expect(await screen.findByText(/não foi possível salvar agora/i)).toBeInTheDocument();
    expect(screen.queryByText("Internal Server Error")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cadastrar lote" })).toBeEnabled();
  });
});

describe("Edição de registro do rebanho (RF04, RN04)", () => {
  it("carrega o registro e não deixa mudar modo, quantidade nem peso", async () => {
    renderRoute(`${rebanho}/lote-safra-24/editar`);
    await screen.findByRole("heading", { level: 1, name: "Lote Safra 24" });

    expect(obterRegistro).toHaveBeenCalledWith("baixada", "lote-safra-24");
    expect(screen.getByText("EDITAR LOTE")).toBeInTheDocument();
    expect(screen.getByLabelText("Identificação")).toHaveValue("Lote Safra 24");
    expect(screen.getByLabelText("Custo de aquisição (opcional)")).toHaveValue("41.800,00");
    expect(screen.getByText(/o modo e a quantidade não mudam na edição/i)).toBeInTheDocument();
    expect(passos()).toEqual(["Dados", "Detalhes", "Revisar"]);
    expect(screen.queryByLabelText("Quantas cabeças?")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Peso médio inicial (opcional)")).not.toBeInTheDocument();
  });

  it("salva identificação, formação, origem e custo", async () => {
    vi.mocked(obterRegistro)
      .mockResolvedValueOnce(demoParaRegistro(getRecord("lote-bezerros-sul")!))
      .mockResolvedValueOnce(registroSalvo({ id: "lote-bezerros-sul", identificacao: "Bezerros do Sul" }));
    const { user, pathname } = renderRoute(`${rebanho}/lote-bezerros-sul/editar`);
    const nome = await screen.findByLabelText("Identificação");

    await user.clear(nome);
    await preencher(user, nome, "Bezerros do Sul");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(await screen.findByRole("button", { name: "Revisar" }));
    await user.click(await screen.findByRole("button", { name: "Salvar alterações" }));

    expect(editarRegistro).toHaveBeenCalledWith("baixada", "lote-bezerros-sul", {
      identificacao: "Bezerros do Sul",
      data_formacao: "2025-12-12",
      origem: "nascimento",
      custo_aquisicao: "0.00",
    });
    expect(await screen.findByText("Alterações salvas.")).toBeInTheDocument();
    expect(pathname()).toBe("/fazenda/baixada/rebanho/lote-bezerros-sul");
  });

  it("registro com histórico é inativado, não excluído", async () => {
    const { user, pathname } = renderRoute(`${rebanho}/lote-safra-24/editar`);
    await screen.findByRole("heading", { level: 1, name: "Lote Safra 24" });

    expect(screen.queryByRole("button", { name: /excluir/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Inativar lote" }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Inativar Lote Safra 24?" }));
    expect(dialogo.getByText(/são preservados/i)).toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Inativar lote" }));

    expect(alterarAtivo).toHaveBeenCalledWith("baixada", "lote-safra-24", false);
    expect(await screen.findByText("Lote Safra 24 inativado.")).toBeInTheDocument();
    expect(pathname()).toBe("/fazenda/baixada/rebanho");
  });

  it("registro sem custos, vendas nem movimentações pode ser excluído", async () => {
    vi.mocked(obterRegistro).mockResolvedValueOnce(
      registroSalvo({ id: "lote-bezerros-sul", identificacao: "Lote Bezerros Sul", tem_vinculos: false }),
    );
    const { user, pathname } = renderRoute(`${rebanho}/lote-bezerros-sul/editar`);
    await screen.findByRole("heading", { level: 1, name: "Lote Bezerros Sul" });

    await user.click(screen.getByRole("button", { name: "Excluir lote" }));
    const dialogo = within(await screen.findByRole("dialog", { name: "Excluir Lote Bezerros Sul?" }));
    expect(dialogo.getByText(/não pode ser desfeita/i)).toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Excluir lote" }));

    expect(excluirRegistro).toHaveBeenCalledWith("baixada", "lote-bezerros-sul");
    expect(await screen.findByText("Lote Bezerros Sul excluído.")).toBeInTheDocument();
    expect(pathname()).toBe("/fazenda/baixada/rebanho");
  });

  it("lote vendido abre travado, sem a correção justificada (A13)", async () => {
    renderRoute(`${rebanho}/lote-recria-23/editar`);
    await screen.findByRole("heading", { level: 1, name: "Lote Recria 23" });

    expect(screen.getByText(/lote vendido\. os dados estão travados/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Corrigir com justificativa" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Identificação")).not.toBeInTheDocument();
  });

  it("registro de outra propriedade ou inexistente mostra não encontrado", async () => {
    renderRoute(`${rebanho}/nao-existe/editar`);

    expect(
      await screen.findByRole("heading", { name: "Lote ou animal não encontrado" }),
    ).toBeInTheDocument();
  });
});
