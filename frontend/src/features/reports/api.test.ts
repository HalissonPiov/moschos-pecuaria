import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/reports/api");
const { baixarRelatorio, obterRelatorio } = await import("./api");
const { intervaloDoPeriodo } = await import("./model");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adaptador dos relatórios (RF30)", () => {
  it("consulta a prévia com tipo, período e registro, sem formato", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ linhas: [] }));

    await obterRelatorio("12", { tipo: "custos", de: "2026-01-01", ate: "2026-12-08", registro_id: 7 });

    expect(fetchMock.mock.calls[0][0]).toBe(
      "/properties/12/reports?tipo=custos&de=2026-01-01&ate=2026-12-08&registro_id=7",
    );
  });

  it("baixa o arquivo pedindo o formato", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("a;b"));

    const arquivo = await baixarRelatorio("12", { tipo: "margens", de: "2026-01-01", ate: "2026-12-08" }, "pdf");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "/properties/12/reports?tipo=margens&de=2026-01-01&ate=2026-12-08&formato=pdf",
    );
    expect(await arquivo.text()).toBe("a;b");
  });
});

describe("períodos do relatório", () => {
  it.each([
    ["Este ano", { de: "2026-01-01", ate: "2026-12-08" }],
    ["Últimos 12 meses", { de: "2025-12-09", ate: "2026-12-08" }],
    ["Ano passado", { de: "2025-01-01", ate: "2025-12-31" }],
    ["Desde o início", { de: "2017-01-01", ate: "2026-12-08" }],
  ] as const)("%s", (periodo, esperado) => {
    expect(intervaloDoPeriodo(periodo, "2026-12-08")).toEqual(esperado);
  });
});
