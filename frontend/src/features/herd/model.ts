import type {
  AnimalApi,
  PastoApi,
  OrigemRegistro,
  Sexo,
  SituacaoAnimal,
  StatusRegistro,
} from '@/shared/api/contracts'
import type { LivestockRecord, RecordStatus } from '@/shared/demo/data'
import type { AnimalSituation, LotAnimal } from '@/shared/demo/livestock'
import type { Registro, RegistroDetalhe } from '@/features/herd/api'

export const rotuloStatus: Record<StatusRegistro, RecordStatus> = {
  em_producao: 'Em produção',
  pronto_para_venda: 'Pronto para venda',
  parcialmente_vendido: 'Parcialmente vendido',
  vendido: 'Vendido',
  encerrado: 'Encerrado',
}

export const rotuloOrigem: Record<OrigemRegistro, LivestockRecord['origin']> = {
  nascimento: 'Nascimento',
  aquisicao: 'Aquisição',
}

export const rotuloSexo: Record<Sexo, string> = { macho: 'Macho', femea: 'Fêmea' }

export const rotuloSituacao: Record<SituacaoAnimal, AnimalSituation> = {
  em_estoque: 'Em estoque',
  vendido: 'Vendido',
  baixado_morte: 'Baixado (morte)',
  baixado_descarte: 'Baixado (descarte)',
}

/** Data local de hoje em ISO (a data de formação não pode ser futura). */
export function hojeIso(agora: Date = new Date()) {
  const mes = String(agora.getMonth() + 1).padStart(2, '0')
  const dia = String(agora.getDate()).padStart(2, '0')
  return `${agora.getFullYear()}-${mes}-${dia}`
}

/** "2026-10-01" → "01/10/2026". */
export function isoParaBr(iso: string | null) {
  return iso ? iso.split('-').reverse().join('/') : ''
}

/** Aceita "41.800,00", "41800" ou "41800,5". */
export const padraoDecimal = /^(\d{1,3}(\.\d{3})*|\d+)(,\d{1,2})?$/

/** "41.800,00" → "41800.00" (decimal com ponto, como a API espera). */
export function decimalParaApi(texto: string): string {
  return Number(texto.trim().replace(/\./g, '').replace(',', '.')).toFixed(2)
}

/** "41800.00" → "41.800,00" (para preencher o campo na edição). */
export function decimalParaCampo(valor: string): string {
  return Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Idade em anos e meses a partir da data de nascimento; vazio sem data. */
export function idade(nascimento: string | null, hoje = hojeIso()) {
  if (!nascimento) return ''
  const [ano, mes] = nascimento.split('-').map(Number)
  const [anoHoje, mesHoje] = hoje.split('-').map(Number)
  const meses = (anoHoje - ano) * 12 + (mesHoje - mes)
  if (meses < 0) return ''
  const anos = Math.floor(meses / 12)
  const resto = meses % 12
  const partes = [
    anos ? `${anos} ${anos === 1 ? 'ano' : 'anos'}` : '',
    resto ? `${resto} ${resto === 1 ? 'mês' : 'meses'}` : '',
  ]
  return partes.filter(Boolean).join(' e ') || 'menos de 1 mês'
}

/** Raças dos animais em estoque: uma, várias ou nenhuma informada. */
export function descreverRacas(racas: string[]) {
  if (racas.length === 0) return '—'
  if (racas.length === 1) return racas[0]
  return `${racas.length} raças`
}

/**
 * Converte o registro da API para o formato das telas do protótipo.
 * Custos (pacote 5), vendas e margens (pacote 7) e a comparação com a cotação de referência
 * (pacote 8, RF27) vêm da API, assim como pastos e características (A3).
 */
export function paraLivestockRecord(
  registro: Registro | RegistroDetalhe,
  propriedadeId: string,
): LivestockRecord {
  const acumulado = Number(registro.custo_acumulado)
  const alocado = Number(registro.custo_alocado)
  const detalhe = 'custos_por_categoria' in registro ? registro : null
  const aquisicao = detalhe ? Number(detalhe.aquisicao) : Number(registro.custo_aquisicao)
  return {
    slug: registro.id,
    name: registro.identificacao,
    kind: registro.modo_registro === 'lote' ? 'Lote' : 'Individual',
    breed: descreverRacas(registro.racas),
    age: '—',
    pasture: registro.pastos.length === 0 ? '—' : registro.pastos[0],
    balance: registro.saldo,
    original: registro.cabecas_total,
    status: rotuloStatus[registro.status],
    propertyId: propriedadeId as LivestockRecord['propertyId'],
    origin: rotuloOrigem[registro.origem],
    formationDate: isoParaBr(registro.data_formacao),
    pastureCount: registro.pastos.length,
    pastureNames: registro.pastos,
    inactive: !registro.ativo,
    acquisitionCost: aquisicao,
    accumulatedCost: acumulado,
    allocatedCost: alocado,
    deathLoss: Number(registro.perda_por_mortes ?? 0),
    balanceCost: acumulado - alocado,
    costPerHead: registro.custo_por_cabeca === null ? 0 : Number(registro.custo_por_cabeca),
    avgWeightKg: registro.peso_medio_kg === null ? null : Number(registro.peso_medio_kg),
    balanceArrobas: registro.arrobas_saldo === null ? 0 : Number(registro.arrobas_saldo),
    costPerArroba:
      registro.custo_por_arroba_saldo === null ? null : Number(registro.custo_por_arroba_saldo),
    breakEven:
      registro.ponto_de_equilibrio_saldo === null ? null : Number(registro.ponto_de_equilibrio_saldo),
    quoteDifference: registro.diferenca_cotacao === null ? null : Number(registro.diferenca_cotacao),
    hasSale: registro.tem_venda,
    netMargin: registro.margem_liquida === null ? null : Number(registro.margem_liquida),
    marginPartial: registro.margem_parcial,
    locked: registro.status === 'vendido',
    // RF18: a aquisição primeiro, depois as categorias (só no detalhe do registro).
    costsByCategory: detalhe
      ? [
          ...(aquisicao > 0
            ? [{ category: 'Aquisição dos animais', value: aquisicao, kind: 'aquisicao' as const }]
            : []),
          ...detalhe.custos_por_categoria.map((linha) => ({
            category: linha.categoria,
            value: Number(linha.valor),
            kind: 'custo' as const,
          })),
        ]
      : [],
    notes: registro.observacao ?? '',
    documents: [],
    writeOffs: [],
  }
}

/** Animal da API no formato da aba Animais. O peso atual é o da última pesagem (C1) ou o inicial. */
export function paraLotAnimal(animal: AnimalApi, pastos: PastoApi[] = []): LotAnimal {
  const peso = animal.peso_inicial_kg === null ? null : Number(animal.peso_inicial_kg)
  const atual = animal.peso_atual_kg === null ? peso : Number(animal.peso_atual_kg)
  return {
    id: animal.id,
    order: `#${String(animal.ordem).padStart(2, '0')}`,
    name: animal.nome ?? '',
    tag: animal.brinco ?? '',
    sex: animal.sexo ? rotuloSexo[animal.sexo] : '',
    breed: animal.raca ?? '',
    color: animal.cor ?? '',
    birthDate: animal.data_nascimento ?? '',
    approximateDate: animal.nascimento_estimado,
    pasture: pastos.find((pasto) => pasto.id === animal.pasto_id)?.nome ?? '',
    pastureId: animal.pasto_id,
    initialWeight: peso,
    currentWeight: atual,
    note: animal.observacao ?? '',
    situation: rotuloSituacao[animal.situacao],
  }
}

/** Idade média dos animais em estoque que têm data de nascimento; vazio sem nenhuma. */
export function idadeMedia(registro: RegistroDetalhe, hoje = hojeIso()) {
  const nascimentos = registro.animais
    .filter((animal) => animal.situacao === 'em_estoque' && animal.data_nascimento)
    .map((animal) => new Date(`${animal.data_nascimento}T12:00:00`).getTime())
  if (nascimentos.length === 0) return ''
  const media = new Date(nascimentos.reduce((soma, data) => soma + data, 0) / nascimentos.length)
  return idade(hojeIso(media), hoje)
}
