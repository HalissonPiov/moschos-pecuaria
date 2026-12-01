import { describe, expect, it } from "vitest";
import { LADO_MAXIMO, comprimirImagem, dimensoesReduzidas, tipoAceito } from "./comprimirImagem";

describe("redução da foto da nota (RNF07)", () => {
  it.each([
    [4000, 3000, { largura: 1600, altura: 1200 }],
    [3000, 4000, { largura: 1200, altura: 1600 }],
    [1200, 800, { largura: 1200, altura: 800 }],
  ])("%ix%i vira %o, sem passar de %i px", (largura, altura, esperado) => {
    expect(dimensoesReduzidas(largura, altura)).toEqual(esperado);
    expect(Math.max(esperado.largura, esperado.altura)).toBeLessThanOrEqual(LADO_MAXIMO);
  });

  it("aceita só JPEG, PNG e WebP", () => {
    expect(tipoAceito(new Blob([], { type: "image/jpeg" }))).toBe(true);
    expect(tipoAceito(new Blob([], { type: "image/webp" }))).toBe(true);
    expect(tipoAceito(new Blob([], { type: "image/heic" }))).toBe(false);
    expect(tipoAceito(new Blob([], { type: "application/pdf" }))).toBe(false);
  });

  it("sem como reduzir no navegador, envia o original se o tipo for aceito", async () => {
    const foto = new Blob(["foto"], { type: "image/png" });

    await expect(comprimirImagem(foto)).resolves.toBe(foto);
  });

  it("sem como reduzir, recusa um tipo que a API não aceita", async () => {
    await expect(comprimirImagem(new Blob(["x"], { type: "application/pdf" }))).rejects.toThrow(
      /jpeg, png ou webp/i,
    );
  });
});
