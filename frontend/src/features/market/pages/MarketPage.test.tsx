import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/client";
import {
  cotacaoDeReferencia,
  editarCotacao,
  excluirCotacao,
  listarCotacoes,
  registrarCotacao,
} from "@/features/market/api";
import { comRecursos } from "@/test/recursos";
import { renderRoute } from "@/test/renderRoute";

const mercado = "/fazenda/baixada/mercado";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00"));
});
afterEach(() => {
  vi.useRealTimers();
});

async function abrirMercado(path = mercado) {
  const view = renderRoute(path);
  await screen.findByRole("heading", { level: 1, name: "Cotações da arroba" });
  await screen.findAllByText(/Minas Gerais · /);
  return view;
}

async function abrirFormulario(user: ReturnType<typeof renderRoute>["user"]) {
  await user.click(screen.getAllByRole("button", { name: "Registrar cotação" })[0]);
  return screen.findByRole("dialog", { name: "Registrar cotação" });
}

function historico() {
  return screen.getByRole("region", { name: "Cotações registradas" });
}

describe("Mercado · cotações da API (RF25, RN27)", () => {
  it("lista as cotações da propriedade, com a sub-praça e o gráfico (A11)", async () => {
    await abrirMercado("/fazenda/baixada/mercado?historico=Tudo");

    expect(listarCotacoes).toHaveBeenCalledWith("baixada");
    expect(historico()).toHaveTextContent("06/11/2026");
    expect(historico()).toHaveTextContent("Minas Gerais · Escritório local");
    expect(historico()).toHaveTextContent("Minas Gerais › Triângulo Mineiro · Sindicato rural");
    expect(historico()).toHaveTextContent("R$ 318,00 / @");
    expect(within(historico()).getByRole("img", { name: /Histórico das cotações registradas/ })).toBeInTheDocument();
  });

  it("mostra a cotação de referência da praça configurada, com a data e o aviso de desatualizada", async () => {
    await abrirMercado();

    expect(cotacaoDeReferencia).toHaveBeenCalledWith("baixada");
    expect(
      screen.getByText(/Boi gordo · Minas Gerais · R\$ 318,00 \/ @ · registrada em 06\/11\/2026, há 14 dias/),
    ).toBeInTheDocument();
    expect(screen.getByText("Pode estar desatualizada")).toBeInTheDocument();
  });

  it("sem cotação da praça configurada, convida a registrar", async () => {
    vi.mocked(cotacaoDeReferencia).mockResolvedValueOnce({
      praca: "Minas Gerais",
      cotacao: null,
      dias: null,
      desatualizada: false,
    });
    renderRoute(mercado);

    expect(await screen.findByText(/Nenhuma cotação de Minas Gerais registrada/)).toBeInTheDocument();
  });

  it("filtra o histórico pelo período", async () => {
    const { user, router } = await abrirMercado();

    expect(historico()).toHaveTextContent("14/10/2026");
    await user.click(
      within(screen.getByRole("group", { name: "Período das cotações registradas" })).getByRole(
        "button",
        { name: "30 dias" },
      ),
    );

    expect(new URLSearchParams(router.state.location.search).get("historico")).toBe("30 dias");
    expect(historico()).not.toHaveTextContent("14/10/2026");
    expect(historico()).toHaveTextContent("28/10/2026");
  });

  it("falha ao carregar mostra o erro e tenta de novo", async () => {
    vi.mocked(listarCotacoes).mockRejectedValueOnce(new Error("rede"));
    const { user } = renderRoute(mercado);

    await user.click(await screen.findByRole("button", { name: /tentar de novo/i }));

    expect(await within(historico()).findByText("R$ 312,00 / @")).toBeInTheDocument();
  });
});

describe("Mercado · registrar cotação (RF25, RN26)", () => {
  it("registra na API com a praça configurada e recarrega o histórico e a referência", async () => {
    const { user } = await abrirMercado();
    const form = await abrirFormulario(user);

    expect(within(form).getByLabelText("Praça")).toHaveValue("Minas Gerais");
    await user.type(within(form).getByLabelText("Valor da arroba (R$ / @)"), "321,40");
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    expect(registrarCotacao).toHaveBeenCalledWith("baixada", {
      data_cotacao: "2026-11-20",
      praca: "Minas Gerais",
      sub_praca: null,
      valor_arroba: "321.40",
      fonte: "Escritório local",
      substituir: false,
    });
    expect(await screen.findByText("Cotação registrada no histórico.")).toBeInTheDocument();
    expect(listarCotacoes).toHaveBeenCalledTimes(2);
    expect(cotacaoDeReferencia).toHaveBeenCalledTimes(2);
  });

  it("cotação repetida na mesma data, praça e fonte pede para substituir", async () => {
    const { user } = await abrirMercado();
    const form = await abrirFormulario(user);

    fireEvent.change(within(form).getByLabelText("Data"), { target: { value: "2026-11-06" } });
    await user.type(within(form).getByLabelText("Valor da arroba (R$ / @)"), "320,00");
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    const duplicada = await screen.findByRole("dialog", { name: "Cotação já registrada" });
    expect(duplicada).toHaveTextContent(
      "Já existe uma cotação de Minas Gerais em 06/11/2026 pela fonte Escritório local (R$ 318,00 / @)",
    );
    await user.click(within(duplicada).getByRole("button", { name: "Substituir" }));

    expect(registrarCotacao).toHaveBeenLastCalledWith(
      "baixada",
      expect.objectContaining({ data_cotacao: "2026-11-06", valor_arroba: "320.00", substituir: true }),
    );
    expect(await screen.findByText("Cotação substituída pelo novo valor.")).toBeInTheDocument();
  });

  it("registra a cotação de uma sub-praça, sugerindo as já usadas na praça", async () => {
    const { user } = await abrirMercado();
    const form = await abrirFormulario(user);

    expect(
      Array.from(document.querySelectorAll("#quote-sub-markets option")).map((o) => o.getAttribute("value")),
    ).toEqual(["Triângulo Mineiro"]);
    await user.type(within(form).getByLabelText("Sub-praça (opcional)"), "Zona da Mata");
    await user.type(within(form).getByLabelText("Valor da arroba (R$ / @)"), "309,90");
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    expect(registrarCotacao).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({ praca: "Minas Gerais", sub_praca: "Zona da Mata", valor_arroba: "309.90" }),
    );
  });

  it("nova praça vai para a API com o nome digitado", async () => {
    const { user } = await abrirMercado();
    const form = await abrirFormulario(user);

    await user.selectOptions(within(form).getByLabelText("Praça"), "nova");
    await user.type(within(form).getByLabelText("Nome da nova praça"), "Zona da Mata");
    await user.type(within(form).getByLabelText("Valor da arroba (R$ / @)"), "315,50");
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    expect(registrarCotacao).toHaveBeenCalledWith(
      "baixada",
      expect.objectContaining({ praca: "Zona da Mata", valor_arroba: "315.50" }),
    );
  });

  it("exige a fonte, o nome da nova praça e um valor válido", async () => {
    const { user } = await abrirMercado();
    const form = await abrirFormulario(user);

    await user.selectOptions(within(form).getByLabelText("Praça"), "nova");
    await user.type(within(form).getByLabelText("Valor da arroba (R$ / @)"), "abc");
    await user.clear(within(form).getByLabelText("Fonte"));
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    expect(within(form).getByLabelText("Fonte")).toHaveAccessibleDescription(/informe a fonte da cotação/i);
    expect(within(form).getByLabelText("Nome da nova praça")).toHaveAccessibleDescription(
      /informe o nome da nova praça/i,
    );
    expect(within(form).getByLabelText("Valor da arroba (R$ / @)")).toHaveAccessibleDescription(
      /informe um valor válido/i,
    );
    expect(registrarCotacao).not.toHaveBeenCalled();
  });

  it("erro da API aparece no campo, sem fechar", async () => {
    vi.mocked(registrarCotacao).mockRejectedValueOnce(
      new ApiError("A data da cotação não pode ser depois de hoje.", 422, "data_cotacao"),
    );
    const { user } = await abrirMercado();
    const form = await abrirFormulario(user);

    await user.type(within(form).getByLabelText("Valor da arroba (R$ / @)"), "320");
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    expect(await within(form).findByText(/não pode ser depois de hoje/)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Registrar cotação" })).toBeInTheDocument();
  });
});

describe("Mercado · editar e excluir (mudança de 02/12)", () => {
  it("editar abre a cotação preenchida e salva na API", async () => {
    const { user } = await abrirMercado("/fazenda/baixada/mercado?historico=Tudo");

    await user.click(
      screen.getByRole("button", { name: "Editar cotação de Minas Gerais › Triângulo Mineiro em 14/10/2026" }),
    );
    const form = await screen.findByRole("dialog", { name: "Editar cotação" });
    expect(within(form).getByLabelText("Data")).toHaveValue("2026-10-14");
    expect(within(form).getByLabelText("Sub-praça (opcional)")).toHaveValue("Triângulo Mineiro");
    expect(within(form).getByLabelText("Fonte")).toHaveValue("Sindicato rural");
    const valor = within(form).getByLabelText("Valor da arroba (R$ / @)");
    expect(valor).toHaveValue("315,50");
    await user.clear(valor);
    await user.type(valor, "316,00");
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    expect(editarCotacao).toHaveBeenCalledWith("baixada", "1", {
      data_cotacao: "2026-10-14",
      praca: "Minas Gerais",
      sub_praca: "Triângulo Mineiro",
      valor_arroba: "316.00",
      fonte: "Sindicato rural",
      substituir: false,
    });
    expect(await screen.findByText("Cotação atualizada.")).toBeInTheDocument();
    expect(cotacaoDeReferencia).toHaveBeenCalledTimes(2);
  });

  it("editar para a chave de outra cotação pede para substituir", async () => {
    const { user } = await abrirMercado();

    await user.click(screen.getByRole("button", { name: "Editar cotação de Minas Gerais em 28/10/2026" }));
    const form = await screen.findByRole("dialog", { name: "Editar cotação" });
    fireEvent.change(within(form).getByLabelText("Data"), { target: { value: "2026-11-06" } });
    await user.clear(within(form).getByLabelText("Fonte"));
    await user.type(within(form).getByLabelText("Fonte"), "Escritório local");
    await user.click(within(form).getByRole("button", { name: "Salvar cotação" }));

    const duplicada = await screen.findByRole("dialog", { name: "Cotação já registrada" });
    await user.click(within(duplicada).getByRole("button", { name: "Substituir" }));

    expect(editarCotacao).toHaveBeenLastCalledWith("baixada", "2", expect.objectContaining({ substituir: true }));
    expect(await screen.findByText(/cotação atualizada\. a que tinha a mesma data/i)).toBeInTheDocument();
  });

  it("excluir pede confirmação e remove na API", async () => {
    const { user } = await abrirMercado();

    await user.click(screen.getByRole("button", { name: "Excluir cotação de Minas Gerais em 06/11/2026" }));
    const confirmar = await screen.findByRole("dialog", { name: "Excluir cotação?" });
    expect(confirmar).toHaveTextContent("R$ 318,00 / @");
    await user.click(within(confirmar).getByRole("button", { name: "Excluir" }));

    expect(excluirCotacao).toHaveBeenCalledWith("baixada", "3");
    expect(await screen.findByText("Cotação excluída do histórico.")).toBeInTheDocument();
    expect(listarCotacoes).toHaveBeenCalledTimes(2);
  });

  it("manter a cotação não chama a API", async () => {
    const { user } = await abrirMercado();

    await user.click(screen.getByRole("button", { name: "Excluir cotação de Minas Gerais em 06/11/2026" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Excluir cotação?" })).getByRole("button", {
        name: "Manter cotação",
      }),
    );

    expect(excluirCotacao).not.toHaveBeenCalled();
  });
});

describe("Mercado · mapa ilustrativo", () => {
  it("é identificado como dados ilustrativos e não entra nas contas", async () => {
    const { user, router } = await abrirMercado();

    expect(
      screen.getByRole("img", { name: "Mapa do Brasil com cotações ilustrativas por praça" }),
    ).toBeInTheDocument();
    expect(screen.getByText("IMPLEMENTAÇÃO FUTURA · DADOS ILUSTRATIVOS")).toBeInTheDocument();
    expect(screen.getByText("Implementação futura")).toBeInTheDocument();
    // As cotações registradas vêm antes do mapa ilustrativo.
    const registradas = screen.getByRole("heading", { name: "Cotações registradas" });
    const mapa = screen.getByRole("heading", { name: "Preço da arroba por praça" });
    expect(registradas.compareDocumentPosition(mapa) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A10: o atalho leva a cotação de referência ao simulador.
    expect(screen.getByRole("button", { name: /no simulador/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^São Paulo, referência ilustrativa/ }));

    expect(new URLSearchParams(router.state.location.search).get("uf")).toBe("SP");
    expect(screen.getByRole("heading", { name: "São Paulo" })).toBeInTheDocument();
    expect(screen.getByText(/no período · não usada nas contas/)).toBeInTheDocument();
  });
});

describe("Mercado · gráfico (A11, quando ligado)", () => {
  comRecursos("graficoDeCotacoes");

  it("o filtro de período vale para o gráfico e para a lista", async () => {
    const { user } = await abrirMercado("/fazenda/baixada/mercado?historico=Tudo");
    expect(
      within(historico()).getByRole("img", { name: /Triângulo Mineiro, última R\$ 315,50/ }),
    ).toBeInTheDocument();

    await user.click(within(historico()).getByRole("button", { name: "30 dias" }));

    expect(
      within(historico()).getByRole("img", { name: /30 dias: Minas Gerais, última R\$ 318,00/ }),
    ).toBeInTheDocument();
    expect(historico()).not.toHaveTextContent("Triângulo Mineiro");
  });

  it("separa o histórico por praça e sub-praça", async () => {
    await abrirMercado("/fazenda/baixada/mercado?historico=Tudo");

    expect(
      within(historico()).getByRole("img", {
        name: /Minas Gerais › Triângulo Mineiro, última R\$ 315,50 em 14\/10\/2026; Minas Gerais, última R\$ 318,00 em 06\/11\/2026/,
      }),
    ).toBeInTheDocument();
  });
});
