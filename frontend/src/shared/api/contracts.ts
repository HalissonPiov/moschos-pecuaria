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
  peso_medio_kg: string | null;
  /** Com custos, vendas ou movimentações: só pode ser inativado (RN04). */
  tem_vinculos: boolean;
  criado_em: string;
  /** Aquisição + custos realizados não estornados (RN16). */
  custo_acumulado: string;
  /** Custo que saiu com as vendas não estornadas (RN17). */
  custo_alocado: string;
  /** Custo do saldo ÷ cabeças no saldo; null sem saldo. */
  custo_por_cabeca: string | null;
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
  observacao: string | null;
  situacao: SituacaoAnimal;
};

export type CustoPorCategoriaApi = { categoria: string; valor: string };

export type RegistroDetalheApi = RegistroApi & {
  animais: AnimalApi[];
  /** Custo de aquisição da formação e das entradas. */
  aquisicao: string;
  /** RF18: custos que entram no acumulado, por categoria, sem a aquisição. */
  custos_por_categoria: CustoPorCategoriaApi[];
};

export type DadosDoAnimalApi = {
  nome?: string;
  brinco?: string;
  sexo?: Sexo | null;
  raca?: string;
  cor?: string;
  data_nascimento?: string | null;
  nascimento_estimado?: boolean;
  observacao?: string;
};

export type DadosDoRegistroApi = {
  identificacao: string;
  data_formacao: string;
  origem: OrigemRegistro;
  custo_aquisicao: string;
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

export type CustoApi = {
  id: number;
  descricao: string;
  valor: string;
  data_compra: string;
  categoria_id: number;
  categoria: string;
  fornecedor: string | null;
  registro_id: number;
  registro: string;
  autor: string | null;
  nota_fiscal_id: number | null;
  estornado_em: string | null;
  criado_em: string;
  /** Lote vendido: o custo fica somente leitura (RN05). */
  bloqueado: boolean;
};

export type ItemDaCompraApi = {
  registro_id: number;
  categoria_id: number;
  descricao: string;
  valor: string;
};

/** RN08: uma compra com um ou mais itens; cada item vira um custo no seu registro. */
export type CompraApi = {
  fornecedor: string | null;
  data_compra: string;
  itens: ItemDaCompraApi[];
};

export type EdicaoDeCustoApi = { descricao: string; valor: string; categoria_id: number };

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
};

export type EdicaoDeNotaApi = { fornecedor: string; numero_documento: string | null };
