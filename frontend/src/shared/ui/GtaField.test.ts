import { describe, expect, it } from "vitest";
import { GTA_MAX_BYTES, problemaDaGta } from "@/shared/ui/GtaField";

const arquivo = (nome: string, bytes = 10) => new File([new Uint8Array(bytes)], nome);

describe("GTA: arquivos aceitos (imagem, PDF ou XML, até 8 MB)", () => {
  it.each(["gta.pdf", "GTA.PDF", "gta.xml", "foto.jpg", "foto.jpeg", "foto.png", "foto.webp"])(
    "aceita %s",
    (nome) => expect(problemaDaGta(arquivo(nome))).toBeNull(),
  );

  it("recusa outros tipos, arquivo vazio e acima de 8 MB", () => {
    expect(problemaDaGta(arquivo("gta.txt"))).toMatch(/imagem .* PDF .* XML/);
    expect(problemaDaGta(arquivo("planilha.xlsx"))).toMatch(/imagem .* PDF .* XML/);
    expect(problemaDaGta(arquivo("gta.pdf", 0))).toMatch(/vazio/);
    expect(problemaDaGta(arquivo("gta.pdf", GTA_MAX_BYTES + 1))).toMatch(/até 8 MB/);
  });
});
