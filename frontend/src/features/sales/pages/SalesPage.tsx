/*
 * Vendas · Registradas · Simulador · Ofertas (Etapa 4, auditoria da Etapa 6).
 *
 * Parâmetros de URL (tudo abre direto por link):
 * - ?aba=registradas|simulador|ofertas          sub-aba (padrão: registradas)
 * - ?busca=texto · ?periodo=30|180|2026 · ?lote=<slug> · ?comprador=<nome> · ?estornadas=1
 *                                               filtros da lista de vendas registradas
 * - ?venda=<id>                                 detalhe da venda (ex.: venda-safra-24-2026-10-28)
 * - ?acao=registrar[&lote=&preco=&qtd=&peso=&comprador=]
 *                                               abre "Registrar venda" já preenchido
 * - ?acao=editar&venda=<id>                     abre a venda para edição (bloqueada em lote vendido)
 * - ?passo=1|2                                  passo do "Registrar venda"
 * Demonstração de estados (sem botões na interface):
 * - ?estado=loading|error|empty                 carregando, erro e vazio da sub-aba atual
 * - ?envio=erro                                 a primeira tentativa de salvar a venda falha
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  Info,
  LoaderCircle,
  Minus,
  Plus,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  X,
} from 'lucide-react'
import { motion } from 'motion/react'
import AppShell from '@/shared/layout/AppShell'
import { ApiError } from '@/shared/api/client'
import type { SimulacaoApi, VendaApi } from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import ReportsSection from '@/features/reports/components/ReportsSection'
import { listarRegistros, obterRegistro, type Registro, type RegistroDetalhe } from '@/features/herd/api'
import { hojeIso, isoParaBr, paraLivestockRecord } from '@/features/herd/model'
import {
  baixarGtaDaVenda,
  editarVenda,
  enviarGtaDaVenda,
  estornarVenda,
  listarCompradores,
  listarVendas,
  registrarVenda,
  removerGtaDaVenda,
  simularVenda,
} from '@/features/sales/api'
import { SavedQuotePicker } from '@/features/sales/components/SavedQuotePicker'
import { cotacaoDeReferencia, listarCotacoes } from '@/features/market/api'
import {
  paraQuoteRow,
  paraReferencia,
  type QuoteRow,
  type Referencia,
} from '@/features/market/model'
import { ordensDosAnimais, paraSaleRecord } from '@/features/sales/model'
import { Button, Field, Modal, StateView, Toast } from '@/shared/ui/UI'
import { GtaField, IconeDaGta, salvarArquivo } from '@/shared/ui/GtaField'
import {
  DEFAULT_YIELD,
  TODAY,
  arrobasFromLiveWeight,
  buyers,
  computeSale,
  daysBetween,
  decimal,
  getRecord,
  money,
  recordsForProperty,
  referenceQuote,
  round2,
  safra24,
  sales,
  type LivestockRecord,
  type SaleRecord,
} from '@/shared/demo/data'
import { propertyNotFoundCopy, useActiveProperty } from '@/shared/routing/navigation'
import {
  CalculationHelp,
  JustificationField,
  MarginLabel,
  ReferenceQuote,
  SoldLockBanner,
  justificationError,
} from '@/shared/ui/BusinessRules'

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

type Fee = { name: string; value: number; mode?: 'R$' | '%' }

export function toIso(br: string) {
  const [day, month, year] = br.split('/')
  return `${year}-${month}-${day}`
}
export function toBr(iso: string) {
  const [year, month, day] = iso.split('-')
  return `${day}/${month}/${year}`
}
export const TODAY_ISO = toIso(TODAY)

function sumFees(fees: Fee[], revenue: number) {
  return round2(
    fees.reduce(
      (total, fee) => total + (fee.mode === '%' ? (revenue * fee.value) / 100 : fee.value),
      0,
    ),
  )
}

function signed(value: number) {
  return `${value < 0 ? '− ' : '+ '}${money(Math.abs(value))}`
}

type SalePrefill = {
  slug?: string
  price?: number
  heads?: number
  liveWeight?: number
  buyer?: string
}

type Offer = {
  id: string
  slug: string
  buyer: string
  date: string
  price: number
  heads: number | null
  note: string
}

const initialOffers: Offer[] = [
  {
    id: 'oferta-1',
    slug: 'lote-safra-24',
    buyer: 'Frigorífico União',
    date: '06/11/2026',
    price: 312,
    heads: 7,
    note: 'Retirada na fazenda',
  },
  {
    id: 'oferta-2',
    slug: 'lote-safra-24',
    buyer: 'José Carlos',
    date: '04/11/2026',
    price: 322,
    heads: 10,
    note: 'Pagamento em 7 dias',
  },
]

const periodOptions = [
  ['', 'Todo o período'],
  ['30', 'Últimos 30 dias'],
  ['180', 'Últimos 6 meses'],
  ['2026', 'Ano de 2026'],
] as const

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

/** Sub-abas visíveis: Simulador (A10) e Ofertas (C2) aparecem quando os pacotes chegarem. */
function salesTabs(): [string, string][] {
  return [
    ['registradas', 'Registradas'],
    ...(recursoLigado('simuladorDeVenda') ? [['simulador', 'Simulador'] as [string, string]] : []),
    ...(recursoLigado('relatorios') ? [['relatorios', 'Relatórios'] as [string, string]] : []),
    ...(recursoLigado('ofertasDeCompradores') ? [['ofertas', 'Ofertas'] as [string, string]] : []),
  ]
}

export default function SalesPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tabs = salesTabs()
  const requested = params.get('aba') || 'registradas'
  const tab = tabs.some(([key]) => key === requested) ? requested : 'registradas'
  const action = params.get('acao')
  const [toast, setToast] = useState<{ message: string; undo?: () => void; tone?: 'error' } | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [offers, setOffers] = useState<Offer[]>(initialOffers)
  const { base, id, found } = useActiveProperty()
  const [load, setLoad] = useState<'loading' | 'error' | 'ready'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [vendas, setVendas] = useState<VendaApi[]>([])
  const [registros, setRegistros] = useState<Registro[]>([])
  const [compradores, setCompradores] = useState<string[]>([])
  const [referencia, setReferencia] = useState<Referencia | undefined>()
  const [cotacoes, setCotacoes] = useState<QuoteRow[]>([])

  useEffect(() => {
    if (!found) return
    let active = true
    setLoad('loading')
    Promise.all([
      listarVendas(id),
      listarRegistros(id),
      listarCompradores(id),
      // Sem a cotação de referência a tela funciona; só não mostra o atalho e o cartão (RN27).
      cotacaoDeReferencia(id).then(paraReferencia, () => undefined),
      // Cotações salvas em Mercado, para o preço da venda; sem elas, o preço começa vazio.
      listarCotacoes(id).then(
        (lista) => lista.map(paraQuoteRow),
        () => [] as QuoteRow[],
      ),
    ])
      .then(([lista, regs, comps, ref, cots]) => {
        if (!active) return
        setVendas(lista)
        setRegistros(regs)
        setCompradores(comps.map((comprador) => comprador.nome))
        setReferencia(ref)
        setCotacoes(cots)
        setLoad('ready')
      })
      .catch(() => active && setLoad('error'))
    return () => {
      active = false
    }
  }, [id, found, attempt])

  // A1: ?acao=editar&venda=<id> abre a venda no mesmo formulário. Venda de registro todo
  // vendido só muda com a correção justificada (RN05, A13); a API confere de novo.
  const vendaEditada =
    action === 'editar'
      ? vendas.find((venda) => String(venda.id) === params.get('venda') && !venda.estornada_em)
      : undefined
  const registroEditado = vendaEditada
    ? registros.find((registro) => registro.id === String(vendaEditada.registro_id))
    : undefined
  const correcting = registroEditado?.status === 'vendido'
  const editingSale =
    vendaEditada && registroEditado && (!correcting || recursoLigado('correcaoJustificada'))
      ? {
          ...paraSaleRecord(vendaEditada, registroEditado.saldo),
          // Máximo da edição: as cabeças desta venda mais o saldo de hoje.
          headsBefore: registroEditado.saldo + vendaEditada.quantidade,
        }
      : undefined
  const registerOpen = action === 'registrar' || Boolean(editingSale)
  const prefill: SalePrefill = {
    slug: editingSale?.recordSlug ?? (params.get('lote') || undefined),
    price: Number(params.get('preco')) || undefined,
    heads: Number(params.get('qtd')) || undefined,
    liveWeight: Number(params.get('peso')) || undefined,
    buyer: params.get('comprador') || undefined,
  }
  // A chave remonta o formulário sempre que o preenchimento vindo da rota muda.
  const registerKey = [action, params.get('venda'), ...Object.values(prefill)].join('|')

  function changeTab(next: string) {
    setParams(next === 'registradas' ? {} : { aba: next })
  }
  function openRegister(data: SalePrefill = {}) {
    const next = new URLSearchParams(params)
    ;['preco', 'qtd', 'peso', 'comprador', 'passo', 'venda'].forEach((key) => next.delete(key))
    next.set('acao', 'registrar')
    if (data.slug) next.set('lote', data.slug)
    if (data.price) next.set('preco', String(data.price))
    if (data.heads) next.set('qtd', String(data.heads))
    if (data.liveWeight) next.set('peso', String(data.liveWeight))
    if (data.buyer) next.set('comprador', data.buyer)
    setParams(next)
  }
  function closeRegister() {
    const next = new URLSearchParams(params)
    ;['acao', 'preco', 'qtd', 'peso', 'comprador', 'passo', 'envio'].forEach((key) =>
      next.delete(key),
    )
    setParams(next, { replace: true })
  }
  function setStep(step: number) {
    const next = new URLSearchParams(params)
    next.set('passo', String(step))
    setParams(next)
  }

  if (!found) {
    return (
      <AppShell>
        <StateView
          type="empty"
          title={propertyNotFoundCopy.title}
          text={propertyNotFoundCopy.text}
          actionLabel={propertyNotFoundCopy.actionLabel}
          onAction={() => navigate(propertyNotFoundCopy.to)}
        />
      </AppShell>
    )
  }

  const retry = () => setAttempt((value) => value + 1)

  return (
    <AppShell>
      <div className="sales-page">
        <header className="section-heading">
          <div>
            <span className="eyebrow">NEGOCIAÇÃO EM ARROBAS</span>
            <h1>Vendas</h1>
            <p>Registre vendas e acompanhe a margem de cada lote.</p>
          </div>
          <Button icon={<TrendingUp aria-hidden="true" />} onClick={() => openRegister()}>
            Registrar venda
          </Button>
        </header>
        <nav className="cost-tabs sales-tabs" role="tablist" aria-label="Áreas de vendas">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? 'active' : ''}
              onClick={() => changeTab(key)}
            >
              {label}
            </button>
          ))}
        </nav>
        {load === 'loading' || load === 'error' ? (
          <StateView
            type={load}
            title={load === 'loading' ? 'Buscando as vendas…' : undefined}
            onAction={retry}
          />
        ) : (
          <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            {tab === 'registradas' && (
              <RegisteredSales
                vendas={vendas}
                registros={registros}
                referencia={referencia}
                hideDetail={registerOpen}
                onRegister={() => openRegister()}
                onHelp={() => setHelpOpen(true)}
                onToast={setToast}
                onChanged={retry}
              />
            )}
            {tab === 'simulador' && (
              <Simulator
                propertyId={id}
                registros={registros}
                referencia={referencia}
                onRegister={openRegister}
                onHelp={() => setHelpOpen(true)}
              />
            )}
            {tab === 'relatorios' && (
              <ReportsSection propertyId={id} onNotify={(message) => setToast({ message })} />
            )}
            {tab === 'ofertas' && (
              <Offers
                propertyId={id}
                offers={offers}
                setOffers={setOffers}
                onRegister={openRegister}
                onToast={(message) => setToast({ message })}
              />
            )}
          </motion.div>
        )}
      </div>
      {registerOpen && load === 'ready' && (
        <RegisterSale
          key={registerKey}
          propertyId={id}
          base={base}
          prefill={prefill}
          editing={editingSale}
          correcting={Boolean(editingSale && correcting)}
          editingAnimals={vendaEditada ? ordensDosAnimais(vendaEditada) : ''}
          editingNote={vendaEditada?.observacao ?? ''}
          registros={registros}
          compradores={compradores}
          quotes={cotacoes}
          step={params.get('passo') === '2' ? 2 : 1}
          onStep={setStep}
          onClose={closeRegister}
          onSaved={(message) => {
            closeRegister()
            setToast({ message })
            retry()
          }}
        />
      )}
      <Toast
        message={toast?.message ?? null}
        tone={toast?.tone}
        action={toast?.undo ? { label: 'Desfazer', onClick: toast.undo } : undefined}
        onClose={() => setToast(null)}
      />
      <CalculationHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </AppShell>
  )
}

// ---------------------------------------------------------------------------
// Vendas registradas
// ---------------------------------------------------------------------------

function RegisteredSales({
  vendas,
  registros,
  referencia,
  hideDetail,
  onRegister,
  onHelp,
  onToast,
  onChanged,
}: {
  vendas: VendaApi[]
  registros: Registro[]
  /** RN27; undefined enquanto carrega ou se a API falhar. */
  referencia: Referencia | undefined
  hideDetail: boolean
  onRegister: () => void
  onHelp: () => void
  onToast: (toast: { message: string; undo?: () => void; tone?: 'error' }) => void
  /** Depois de estornar: recarrega vendas e registros da API. */
  onChanged: () => void
}) {
  const [params, setParams] = useSearchParams()
  const { id: propertyId } = useActiveProperty()
  const [reverseTarget, setReverseTarget] = useState<SaleRecord | null>(null)
  const [reversing, setReversing] = useState(false)
  const records = registros.map((registro) => paraLivestockRecord(registro, propertyId))
  const recordOf = (slug: string) => records.find((record) => record.slug === slug)
  const propertySales = vendas.map((venda) =>
    paraSaleRecord(venda, recordOf(String(venda.registro_id))?.balance),
  )
  const animalsOf = (sale: SaleRecord) =>
    vendas.find((venda) => String(venda.id) === sale.id) ?? { animais: [] }
  const buyers = Array.from(
    new Set(propertySales.map((sale) => sale.buyer).filter((buyer) => buyer !== 'Sem comprador')),
  ).sort()
  const isReversed = (sale: SaleRecord) => sale.reversed

  const query = params.get('busca') || ''
  const period = params.get('periodo') || ''
  const lotFilter = params.get('lote') || ''
  const buyerFilter = params.get('comprador') || ''
  const showReversed = params.get('estornadas') === '1'
  const hasFilters = Boolean(query || period || lotFilter || buyerFilter)

  function update(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }
  function clearFilters() {
    const next = new URLSearchParams(params)
    ;['busca', 'periodo', 'lote', 'comprador'].forEach((key) => next.delete(key))
    setParams(next)
  }

  const filtered = propertySales.filter((sale) => {
    if (isReversed(sale) && !showReversed) return false
    if (lotFilter && sale.recordSlug !== lotFilter) return false
    if (buyerFilter && sale.buyer !== buyerFilter) return false
    if (period === '2026' && !sale.date.endsWith('/2026')) return false
    if ((period === '30' || period === '180') && daysBetween(sale.date, isoParaBr(hojeIso())) > Number(period))
      return false
    return `${sale.lot} ${sale.buyer}`.toLowerCase().includes(query.toLowerCase())
  })
  const active = filtered.filter((sale) => !isReversed(sale))
  const totals = {
    revenue: round2(active.reduce((t, s) => t + s.revenue, 0)),
    net: round2(active.reduce((t, s) => t + s.netMargin, 0)),
    heads: active.reduce((t, s) => t + s.heads, 0),
  }
  const lotsWithBalance = Array.from(new Set(active.map((sale) => sale.recordSlug)))
    .map((slug) => recordOf(slug))
    .filter((record): record is LivestockRecord => Boolean(record && record.balance > 0))
  const saleLots = Array.from(new Set(propertySales.map((sale) => sale.recordSlug)))
    .map((slug) => recordOf(slug))
    .filter((record): record is LivestockRecord => Boolean(record))

  const detail = hideDetail
    ? undefined
    : propertySales.find((sale) => sale.id === params.get('venda'))
  const detailRecord = detail ? recordOf(detail.recordSlug) : undefined

  function openDetail(sale: SaleRecord) {
    update('venda', sale.id)
  }
  function closeDetail() {
    update('venda', '')
  }
  function editSale(sale: SaleRecord) {
    const next = new URLSearchParams(params)
    next.set('acao', 'editar')
    next.set('venda', sale.id)
    setParams(next)
  }
  async function confirmReverse(sale: SaleRecord, justification?: string) {
    setReversing(true)
    try {
      await estornarVenda(propertyId, sale.id, justification)
      setReverseTarget(null)
      onToast({
        message: `Venda estornada. ${sale.heads === 1 ? 'O animal voltou' : `Os ${sale.heads} animais voltaram`} ao saldo do ${sale.lot}.`,
      })
      onChanged()
    } catch (erro) {
      setReverseTarget(null)
      onToast({
        message: erro instanceof ApiError ? erro.message : 'Não foi possível estornar a venda.',
        tone: 'error',
      })
    } finally {
      setReversing(false)
    }
  }

  if (!propertySales.length) {
    return (
      <>
        {referencia && <ReferenceQuote quote={referencia.cotacao} market={referencia.praca} />}
        <StateView
          type="empty"
          title="Nenhuma venda registrada"
          text="Quando você vender animais, cada venda aparece aqui com arrobas, preço por @ e margem."
          actionLabel="Registrar venda"
          onAction={onRegister}
        />
      </>
    )
  }

  return (
    <>
      {referencia && <ReferenceQuote quote={referencia.cotacao} market={referencia.praca} />}
      <section className="sales-summary" aria-label="Totais das vendas no filtro">
        <div>
          <span>Receita calculada</span>
          <strong>{money(totals.revenue)}</strong>
          <small>
            {active.length === 1 ? '1 venda ativa' : `${active.length} vendas ativas`} no filtro
          </small>
        </div>
        <div>
          <span>Margem líquida</span>
          <strong>{signed(totals.net)}</strong>
          <AggregateMarginNote records={lotsWithBalance} onHelp={onHelp} />
        </div>
        <div>
          <span>Cabeças vendidas</span>
          <strong>{totals.heads}</strong>
          <small>Somente vendas não estornadas</small>
        </div>
      </section>
      <section className="sales-toolbar" aria-label="Filtros das vendas">
        <label className="search-box">
          <span className="sr-only">Buscar venda</span>
          <Search aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => update('busca', e.target.value)}
            placeholder="Buscar lote ou comprador"
          />
        </label>
        <FilterSelect
          label="Período"
          value={period}
          onChange={(value) => update('periodo', value)}
          options={periodOptions.map(([value, text]) => [value, text])}
        />
        <FilterSelect
          label="Lote"
          value={lotFilter}
          onChange={(value) => update('lote', value)}
          options={[['', 'Todos os lotes'], ...saleLots.map((r) => [r.slug, r.name])]}
        />
        <FilterSelect
          label="Comprador"
          value={buyerFilter}
          onChange={(value) => update('comprador', value)}
          options={[['', 'Todos os compradores'], ...buyers.map((b) => [b, b])]}
        />
        <label className="inactive-filter">
          <input
            type="checkbox"
            checked={showReversed}
            onChange={(e) => update('estornadas', e.target.checked ? '1' : '')}
          />{' '}
          Mostrar estornadas
        </label>
        {hasFilters && (
          <button type="button" className="text-link" onClick={clearFilters}>
            Limpar filtros
          </button>
        )}
      </section>
      {filtered.length ? (
        <div className="sales-list sales-list--detailed">
          <div className="sales-list-head">
            <span>Data / lote</span>
            <span>Cabeças</span>
            <span>Arrobas</span>
            <span>Preço / @</span>
            <span>Receita</span>
            <span>Comprador</span>
            <span>Margem líquida · sobre custos diretos</span>
            <span>Autor</span>
          </div>
          {filtered.map((sale) => (
            <button
              key={sale.id}
              className={`sale-list-row ${isReversed(sale) ? 'is-reversed' : ''}`}
              onClick={() => openDetail(sale)}
            >
              <p>
                <strong>{sale.lot}</strong>
                <small>
                  {sale.date}
                  {isReversed(sale) && (
                    <span className="sale-reversed-tag">
                      <Undo2 aria-hidden="true" /> Estornada
                    </span>
                  )}
                </small>
              </p>
              <b data-label="Cabeças">{sale.heads}</b>
              <b data-label="Arrobas">{decimal(sale.arrobas)} @</b>
              <b data-label="Preço / @">{money(sale.price)} / @</b>
              <b data-label="Receita">{money(sale.revenue)}</b>
              <span data-label="Comprador">{sale.buyer}</span>
              <b
                className={sale.netMargin < 0 ? 'negative' : 'positive'}
                data-label="Margem líquida"
              >
                {signed(sale.netMargin)}
              </b>
              <span data-label="Autor">{sale.author}</span>
              <ChevronRight aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <div className="no-results">
          <TrendingUp aria-hidden="true" />
          <h2>Nenhuma venda encontrada</h2>
          <p>Nenhuma venda combina com estes filtros.</p>
          <Button variant="secondary" onClick={clearFilters}>
            Limpar filtros
          </Button>
        </div>
      )}
      <Modal
        open={Boolean(detail)}
        onClose={closeDetail}
        title={detail ? `Venda de ${detail.date}` : 'Detalhe da venda'}
      >
        {detail && detailRecord && (
          <div className="sale-detail">
            <div className="detail-sale-heading">
              <span>
                <small>
                  {detail.lot.toUpperCase()} · {detail.buyer}
                </small>
                <strong>
                  {detail.heads} animais · {decimal(detail.arrobas)} @
                </strong>
              </span>
              {isReversed(detail) && (
                <span className="sale-reversed-tag">
                  <Undo2 aria-hidden="true" /> Estornada
                </span>
              )}
            </div>
            <SaleNumbers sale={detail} />
            <section className="sold-animals">
              <h3>Animais vendidos</h3>
              <p>{ordensDosAnimais(animalsOf(detail)) || '—'}</p>
            </section>
            <section className="sold-animals">
              <h3>Documentação</h3>
              {detail.gta ? (
                <button
                  type="button"
                  className="gta-link"
                  onClick={() => {
                    void salvarArquivo(baixarGtaDaVenda(propertyId, detail.id), detail.gta!.nome).catch(() =>
                      onToast({ message: 'Não foi possível baixar a GTA agora.', tone: 'error' }),
                    )
                  }}
                >
                  <IconeDaGta nome={detail.gta.nome} /> Baixar GTA ({detail.gta.nome})
                </button>
              ) : (
                <p>Nenhuma GTA anexada.</p>
              )}
            </section>
            <p className="authorship">
              Registrada por {detail.author} em {detail.date}.
            </p>
            {isReversed(detail) ? (
              <p className="modal-copy">
                Esta venda foi estornada: os animais voltaram ao saldo e as margens foram
                recalculadas.
              </p>
            ) : detailRecord.locked ? (
              <SoldLockBanner
                item="Lote"
                onCorrect={
                  recursoLigado('correcaoJustificada') ? () => editSale(detail) : undefined
                }
                onReverse={
                  recursoLigado('correcaoJustificada') ? () => setReverseTarget(detail) : undefined
                }
              />
            ) : (
              <div className="modal__actions">
                <Button
                  variant="ghost"
                  icon={<Undo2 aria-hidden="true" />}
                  onClick={() => setReverseTarget(detail)}
                >
                  Estornar
                </Button>
                <Button icon={<Edit3 aria-hidden="true" />} onClick={() => editSale(detail)}>
                  Editar
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Estornar venda?"
      >
        {reverseTarget && (
          <ReverseSaleForm
            sale={reverseTarget}
            locked={Boolean(recordOf(reverseTarget.recordSlug)?.locked)}
            busy={reversing}
            onClose={() => setReverseTarget(null)}
            onConfirm={(justification) => void confirmReverse(reverseTarget, justification)}
          />
        )}
      </Modal>
    </>
  )
}

/** RN34; em registro todo vendido, o estorno pede a justificativa (RN05, A13). */
function ReverseSaleForm({
  sale,
  locked,
  busy,
  onClose,
  onConfirm,
}: {
  sale: SaleRecord
  locked: boolean
  busy: boolean
  onClose: () => void
  onConfirm: (justification?: string) => void
}) {
  const [justification, setJustification] = useState('')
  const [submitted, setSubmitted] = useState(false)
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setSubmitted(true)
        if (locked && justificationError(justification)) return
        onConfirm(locked ? justification.trim() : undefined)
      }}
    >
      <p className="modal-copy">
        Os {sale.heads} animais voltam ao saldo do {sale.lot}, o status volta a ser o anterior e
        as margens são recalculadas. A venda continua visível com o selo “Estornada”.
      </p>
      {locked && (
        <JustificationField
          value={justification}
          onChange={setJustification}
          error={submitted ? justificationError(justification) : undefined}
        />
      )}
      <div className="modal__actions">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" variant="danger" disabled={busy}>
          {busy ? 'Estornando…' : locked ? 'Estornar com justificativa' : 'Estornar venda'}
        </Button>
      </div>
    </form>
  )
}

/** Rótulo da margem somada de várias vendas: "sobre custos diretos" e "parcial" se algum lote tem saldo. */
export function AggregateMarginNote({
  records,
  onHelp,
}: {
  records: Pick<LivestockRecord, 'name' | 'balance'>[]
  onHelp: () => void
}) {
  return (
    <span className="margin-label aggregate-margin">
      sobre custos diretos
      {records.length ? <b>parcial</b> : null}
      <button type="button" className="icon-button" onClick={onHelp} aria-label="Abrir Como calculamos">
        <Info aria-hidden="true" />
      </button>
      {records.length ? (
        <small>
          {records.map((record) => `${record.name} ainda tem ${record.balance}`).join(' · ')}{' '}
          {records.length === 1 && records[0].balance === 1 ? 'animal' : 'animais'}. A margem
          final depende das próximas vendas.
        </small>
      ) : null}
    </span>
  )
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: (readonly [string, string] | string[])[]
  onChange: (value: string) => void
}) {
  const current = options.find(([key]) => key === value)
  return (
    <label className={`filter-chip ${value ? 'active' : ''}`}>
      <span>
        {label}
        {value && current ? `: ${current[1]}` : ''}
      </span>
      <ChevronDown aria-hidden="true" />
      <select aria-label={`Filtrar por ${label.toLowerCase()}`} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

function SaleNumbers({ sale }: { sale: SaleRecord }) {
  const rows: [string, ReactNode][] = [
    ['Arrobas', `${decimal(sale.arrobas)} @`],
    ['Preço por @', `${money(sale.price)} / @`],
    ['Receita', money(sale.revenue)],
    ['Custo alocado', `${money(sale.allocatedCost)} (${money(sale.costPerHead)} por cabeça)`],
    ['Margem bruta · sobre custos diretos', signed(sale.grossMargin)],
    [
      'Despesas',
      `− ${money(sale.expenses)} (${sale.expenseLines.map((line) => `${line.name} ${money(line.value)}`).join(' · ')})`,
    ],
    ['Margem líquida · sobre custos diretos', signed(sale.netMargin)],
    ['Custo por @', `${money(sale.costPerArroba)} / @`],
    ['Ponto de equilíbrio da venda', `${money(sale.breakEven)} / @`],
    [
      'Saldo após a venda',
      sale.reversed
        ? 'Venda estornada: os animais voltaram ao saldo'
        : `${sale.headsBefore - sale.heads} animais · ${sale.closesRecord ? 'Vendido' : 'Parcialmente vendido'}`,
    ],
  ]
  return (
    <div className="sale-number-grid compact">
      {rows.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Registrar / editar venda
// ---------------------------------------------------------------------------

const FOCUSABLE =
  "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex='-1'])"

function RegisterSale({
  propertyId,
  base,
  prefill,
  editing,
  correcting = false,
  editingAnimals = '',
  editingNote = '',
  registros,
  compradores,
  quotes,
  step,
  onStep,
  onClose,
  onSaved,
}: {
  propertyId: string
  base: string
  prefill: SalePrefill
  editing?: SaleRecord
  /** RN05 (A13): a venda é de registro todo vendido; salvar pede a justificativa. */
  correcting?: boolean
  /** Animais da venda editada ("#01, #02"), pela ordem no registro. */
  editingAnimals?: string
  /** Observação da venda editada, para não se perder ao salvar. */
  editingNote?: string
  registros: Registro[]
  compradores: string[]
  /**
   * Cotações salvas em Mercado, da mais recente para a mais antiga (data e ordem de registro).
   * A primeira preenche o preço, de qualquer praça ou sub-praça; as outras podem ser escolhidas.
   */
  quotes: QuoteRow[]
  step: number
  onStep: (step: number) => void
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const navigate = useNavigate()
  // Só registros ativos, com saldo e não vendidos podem vender (RN03, RN05). Na correção
  // justificada (A13), o registro da venda editada entra mesmo vendido.
  const vendaveis = registros.filter(
    (registro) =>
      (registro.ativo && registro.saldo > 0 && registro.status !== 'vendido') ||
      (correcting && registro.id === editing?.recordSlug),
  )
  const options = vendaveis.map((registro) => paraLivestockRecord(registro, propertyId))
  const getRecord = (slug: string | undefined) => options.find((option) => option.slug === slug)
  const yieldOf = (slug: string | undefined) =>
    Number(vendaveis.find((registro) => registro.id === slug)?.rendimento_pct ?? DEFAULT_YIELD)
  const initialRecord = options.find((r) => r.slug === prefill.slug) ?? options[0]
  const initialHeads = editing?.heads ?? Math.min(prefill.heads ?? initialRecord?.balance ?? 1, initialRecord?.balance ?? 1)

  const [slug, setSlug] = useState(initialRecord?.slug ?? '')
  const [quantity, setQuantity] = useState(initialHeads)
  // Data real de hoje: a venda não pode ser futura (a data fixa do protótipo vale só nas abas ocultas).
  const today = hojeIso()
  const [date, setDate] = useState(editing ? toIso(editing.date) : today)
  // RN32 manual (A3): ids dos animais escolhidos, quando o lote tem dados individuais.
  const [selected, setSelected] = useState<number[]>([])
  const [detalhe, setDetalhe] = useState<RegistroDetalhe | null>(null)
  useEffect(() => {
    // Os animais do lote escolhido, para a seleção manual quando ele tem dados individuais.
    if (!slug) return
    let ativo = true
    obterRegistro(propertyId, slug)
      .then((registro) => ativo && setDetalhe(registro))
      .catch(() => ativo && setDetalhe(null))
    return () => {
      ativo = false
    }
  }, [propertyId, slug])
  const [mode, setMode] = useState<'live' | 'carcass'>(
    editing && !editing.liveWeight ? 'carcass' : 'live',
  )
  const [liveWeight, setLiveWeight] = useState(
    editing?.liveWeight ??
      prefill.liveWeight ??
      Math.round(initialHeads * (initialRecord?.avgWeightKg ?? 0)),
  )
  const [yieldRate, setYieldRate] = useState(editing?.yieldRate ?? yieldOf(initialRecord?.slug))
  const [carcassArrobas, setCarcassArrobas] = useState(editing?.arrobas ?? 0)
  const [price, setPrice] = useState(
    editing?.price ?? prefill.price ?? quotes[0]?.value ?? 0,
  )
  // Cotação salva de onde veio o preço; vazio quando o preço foi digitado.
  const [quoteId, setQuoteId] = useState(
    editing?.price ?? prefill.price ? '' : (quotes[0]?.id ?? ''),
  )
  const [buyer, setBuyer] = useState(editing?.buyer ?? prefill.buyer ?? '')
  const [justification, setJustification] = useState('')
  const [fees, setFees] = useState<Fee[]>(
    editing?.expenseLines.map((line) => ({ ...line })) ?? [{ name: 'Frete', value: 0 }],
  )
  const [note, setNote] = useState(editingNote)
  const [gtaFile, setGtaFile] = useState<File | null>(null)
  const [gtaError, setGtaError] = useState<string | null>(null)
  const [removeGta, setRemoveGta] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [closingOpen, setClosingOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const panelRef = useRef<HTMLElement>(null)
  const nestedOpen = useRef(false)
  nestedOpen.current = closingOpen || discardOpen || helpOpen
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const record = getRecord(slug)

  function requestClose() {
    if (dirtyRef.current) setDiscardOpen(true)
    else onCloseRef.current()
  }

  // Foco inicial, Esc para fechar (com confirmação) e foco preso no painel.
  useEffect(() => {
    const restore = document.activeElement as HTMLElement | null
    panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    function onKeydown(event: KeyboardEvent) {
      if (nestedOpen.current || !panelRef.current) return
      if (event.key === 'Escape') {
        event.preventDefault()
        requestClose()
        return
      }
      if (event.key !== 'Tab') return
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeydown)
    return () => {
      document.removeEventListener('keydown', onKeydown)
      restore?.focus()
    }
  }, [])

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('.sale-register-step, .sale-register-grid')
      ?.querySelector<HTMLElement>(FOCUSABLE)
      ?.focus()
  }, [step])

  function touch<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      setDirty(true)
    }
  }

  if (!record) {
    return (
      <RegisterShell panelRef={panelRef} title="Registrar venda" step={1} onClose={requestClose}>
        <StateView
          type="empty"
          title="Nenhum lote com saldo"
          text="Só lotes e animais com saldo podem ser vendidos. Cadastre um lote no Rebanho."
          actionLabel="Ir para o Rebanho"
          onAction={() => navigate(`${base}/rebanho`)}
        />
      </RegisterShell>
    )
  }

  const headsBefore = editing ? editing.headsBefore : record.balance
  // Na edição, a prévia soma de volta o custo que esta venda levou; a API recalcula o exato.
  const unallocated = editing ? round2(record.balanceCost + editing.allocatedCost) : record.balanceCost
  const individual = record.kind === 'Individual'
  const arrobasInput =
    mode === 'live' ? arrobasFromLiveWeight(liveWeight, yieldRate) : carcassArrobas
  const expenses = sumFees(fees, 0)
  const result = computeSale({
    unallocatedCostAtDate: unallocated,
    headsBeforeSale: headsBefore,
    headsSold: quantity,
    arrobas: arrobasInput,
    pricePerArroba: price,
    expenses,
  })
  const remaining = Math.max(0, headsBefore - quantity)
  // RN32: sem dados individuais a API vincula os primeiros em estoque, na ordem de cadastro;
  // com dados individuais e venda parcial, o usuário escolhe os animais (RF06, A3).
  const stock = detalhe?.id === record.slug ? detalhe.animais.filter((a) => a.situacao === 'em_estoque') : []
  const stockHasData = stock.some(
    (a) => a.nome || a.brinco || a.sexo || a.raca || a.cor || a.data_nascimento || a.pasto_id || a.observacao,
  )
  const useAnimalData = !editing && !individual && stockHasData && quantity < headsBefore

  const quantityError =
    !Number.isInteger(quantity) || quantity < 1
      ? 'Informe pelo menos 1 animal'
      : quantity > headsBefore
        ? `O saldo do ${record.name} é de ${headsBefore} ${headsBefore === 1 ? 'animal' : 'animais'}`
        : undefined
  const dateError = !date
    ? 'Informe a data da venda'
    : date > today
      ? 'A data da venda não pode ser futura'
      : undefined
  const selectionError = useAnimalData && selected.length !== quantity
  const step1Invalid = Boolean(quantityError || dateError || selectionError)

  const weightError =
    mode === 'live' && !(liveWeight > 0) ? 'Informe o peso vivo total da venda' : undefined
  const yieldError =
    mode === 'live' && !(yieldRate >= 1 && yieldRate <= 100)
      ? 'O rendimento fica entre 1% e 100%'
      : undefined
  const carcassError =
    mode === 'carcass' && !(carcassArrobas > 0)
      ? 'Informe as arrobas do romaneio do frigorífico'
      : undefined
  const priceError = !(price > 0) ? 'Informe o preço por arroba' : undefined
  const feeErrors = fees.map((fee) =>
    fee.value < 0
      ? 'O valor não pode ser negativo'
      : fee.value > 0 && !fee.name.trim()
        ? 'Dê um nome à despesa'
        : undefined,
  )
  const justificationProblem = correcting ? justificationError(justification) : undefined
  const step2Invalid = Boolean(
    weightError ||
      yieldError ||
      carcassError ||
      priceError ||
      feeErrors.some(Boolean) ||
      justificationProblem,
  )
  const show = (error?: string) => (submitted ? error : undefined)

  function changeLot(nextSlug: string) {
    const next = getRecord(nextSlug)
    if (!next) return
    const heads = Math.min(quantity, next.balance)
    setSlug(nextSlug)
    setQuantity(heads)
    setSelected([])
    setLiveWeight(Math.round(heads * (next.avgWeightKg ?? 0)))
    setYieldRate(yieldOf(nextSlug))
    setDirty(true)
  }
  function changeQuantity(value: number) {
    setQuantity(value)
    setSelected((atual) => atual.slice(0, Math.max(0, value)))
    setDirty(true)
  }

  async function persist() {
    setSaving(true)
    setSaveError(null)
    const describedFees = fees.filter((fee) => fee.value > 0)
    try {
      const dados = {
        data_venda: date,
        quantidade: quantity,
        preco_arroba: price.toFixed(2),
        peso_vivo_kg: mode === 'live' ? liveWeight.toFixed(2) : null,
        arrobas_carcaca: mode === 'carcass' ? carcassArrobas.toFixed(2) : null,
        rendimento_pct: mode === 'live' ? yieldRate.toFixed(2) : null,
        comprador: buyer.trim() || null,
        despesas: expenses.toFixed(2),
        despesas_descricao: describedFees.map((fee) => fee.name.trim()).filter(Boolean).join(', ') || null,
        observacao: note.trim() || null,
        justificativa: correcting ? justification.trim() : null,
        ...(useAnimalData ? { animais: selected } : {}),
      }
      const venda = editing
        ? await editarVenda(propertyId, editing.id, dados)
        : await registrarVenda(propertyId, record!.slug, dados)
      // GTA opcional: vai depois da venda, que precisa existir para recebê-la.
      let avisoDaGta = ''
      try {
        if (gtaFile) await enviarGtaDaVenda(propertyId, String(venda.id), gtaFile)
        else if (removeGta && editing?.gta) await removerGtaDaVenda(propertyId, String(venda.id))
      } catch {
        avisoDaGta = ' A GTA não foi gravada: anexe de novo editando a venda.'
      }
      onSaved(
        `${correcting ? 'Correção salva com a justificativa' : editing ? 'Venda atualizada' : 'Venda registrada'}: ${venda.quantidade} ${venda.quantidade === 1 ? 'animal' : 'animais'} do ${venda.registro}, ${decimal(Number(venda.arrobas))} @ por ${money(Number(venda.receita))}.${avisoDaGta}`,
      )
    } catch (erro) {
      setSaving(false)
      if (erro instanceof ApiError && erro.campo && ['quantidade', 'data_venda', 'animais'].includes(erro.campo)) {
        onStep(1)
      }
      setSaveError(
        erro instanceof ApiError && [0, 409, 422].includes(erro.status)
          ? erro.message
          : 'Nada foi gravado. Confira a internet e tente de novo.',
      )
    }
  }
  function save(event?: FormEvent) {
    event?.preventDefault()
    setSubmitted(true)
    if (step1Invalid) {
      onStep(1)
      return
    }
    if (step2Invalid || saving) return
    if (remaining === 0 && !editing) {
      setClosingOpen(true)
      return
    }
    persist()
  }

  const title = correcting
    ? `Corrigir venda de ${editing?.date}`
    : editing
      ? `Editar venda de ${editing.date}`
      : 'Registrar venda'

  return (
    <RegisterShell panelRef={panelRef} title={title} step={step} onClose={requestClose}>
      {step === 1 ? (
        <div className="sale-register-step">
          <div className="sim-section__heading">
            <span>01</span>
            <div>
              <h2>O que foi vendido?</h2>
              <p>Somente lotes e animais com saldo podem ser selecionados.</p>
            </div>
          </div>
          <label className="select-field">
            <span>Lote ou animal</span>
            <select
              value={slug}
              disabled={Boolean(editing)}
              onChange={(e) => changeLot(e.target.value)}
            >
              {options.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.name} — saldo {editing ? editing.headsBefore : option.balance}
                </option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <Field
              label="Quantidade de cabeças"
              type="number"
              inputMode="numeric"
              min="1"
              max={headsBefore}
              value={quantity}
              disabled={individual}
              error={quantityError}
              onChange={(e) => changeQuantity(Number(e.target.value))}
            />
            <Field
              label="Data da venda"
              type="date"
              max={today}
              value={date}
              error={dateError}
              onChange={(e) => touch(setDate)(e.target.value)}
            />
          </div>
          {individual ? (
            <p className="live-equation">{record.name} · animal acompanhado individualmente.</p>
          ) : editing ? (
            <div className="automatic-selection">
              <p>
                <strong>Animais desta venda</strong>
                <span>
                  {quantity === editing.heads
                    ? editingAnimals || '—'
                    : quantity > editing.heads
                      ? `${editingAnimals} e os próximos ${quantity - editing.heads} em estoque.`
                      : `Voltam ao saldo os ${editing.heads - quantity} últimos desta venda.`}
                </span>
              </p>
            </div>
          ) : useAnimalData ? (
            <fieldset className="manual-selection">
              <legend>
                Animais desta venda · {selected.length} de {quantity}
              </legend>
              <p className="field-help">Este lote tem dados individuais: escolha quais animais saem.</p>
              <ul>
                {stock.map((animal) => {
                  const checked = selected.includes(animal.id)
                  return (
                    <li key={animal.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!checked && selected.length >= quantity}
                          onChange={(event) => {
                            setSelected(
                              event.target.checked
                                ? [...selected, animal.id]
                                : selected.filter((id) => id !== animal.id),
                            )
                            setDirty(true)
                          }}
                        />
                        <span>
                          #{String(animal.ordem).padStart(2, '0')}
                          {' · '}
                          {animal.nome || (animal.brinco ? `Brinco ${animal.brinco}` : 'Sem identificação')}
                          {animal.raca ? ` · ${animal.raca}` : ''}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              {submitted && selectionError && (
                <p className="field__error" role="alert">
                  Escolha exatamente {quantity} {quantity === 1 ? 'animal' : 'animais'}.
                </p>
              )}
            </fieldset>
          ) : (
            <div className="automatic-selection">
              <p>
                <strong>Animais desta venda</strong>
                <span>
                  {quantity === record.balance
                    ? 'Todo o saldo do lote.'
                    : `Os ${quantity} primeiros em estoque, na ordem de cadastro.`}
                </span>
              </p>
            </div>
          )}
          {saveError && step === 1 && (
            <p className="field__error" role="alert">
              <AlertCircle size={16} aria-hidden="true" /> {saveError}
            </p>
          )}
          <div className="form-footer">
            <Button variant="ghost" onClick={requestClose}>
              Cancelar
            </Button>
            <Button disabled={step1Invalid} onClick={() => onStep(2)}>
              Continuar <ArrowRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : (
        <form className="sale-register-grid" onSubmit={save} noValidate>
          <div className="sale-register-fields">
            <button type="button" className="back-link" onClick={() => onStep(1)}>
              <ArrowLeft aria-hidden="true" /> Voltar ao passo 1 ({quantity}{' '}
              {quantity === 1 ? 'animal' : 'animais'} do {record.name})
            </button>
            <section className="sim-section">
              <div className="sim-section__heading">
                <span>02</span>
                <div>
                  <h2>Como foi a venda?</h2>
                  <p>O valor recebido é calculado pelas arrobas e pelo preço.</p>
                </div>
              </div>
              <div className="sale-mode" role="radiogroup" aria-label="Forma de pesagem">
                {[
                  ['live', 'Pelo peso vivo'],
                  ['carcass', 'Por arrobas de carcaça'],
                ].map(([key, label]) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === key}
                    className={mode === key ? 'active' : ''}
                    onClick={() => touch(setMode)(key as 'live' | 'carcass')}
                    key={key}
                  >
                    {mode === key && <Check aria-hidden="true" />}
                    {label}
                  </button>
                ))}
              </div>
              {mode === 'live' ? (
                <>
                  <div className="form-grid">
                    <Field
                      label="Peso vivo total"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      value={liveWeight}
                      error={show(weightError)}
                      onChange={(e) => touch(setLiveWeight)(Number(e.target.value))}
                      suffix={<span className="field-suffix">kg</span>}
                    />
                    <Field
                      label="Rendimento de carcaça"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      max="100"
                      value={yieldRate}
                      error={yieldError}
                      onChange={(e) => touch(setYieldRate)(Number(e.target.value))}
                      suffix={<span className="field-suffix">%</span>}
                    />
                  </div>
                  <p className="live-equation" aria-live="polite">
                    {decimal(liveWeight, 0)} kg × {decimal(yieldRate, 0)}% ÷ 15 ={' '}
                    <strong>{decimal(result.arrobas)} @</strong>
                    <small>Rendimento padrão da propriedade: {decimal(yieldOf(slug), 0)}%</small>
                  </p>
                </>
              ) : (
                <Field
                  label="Arrobas informadas pelo frigorífico"
                  type="number"
                  inputMode="decimal"
                  step=".01"
                  min="0"
                  value={carcassArrobas}
                  error={show(carcassError)}
                  onChange={(e) => touch(setCarcassArrobas)(Number(e.target.value))}
                  suffix={<span className="field-suffix">@</span>}
                />
              )}
              <Field
                label="Preço por arroba"
                type="number"
                inputMode="decimal"
                step=".01"
                min="0"
                value={price}
                error={show(priceError)}
                onChange={(e) => {
                  setQuoteId('')
                  touch(setPrice)(Number(e.target.value))
                }}
                suffix={<span className="field-suffix">R$ / @</span>}
              />
              {quotes.length > 0 && (
                <SavedQuotePicker
                  quotes={quotes}
                  selectedId={quoteId}
                  onPick={(escolhida) => {
                    setQuoteId(escolhida.id)
                    touch(setPrice)(escolhida.value)
                  }}
                />
              )}
            </section>
            <section className="sim-section">
              <h3>Comprador e despesas</h3>
              <Field
                label="Comprador (opcional)"
                list="property-buyers"
                value={buyer}
                placeholder="Busque ou digite um novo nome"
                onChange={(event) => touch(setBuyer)(event.target.value)}
              />
              <datalist id="property-buyers">
                {compradores.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              {buyer.trim() &&
              !compradores.some((name) => name.toLowerCase() === buyer.trim().toLowerCase()) ? (
                <p className="field-hint">
                  <Plus aria-hidden="true" /> Novo comprador: “{buyer.trim()}” será adicionado ao
                  salvar.
                </p>
              ) : compradores.length ? (
                <p className="field-hint">
                  Compradores da propriedade: {compradores.join(', ')}. Para um novo, digite o nome.
                </p>
              ) : (
                <p className="field-hint">Digite o nome do comprador; ele fica salvo para as próximas vendas.</p>
              )}
              <FeeLines fees={fees} setFees={touch(setFees)} errors={submitted ? feeErrors : []} currencyOnly />
              <Field
                label="Observação (opcional)"
                value={note}
                onChange={(e) => touch(setNote)(e.target.value)}
                placeholder="Condições combinadas, prazo ou detalhes"
              />
            </section>
            <section className="sim-section">
              <div className="sim-section__heading">
                <span>03</span>
                <div>
                  <h2>Documentação</h2>
                  <p>Opcional: a Guia de Trânsito Animal (GTA) da venda, em imagem, PDF ou XML.</p>
                </div>
              </div>
              <GtaField
                arquivo={gtaFile}
                onArquivo={touch(setGtaFile)}
                anexada={editing?.gta && !removeGta ? editing.gta : null}
                onRemoverAnexada={() => touch(setRemoveGta)(true)}
                onBaixarAnexada={
                  editing?.gta
                    ? () => {
                        void salvarArquivo(baixarGtaDaVenda(propertyId, editing.id), editing.gta!.nome).catch(
                          () => setSaveError('Não foi possível baixar a GTA agora.'),
                        )
                      }
                    : undefined
                }
                erro={gtaError}
                onErro={setGtaError}
              />
            </section>
          </div>
          <aside className="sale-live-card" aria-label="Resumo ao vivo">
            <span className="eyebrow">RESUMO AO VIVO</span>
            <h2>{signed(result.netMargin)}</h2>
            <p>Margem líquida</p>
            <MarginLabel balance={remaining} hasSale onHelp={() => setHelpOpen(true)} />
            <div className="sale-result-list">
              <Result
                label="Arrobas"
                value={`${decimal(result.arrobas)} @`}
                source={mode === 'live' ? 'calculado' : 'digitado'}
              />
              <Result label="Preço" value={`${money(price)} / @`} source="digitado" />
              <Result label="Receita" value={money(result.revenue)} source="calculado" />
              <Result
                label="Custo alocado"
                value={`− ${money(result.allocatedCost)}`}
                source="do sistema"
                detail={`${money(unallocated / headsBefore)} por cabeça × ${quantity}`}
                onOpen={() => navigate(`${base}/rebanho/${record.slug}?aba=custos`)}
              />
              <Result
                label="Margem bruta · sobre custos diretos"
                value={signed(result.grossMargin)}
                source="calculado"
              />
              <Result label="Despesas" value={`− ${money(expenses)}`} source="digitado" />
              <Result
                label="Margem líquida · sobre custos diretos"
                value={signed(result.netMargin)}
                source="calculado"
              />
              <Result
                label="Custo por @"
                value={`${money(result.costPerArroba)} / @`}
                source="calculado"
              />
              <Result
                label="Ponto de equilíbrio da venda"
                value={`${money(result.breakEven)} / @`}
                source="calculado"
              />
              <Result
                label="Saldo restante"
                value={`${remaining} ${remaining === 1 ? 'animal' : 'animais'}`}
                source="do sistema"
              />
              <Result
                label="Status após a venda"
                value={remaining ? 'Parcialmente vendido' : 'Vendido'}
                source="do sistema"
              />
            </div>
            {correcting && (
              <JustificationField
                value={justification}
                onChange={setJustification}
                error={show(justificationProblem)}
              />
            )}
            {saveError && (
              <div className="register-error" role="alert">
                <AlertCircle aria-hidden="true" />
                <span>
                  <strong>Não conseguimos salvar a venda.</strong>
                  <small>{saveError}</small>
                </span>
              </div>
            )}
            {submitted && step2Invalid && (
              <p className="field__error" role="alert">
                <AlertCircle size={16} aria-hidden="true" /> Corrija os campos marcados para salvar.
              </p>
            )}
            <Button
              type="submit"
              disabled={saving}
              icon={
                saving ? (
                  <LoaderCircle className="spin" aria-hidden="true" />
                ) : (
                  <Check aria-hidden="true" />
                )
              }
            >
              {saving
                ? 'Salvando…'
                : saveError
                  ? 'Tentar de novo'
                  : correcting
                    ? 'Salvar correção'
                    : editing
                      ? 'Salvar alterações'
                      : 'Salvar venda'}
            </Button>
          </aside>
        </form>
      )}
      <Modal
        open={closingOpen}
        onClose={() => setClosingOpen(false)}
        title="Esta venda encerra o lote"
      >
        <p className="modal-copy">
          Esta venda encerra o lote. Depois, custos e vendas ficam travados.
        </p>
        <div className="modal__actions">
          <Button variant="ghost" onClick={() => setClosingOpen(false)}>
            Revisar
          </Button>
          <Button
            onClick={() => {
              setClosingOpen(false)
              persist()
            }}
          >
            Confirmar e encerrar
          </Button>
        </div>
      </Modal>
      <Modal
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title="Descartar esta venda?"
      >
        <p className="modal-copy">
          Os dados que você preencheu não foram salvos e serão perdidos.
        </p>
        <div className="modal__actions">
          <Button variant="ghost" onClick={() => setDiscardOpen(false)}>
            Continuar preenchendo
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setDiscardOpen(false)
              onClose()
            }}
          >
            Descartar
          </Button>
        </div>
      </Modal>
      <CalculationHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </RegisterShell>
  )
}

function RegisterShell({
  panelRef,
  title,
  step,
  onClose,
  children,
}: {
  panelRef: RefObject<HTMLElement | null>
  title: string
  step: number
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div className="sale-register-backdrop" onMouseDown={onClose}>
      <section
        ref={panelRef}
        className="sale-register-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="register-sale-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Fechar">
            <X aria-hidden="true" />
          </button>
          <div>
            <span className="eyebrow">VENDA EM ARROBAS · PASSO {step} DE 2</span>
            <h2 id="register-sale-title">{title}</h2>
          </div>
          <div className="stepper-mini" aria-hidden="true">
            <i className="active" />
            <i className={step === 2 ? 'active' : ''} />
          </div>
        </header>
        {children}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Simulador
// ---------------------------------------------------------------------------

/** Dias até a data simulada padrão: um mês à frente. */
const DIAS_DA_SIMULACAO = 30

function addDays(iso: string, days: number) {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(year, month - 1, day + days, 12)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * RF28 e RN29 (A10): a API calcula a simulação com as regras da venda real e os previstos até
 * a data; nada é gravado. O preço começa pela cotação de referência (ou pelo ?preco= do atalho).
 */
function Simulator({
  propertyId,
  registros,
  referencia,
  onRegister,
  onHelp,
}: {
  propertyId: string
  registros: Registro[]
  referencia: Referencia | undefined
  onRegister: (prefill: SalePrefill) => void
  onHelp: () => void
}) {
  const navigate = useNavigate()
  const { base } = useActiveProperty()
  const [params, setParams] = useSearchParams()
  const options = registros.filter(
    (registro) => registro.ativo && registro.saldo > 0 && registro.status !== 'vendido',
  )
  const record = options.find((r) => r.id === params.get('lote')) ?? options[0]
  const today = hojeIso()
  const referenceValue = referencia?.cotacao?.value ?? 0
  const [quantity, setQuantity] = useState(record?.saldo ?? 1)
  const [weight, setWeight] = useState(Number(record?.peso_medio_kg ?? 0))
  const [yieldRate, setYieldRate] = useState(Number(record?.rendimento_pct ?? DEFAULT_YIELD))
  const [quote, setQuote] = useState(Number(params.get('preco')) || referenceValue)
  const [date, setDate] = useState(addDays(today, DIAS_DA_SIMULACAO))
  const [fees, setFees] = useState<Fee[]>([
    { name: 'Frete', value: 0, mode: 'R$' },
    { name: 'Comissão', value: 0, mode: '%' },
  ])
  const [result, setResult] = useState<SimulacaoApi | null>(null)
  const [failure, setFailure] = useState('')

  const quantityError = !record
    ? undefined
    : quantity < 1 || !Number.isInteger(quantity)
      ? 'Informe pelo menos 1 animal'
      : quantity > record.saldo
        ? `O saldo do ${record.identificacao} é de ${record.saldo} ${record.saldo === 1 ? 'animal' : 'animais'}`
        : undefined
  const dateError = !date
    ? 'Informe a data prevista'
    : date < today
      ? 'A data prevista não pode ser passada'
      : undefined
  const weightError = weight > 0 ? undefined : 'Informe o peso vivo médio'
  const yieldError = yieldRate >= 1 && yieldRate <= 100 ? undefined : 'Entre 1% e 100%'
  const invalid = Boolean(
    !record || quantityError || dateError || weightError || yieldError || !(quote > 0),
  )
  const fixedFees = fees.filter((fee) => fee.mode !== '%').reduce((sum, fee) => sum + (fee.value || 0), 0)
  const percentFees = fees.filter((fee) => fee.mode === '%').reduce((sum, fee) => sum + (fee.value || 0), 0)
  const request = invalid
    ? null
    : JSON.stringify({
        quantidade: quantity,
        preco_arroba: quote.toFixed(2),
        data_venda: date,
        peso_vivo_kg: (quantity * weight).toFixed(2),
        rendimento_pct: yieldRate.toFixed(2),
        despesas: fixedFees.toFixed(2),
        despesas_pct: percentFees.toFixed(2),
      })

  useEffect(() => {
    if (!record || !request) return
    let active = true
    const timer = window.setTimeout(() => {
      simularVenda(propertyId, record.id, JSON.parse(request))
        .then((simulacao) => {
          if (!active) return
          setResult(simulacao)
          setFailure('')
        })
        .catch((erro) => {
          if (!active) return
          setFailure(
            erro instanceof ApiError && erro.status !== 500
              ? erro.message
              : 'Não foi possível simular agora. Tente de novo.',
          )
        })
    }, 300)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [propertyId, record, request])

  if (!record) {
    return (
      <StateView
        type="empty"
        title="Nenhum lote com saldo para simular"
        text="O simulador usa o saldo e o peso dos animais. Cadastre um lote no Rebanho."
        actionLabel="Ir para o Rebanho"
        onAction={() => navigate(`${base}/rebanho`)}
      />
    )
  }

  function changeLot(id: string) {
    const next = options.find((option) => option.id === id)
    const nextParams = new URLSearchParams(params)
    nextParams.set('lote', id)
    setParams(nextParams, { replace: true })
    if (next) {
      setQuantity(next.saldo)
      setWeight(Number(next.peso_medio_kg ?? 0))
      setYieldRate(Number(next.rendimento_pct ?? DEFAULT_YIELD))
      setResult(null)
    }
  }

  const dateLabel = date ? toBr(date) : '—'
  const forecast = result ? Number(result.custo_previsto) : 0
  const shown = result && !invalid ? result : null

  return (
    <div className="simulator-layout">
      <div className="simulator-form">
        <section className="sim-section">
          <div className="sim-section__heading">
            <span>01</span>
            <div>
              <h2>Cenário da venda</h2>
              <p>Use o saldo e o peso atual para estimar as arrobas.</p>
            </div>
          </div>
          <label className="select-field">
            <span>Lote</span>
            <select value={record.id} onChange={(e) => changeLot(e.target.value)}>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.identificacao} — {option.saldo} {option.saldo === 1 ? 'animal' : 'animais'}
                </option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <Field
              label="Quantidade"
              type="number"
              inputMode="numeric"
              min="1"
              max={record.saldo}
              value={quantity}
              error={quantityError}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
            <Field
              label="Peso vivo médio estimado"
              type="number"
              inputMode="decimal"
              value={weight || ''}
              error={weightError}
              onChange={(e) => setWeight(Number(e.target.value))}
              suffix={<span className="field-suffix">kg</span>}
            />
            <Field
              label="Rendimento"
              type="number"
              inputMode="decimal"
              value={yieldRate}
              error={yieldError}
              onChange={(e) => setYieldRate(Number(e.target.value))}
              suffix={<span className="field-suffix">%</span>}
            />
            <Field
              label="Data prevista da venda"
              type="date"
              min={today}
              value={date}
              error={dateError}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <aside className="estimated-cost" aria-live="polite">
            <Clock aria-hidden="true" />
            <p>
              <strong>
                {forecast > 0
                  ? `Até ${dateLabel}, o lote deve somar mais ${money(forecast)} de previstos.`
                  : `Até ${dateLabel}, não há gastos previstos lançados para este lote.`}
              </strong>
              <small>estimado · previstos e recorrências até a data entram no custo simulado</small>
            </p>
          </aside>
        </section>
        <section className="sim-section">
          <div className="sim-section__heading">
            <span>02</span>
            <div>
              <h2>Preço e despesas</h2>
              <p>
                {referencia?.cotacao
                  ? `Cotação de referência: ${money(referencia.cotacao.value)} / @ em ${referencia.cotacao.date} · ${referencia.cotacao.market}.`
                  : 'Sem cotação de referência: registre uma em Mercado ou informe o preço.'}
              </p>
            </div>
          </div>
          <div className="quote-input-row">
            <Field
              label="Preço da @"
              type="number"
              inputMode="decimal"
              value={quote || ''}
              error={quote > 0 ? undefined : 'Informe o preço da @'}
              onChange={(e) => setQuote(Number(e.target.value))}
              suffix={<span className="field-suffix">R$ / @</span>}
            />
          </div>
          <FeeLines fees={fees} setFees={setFees} errors={[]} />
        </section>
      </div>
      <aside className="simulation-output">
        <b className="simulation-seal">Estimativa — não altera os dados.</b>
        <span className="eyebrow">
          CENÁRIO EM {shown ? decimal(Number(shown.arrobas)) : '—'} @ · {dateLabel}
        </span>
        <h2>Venda prevista</h2>
        {failure && (
          <p className="field__error" role="alert">
            {failure}
          </p>
        )}
        <div className="simulation-primary">
          <small>Margem líquida</small>
          <strong>{shown ? signed(Number(shown.margem_liquida)) : '—'}</strong>
          <span>sobre custos diretos · estimado</span>
        </div>
        {shown && (
          <div className="simulation-numbers">
            <Result label="Receita" value={money(Number(shown.receita))} source="calculado" />
            <Result
              label="Custo alocado estimado"
              value={`− ${money(Number(shown.custo_alocado))}`}
              source="estimado"
              detail={
                forecast > 0 ? `inclui ${money(forecast)} de previstos até ${dateLabel}` : undefined
              }
            />
            <Result label="Despesas" value={`− ${money(Number(shown.despesas))}`} source="digitado" />
            <Result
              label="Margem bruta · sobre custos diretos"
              value={signed(Number(shown.margem_bruta))}
              source="estimado"
            />
            <Result
              label="Margem líquida · sobre custos diretos"
              value={signed(Number(shown.margem_liquida))}
              source="estimado"
            />
            <Result
              label="Custo por @"
              value={`${money(Number(shown.custo_por_arroba))} / @`}
              source="estimado"
            />
            <Result
              label="Ponto de equilíbrio"
              value={`${money(Number(shown.ponto_de_equilibrio))} / @`}
              source="estimado"
            />
          </div>
        )}
        <button type="button" className="text-link" onClick={onHelp}>
          Como calculamos
        </button>
        <label className="quote-slider">
          <span>
            <strong>E se a arroba for…</strong>
            <b>{money(quote)}</b>
          </span>
          <input
            type="range"
            min="220"
            max="400"
            step=".5"
            value={quote}
            aria-label="Preço da arroba na simulação"
            onChange={(e) => setQuote(Number(e.target.value))}
          />
          <small>
            <i>R$ 220</i>
            <i>R$ 400</i>
          </small>
        </label>
        <div className="simulation-actions">
          <Button
            icon={<ArrowRight aria-hidden="true" />}
            disabled={invalid}
            onClick={() =>
              onRegister({
                slug: record.id,
                price: quote,
                heads: quantity,
                liveWeight: Math.round(quantity * weight),
              })
            }
          >
            Transformar em venda
          </Button>
        </div>
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Ofertas
// ---------------------------------------------------------------------------

function Offers({
  propertyId,
  offers,
  setOffers,
  onRegister,
  onToast,
}: {
  propertyId: string
  offers: Offer[]
  setOffers: (offers: Offer[]) => void
  onRegister: (prefill: SalePrefill) => void
  onToast: (message: string) => void
}) {
  const options = recordsForProperty(propertyId).filter((r) => r.balance > 0 && !r.locked)
  const slugs = new Set(options.map((r) => r.slug))
  const visible = offers.filter((offer) => slugs.has(offer.slug))
  const [open, setOpen] = useState(false)
  const emptyForm = {
    slug: options[0]?.slug ?? '',
    buyer: '',
    date: TODAY_ISO,
    price: '',
    heads: '',
    note: '',
  }
  const [form, setForm] = useState(emptyForm)
  const [submitted, setSubmitted] = useState(false)
  const formRecord = getRecord(form.slug)
  const price = Number(form.price.replace(',', '.'))
  const heads = form.heads ? Number(form.heads) : null
  const errors = {
    buyer: form.buyer.trim() ? undefined : 'Informe quem fez a oferta',
    date: !form.date
      ? 'Informe a data da oferta'
      : form.date > TODAY_ISO
        ? 'A data da oferta não pode ser futura'
        : undefined,
    price: price > 0 ? undefined : 'Informe o preço por @',
    heads:
      heads === null
        ? undefined
        : !Number.isInteger(heads) || heads < 1
          ? 'Use um número inteiro de cabeças'
          : formRecord && heads > formRecord.balance
            ? `O saldo do ${formRecord.name} é de ${formRecord.balance} animais`
            : undefined,
  }
  const invalid = Object.values(errors).some(Boolean)
  const set = (key: keyof typeof form) => (value: string) => setForm({ ...form, [key]: value })

  function openForm() {
    setForm(emptyForm)
    setSubmitted(false)
    setOpen(true)
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    if (invalid || !formRecord) return
    setOffers([
      {
        id: `oferta-${Date.now()}`,
        slug: form.slug,
        buyer: form.buyer.trim(),
        date: toBr(form.date),
        price,
        heads,
        note: form.note.trim(),
      },
      ...offers,
    ])
    setOpen(false)
    onToast('Oferta registrada para comparação. Ela não altera nenhum número do lote.')
  }
  const show = (error?: string) => (submitted ? error : undefined)

  return (
    <>
      <aside className="offer-disclaimer">
        <Info aria-hidden="true" />
        <span>
          <strong>Oferta é só referência. Ela não vira venda sozinha.</strong>
          <small>
            Compare preços e transforme em venda somente quando o negócio estiver fechado.
          </small>
        </span>
        <Button icon={<Plus aria-hidden="true" />} onClick={openForm} disabled={!options.length}>
          Registrar oferta
        </Button>
      </aside>
      {visible.length ? (
        <div className="offers-grid">
          {visible.map((offer) => {
            const record = getRecord(offer.slug)!
            return (
              <article className="offer-card" key={offer.id}>
                <header>
                  <span>
                    <small>OFERTA EM {offer.date}</small>
                    <h2>{offer.buyer}</h2>
                  </span>
                  <strong>
                    {money(offer.price)} <small>/ @</small>
                  </strong>
                </header>
                <p>
                  {offer.heads ? `${offer.heads} cabeças · ` : ''}
                  {record.name}
                  {offer.note ? ` · ${offer.note}` : ''}
                </p>
                <OfferComparison price={offer.price} record={record} />
                <Button
                  variant="secondary"
                  icon={<ArrowRight aria-hidden="true" />}
                  onClick={() =>
                    onRegister({
                      slug: offer.slug,
                      price: offer.price,
                      heads: offer.heads ?? undefined,
                      buyer: offer.buyer,
                    })
                  }
                >
                  Registrar venda com este preço
                </Button>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="no-results">
          <TrendingUp aria-hidden="true" />
          <h2>Nenhuma oferta registrada</h2>
          <p>
            Quando um frigorífico ou comprador fizer uma proposta, registre aqui para comparar com a
            cotação e com o seu ponto de equilíbrio.
          </p>
          {options.length ? <Button onClick={openForm}>Registrar oferta</Button> : null}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Registrar oferta">
        <form className="form-stack" onSubmit={submit} noValidate>
          <label className="select-field">
            <span>Lote</span>
            <select value={form.slug} onChange={(e) => set('slug')(e.target.value)}>
              {options.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.name} — saldo {option.balance}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Comprador"
            list="offer-buyers"
            value={form.buyer}
            error={show(errors.buyer)}
            placeholder="Busque ou digite um novo nome"
            onChange={(e) => set('buyer')(e.target.value)}
          />
          <datalist id="offer-buyers">
            {buyers.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {form.buyer.trim() && !buyers.includes(form.buyer.trim()) && (
            <p className="field-hint">
              <Plus aria-hidden="true" /> Novo comprador: será adicionado aos cadastros.
            </p>
          )}
          <div className="form-grid">
            <Field
              label="Data"
              type="date"
              max={TODAY_ISO}
              value={form.date}
              error={show(errors.date)}
              onChange={(e) => set('date')(e.target.value)}
            />
            <Field
              label="Preço por @"
              inputMode="decimal"
              value={form.price}
              error={show(errors.price)}
              placeholder="Ex.: 315,00"
              onChange={(e) => set('price')(e.target.value)}
              suffix={<span className="field-suffix">R$ / @</span>}
            />
            <Field
              label="Quantidade de cabeças (opcional)"
              inputMode="numeric"
              value={form.heads}
              error={show(errors.heads)}
              onChange={(e) => set('heads')(e.target.value)}
            />
          </div>
          <Field
            label="Observação (opcional)"
            value={form.note}
            onChange={(e) => set('note')(e.target.value)}
          />
          {price > 0 && formRecord && <OfferComparison price={price} record={formRecord} />}
          <div className="modal__actions">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Registrar oferta</Button>
          </div>
        </form>
      </Modal>
    </>
  )
}

function OfferComparison({ price, record }: { price: number; record: LivestockRecord }) {
  const toQuote = round2(price - referenceQuote.value)
  const toBreakEven = record.breakEven === null ? null : round2(price - record.breakEven)
  return (
    <div className="offer-comparisons">
      <ComparisonLine
        diff={toQuote}
        text={(abs, word) => `${abs} / @ ${word} da cotação de referência`}
        evenText="Igual à cotação de referência"
      />
      {toBreakEven !== null && (
        <ComparisonLine
          diff={toBreakEven}
          text={(abs, word) =>
            `${abs} / @ ${word} do seu ponto de equilíbrio${toBreakEven < 0 ? ': dá prejuízo' : ''}`
          }
          evenText="Igual ao seu ponto de equilíbrio: não dá lucro"
        />
      )}
    </div>
  )
}

function ComparisonLine({
  diff,
  text,
  evenText,
}: {
  diff: number
  text: (abs: string, word: 'acima' | 'abaixo') => string
  evenText: string
}) {
  const tone = diff < 0 ? 'below' : diff > 0 ? 'above' : 'even'
  const Icon = tone === 'below' ? TrendingDown : tone === 'above' ? TrendingUp : Minus
  return (
    <span className={tone}>
      <Icon aria-hidden="true" />
      <strong>
        {tone === 'even'
          ? evenText
          : `${diff < 0 ? '−' : '+'} ${text(money(Math.abs(diff)), diff < 0 ? 'abaixo' : 'acima')}`}
      </strong>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Partes compartilhadas
// ---------------------------------------------------------------------------

function FeeLines({
  fees,
  setFees,
  errors,
  currencyOnly = false,
}: {
  fees: Fee[]
  setFees: (fees: Fee[]) => void
  errors: (string | undefined)[]
  currencyOnly?: boolean
}) {
  const directTotal = round2(fees.reduce((sum, fee) => sum + (fee.mode === '%' ? 0 : fee.value), 0))
  const hasPercent = fees.some((fee) => fee.mode === '%')
  return (
    <fieldset className="fee-editor">
      <legend>Despesas da venda (opcional)</legend>
      {fees.length ? (
        <div className="fee-lines">
          {fees.map((fee, index) => (
            <div key={index}>
              <label>
                <span className="fee-lines__label">Despesa</span>
                <input
                  value={fee.name}
                  placeholder="Frete, comissão, taxa"
                  aria-invalid={Boolean(errors[index])}
                  onChange={(e) =>
                    setFees(fees.map((f, i) => (i === index ? { ...f, name: e.target.value } : f)))
                  }
                />
              </label>
              <label>
                <span className="fee-lines__label">Valor {fee.mode === '%' ? '(%)' : '(R$)'}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={fee.value}
                  aria-invalid={Boolean(errors[index])}
                  onChange={(e) =>
                    setFees(
                      fees.map((f, i) => (i === index ? { ...f, value: Number(e.target.value) } : f)),
                    )
                  }
                />
              </label>
              {!currencyOnly && (
                <label>
                  <span className="fee-lines__label">Unidade</span>
                  <select
                    value={fee.mode ?? 'R$'}
                    onChange={(e) =>
                      setFees(
                        fees.map((f, i) =>
                          i === index ? { ...f, mode: e.target.value as 'R$' | '%' } : f,
                        ),
                      )
                    }
                  >
                    <option>R$</option>
                    <option>%</option>
                  </select>
                </label>
              )}
              <button
                type="button"
                aria-label={`Remover ${fee.name || 'despesa'}`}
                onClick={() => setFees(fees.filter((_, i) => i !== index))}
              >
                <Trash2 aria-hidden="true" />
              </button>
              {errors[index] && (
                <small className="field__error">
                  <AlertCircle size={16} aria-hidden="true" /> {errors[index]}
                </small>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="field-hint">Sem despesas nesta venda.</p>
      )}
      <Button
        type="button"
        variant="secondary"
        icon={<Plus aria-hidden="true" />}
        onClick={() => setFees([...fees, { name: '', value: 0, mode: 'R$' }])}
      >
        Adicionar despesa
      </Button>
      <p className="fee-total">
        <span>Total das despesas</span>
        <strong>
          {hasPercent && !currencyOnly
            ? `${money(directTotal)} + % sobre a receita (no resumo)`
            : money(directTotal)}
        </strong>
      </p>
    </fieldset>
  )
}

function Result({
  label,
  value,
  source,
  detail,
  onOpen,
}: {
  label: string
  value: string
  source: string
  detail?: string
  onOpen?: () => void
}) {
  return (
    <div>
      <span>
        {label}
        <small className={`source-tag source-tag--${source.replace(' ', '-')}`}>{source}</small>
        {detail && <em>{detail}</em>}
      </span>
      <strong>{value}</strong>
      {onOpen && (
        <button type="button" onClick={onOpen} aria-label={`Ver os custos que formam o ${label.toLowerCase()}`}>
          <ExternalLink aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

