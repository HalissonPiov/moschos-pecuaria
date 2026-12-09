/**
 * Contratos de fronteira: cada feature deve expor aqui somente os tipos que
 * trafegam pela API. Tipos de formulário e estado de tela ficam na feature.
 */
export type ApiHealth = { status: "ok" };

export type PageResult<T> = {
  items: T[];
  total: number;
};

// Acesso (RF01, ADR 0001) -----------------------------------------------------------

export type Usuario = { id: number; nome: string; email: string };

export type Sessao = {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  usuario: Usuario;
};

export type CadastroDeConta = { nome: string; email: string; senha: string };
export type Credenciais = { email: string; senha: string };

// Propriedades (RF32, RF33, RN35, RN36) -----------------------------------------------

export type PapelPropriedade = "proprietario" | "gestor";
export type Titularidade = "confirmada" | "declarada_por_gestor";

/** Valores decimais chegam como texto ("70.00") para não perder precisão. */
export type PropriedadeApi = {
  id: number;
  nome: string;
  municipio: string | null;
  uf: string | null;
  area_hectares: string | null;
  titular_nome: string;
  titularidade: Titularidade;
  papel: PapelPropriedade;
  aceite_declaracao_em: string;
  versao_termo: string;
  rendimento_carcaca_pct: string;
  praca_padrao: string;
  dias_alerta_vencimento: number;
  /** Há foto de capa; ela vem de GET /properties/{id}/cover, com o token. */
  tem_capa: boolean;
};

/** Nome, município, UF e área; o titular muda com a gestão de membros (A5). */
export type DadosDaPropriedadeApi = {
  nome: string;
  municipio: string;
  uf: string;
  area_hectares: string | null;
};

export type PropriedadeCriadaApi = PropriedadeApi & { categorias_criadas: string[] };

export type NovaPropriedadeApi = {
  nome: string;
  municipio: string;
  uf: string;
  area_hectares: string | null;
  titular_nome: string;
  papel: PapelPropriedade;
  aceite_termo: true;
  versao_termo: string;
};

// Rebanho (RF03, RF04, RF05, RN01 a RN04, RN06, ADR 0003) -------------------------------

export type ModoRegistro = "individual" | "lote";
export type OrigemRegistro = "nascimento" | "aquisicao";
export type SituacaoProducao = "em_producao" | "pronto_para_venda";
/** Status exibido: só a situação de produção é gravada; o resto vem do saldo (ADR 0003). */
export type StatusRegistro =
  | SituacaoProducao
  | "parcialmente_vendido"
  | "vendido"
  | "encerrado";
export type Sexo = "macho" | "femea";
export type SituacaoAnimal = "em_estoque" | "vendido" | "baixado_morte" | "baixado_descarte";

export type RegistroApi = {
  id: number;
  identificacao: string;
  modo_registro: ModoRegistro;
  origem: OrigemRegistro;
  data_formacao: string;
  custo_aquisicao: string;
  situacao_producao: SituacaoProducao;
  status: StatusRegistro;
  ativo: boolean;
  cabecas_total: number;
  saldo: number;
  tem_venda: boolean;
  racas: string[];
  /** RF06: pastos dos animais em estoque. */
  pastos: string[];
  /** RF06: observações do lote ou animal (texto livre, até 1000 caracteres). */
  observacao: string | null;
  peso_medio_kg: string | null;
  /** Com custos, vendas ou movimentações: só pode ser inativado (RN04). */
  tem_vinculos: boolean;
  criado_em: string;
  /** Aquisição + custos realizados não estornados (RN16). */
  custo_acumulado: string;
  /** Custo que saiu com as vendas não estornadas (RN17). */
  custo_alocado: string;
  /** RF07: custo das cabeças que morreram (baixas por morte não estornadas). */
  perda_por_mortes: string;
  /** Custo do saldo ÷ cabeças no saldo; null sem saldo. */
  custo_por_cabeca: string | null;
  /** Soma das receitas das vendas não estornadas (RN19). */
  receita: string;
  /** RN20 e RN23; null sem venda. */
  margem_bruta: string | null;
  /** RN21 e RN23; null sem venda. */
  margem_liquida: string | null;
  /** RN23: há venda e ainda há saldo. */
  margem_parcial: boolean;
  /** Rendimento de carcaça da propriedade (ADR 0007). */
  rendimento_pct: string;
  /** RN18: arrobas estimadas do saldo; null sem peso informado. */
  arrobas_saldo: string | null;
  /** RN24. */
  custo_por_arroba_saldo: string | null;
  /** RN25, sem as despesas de venda. */
  ponto_de_equilibrio_saldo: string | null;
  /** RF27: cotação de referência menos o equilíbrio do saldo; null sem um dos dois. */
  diferenca_cotacao: string | null;
  /** RN28: a cotação de referência está abaixo do equilíbrio do saldo. */
  abaixo_do_equilibrio: boolean;
};

export type AnimalApi = {
  id: number;
  ordem: number;
  nome: string | null;
  brinco: string | null;
  sexo: Sexo | null;
  raca: string | null;
  cor: string | null;
  data_nascimento: string | null;
  nascimento_estimado: boolean;
  peso_inicial_kg: string | null;
  /** A última pesagem (RF08) ou, sem ela, o peso inicial. */
  peso_atual_kg: string | null;
  pasto_id: number | null;
  observacao: string | null;
  situacao: SituacaoAnimal;
};

/** RF08: uma pesagem do animal. */
export type PesagemApi = {
  id: number;
  data_pesagem: string;
  peso_kg: string;
  observacao: string | null;
};

export type NovaPesagemApi = {
  data_pesagem: string;
  peso_kg: string;
  observacao: string | null;
};

export type CustoPorCategoriaApi = { categoria: string; valor: string };

export type RegistroDetalheApi = RegistroApi & {
  animais: AnimalApi[];
  /** Custo de aquisição da formação e das entradas. */
  aquisicao: string;
  /** RF18: custos que entram no acumulado, por categoria, sem a aquisição. */
  custos_por_categoria: CustoPorCategoriaApi[];
  /** Guia de Trânsito Animal anexada no cadastro, se houver. */
  gta?: GtaApi | null;
};

/** GTA anexada (imagem, PDF ou XML): o arquivo vem pela rota /gta do registro ou da venda. */
export type GtaApi = { nome: string; tipo: string };

// Movimentações: entradas e baixas (RF07, RN03, RN34) -------------------------------------

export type TipoMovimentacaoApi = "entrada" | "baixa_morte" | "baixa_descarte";

export type MovimentacaoApi = {
  id: number;
  tipo: TipoMovimentacaoApi;
  data_movimentacao: string;
  quantidade: number;
  /** Só na entrada. */
  custo_aquisicao: string;
  /** Só na baixa por morte: o custo que ficou perdido. */
  custo_perdido: string;
  observacao: string | null;
  estornada_em: string | null;
  autor: string | null;
  /** Ordem no registro dos animais ligados (vazio na baixa estornada). */
  animais: number[];
  criado_em: string;
};

export type NovaEntradaApi = {
  data_movimentacao: string;
  quantidade: number;
  custo_aquisicao: string;
  observacao: string | null;
};

export type NovaBaixaApi = {
  tipo: "morte" | "descarte";
  data_movimentacao: string;
  quantidade: number;
  /** RN32: ids dos animais, quando o lote tem dados individuais e a baixa é parcial. */
  animais: number[] | null;
  observacao: string | null;
};

export type DadosDoAnimalApi = {
  nome?: string;
  brinco?: string;
  sexo?: Sexo | null;
  raca?: string;
  cor?: string;
  data_nascimento?: string | null;
  nascimento_estimado?: boolean;
  pasto_id?: number | null;
  observacao?: string;
};

/** RF06: edição dos dados individuais de um animal (substitui todos os campos). */
export type DadosDoAnimalEditadoApi = {
  nome: string;
  brinco: string;
  sexo: Sexo | null;
  raca: string;
  cor: string;
  data_nascimento: string | null;
  nascimento_estimado: boolean;
  peso_inicial_kg: string | null;
  pasto_id: number | null;
  observacao: string;
};

/** RF06: só os campos enviados mudam, em todos os animais da lista. */
export type AnimaisEmMassaApi = {
  animais: number[];
  sexo?: Sexo;
  raca?: string;
  cor?: string;
  pasto_id?: number;
};

/** RF06: pasto da propriedade. */
export type PastoApi = {
  id: number;
  nome: string;
  area_hectares: string | null;
  ativo: boolean;
  /** Animais em estoque neste pasto. */
  animais: number;
  /** Já teve animais: só pode ser inativado. */
  tem_historico: boolean;
};

export type DadosDoRegistroApi = {
  identificacao: string;
  data_formacao: string;
  origem: OrigemRegistro;
  custo_aquisicao: string;
  observacao?: string;
};

export type NovoRegistroApi = DadosDoRegistroApi & {
  modo_registro: ModoRegistro;
  quantidade: number;
  peso_inicial_kg: string | null;
  animal?: DadosDoAnimalApi;
};

// Custos (RF10, RF11, RF16, RF18, RN05, RN07 a RN10) -------------------------------------

export type CategoriaApi = {
  id: number;
  nome: string;
  sugerida: boolean;
  ativa: boolean;
  /** Custos realizados e não estornados com esta categoria. */
  lancamentos: number;
};

export type FornecedorApi = { id: number; nome: string };

/** RF12: descrição e categoria do último lançamento do fornecedor. */
export type SugestaoDoFornecedorApi = { descricao: string; categoria_id: number; categoria: string };

export type CustoApi = {
  id: number;
  /** Previsto não entra no custo acumulado; realizado entra (RN11, A6). */
  natureza: NaturezaCusto;
  descricao: string;
  valor: string;
  /** Realizado: data da compra; previsto: data esperada. */
  data_compra: string;
  categoria_id: number;
  categoria: string;
  fornecedor: string | null;
  registro_id: number;
  registro: string;
  autor: string | null;
  nota_fiscal_id: number | null;
  /** RF15 (A2); null quando não foi informada (custos de antes do A2). */
  situacao_pagamento: SituacaoPagamento | null;
  data_vencimento: string | null;
  data_pagamento: string | null;
  estornado_em: string | null;
  criado_em: string;
  /** Lote vendido: o custo fica somente leitura (RN05). */
  bloqueado: boolean;
  /** Recorrência de onde o custo veio (RF13, A7). */
  recorrencia_id: number | null;
  periodicidade: PeriodicidadeApi | null;
  /** Só no previsto: o "encerrado" é o último de uma recorrência encerrada (A7). */
  situacao_previsto: SituacaoDoPrevisto | null;
};

export type NaturezaCusto = "previsto" | "realizado";

export type SituacaoDoPrevisto = "pendente" | "pulado" | "cancelado" | "encerrado";

export type PeriodicidadeApi =
  | "semanal"
  | "quinzenal"
  | "mensal"
  | "bimestral"
  | "trimestral"
  | "semestral"
  | "anual";

export type SituacaoPagamento = "a_pagar" | "pago";

/** RF15: "a_pagar" com vencimento ou "pago" (sem data, vale a da compra). */
export type PagamentoApi = {
  situacao: SituacaoPagamento;
  data_vencimento?: string | null;
  data_pagamento?: string | null;
};

export type ItemDaCompraApi = {
  registro_id: number;
  categoria_id: number;
  descricao: string;
  valor: string;
  pagamento?: PagamentoApi | null;
  /** RF13 (A7): sem a próxima data, vale a da compra mais um período. */
  recorrencia?: { periodicidade: PeriodicidadeApi; proxima_data?: string | null } | null;
};

/** RN08: uma compra com um ou mais itens; cada item vira um custo no seu registro. */
export type CompraApi = {
  fornecedor: string | null;
  data_compra: string;
  itens: ItemDaCompraApi[];
  /** RN05 (A13): item para registro vendido por inteiro. */
  justificativa?: string | null;
};

export type EdicaoDeCustoApi = {
  descricao: string;
  valor: string;
  categoria_id: number;
  /** RN05 (A13): obrigatória em registro vendido por inteiro. */
  justificativa?: string | null;
};

// Custos previstos (RF14, RN11; A6) ---------------------------------------------------

/** Compra que ainda não ocorreu: a data prevista é futura (RN11). */
export type NovoPrevistoApi = {
  registro_id: number;
  categoria_id: number;
  descricao: string;
  valor: string;
  data_prevista: string;
  fornecedor?: string | null;
  /** RF13 (A7): o previsto é o primeiro de uma recorrência. */
  periodicidade?: PeriodicidadeApi | null;
};

export type EdicaoDePrevistoApi = {
  descricao: string;
  valor: string;
  categoria_id: number;
  data_prevista: string;
};

/** Valor e data efetivos (RN11) e a situação de pagamento (RF15). */
export type ConfirmacaoApi = { valor: string; data_compra: string; pagamento: PagamentoApi };

/** O previsto pulado e o seguinte, gerado na próxima data (RN14). */
export type PuloApi = { pulado: CustoApi; seguinte: CustoApi };

// Recorrências (RF13, RN14; A7) -------------------------------------------------------

export type RecorrenciaApi = {
  id: number;
  descricao: string;
  valor: string;
  periodicidade: PeriodicidadeApi;
  /** Data do previsto pendente, ou do próximo a gerar. */
  proxima_data: string;
  ativa: boolean;
  encerrada_em: string | null;
  categoria_id: number;
  categoria: string;
  fornecedor: string | null;
  registro_id: number;
  registro: string;
  previsto_id: number | null;
};

export type EdicaoDeRecorrenciaApi = { valor: string; periodicidade: PeriodicidadeApi };

// Projeção de saídas (RF19; A8) -------------------------------------------------------

/** "estimado": próxima ocorrência de uma recorrência ativa, calculada e não gravada. */
export type TipoDeSaida = "previsto" | "a_pagar" | "estimado";

export type SaidaApi = {
  tipo: TipoDeSaida;
  descricao: string;
  valor: string;
  /** Data esperada ou, no a pagar, o vencimento. */
  data: string;
  /** Primeiro dia do mês em que a saída entra. */
  mes: string;
  /** Passou da data e continua pendente: entra no mês corrente. */
  atrasada: boolean;
  registro_id: number;
  registro: string;
  categoria: string;
  custo_id: number | null;
  recorrencia_id: number | null;
  periodicidade: PeriodicidadeApi | null;
};

export type MesDaProjecaoApi = {
  mes: string;
  previsto: string;
  a_pagar: string;
  estimado: string;
  total: string;
};

export type ProjecaoApi = { total: string; meses: MesDaProjecaoApi[]; saidas: SaidaApi[] };

// Notas fiscais com foto (RF09, RN08, RNF06, ADR 0006) -------------------------------

export type NotaApi = {
  id: number;
  fornecedor: string;
  numero_documento: string | null;
  data_compra: string;
  valor_total: string;
  autor: string | null;
  lancamentos_ativos: number;
  /** Soma dos lançamentos não estornados. */
  soma_lancamentos: string;
  /** Total da nota menos a soma (RN08: só avisa). */
  diferenca: string;
  criado_em: string;
};

export type NotaCriadaApi = NotaApi & { custos: CustoApi[] };

/** Dados da compra com nota; a foto vai no mesmo envio, como arquivo. */
export type NovaNotaApi = {
  fornecedor: string;
  numero_documento: string | null;
  data_compra: string;
  valor_total: string;
  itens: ItemDaCompraApi[];
  /** RN05 (A13): item para registro vendido por inteiro. */
  justificativa?: string | null;
};

export type EdicaoDeNotaApi = { fornecedor: string; numero_documento: string | null };

// Vendas e margens (RF20 a RF23, RN17 a RN25, RN32) ----------------------------------

export type VendaApi = {
  id: number;
  registro_id: number;
  registro: string;
  data_venda: string;
  quantidade: number;
  comprador: string | null;
  peso_vivo_kg: string | null;
  arrobas_carcaca_informadas: string | null;
  rendimento_pct: string | null;
  arrobas: string;
  preco_arroba: string;
  receita: string;
  custo_alocado: string;
  custo_por_cabeca: string;
  margem_bruta: string;
  despesas: string;
  despesas_descricao: string | null;
  margem_liquida: string;
  custo_por_arroba: string;
  ponto_de_equilibrio: string;
  /** Ordem dos animais vendidos no registro (RN32). */
  animais: number[];
  autor: string | null;
  observacao: string | null;
  estornada_em: string | null;
  /** RF22: cabeças no registro logo depois desta venda; null se estornada. */
  saldo_apos: number | null;
  criado_em: string;
  /** Guia de Trânsito Animal da venda, se anexada. */
  gta?: GtaApi | null;
};

/** RF20 e RF21: peso vivo (convertido pelo rendimento) ou arrobas de carcaça, um dos dois. */
export type NovaVendaApi = {
  data_venda: string;
  quantidade: number;
  preco_arroba: string;
  peso_vivo_kg: string | null;
  arrobas_carcaca: string | null;
  rendimento_pct: string | null;
  comprador: string | null;
  despesas: string;
  despesas_descricao: string | null;
  observacao: string | null;
  /** RN05 (A13): obrigatória para corrigir a venda de registro todo vendido. */
  justificativa?: string | null;
  /** RN32 manual (A3): ids dos animais vendidos; sem a lista saem os primeiros do cadastro. */
  animais?: number[];
};

export type CompradorApi = { id: number; nome: string };

// Correção justificada (RN05; A13) ----------------------------------------------------

export type CorrecaoApi = {
  id: number;
  entidade: "custo" | "venda";
  entidade_id: number;
  acao: "lancamento" | "edicao" | "estorno";
  justificativa: string;
  autor: string | null;
  criado_em: string;
  /** Valores de antes da correção; null no lançamento de um custo novo. */
  valores_anteriores: Record<string, string | number | null> | null;
};

// Simulação de venda (RF28, RN29; A10) ------------------------------------------------

export type NovaSimulacaoApi = {
  quantidade: number;
  preco_arroba: string;
  data_venda: string;
  peso_vivo_kg: string | null;
  arrobas_carcaca?: string | null;
  rendimento_pct: string | null;
  /** Despesas em reais (frete, taxas). */
  despesas: string;
  /** Despesas em % da receita (comissão). */
  despesas_pct: string;
};

/** RN29: estimativa; nada é gravado. */
export type SimulacaoApi = {
  estimativa: true;
  registro_id: number;
  registro: string;
  saldo: number;
  quantidade: number;
  data_venda: string;
  arrobas: string;
  rendimento_pct: string | null;
  preco_arroba: string;
  receita: string;
  /** Previstos e ocorrências estimadas das recorrências até a data (A6 a A8). */
  custo_previsto: string;
  previstos: number;
  custo_alocado: string;
  custo_por_cabeca: string;
  despesas: string;
  margem_bruta: string;
  margem_liquida: string;
  custo_por_arroba: string;
  ponto_de_equilibrio: string;
};

// Mercado (RF25, RF27, RN26, RN27) -------------------------------------------

export type CotacaoApi = {
  id: number;
  data_cotacao: string;
  praca: string;
  /** Região dentro da praça; null é a cotação geral. */
  sub_praca: string | null;
  valor_arroba: string;
  fonte: string;
  criado_em: string;
};

export type NovaCotacaoApi = {
  data_cotacao: string;
  praca: string;
  sub_praca: string | null;
  valor_arroba: string;
  fonte: string;
  /** RN26: confirma a troca da cotação da mesma data, praça, sub-praça e fonte. */
  substituir?: boolean;
};

export type CotacaoRegistradaApi = CotacaoApi & { substituida: boolean };

export type ReferenciaApi = {
  /** Praça configurada na propriedade (RN27). */
  praca: string;
  cotacao: CotacaoApi | null;
  dias: number | null;
  /** Mais de 7 dias (RN27). */
  desatualizada: boolean;
};

// Painel de resumo (RF30) ------------------------------------------------------

export type ResumoApi = {
  cabecas_em_estoque: number;
  registros_com_saldo: number;
  registros_por_status: Record<StatusRegistro, number>;
  /** Do dia 1 do mês corrente até hoje; só o que entra no acumulado (RN16). */
  custos_do_mes: { inicio: string; total: string; quantidade: number };
  /** Dos registros com saldo (RN16). */
  custo_acumulado: string;
  /** Das vendas não estornadas (RN21); null sem venda. */
  margem_liquida: string | null;
  /** RN23: há venda em registro que ainda tem saldo. */
  margem_parcial: boolean;
  /** RF18 nos registros com saldo, sem a aquisição. */
  custos_por_categoria: { categoria: string; valor: string }[];
  /** RN13: dias de aviso da propriedade. */
  dias_de_aviso: number;
  /** A pagar que vencem dentro dos dias de aviso, e os vencidos (A2). */
  vencimentos: VencimentoApi[];
  /** Previstos dos próximos 30 dias e os que já esperam confirmação (A6). */
  previstos: PrevistoDoResumoApi[];
};

export type PrevistoDoResumoApi = {
  custo_id: number;
  descricao: string;
  categoria: string;
  registro: string;
  valor: string;
  data_prevista: string;
  /** Chegou a data: espera a confirmação do produtor. */
  a_confirmar: boolean;
};

export type VencimentoApi = {
  custo_id: number;
  descricao: string;
  registro: string;
  valor: string;
  data_vencimento: string;
  /** Negativo quando já venceu. */
  dias_para_vencer: number;
};

/** A2: parâmetros da propriedade (RN13, RN18, RN27). */
export type ParametrosApi = {
  rendimento_carcaca_pct: string;
  praca_padrao: string;
  dias_alerta_vencimento: number;
};

// Relatórios de custos e margens por registro e por período (RF30) -------------------------

export type TipoRelatorioApi = "custos" | "margens";

export type ColunaRelatorioApi = {
  chave: string;
  rotulo: string;
  formato: "texto" | "inteiro" | "dinheiro";
};

export type RelatorioApi = {
  tipo: TipoRelatorioApi;
  titulo: string;
  de: string;
  ate: string;
  colunas: ColunaRelatorioApi[];
  /** Dinheiro vem como texto com 2 casas ("10500.00"); inteiros como número. */
  linhas: Record<string, string | number | null>[];
  totais: Record<string, string | number | null>;
};

export type ConsultaRelatorioApi = {
  tipo: TipoRelatorioApi;
  de: string;
  ate: string;
  registro_id?: number;
};
