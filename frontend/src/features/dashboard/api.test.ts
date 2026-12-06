import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/features/dashboard/api");
const { obterResumo } = await import("./api");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adaptador do painel", () => {
  it("busca o resumo da propriedade", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));

    await obterResumo("12");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect([init.method ?? "GET", url]).toEqual(["GET", "/properties/12/summary"]);
  });
});
