import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CAMINHOS_DA_API, ROTAS_DA_API } from "./rotasDaApi";

const daApi = new RegExp(ROTAS_DA_API);

describe("caminhos da API no proxy (ADR 0001)", () => {
  it.each(["/auth/login", "/auth/refresh", "/properties", "/properties/12/records?incluir_inativos=true", "/health", "/health/db", "/docs", "/openapi.json"])(
    "%s vai para a API",
    (caminho) => {
      expect(daApi.test(caminho)).toBe(true);
    },
  );

  it.each(["/", "/entrar", "/entrar?saiu=1", "/propriedades", "/fazenda/12/rebanho", "/authors", "/healthy", "/api/v1/health", "/assets/index.js"])(
    "%s fica com o app",
    (caminho) => {
      expect(daApi.test(caminho)).toBe(false);
    },
  );

  it("o Nginx do Docker encaminha os mesmos caminhos", () => {
    const nginx = readFileSync(path.resolve(__dirname, "../../../nginx.conf"), "utf-8");

    expect(nginx).toContain(`location ~ ^/(${CAMINHOS_DA_API.join("|")})(/|$)`);
  });
});
