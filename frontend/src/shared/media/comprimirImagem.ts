/**
 * Redução da foto da nota no navegador, antes do envio (RNF07, ADR 0006).
 * A foto do celular costuma ter 3 a 8 MB; reduzida, fica com algumas centenas de KB e
 * continua legível.
 */

/** Maior lado da imagem enviada, em pixels. */
export const LADO_MAXIMO = 1600;
const QUALIDADE = 0.82;
const TIPOS_ACEITOS = ["image/jpeg", "image/png", "image/webp"];

/** Novas dimensões, mantendo a proporção; imagens pequenas não aumentam. */
export function dimensoesReduzidas(largura: number, altura: number, maximo = LADO_MAXIMO) {
  const escala = Math.min(1, maximo / Math.max(largura, altura));
  return { largura: Math.round(largura * escala), altura: Math.round(altura * escala) };
}

export function tipoAceito(arquivo: Blob) {
  return TIPOS_ACEITOS.includes(arquivo.type);
}

/**
 * Reduz para JPEG. Se o navegador não conseguir (formato não suportado ou falta de memória),
 * devolve o original, desde que seja um tipo aceito pela API.
 */
export async function comprimirImagem(arquivo: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(arquivo);
    const { largura, altura } = dimensoesReduzidas(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = largura;
    canvas.height = altura;
    const contexto = canvas.getContext("2d");
    if (!contexto) throw new Error("sem canvas");
    contexto.drawImage(bitmap, 0, 0, largura, altura);
    bitmap.close();
    const reduzida = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", QUALIDADE),
    );
    if (reduzida && reduzida.size < arquivo.size) return reduzida;
  } catch {
    // Segue com o original, se a API aceitar o tipo.
  }
  if (tipoAceito(arquivo)) return arquivo;
  throw new Error("Escolha uma foto em JPEG, PNG ou WebP.");
}
