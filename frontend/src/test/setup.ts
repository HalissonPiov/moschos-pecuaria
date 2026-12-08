import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Com a suíte em paralelo e o cache frio, abrir uma rota pode passar de 1 s (o padrão).
configure({ asyncUtilTimeout: 5000 });

// As telas falam com a API só pelos adaptadores das features; nos testes eles são falsos.
vi.mock("@/features/auth/api", async () => (await import("./fakes")).fakeAuthApi());
vi.mock("@/features/properties/api", async () => (await import("./fakes")).fakePropertiesApi());
vi.mock("@/features/herd/api", async () => (await import("./fakes")).fakeHerdApi());
vi.mock("@/features/costs/api", async () => (await import("./fakes")).fakeCostsApi());
vi.mock("@/features/sales/api", async () => (await import("./fakes")).fakeSalesApi());
vi.mock("@/features/market/api", async () => (await import("./fakes")).fakeMarketApi());
vi.mock("@/features/reports/api", async () => (await import("./fakes")).fakeReportsApi());
vi.mock("@/features/dashboard/api", async () => (await import("./fakes")).fakeDashboardApi());

// O jsdom não implementa estas APIs de navegador usadas pelo Motion e pelas telas.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

class ObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
globalThis.ResizeObserver ??= ObserverStub as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??= ObserverStub as unknown as typeof IntersectionObserver;
window.scrollTo = () => {};
// Fotos das notas: o jsdom não cria endereços locais de arquivos.
URL.createObjectURL ??= () => "blob:foto-de-teste";
URL.revokeObjectURL ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

afterEach(() => {
  cleanup();
});
