/**
 * Rascunho da compra guardado no aparelho (RNF10, A14).
 *
 * Fica no localStorage, por propriedade. Guarda só os dados digitados: a foto da nota não
 * entra (é grande e fica na memória da tela), então a compra retomada segue sem foto.
 */
export type RascunhoDaCompra<N = unknown, I = unknown> = {
  salvoEm: string
  etapa: number
  teveFoto: boolean
  nota: N
  itens: I[]
}

const chave = (propriedadeId: string) => `moschos:rascunho-compra:${propriedadeId}`

export function lerRascunho<N, I>(propriedadeId: string): RascunhoDaCompra<N, I> | null {
  try {
    const texto = localStorage.getItem(chave(propriedadeId))
    if (!texto) return null
    const dados = JSON.parse(texto) as RascunhoDaCompra<N, I>
    return Array.isArray(dados.itens) && dados.nota && typeof dados.etapa === 'number' ? dados : null
  } catch {
    return null
  }
}

export function guardarRascunho<N, I>(propriedadeId: string, rascunho: RascunhoDaCompra<N, I>) {
  try {
    localStorage.setItem(chave(propriedadeId), JSON.stringify(rascunho))
  } catch {
    // Sem espaço ou armazenamento bloqueado: a compra segue, só não há rascunho.
  }
}

export function apagarRascunho(propriedadeId: string) {
  try {
    localStorage.removeItem(chave(propriedadeId))
  } catch {
    // Nada a fazer.
  }
}
