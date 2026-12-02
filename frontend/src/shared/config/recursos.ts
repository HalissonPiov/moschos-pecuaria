/**
 * Funções das telas que ainda não podem aparecer (docs/gestao/escopo.md, seção 5.5).
 *
 * - M1 a M7: dependem de mudança no modelo de dados (divergências entre protótipo e modelo).
 * - Pacotes do núcleo, da Ampliação e dos Complementos ainda não integrados à API.
 * - Funções do protótipo sem requisito: só entram pelo controle de mudanças do escopo.
 *
 * Para ligar uma função, troque false por true no pacote que a integrar. Uma função
 * desligada nunca pode mostrar dados de demonstração (DoD do escopo).
 */
export const recursos = {
  confirmacaoDeEmail: false, // M1
  logoECapaDaPropriedade: false, // M2
  caracteristicasDoLote: false, // M3
  documentosDoLote: false, // M4
  anotacoesDoLote: false, // M5
  corDaCategoria: false, // M6
  telefoneDoUsuario: false, // M7
  graficoDeCotacoes: false, // A11
  parametrosDaPropriedade: false, // A2
  situacaoDePagamento: false, // A2: pago ou a pagar, vencimentos e aba A pagar
  pastos: false, // A3: pastos e filtros por pasto
  edicaoDosAnimais: false, // A3: dados individuais na edição, em massa e seleção
  movimentacoes: false, // A4: movimentações, histórico e atividade recente do lote
  custosPrevistos: false, // A6: Lançar previsto e aba A confirmar
  recorrencia: false, // A7
  projecaoDeSaidas: false, // A8
  filtrosDeCustos: false, // A9: período, fornecedor, pagamento e destino
  sugestaoPorFornecedor: false, // A12
  rascunhoDaCompra: false, // A14: rascunho e aviso de conexão
  correcaoJustificada: false, // A13
  edicaoDeVendas: false, // A1: editar e estornar vendas
  simuladorDeVenda: false, // A10
  ofertasDeCompradores: false, // C2
  gestaoDeMembros: false, // A5: membros, convites, inativar propriedade e alterar titular
  pesagens: false, // C1
  relatorios: false, // C3
  recuperacaoDeSenha: false, // C4
  cadastrosDaPropriedade: false, // categorias (5), pastos (A3), fornecedores e compradores
  edicaoDoPerfil: false, // sem requisito
  edicaoDaPropriedade: false, // sem requisito
  trocaDeSenha: false, // sem requisito
  evolucaoDoCustoMensal: false, // sem requisito: gráfico do Resumo
}

export type Recurso = keyof typeof recursos

export function recursoLigado(recurso: Recurso): boolean {
  return recursos[recurso]
}
