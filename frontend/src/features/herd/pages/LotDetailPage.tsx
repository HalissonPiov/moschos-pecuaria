/*
 * Detalhe do lote ou animal (Etapa 2.3), integrado no pacote 4 (RF04, RF05, RN02, RN04).
 *
 * Rota: /fazenda/:propriedadeId/rebanho/:registroId
 * Parâmetros de URL (abrem direto por link):
 *   ?aba=geral | animais | custos | painel | vendas | movimentacoes | historico
 *        Na v1.0 aparecem Visão geral e Animais (4). Custos (5), Painel e Vendas (7),
 *        Movimentações e Histórico (A4) ficam ocultas até o pacote delas (recursos.ts).
 *   ?salvo=lote | animal | editado   aviso de quem acabou de salvar o registro
 *   ?tipo= ?periodo=                 filtros do Histórico (A4)
 *   Aba Animais: ?buscaAnimal= ?situacao= ?pastoAnimal= ?raca= ?dados= ?animal=07
 *   Aba Movimentações: ?estornadas=1
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Beef,
  CalendarClock,
  Camera,
  CheckCircle2,
  CircleDot,
  Edit3,
  FileImage,
  FileSpreadsheet,
  FileText,
  Filter,
  LockKeyhole,
  MapPin,
  MoreHorizontal,
  Power,
  RotateCcw,
  Scale,
  SkipForward,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wheat,
} from 'lucide-react'
import { motion } from 'motion/react'
import AppShell from '@/shared/layout/AppShell'
import { Button, Modal, StateView, Toast } from '@/shared/ui/UI'
import {
  DEFAULT_YIELD,
  TODAY,
  daysBetween,
  decimal,
  money,
  referenceQuote,
  salesForRecord,
  type LivestockRecord,
} from '@/shared/demo/data'
import { useCorrections } from '@/shared/demo/corrections'
import { ApiError } from '@/shared/api/client'
import type { AnimalApi, CustoApi, VendaApi } from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import { propertyNotFoundCopy, useActiveProperty } from '@/shared/routing/navigation'
import {
  CalculationContent,
  MarginLabel,
  QuoteComparison,
  ReferenceQuote,
  SoldLockBanner,
  StatusAction,
  StatusBadge,
} from '@/shared/ui/BusinessRules'
import LotAnimals from '@/features/herd/components/LotAnimals'
import LotMovements from '@/features/herd/components/LotMovements'
import LotCorrections from '@/features/herd/components/LotCorrections'
import { alterarAtivo, alterarSituacao, excluirRegistro, type RegistroDetalhe } from '@/features/herd/api'
import { usePastos, useRegistro } from '@/features/herd/hooks'
import { listarCustos } from '@/features/costs/api'
import { listarVendas } from '@/features/sales/api'
import { useCotacaoDeReferencia, type Referencia } from '@/features/market/model'
import type { QuoteInfo } from '@/shared/ui/BusinessRules'
import { ordensDosAnimais, paraSaleRecord } from '@/features/sales/model'
import {
  idade,
  idadeMedia,
  isoParaBr,
  paraLivestockRecord,
  paraLotAnimal,
  rotuloSexo,
} from '@/features/herd/model'

const allTabs = [
  ['geral', 'Visão geral'],
  ['animais', 'Animais'],
  ['custos', 'Custos'],
  ['painel', 'Painel'],
  ['vendas', 'Vendas'],
  ['movimentacoes', 'Movimentações'],
  ['historico', 'Histórico'],
] as const

/** Abas visíveis na v1.0: cada uma aparece quando o pacote dela é integrado. */
function tabOn(key: (typeof allTabs)[number][0]) {
  if (key === 'movimentacoes' || key === 'historico') return recursoLigado('movimentacoes')
  return true
}

const savedMessages: Record<string, (registro: RegistroDetalhe) => string> = {
  lote: (registro) => `Lote cadastrado. ${registro.cabecas_total} animais criados.`,
  animal: () => 'Animal cadastrado.',
  editado: () => 'Alterações salvas.',
  parcial: () =>
    'Salvo, mas alguns dados opcionais não foram gravados. Complete na aba Animais ou edite o lote.',
}

/** Oferta de comprador da referência, usada no bloco de ofertas da aba Vendas. */
const lotOffer = { buyer: 'Frigorífico União', price: 312, date: '12/11/2026' }

const sortKey = (date: string) => date.split('/').reverse().join('')

export default function LotDetailPage() {
  const navigate = useNavigate()
  const { registroId } = useParams()
  const { base, id: propertyId, found } = useActiveProperty()
  const { carga, definir, recarregar } = useRegistro(propertyId, registroId)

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
  if (carga.estado === 'carregando') {
    return (
      <AppShell>
        <StateView type="loading" title="Carregando o registro" text="Buscando o lote ou animal." />
      </AppShell>
    )
  }
  if (carga.estado === 'erro') {
    return (
      <AppShell>
        {carga.naoEncontrado ? (
          <StateView
            type="empty"
            title="Lote ou animal não encontrado"
            text="Este registro não existe nesta propriedade. Volte ao rebanho e escolha outro."
            actionLabel="Voltar para o rebanho"
            onAction={() => navigate(`${base}/rebanho`)}
          />
        ) : (
          <StateView type="error" onAction={recarregar} />
        )}
      </AppShell>
    )
  }
  return <LotDetail key={carga.dados.id} registro={carga.dados} onChange={definir} />
}

function LotDetail({
  registro,
  onChange,
}: {
  registro: RegistroDetalhe
  onChange: (registro: RegistroDetalhe) => void
}) {
  const navigate = useNavigate()
  const { base, id: propertyId } = useActiveProperty()
  const record = paraLivestockRecord(registro, propertyId)
  const { referencia } = useCotacaoDeReferencia(propertyId)
  const quote = referencia?.cotacao ?? null
  const { carga: cargaPastos } = usePastos(propertyId)
  const pastos = cargaPastos.estado === 'pronto' ? cargaPastos.dados : []
  const [params, setParams] = useSearchParams()
  const [helpOpen, setHelpOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dangerOpen, setDangerOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(() => {
    const saved = params.get('salvo')
    return saved && saved in savedMessages ? savedMessages[saved](registro) : null
  })
  const menuRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    // O aviso de "salvo" vale uma vez: some do endereço para não voltar num recarregar.
    if (!params.has('salvo')) return
    const updated = new URLSearchParams(params)
    updated.delete('salvo')
    setParams(updated, { replace: true })
  }, [params, setParams])

  useEffect(() => {
    if (!menuOpen) return
    function close(event: MouseEvent | globalThis.KeyboardEvent) {
      if (event instanceof globalThis.KeyboardEvent) {
        if (event.key === 'Escape') setMenuOpen(false)
        return
      }
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [menuOpen])

  const individual = record.kind === 'Individual'
  const noun = individual ? 'animal' : 'lote'
  const tabs = allTabs.filter(([key]) => tabOn(key) && !(individual && key === 'animais'))
  const requested = params.get('aba') || 'geral'
  const tab = tabs.some(([key]) => key === requested) ? requested : 'geral'
  const linked = registro.tem_vinculos
  const sales = salesForRecord(record.slug)
  const canSell = record.balance > 0 && !record.inactive && !record.locked
  const canBuy = record.balance > 0 && !record.inactive && !record.locked

  function changeTab(next: string) {
    const updated = new URLSearchParams(params)
    updated.set('aba', next)
    setParams(updated)
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const keys: Record<string, number> = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }
    if (!(event.key in keys)) return
    event.preventDefault()
    const [key] = tabs[keys[event.key]]
    changeTab(key)
    tabRefs.current[key]?.focus()
  }

  async function changeStatus(next: string) {
    try {
      onChange(
        await alterarSituacao(
          propertyId,
          registro.id,
          next === 'Pronto para venda' ? 'pronto_para_venda' : 'em_producao',
        ),
      )
      return true
    } catch (erro) {
      setToast(
        erro instanceof ApiError && erro.status === 409
          ? erro.message
          : 'Não foi possível mudar o status agora. Tente de novo.',
      )
      return false
    }
  }

  async function reactivate() {
    setMenuOpen(false)
    try {
      onChange(await alterarAtivo(propertyId, registro.id, true))
      setToast(`${record.name} reativado.`)
    } catch {
      setToast(`Não foi possível reativar ${record.name}. Tente de novo.`)
    }
  }

  async function confirmDanger() {
    try {
      if (linked) await alterarAtivo(propertyId, registro.id, false)
      else await excluirRegistro(propertyId, registro.id)
      navigate(`${base}/rebanho`, {
        state: { aviso: linked ? `${record.name} inativado.` : `${record.name} excluído.` },
      })
    } catch (erro) {
      setDangerOpen(false)
      setToast(
        erro instanceof ApiError && erro.status === 409
          ? erro.message
          : `Não foi possível ${linked ? 'inativar' : 'excluir'} agora. Tente de novo.`,
      )
    }
  }

  const marginValue = record.netMargin

  return (
    <AppShell>
      <div className="lot-detail">
        <button type="button" className="back-link" onClick={() => navigate(`${base}/rebanho`)}>
          ← Voltar para o rebanho
        </button>
        {record.locked && (
          <SoldLockBanner
            item={individual ? 'Animal' : 'Lote'}
            hint={
              recursoLigado('correcaoJustificada')
                ? 'Para corrigir, abra o custo ou a venda e use Corrigir com justificativa. As correções ficam listadas no fim desta página.'
                : undefined
            }
          />
        )}
        {record.inactive && (
          <div className="rb-lock-note">
            <Power aria-hidden="true" />
            <p>
              <strong>{individual ? 'Animal inativo' : 'Lote inativo'}</strong>
              <span>Ele não aparece nas listas de escolha. Reative para voltar a usá-lo.</span>
            </p>
            <Button variant="secondary" onClick={reactivate}>
              Reativar
            </Button>
          </div>
        )}
        <header className="lot-hero">
          <div className="lot-hero__identity">
            <span className="kind-badge">
              <Beef aria-hidden="true" /> {record.kind}
            </span>
            <h1>{record.name}</h1>
            <p>
              <span>{record.origin}</span>
              <span>Formado em {record.formationDate}</span>
              {recursoLigado('pastos') && record.pasture !== '—' && (
                <span>
                  <MapPin aria-hidden="true" />{' '}
                  {record.pastureCount > 1 ? `${record.pastureCount} pastos` : record.pasture}
                </span>
              )}
            </p>
            <div className="lot-hero__status">
              <StatusBadge status={record.status} />
              <div className="balance-tag">
                <strong>{record.balance}</strong>
                <span>
                  de {record.original} {record.original === 1 ? 'animal' : 'animais'}
                  <br />
                  no saldo
                </span>
              </div>
            </div>
          </div>
          <div className="lot-hero__actions">
            {!record.locked && !record.inactive && (
              <Button
                variant="secondary"
                icon={<Edit3 />}
                onClick={() => navigate(`${base}/rebanho/${record.slug}/editar`)}
              >
                Editar {noun}
              </Button>
            )}
            <div className="rb-menu" ref={menuRef}>
              <button
                type="button"
                className="icon-button"
                aria-label="Mais opções"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
              >
                <MoreHorizontal aria-hidden="true" />
              </button>
              {menuOpen && (
                <div className="rb-menu__list" role="menu">
                  {!record.locked && !record.inactive && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => navigate(`${base}/rebanho/${record.slug}/editar`)}
                    >
                      <Edit3 aria-hidden="true" /> Editar {noun}
                    </button>
                  )}
                  {record.inactive ? (
                    <button type="button" role="menuitem" onClick={reactivate}>
                      <RotateCcw aria-hidden="true" /> Reativar
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      className={linked ? '' : 'rb-danger-link'}
                      onClick={() => {
                        setMenuOpen(false)
                        setDangerOpen(true)
                      }}
                    >
                      {linked ? <Power aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                      {linked ? `Inativar ${noun}` : `Excluir ${noun}`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="lot-numbers">
            <LotNumber
              label="Custo acumulado"
              amount={record.accumulatedCost}
              note={<small>aquisição + custos confirmados − estornos</small>}
            />
            <LotNumber
              label="Custo por cabeça no saldo"
              amount={record.balance > 0 ? record.costPerHead : null}
              note={
                <small>
                  {record.balance > 0
                    ? `${money(record.balanceCost)} ÷ ${record.balance} no saldo`
                    : 'saldo zerado'}
                </small>
              }
            />
            <LotNumber
              label="Custo por @ do saldo"
              amount={record.costPerArroba}
              suffix=" / @"
              note={
                <small>
                  {record.costPerArroba !== null
                    ? `custo do saldo ÷ ${decimal(record.balanceArrobas)} @ estimadas`
                    : 'saldo zerado'}
                </small>
              }
            />
            <LotNumber
              label="Margem líquida"
              amount={marginValue}
              signed
              positive={marginValue !== null && marginValue > 0}
              negative={marginValue !== null && marginValue < 0}
              note={
                <>
                  {marginValue === null && <small>sem venda ainda</small>}
                  <MarginLabel
                    balance={record.balance}
                    hasSale={record.hasSale}
                    onHelp={() => setHelpOpen(true)}
                  />
                </>
              }
            />
          </div>
        </header>
        <div className="lot-status-row">
          {record.inactive ? (
            <p className="status-explainer">Reative o {noun} para mudar o status.</p>
          ) : (
            <StatusAction status={record.status} kind={record.kind} onChange={changeStatus} />
          )}
        </div>
        {quote &&
          (record.balance > 0 ? (
            <QuoteComparison
              record={record}
              quoteValue={quote.value}
              breakEvenLabel="Ponto de equilíbrio do saldo"
            />
          ) : (
            <p className="rb-muted-line">
              Sem animais no saldo: não há comparativo com a cotação de referência.
            </p>
          ))}

        <div className="lot-tabs" aria-label={`Informações do ${noun}`} role="tablist">
          {tabs.map(([key, label], index) => (
            <button
              type="button"
              role="tab"
              id={`aba-${key}`}
              aria-controls={`painel-${key}`}
              aria-selected={tab === key}
              tabIndex={tab === key ? 0 : -1}
              key={key}
              ref={(node) => {
                tabRefs.current[key] = node
              }}
              className={tab === key ? 'active' : ''}
              onClick={() => changeTab(key)}
              onKeyDown={(event) => onTabKey(event, index)}
            >
              {label}
            </button>
          ))}
        </div>

        <motion.div
          className="lot-tab-content"
          key={tab}
          role="tabpanel"
          id={`painel-${tab}`}
          aria-labelledby={`aba-${tab}`}
          tabIndex={0}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
        >
          {tab === 'geral' && (
            <Overview onTab={changeTab} record={record} registro={registro} referencia={referencia} />
          )}
          {tab === 'custos' && (
            <Costs
              record={record}
              onAll={() => navigate(`${base}/custos?busca=${encodeURIComponent(record.name)}`)}
            />
          )}
          {tab === 'animais' && !individual && (
            <LotAnimals
              record={record}
              animals={registro.animais.map((animal) => paraLotAnimal(animal, pastos))}
              propertyId={propertyId}
              pastos={pastos}
              onChange={onChange}
            />
          )}
          {tab === 'painel' && (
            <LotPanel
              record={record}
              yieldPct={Number(registro.rendimento_pct)}
              quote={quote}
              onHelp={() => setHelpOpen(true)}
            />
          )}
          {tab === 'vendas' && (
            <Sales
              record={record}
              quote={quote}
              onHelp={() => setHelpOpen(true)}
              onSale={(price) =>
                navigate(
                  `${base}/vendas?acao=registrar&lote=${record.slug}${price ? `&preco=${price}` : ''}`,
                )
              }
              onSimulate={() => navigate(`${base}/vendas?aba=simulador&lote=${record.slug}`)}
              onOffers={() => navigate(`${base}/vendas?aba=ofertas&lote=${record.slug}`)}
            />
          )}
          {tab === 'movimentacoes' && <LotMovements key={record.slug} record={record} />}
          {tab === 'historico' && <History record={record} />}
        </motion.div>

        {(canBuy || canSell) && (
          <div className="lot-fixed-actions">
            {canBuy && (
              <Button
                variant="secondary"
                icon={<Camera />}
                onClick={() => navigate(`${base}/custos/nova-compra?lote=${record.slug}`)}
              >
                Registrar compra
              </Button>
            )}
            {canSell && (
              <Button
                icon={<TrendingUp />}
                onClick={() => navigate(`${base}/vendas?acao=registrar&lote=${record.slug}`)}
              >
                Registrar venda
              </Button>
            )}
          </div>
        )}
        {recursoLigado('correcaoJustificada') && (
          <LotCorrections propertyId={propertyId} registroId={registro.id} locked={record.locked} />
        )}
      </div>

      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Como calculamos">
        <CalculationContent />
      </Modal>
      <Modal
        open={dangerOpen}
        onClose={() => setDangerOpen(false)}
        title={linked ? `Inativar ${record.name}?` : `Excluir ${record.name}?`}
      >
        <p className="modal-copy">
          {linked
            ? `O ${noun} sai das listas de escolha, mas animais, custos, vendas e movimentações são preservados. Você pode reativá-lo com “Mostrar inativos” no Rebanho.`
            : `O ${noun} não tem custos, vendas nem movimentações e será removido com os animais dele. Esta ação não pode ser desfeita.`}
        </p>
        <div className="modal__actions">
          <Button variant="ghost" onClick={() => setDangerOpen(false)}>
            Cancelar
          </Button>
          <Button variant="danger" icon={linked ? <Power /> : <Trash2 />} onClick={confirmDanger}>
            {linked ? `Inativar ${noun}` : `Excluir ${noun}`}
          </Button>
        </div>
      </Modal>
      <Toast message={toast} onClose={() => setToast(null)} />
    </AppShell>
  )
}

function LotNumber({
  label,
  amount,
  suffix = '',
  note,
  signed,
  positive,
  negative,
}: {
  label: string
  amount: number | null
  suffix?: string
  note: ReactNode
  signed?: boolean
  positive?: boolean
  negative?: boolean
}) {
  return (
    <div className={positive ? 'positive' : negative ? 'rb-negative' : ''}>
      <span>{label}</span>
      <strong>
        {amount === null ? (
          '—'
        ) : (
          <>
            {signed && amount !== 0 ? (amount > 0 ? '+ ' : '− ') : ''}
            <i>R$</i>
            {decimal(Math.abs(amount))}
            {suffix}
          </>
        )}
      </strong>
      {note}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Visão geral
// ---------------------------------------------------------------------------

function DocIcon({ type }: { type: 'pdf' | 'foto' | 'planilha' }) {
  if (type === 'foto') return <FileImage aria-hidden="true" />
  if (type === 'planilha') return <FileSpreadsheet aria-hidden="true" />
  return <FileText aria-hidden="true" />
}

function Overview({
  onTab,
  record,
  registro,
  referencia,
}: {
  onTab: (tab: string) => void
  record: LivestockRecord
  registro: RegistroDetalhe
  /** RN27; undefined enquanto carrega. */
  referencia: Referencia | undefined
}) {
  const individual = record.kind === 'Individual'
  const animal: AnimalApi | undefined = individual ? registro.animais[0] : undefined
  const maxValue = Math.max(...record.costsByCategory.map((line) => line.value), 1)
  const lines = [...record.costsByCategory].sort((a, b) =>
    a.kind === b.kind ? b.value - a.value : a.kind === 'aquisicao' ? -1 : 1,
  )
  const events = useHistoryEvents(record).slice(0, 3)
  const age = individual ? idade(animal?.data_nascimento ?? null) : idadeMedia(registro)
  const weight = record.avgWeightKg
  return (
    <div className="overview-grid">
      <section className="detail-panel">
        <div className="detail-panel__heading">
          <div>
            <span className="eyebrow">DESDE {record.formationDate}</span>
            <h2>Resumo do {individual ? 'animal' : 'lote'}</h2>
          </div>
        </div>
        <dl className="lot-facts">
          <div>
            <dt>Raça</dt>
            <dd>{record.breed}</dd>
          </div>
          <div>
            <dt>{individual ? 'Idade' : 'Idade média'}</dt>
            <dd>{age ? `${animal?.nascimento_estimado ? 'cerca de ' : ''}${age}` : '—'}</dd>
          </div>
          {recursoLigado('pastos') && (
            <div>
              <dt>Pasto</dt>
              <dd>{record.pastureCount > 1 ? `${record.pastureCount} pastos` : record.pasture}</dd>
            </div>
          )}
          <div>
            <dt>Origem</dt>
            <dd>{record.origin === 'Aquisição' ? 'Compra' : 'Nascimento na propriedade'}</dd>
          </div>
          <div>
            <dt>Formação</dt>
            <dd>{record.formationDate}</dd>
          </div>
          <div>
            <dt>{individual ? 'Peso inicial' : 'Peso médio inicial'}</dt>
            <dd>{weight ? `${decimal(weight, 0)} kg` : '—'}</dd>
          </div>
          {Number(registro.custo_aquisicao) > 0 && (
            <div>
              <dt>Custo de aquisição</dt>
              <dd>{money(Number(registro.custo_aquisicao))}</dd>
            </div>
          )}
        </dl>
        {animal && (
          <dl className="lot-facts individual-overview" aria-label="Dados do animal">
            <div>
              <dt>Nome</dt>
              <dd>{animal.nome ?? '—'}</dd>
            </div>
            <div>
              <dt>Brinco</dt>
              <dd>{animal.brinco ?? '—'}</dd>
            </div>
            <div>
              <dt>Sexo</dt>
              <dd>{animal.sexo ? rotuloSexo[animal.sexo] : '—'}</dd>
            </div>
            <div>
              <dt>Cor</dt>
              <dd>{animal.cor ?? '—'}</dd>
            </div>
            <div>
              <dt>Nascimento</dt>
              <dd>
                {animal.data_nascimento
                  ? `${isoParaBr(animal.data_nascimento)}${animal.nascimento_estimado ? ' · aproximada' : ''}`
                  : '—'}
              </dd>
            </div>
            {animal.observacao && (
              <div>
                <dt>Observação</dt>
                <dd>{animal.observacao}</dd>
              </div>
            )}
          </dl>
        )}
        {recursoLigado('anotacoesDoLote') && (
          <div className="lot-note">
            <strong>Anotações</strong>
            <p>{record.notes || 'Nenhuma anotação.'}</p>
          </div>
        )}
        {recursoLigado('caracteristicasDoLote') && (
          <div className="free-characteristics">
            <strong>Características livres</strong>
            {record.attributes.length === 0 ? (
              <p className="rb-muted-line">Nenhuma característica cadastrada.</p>
            ) : (
              record.attributes.map((attribute) => (
                <span key={attribute.name}>
                  <Tag aria-hidden="true" />
                  {attribute.name}: {attribute.value}
                </span>
              ))
            )}
          </div>
        )}
        {recursoLigado('documentosDoLote') && (
          <div className="record-documents">
            <strong>Documentos anexos</strong>
            {record.documents.length === 0 ? (
              <p className="rb-muted-line">Nenhum documento anexado.</p>
            ) : (
              <ul className="rb-doc-list">
                {record.documents.map((doc) => (
                  <li key={doc.name}>
                    <DocIcon type={doc.type} />
                    <span>
                      {doc.name}
                      <small>
                        {doc.type === 'pdf' ? 'PDF' : doc.type === 'foto' ? 'Foto' : 'Planilha'} ·{' '}
                        {doc.size}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
      <section className="detail-panel">
        <div className="detail-panel__heading">
          <div>
            <span className="eyebrow">CUSTOS POR CATEGORIA</span>
            <h2>{money(record.accumulatedCost)}</h2>
          </div>
          <button type="button" className="text-link" onClick={() => onTab('custos')}>
            Ver custos
          </button>
        </div>
        {lines.length === 0 ? (
          <p className="rb-muted-line">Nenhum custo lançado.</p>
        ) : (
          <div className="category-bars">
            {lines.map((line) => (
              <CategoryBar
                key={line.category}
                label={line.category}
                value={money(line.value)}
                width={`${Math.max(4, Math.round((line.value / maxValue) * 100))}%`}
              />
            ))}
          </div>
        )}
      </section>
      {referencia && (
        <section className="detail-panel detail-panel--wide">
          <ReferenceQuote quote={referencia.cotacao} market={referencia.praca} />
        </section>
      )}
      {recursoLigado('movimentacoes') && (
        <section className="detail-panel detail-panel--wide">
          <div className="detail-panel__heading">
            <div>
              <span className="eyebrow">ATIVIDADE RECENTE</span>
              <h2>Últimos acontecimentos</h2>
            </div>
            <button type="button" className="text-link" onClick={() => onTab('historico')}>
              Ver histórico
            </button>
          </div>
          {events.length === 0 ? (
            <p className="rb-muted-line">Nada registrado ainda.</p>
          ) : (
            <ul className="recent-list">
              {events.map(({ id, date, title, text, icon: Icon }) => (
                <li key={id}>
                  <span aria-hidden="true">
                    <Icon />
                  </span>
                  <p>
                    <strong>{title}</strong>
                    <small>{text}</small>
                  </p>
                  <time>{date}</time>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

function CategoryBar({ label, value, width }: { label: string; value: string; width: string }) {
  return (
    <div>
      <p>
        <span>{label}</span>
        <strong>{value}</strong>
      </p>
      <i aria-hidden="true">
        <b style={{ width }} />
      </i>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Custos
// ---------------------------------------------------------------------------

function Costs({ record, onAll }: { record: LivestockRecord; onAll: () => void }) {
  const { id: propertyId } = useActiveProperty()
  const [entries, setEntries] = useState<CustoApi[] | null>(null)
  const [failed, setFailed] = useState(false)
  const { base } = useActiveProperty()

  useEffect(() => {
    let active = true
    listarCustos(propertyId, record.slug)
      .then((custos) => active && setEntries(custos.filter((custo) => !custo.estornado_em)))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [propertyId, record.slug, record.accumulatedCost])

  const confirmed = record.costsByCategory.filter((line) => line.kind === 'custo')
  const confirmedTotal = confirmed.reduce((total, line) => total + line.value, 0)
  return (
    <section className="detail-panel full-panel">
      <div className="detail-panel__heading">
        <div>
          <span className="eyebrow">CUSTO ACUMULADO</span>
          <h2>{money(record.accumulatedCost)}</h2>
          <p>
            {record.acquisitionCost
              ? `${money(record.acquisitionCost)} de aquisição + ${money(confirmedTotal)} de custos confirmados.`
              : `${money(confirmedTotal)} de custos confirmados.`}{' '}
            Estornos não entram.
          </p>
        </div>
        <Button variant="secondary" onClick={onAll}>
          Ver na tela de Custos
        </Button>
      </div>
      {record.locked && (
        <div className="rb-lock-note">
          <LockKeyhole aria-hidden="true" />
          <p>
            <strong>Somente leitura</strong>
            <span>Os custos deste lote estão travados porque ele foi vendido.</span>
          </p>
        </div>
      )}
      {record.costsByCategory.length === 0 ? (
        <StateView
          type="empty"
          title="Nenhum custo lançado"
          text="Use “Registrar compra” para lançar o primeiro custo."
          actionLabel=""
        />
      ) : (
        <>
          <h3 className="rb-subtitle">Por categoria</h3>
          <div className="rb-category-table" role="table" aria-label="Custos por categoria">
            {[...record.costsByCategory]
              .sort((a, b) => (a.kind === b.kind ? b.value - a.value : a.kind === 'aquisicao' ? -1 : 1))
              .map((line) => (
                <div role="row" key={line.category}>
                  <span role="cell">{line.category}</span>
                  <small role="cell">{line.kind === 'aquisicao' ? 'Aquisição' : 'Confirmado'}</small>
                  <b role="cell">{money(line.value)}</b>
                </div>
              ))}
            <div role="row" className="rb-total">
              <span role="cell">Total</span>
              <small role="cell" />
              <b role="cell">{money(record.accumulatedCost)}</b>
            </div>
          </div>
          {failed ? (
            <p className="rb-muted-line">Não foi possível carregar os lançamentos agora.</p>
          ) : (
            entries &&
            entries.length > 0 && (
              <>
                <h3 className="rb-subtitle">Últimos lançamentos</h3>
                <div className="cost-table">
                  <div className="cost-table__head">
                    <span>Data</span>
                    <span>Categoria</span>
                    <span>Fornecedor</span>
                    <span>Nota</span>
                    <span>Valor</span>
                  </div>
                  {entries.slice(0, 10).map((cost) => (
                    <div className="cost-table__row" key={cost.id}>
                      <time>{isoParaBr(cost.data_compra)}</time>
                      <strong>
                        {cost.categoria}
                        <small className="rb-author">
                          {cost.descricao}
                          {cost.autor ? ` · Lançado por ${cost.autor}` : ''}
                        </small>
                      </strong>
                      <span>{cost.fornecedor ?? '—'}</span>
                      <span>
                        {cost.nota_fiscal_id ? (
                          <Link
                            to={`${base}/custos?aba=notas&nota=${cost.nota_fiscal_id}`}
                            aria-label={`Ver a nota de ${cost.fornecedor ?? 'compra'}`}
                          >
                            <FileText aria-hidden="true" />
                          </Link>
                        ) : (
                          '—'
                        )}
                      </span>
                      <b>{money(Number(cost.valor))}</b>
                    </div>
                  ))}
                </div>
              </>
            )
          )}
        </>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------

function LotPanel({
  record,
  yieldPct,
  quote,
  onHelp,
}: {
  record: LivestockRecord
  yieldPct: number
  /** RN27: cotação de referência, ou null sem nenhuma registrada. */
  quote: QuoteInfo | null
  onHelp: () => void
}) {
  const margin = record.netMargin
  return (
    <div className="lot-panel-grid">
      <section className="detail-panel panel-highlight">
        <span className="eyebrow">CUSTO ACUMULADO</span>
        <strong>
          <i>R$</i> {decimal(record.accumulatedCost)}
        </strong>
        <p>Aquisição + custos confirmados</p>
      </section>
      <section className="detail-panel">
        <span className="eyebrow">CUSTO ALOCADO ÀS VENDAS</span>
        <strong>
          <i>R$</i> {decimal(record.allocatedCost)}
        </strong>
        <p>{record.hasSale ? 'Saiu com os animais vendidos' : 'Nenhuma venda ainda'}</p>
      </section>
      <section className="detail-panel">
        <span className="eyebrow">CUSTO DO SALDO</span>
        <strong>
          <i>R$</i> {decimal(record.balanceCost)}
        </strong>
        <p>
          {record.balance > 0
            ? `${money(record.balanceCost)} ÷ ${record.balance} = ${money(record.costPerHead)} por cabeça`
            : 'Saldo zerado'}
        </p>
      </section>
      <section className="detail-panel">
        <span className="eyebrow">CUSTO POR @ DO SALDO</span>
        <strong>
          {record.costPerArroba !== null ? (
            <>
              <i>R$</i> {decimal(record.costPerArroba)} <small>/ @</small>
            </>
          ) : (
            '—'
          )}
        </strong>
        <p>
          {record.costPerArroba !== null && record.avgWeightKg
            ? `${record.balance} × ${decimal(record.avgWeightKg, 0)} kg × ${decimal(yieldPct, 0)}% ÷ 15 = ${decimal(record.balanceArrobas)} @ · ${money(record.balanceCost)} ÷ ${decimal(record.balanceArrobas)} @`
            : record.balance > 0
              ? 'Informe o peso dos animais para estimar as arrobas do saldo.'
              : 'Sem animais no saldo'}
        </p>
      </section>
      <section className={`detail-panel panel-highlight ${margin !== null && margin < 0 ? 'rb-negative' : ''}`}>
        <span className="eyebrow">MARGEM LÍQUIDA</span>
        <strong className={margin !== null && margin > 0 ? 'positive' : ''}>
          {margin === null ? (
            '—'
          ) : (
            <>
              {margin > 0 ? '+ ' : margin < 0 ? '− ' : ''}
              <i>R$</i> {decimal(Math.abs(margin))}
            </>
          )}
        </strong>
        {margin === null && <p>Sem venda ainda</p>}
        <MarginLabel balance={record.balance} hasSale={record.hasSale} onHelp={onHelp} />
      </section>
      <section className="detail-panel detail-panel--wide break-even">
        {record.breakEven !== null ? (
          <>
            <div>
              <span className="eyebrow">PONTO DE EQUILÍBRIO DO SALDO</span>
              <h2>Você precisa receber pelo menos</h2>
              <strong>
                <i>R$</i> {decimal(record.breakEven)} <small>/ @</small>
              </strong>
            </div>
            <div className="scale-visual">
              <Scale aria-hidden="true" />
              <b>
                {quote &&
                  record.quoteDifference !== null &&
                  `Cotação de referência: ${money(quote.value)} / @ (${
                    record.quoteDifference >= 0
                      ? `${money(record.quoteDifference)} / @ acima`
                      : `${money(Math.abs(record.quoteDifference ?? 0))} / @ abaixo`
                  }). `}
                Despesas de venda (frete, taxas) ainda somam a este valor.
              </b>
            </div>
          </>
        ) : (
          <div>
            <span className="eyebrow">PONTO DE EQUILÍBRIO</span>
            <h2>Sem animais no saldo</h2>
            <p>
              {record.hasSale
                ? 'Todo o custo já saiu com as vendas. Veja o equilíbrio de cada venda na aba Vendas.'
                : 'Os animais saíram por baixa, sem venda. O custo ficou sem receita.'}
            </p>
          </div>
        )}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Vendas
// ---------------------------------------------------------------------------

function Sales({
  record,
  quote,
  onHelp,
  onSale,
  onSimulate,
  onOffers,
}: {
  record: LivestockRecord
  /** RN27: cotação de referência, ou null sem nenhuma registrada. */
  quote: QuoteInfo | null
  onHelp: () => void
  onSale: (price?: number) => void
  onSimulate: () => void
  onOffers: () => void
}) {
  const { id: propertyId } = useActiveProperty()
  const [vendas, setVendas] = useState<VendaApi[] | null>(null)
  const [failed, setFailed] = useState(false)
  const offersOn = recursoLigado('ofertasDeCompradores')

  useEffect(() => {
    let active = true
    listarVendas(propertyId, record.slug)
      .then((lista) => active && setVendas(lista.filter((venda) => !venda.estornada_em)))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [propertyId, record.slug, record.balance])

  const sales = (vendas ?? []).map((venda) => paraSaleRecord(venda, record.balance))
  const canSell = record.balance > 0 && !record.locked && !record.inactive
  const vsQuote = lotOffer.price - referenceQuote.value
  const vsBreakEven = record.breakEven !== null ? lotOffer.price - record.breakEven : null
  if (failed) {
    return <StateView type="error" title="Não foi possível carregar as vendas" onAction={() => window.location.reload()} />
  }
  if (vendas === null) {
    return <StateView type="loading" title="Buscando as vendas..." />
  }
  return (
    <div className="sales-layout">
      {sales.length === 0 ? (
        <section className="detail-panel">
          <StateView
            type="empty"
            title="Nenhuma venda registrada"
            text={
              canSell
                ? 'Registre a venda quando fechar negócio: o custo alocado e as margens são calculados na hora.'
                : 'Este registro não tem animais no saldo para vender.'
            }
            actionLabel={canSell ? 'Registrar venda' : ''}
            onAction={() => onSale()}
          />
        </section>
      ) : (
        sales.map((sale, index) => (
          <section className="detail-panel" key={sale.id}>
            <div className="detail-panel__heading">
              <div>
                <span className="eyebrow">VENDA EM {sale.date}</span>
                <h2>
                  {sale.heads} {sale.heads === 1 ? 'animal vendido' : 'animais vendidos'} ·{' '}
                  {sale.buyer}
                </h2>
              </div>
              <span className="rb-sale-badge">
                <CheckCircle2 aria-hidden="true" /> Registrada
              </span>
            </div>
            <p className="rb-muted-line">
              {decimal(sale.arrobas)} @ × {money(sale.price)} / @
              {sale.liveWeight
                ? ` · peso vivo ${decimal(sale.liveWeight, 0)} kg · rendimento ${decimal(sale.yieldRate, 0)}%`
                : ' · arrobas de carcaça informadas'}
              {vendas[index].animais.length > 0 && ` · animais ${ordensDosAnimais(vendas[index])}`}
            </p>
            <dl className="sale-numbers">
              <div>
                <dt>Receita</dt>
                <dd>{money(sale.revenue)}</dd>
              </div>
              <div>
                <dt>Custo alocado ({money(sale.costPerHead)} por cabeça)</dt>
                <dd>− {money(sale.allocatedCost)}</dd>
              </div>
              <div>
                <dt>Margem bruta · sobre custos diretos</dt>
                <dd>{sale.grossMargin >= 0 ? '+' : '−'} {money(Math.abs(sale.grossMargin))}</dd>
              </div>
              <div>
                <dt>
                  Despesas da venda
                  {sale.expenseLines.length > 0 &&
                    ` (${sale.expenseLines.map((line) => line.name.toLowerCase()).join(', ')})`}
                </dt>
                <dd>− {money(sale.expenses)}</dd>
              </div>
              <div>
                <dt>Margem líquida</dt>
                <dd>{sale.netMargin >= 0 ? '+' : '−'} {money(Math.abs(sale.netMargin))}</dd>
              </div>
              <div>
                <dt>Custo por @ · equilíbrio desta venda</dt>
                <dd>
                  {money(sale.costPerArroba)} / @ · {money(sale.breakEven)} / @
                </dd>
              </div>
            </dl>
            <MarginLabel balance={record.balance} hasSale onHelp={onHelp} />
            <p className="authorship">
              Lançado por {sale.author} em {sale.date}.
            </p>
          </section>
        ))
      )}
      {canSell && (
        <aside className="sale-cta">
          <TrendingUp aria-hidden="true" />
          <h2>{sales.length ? 'Quer vender mais animais?' : 'Pronto para vender?'}</h2>
          <p>
            {record.breakEven !== null
              ? `Para não ter prejuízo, a arroba precisa valer pelo menos ${money(record.breakEven)}, mais as despesas da venda.`
              : 'Informe o peso dos animais para ver o preço mínimo da arroba.'}
          </p>
          <Button onClick={() => onSale()}>Registrar venda</Button>
          {recursoLigado('simuladorDeVenda') && (
            <Button variant="secondary" onClick={onSimulate}>
              Simular venda
            </Button>
          )}
          {quote && (
            <small>
              Cotação registrada: {money(quote.value)} / @ · {quote.market} · {quote.date}
            </small>
          )}
        </aside>
      )}
      {offersOn && canSell && vsBreakEven !== null && (
        <section className="lot-offer-block">
          <div>
            <span className="eyebrow">OFERTA DE COMPRADOR · {lotOffer.date}</span>
            <h2>
              {lotOffer.buyer} · {money(lotOffer.price)} / @
            </h2>
            <ul className="rb-offer-compare">
              <li className={vsQuote < 0 ? 'loss' : 'gain'}>
                {vsQuote < 0 ? <TrendingDown aria-hidden="true" /> : <TrendingUp aria-hidden="true" />}
                {money(Math.abs(vsQuote))} / @ {vsQuote < 0 ? 'abaixo' : 'acima'} da cotação de
                referência
              </li>
              <li className={vsBreakEven < 0 ? 'loss' : 'gain'}>
                {vsBreakEven < 0 ? <TrendingDown aria-hidden="true" /> : <TrendingUp aria-hidden="true" />}
                {money(Math.abs(vsBreakEven))} / @ {vsBreakEven < 0 ? 'abaixo' : 'acima'} do seu
                ponto de equilíbrio{vsBreakEven < 0 ? ': vender por este preço dá prejuízo' : ''}
              </li>
            </ul>
          </div>
          <div className="rb-offer-actions">
            <Button onClick={() => onSale(lotOffer.price)}>Registrar venda com este preço</Button>
            <Button variant="secondary" onClick={onOffers}>
              Ver ofertas
            </Button>
          </div>
          <small>Oferta é só referência. Ela não vira venda sozinha.</small>
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Histórico
// ---------------------------------------------------------------------------

type HistoryEvent = {
  id: string
  type: string
  date: string
  title: string
  text: string
  icon: typeof Wheat
  badge?: string
}

function useHistoryEvents(record: LivestockRecord): HistoryEvent[] {
  const corrections = useCorrections(record.slug)
  const individual = record.kind === 'Individual'
  const events: HistoryEvent[] = []
  if (record.original > 0) {
    events.push({
      id: 'formacao',
      type: 'Entradas',
      date: record.formationDate,
      title: individual ? 'Animal cadastrado' : `Lote formado com ${record.original} animais`,
      text:
        (record.acquisitionCost ? `Aquisição ${money(record.acquisitionCost)} · ` : '') +
        'lançado por João Batista',
      icon: ArrowUpRight,
    })
  }
  // Custos e notas entram no Histórico com o A4, a partir da API.
  for (const sale of salesForRecord(record.slug)) {
    events.push({
      id: sale.id,
      type: 'Vendas',
      date: sale.date,
      title: `Venda de ${sale.heads} animais · ${sale.buyer}`,
      text: `Margem líquida sobre custos diretos: ${sale.netMargin >= 0 ? '+' : '−'} ${money(Math.abs(sale.netMargin))} · lançado por ${sale.author}`,
      icon: TrendingUp,
    })
    events.push({
      id: `${sale.id}-status`,
      type: 'Status',
      date: sale.date,
      title: 'Status alterado automaticamente',
      text: sale.closesRecord
        ? 'Vendido: o saldo chegou a zero com a venda'
        : `Parcialmente vendido após a venda de ${sale.heads} animais`,
      icon: CircleDot,
    })
  }
  record.writeOffs.forEach((writeOff, index) => {
    events.push({
      id: `baixa-${index}`,
      type: 'Baixas',
      date: writeOff.date,
      title: `Baixa por ${writeOff.type.toLowerCase()} · ${writeOff.heads} animais`,
      text: 'Custo mantido no lote · lançado por Ana Batista',
      icon: ArrowDownLeft,
    })
  })
  if (record.status === 'Encerrado' && record.writeOffs.length) {
    events.push({
      id: 'status-encerrado',
      type: 'Status',
      date: record.writeOffs[record.writeOffs.length - 1].date,
      title: 'Status alterado automaticamente',
      text: 'Encerrado: todos os animais saíram por baixa, sem venda',
      icon: CircleDot,
    })
  }
  if (record.status === 'Pronto para venda') {
    events.push({
      id: 'status-pronto',
      type: 'Status',
      date: '01/11/2026',
      title: 'Marcado como pronto para venda',
      text: 'Alterado por João Batista',
      icon: CircleDot,
    })
  }
  if (record.slug === 'lote-safra-24') {
    events.push(
      {
        id: 'safra-baixa',
        type: 'Baixas',
        date: '22/09/2026',
        title: 'Baixa por morte · 1 animal',
        text: 'Lançada por Ana Batista · estornada em 18/11/2026',
        icon: ArrowDownLeft,
        badge: 'Estornada',
      },
      {
        id: 'safra-estorno',
        type: 'Estornos',
        date: '18/11/2026',
        title: 'Baixa de 22/09/2026 estornada',
        text: 'Animal #14 voltou ao saldo · por João Batista',
        icon: RotateCcw,
      },
      {
        id: 'safra-pulado',
        type: 'Previstos',
        date: '05/10/2026',
        title: 'Ração mensal · previsto de 05/10/2026 pulado',
        text: 'Recorrência mensal · não entrou no custo · por João Batista',
        icon: SkipForward,
        badge: 'Pulado',
      },
    )
  }
  for (const correction of corrections) {
    events.push({
      id: correction.id,
      type: 'Correções',
      date: correction.date,
      title: `Correção com justificativa · ${correction.target}`,
      text: `Antes: ${correction.before} · Depois: ${correction.after} · “${correction.reason}” · por ${correction.author}`,
      icon: Edit3,
      badge: 'Correção',
    })
  }
  return events.sort((a, b) => sortKey(b.date).localeCompare(sortKey(a.date)))
}

const historyTypes = [
  'Todos',
  'Custos',
  'Notas',
  'Vendas',
  'Entradas',
  'Baixas',
  'Estornos',
  'Previstos',
  'Status',
  'Correções',
]

function History({ record }: { record: LivestockRecord }) {
  const [params, setParams] = useSearchParams()
  const filter = params.get('tipo') || 'Todos'
  const period = params.get('periodo') || 'Todo o período'
  const events = useHistoryEvents(record).filter(
    (event) =>
      (filter === 'Todos' || event.type === filter) &&
      (period === 'Todo o período' ||
        (period === 'Últimos 30 dias'
          ? daysBetween(event.date) <= 30
          : event.date.slice(-4) === TODAY.slice(-4))),
  )
  function set(key: string, value: string, fallback: string) {
    const next = new URLSearchParams(params)
    if (value === fallback) next.delete(key)
    else next.set(key, value)
    setParams(next)
  }
  return (
    <section className="detail-panel full-panel">
      <div className="history-toolbar">
        <div>
          <span className="eyebrow">TUDO EM ORDEM</span>
          <h2>Histórico do {record.kind === 'Individual' ? 'animal' : 'lote'}</h2>
        </div>
        <label>
          <Filter aria-hidden="true" />
          Tipo
          <select value={filter} onChange={(event) => set('tipo', event.target.value, 'Todos')}>
            {historyTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          <CalendarClock aria-hidden="true" />
          Período
          <select
            value={period}
            onChange={(event) => set('periodo', event.target.value, 'Todo o período')}
          >
            <option>Todo o período</option>
            <option>Últimos 30 dias</option>
            <option>Este ano</option>
          </select>
        </label>
      </div>
      {events.length === 0 ? (
        <StateView
          type="empty"
          title="Nada neste filtro"
          text="Mude o tipo ou o período para ver outros acontecimentos."
          actionLabel=""
        />
      ) : (
        <ol className="timeline">
          {events.map(({ id, date, title, text, icon: Icon, badge }) => (
            <li key={id} className={badge === 'Estornada' ? 'is-reversed' : ''}>
              <time>{date}</time>
              <span aria-hidden="true">
                <Icon />
              </span>
              <p>
                <strong>
                  {title}
                  {badge && (
                    <em className={`rb-history-badge rb-history-badge--${badge.toLowerCase()}`}>
                      {badge === 'Pulado' ? (
                        <SkipForward aria-hidden="true" />
                      ) : badge === 'Estornada' ? (
                        <RotateCcw aria-hidden="true" />
                      ) : (
                        <Edit3 aria-hidden="true" />
                      )}
                      {badge}
                    </em>
                  )}
                </strong>
                <small>{text}</small>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
