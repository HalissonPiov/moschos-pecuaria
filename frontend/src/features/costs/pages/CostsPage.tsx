/*
 * Custos — sub-abas Lançamentos · Notas · A confirmar · A pagar · Projeção · Categorias.
 *
 * Estado na rota (abre direto por link):
 *   ?aba=lancamentos|notas|confirmar|pagar|projecao|categorias
 *   Lançamentos: busca, periodo (30|mes|ano), pagamento (pago|a-pagar|vencido), vence7=1,
 *                fornecedor, categoria, lote, estornados=1, ordem=valor, lancamento=<id>
 *   Notas: situacao (pago|a-pagar), nota=<id>
 *   A confirmar: historico=1 (mostra pulados, cancelados e encerrados)
 *   Projeção: meses=3|6|12, lote
 *   Categorias: inativas=1
 *   novo=previsto abre "Lançar previsto".
 *
 * Lançamentos e Categorias (5), Notas (6), A pagar (A2), A confirmar e "Lançar previsto" (A6)
 * vêm da API. Recorrência (A7), Projeção (A8), filtros por período, fornecedor, pagamento e
 * destino (A9) e cor da categoria (M6) ficam ocultos até o pacote de cada um
 * (shared/config/recursos.ts).
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  Ban,
  CalendarClock,
  CalendarX,
  Camera,
  Check,
  ChevronRight,
  CircleDollarSign,
  CircleHelp,
  Edit3,
  FileText,
  Filter,
  Info,
  Lock,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  SkipForward,
  TriangleAlert,
  Undo2,
  WalletCards,
  X,
} from 'lucide-react'
import { motion } from 'motion/react'
import AppShell from '@/shared/layout/AppShell'
import PredictedCostModal, {
  addPeriod,
  brToIso,
  isoToBr,
  parseMoney,
  periodicities,
  periodicityFromApi,
  periodicityToApi,
  shortDate,
  type Periodicity,
  type PredictedDraft,
} from '@/features/costs/components/PredictedCostModal'
import { JustificationField, SoldLockBanner, justificationError } from '@/shared/ui/BusinessRules'
import { Button, Field, Modal, StateView, Toast } from '@/shared/ui/UI'
import { daysBetween, decimal, money, parseBrDate } from '@/shared/demo/data'
import { ApiError } from '@/shared/api/client'
import type {
  CategoriaApi,
  CustoApi,
  NotaApi,
  PagamentoApi,
  ProjecaoApi,
  RecorrenciaApi,
  SaidaApi,
  SituacaoDoPrevisto,
} from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import {
  alterarCategoriaAtiva,
  alterarPagamento,
  alterarRecorrencia,
  cancelarPrevisto,
  confirmarPrevisto,
  criarCategoria,
  encerrarRecorrencia,
  editarCusto,
  editarNota,
  editarPrevisto,
  estornarCusto,
  excluirCategoria,
  excluirNota,
  lancarPrevisto,
  listarCategorias,
  listarCustos,
  listarNotas,
  listarPrevistos,
  listarRecorrencias,
  obterProjecao,
  pularPrevisto,
  renomearCategoria,
  trocarFotoDaNota,
} from '@/features/costs/api'
import FotoDaNota from '@/features/costs/components/FotoDaNota'
import { comprimirImagem } from '@/shared/media/comprimirImagem'
import { propertyNotFoundCopy, useActiveProperty, usePropriedadeAtiva } from '@/shared/routing/navigation'
import { hojeIso } from '@/features/herd/model'
import { listarRegistros } from '@/features/herd/api'

// ---------------------------------------------------------------------------
// Dados de demonstração (coerentes com a Etapa 0.11; hoje = 20/11/2026)
// ---------------------------------------------------------------------------

/**
 * RN13: dias de aviso de vencimento, parâmetro da propriedade (A2; padrão 7).
 * Configurações > Parâmetros muda o valor, e a propriedade ativa passa a usar o novo.
 */
function useDiasDeAviso() {
  return usePropriedadeAtiva()?.propriedade.dias_alerta_vencimento ?? 7
}

/** Hoje, no formato da tela (dd/mm/aaaa), pela data real. */
const hojeBr = () => isoToBr(hojeIso())

/** RF15. "unknown": custos lançados antes do A2, sem a situação informada. */
type Payment =
  | { status: 'paid'; paidOn: string; due?: string }
  | { status: 'payable'; due: string }
  | { status: 'unknown' }

export type Entry = {
  id: string
  /** Id do custo na API (0 nos itens de demonstração das abas ocultas). */
  costId: number
  categoryId: number
  /** Lote vendido: somente leitura (RN05). */
  locked: boolean
  date: string
  description: string
  supplier: string
  category: string
  value: number
  destination: string
  payment: Payment
  author: string
  noteId: string | null
  recurrence: string | null
  reversedOn?: string
}

type Receipt = {
  id: string
  noteId: number
  supplier: string
  date: string
  total: number
  number: string | null
  author: string
  /** Lançamentos não estornados ligados à nota. */
  linked: number
  /** Total da nota menos a soma dos lançamentos (RN08: só avisa). */
  difference: number
}

function paraReceipt(nota: NotaApi): Receipt {
  return {
    id: String(nota.id),
    noteId: nota.id,
    supplier: nota.fornecedor,
    date: isoToBr(nota.data_compra),
    total: Number(nota.valor_total),
    number: nota.numero_documento,
    author: nota.autor ?? '—',
    linked: nota.lancamentos_ativos,
    difference: Number(nota.diferenca),
  }
}

type PendingStatus = 'ativo' | 'pulado' | 'cancelado' | 'encerrado'

export type PendingItem = {
  id: string
  /** Id do previsto na API. */
  costId: number
  categoryId: number
  /** Lote vendido por inteiro: o previsto só pode ser cancelado (RN05). */
  locked: boolean
  title: string
  /** Como o item aparece no toast de confirmação ("A próxima ração..."). */
  shortName: string
  destination: string
  date: string
  value: number
  category: string
  supplier: string
  /** Recorrência de onde o previsto veio (RF13, A7). */
  recurrenceId: number | null
  recurrence: Periodicity | null
  status: PendingStatus
  endedOn?: string
}

const pendingStatus: Record<SituacaoDoPrevisto, PendingStatus> = {
  pendente: 'ativo',
  pulado: 'pulado',
  cancelado: 'cancelado',
  encerrado: 'encerrado',
}

/** RF14 (A6) e RF13 (A7): previsto da API no formato de A confirmar. */
function paraPending(custo: CustoApi): PendingItem {
  const status = custo.situacao_previsto
    ? pendingStatus[custo.situacao_previsto]
    : custo.estornado_em
      ? 'cancelado'
      : 'ativo'
  return {
    id: String(custo.id),
    costId: custo.id,
    categoryId: custo.categoria_id,
    locked: custo.bloqueado,
    title: custo.descricao,
    shortName: custo.descricao.toLowerCase(),
    destination: custo.registro,
    date: isoToBr(custo.data_compra),
    value: Number(custo.valor),
    category: custo.categoria,
    supplier: custo.fornecedor ?? '',
    recurrenceId: custo.recorrencia_id,
    recurrence: custo.periodicidade ? periodicityFromApi(custo.periodicidade) : null,
    status,
    endedOn:
      status === 'encerrado' && custo.estornado_em
        ? isoToBr(custo.estornado_em.slice(0, 10))
        : undefined,
  }
}

type Category = {
  id: number
  name: string
  count: number
  color: string
  active: boolean
  suggested: boolean
}

const categoryColors = [
  ['green', 'Verde'],
  ['olive', 'Oliva'],
  ['sand', 'Areia'],
  ['navy', 'Azul-marinho'],
  ['gray', 'Cinza'],
] as const

/** Situação de pagamento da API (RF15) no formato da lista. */
function paraPayment(custo: CustoApi): Payment {
  if (custo.situacao_pagamento === 'a_pagar' && custo.data_vencimento)
    return { status: 'payable', due: isoToBr(custo.data_vencimento) }
  if (custo.situacao_pagamento === 'pago')
    return {
      status: 'paid',
      paidOn: isoToBr(custo.data_pagamento ?? custo.data_compra),
      due: custo.data_vencimento ? isoToBr(custo.data_vencimento) : undefined,
    }
  return { status: 'unknown' }
}

/** Custo da API no formato da lista. */
function paraEntry(custo: CustoApi): Entry {
  const date = isoToBr(custo.data_compra)
  return {
    id: String(custo.id),
    costId: custo.id,
    categoryId: custo.categoria_id,
    locked: custo.bloqueado,
    date,
    description: custo.descricao,
    supplier: custo.fornecedor ?? 'Sem fornecedor',
    category: custo.categoria,
    value: Number(custo.valor),
    destination: custo.registro,
    payment: paraPayment(custo),
    author: custo.autor ?? '—',
    noteId: custo.nota_fiscal_id === null ? null : String(custo.nota_fiscal_id),
    recurrence: custo.periodicidade ? periodicityFromApi(custo.periodicidade) : null,
    reversedOn: custo.estornado_em ? isoToBr(custo.estornado_em.slice(0, 10)) : undefined,
  }
}

/** A cor da categoria (M6) não existe no modelo: todas usam a mesma até lá. */
function paraCategory(categoria: CategoriaApi): Category {
  return {
    id: categoria.id,
    name: categoria.nome,
    count: categoria.lancamentos,
    color: 'green',
    active: categoria.ativa,
    suggested: categoria.sugerida,
  }
}

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------

function isOverdue(entry: Entry) {
  return entry.payment.status === 'payable' && daysBetween(entry.payment.due, hojeBr()) > 0
}
function daysUntilDue(entry: Entry) {
  return entry.payment.status === 'payable' ? daysBetween(hojeBr(), entry.payment.due) : Infinity
}
function isActivePayable(entry: Entry) {
  return entry.payment.status === 'payable' && !entry.reversedOn
}
function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}
function isLocked(entry: Entry) {
  return entry.locked
}

function PaymentBadge({ entry }: { entry: Entry }) {
  let kind = 'payable'
  let icon: ReactNode = <CalendarClock aria-hidden="true" />
  let text = ''
  if (entry.reversedOn) {
    kind = 'reversed'
    icon = <Undo2 aria-hidden="true" />
    text = `Estornado em ${shortDate(entry.reversedOn)}`
  } else if (entry.payment.status === 'paid') {
    kind = 'paid'
    icon = <Check aria-hidden="true" />
    text = 'Pago'
  } else if (entry.payment.status === 'unknown') {
    kind = 'unknown'
    icon = <CircleHelp aria-hidden="true" />
    text = 'Pagamento não informado'
  } else {
    const late = daysBetween(entry.payment.due, hojeBr())
    if (late > 0) {
      kind = 'overdue'
      icon = <TriangleAlert aria-hidden="true" />
      text = `Vencido há ${plural(late, 'dia', 'dias')}`
    } else if (late === 0) {
      kind = 'overdue'
      icon = <TriangleAlert aria-hidden="true" />
      text = 'Vence hoje'
    } else {
      text = `A pagar · vence ${shortDate(entry.payment.due)}`
    }
  }
  return (
    <span className={`payment-badge payment-badge--${kind}`}>
      {icon}
      {text}
    </span>
  )
}

type ToastState = {
  message: string
  action?: { label: string; onClick: () => void }
  tone?: 'success' | 'error' | 'info'
}

const tabLabels: [string, string][] = [
  ['lancamentos', 'Lançamentos'],
  ['notas', 'Notas'],
  ['confirmar', 'A confirmar'],
  ['pagar', 'A pagar'],
  ['projecao', 'Projeção'],
  ['categorias', 'Categorias'],
]

/** Sub-abas visíveis na v1.0: cada uma aparece quando o pacote dela é integrado. */
function tabOn(key: string) {
  if (key === 'confirmar') return recursoLigado('custosPrevistos')
  if (key === 'projecao') return recursoLigado('projecaoDeSaidas')
  return true
}

/** Mensagem da API para erros de regra (409 e 422); para o resto, um texto genérico. */
function apiMessage(erro: unknown, fallback: string) {
  if (erro instanceof ApiError && (erro.status === 0 || erro.status === 409 || erro.status === 422))
    return erro.message
  return fallback
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

export default function CostsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tabs = tabLabels.filter(([key]) => tabOn(key))
  const requested = params.get('aba') || 'lancamentos'
  const tab = tabs.some(([key]) => key === requested) ? requested : 'lancamentos'
  const { base, id, found } = useActiveProperty()
  const [load, setLoad] = useState<'loading' | 'error' | 'ready'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [entries, setEntries] = useState<Entry[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [pending, setPending] = useState<PendingItem[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [toast, setToast] = useState<ToastState | null>(null)
  const [payingId, setPayingId] = useState<string | null>(null)
  const [reversingId, setReversingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const predictedOpen = recursoLigado('custosPrevistos') && params.get('novo') === 'previsto'

  useEffect(() => {
    if (!found) return
    let active = true
    setLoad('loading')
    Promise.all([listarCustos(id), listarCategorias(id), listarNotas(id), listarPrevistos(id)])
      .then(([custos, categorias, notas, previstos]) => {
        if (!active) return
        setEntries(custos.map(paraEntry))
        setPending(previstos.map(paraPending))
        setCategories(categorias.map(paraCategory))
        setReceipts(notas.map(paraReceipt))
        setLoad('ready')
      })
      .catch(() => active && setLoad('error'))
    return () => {
      active = false
    }
  }, [id, found, attempt])

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  function changeTab(next: string) {
    const nextParams = new URLSearchParams()
    if (next !== 'lancamentos') nextParams.set('aba', next)
    setParams(nextParams)
  }

  function notify(message: string, action?: ToastState['action'], tone?: ToastState['tone']) {
    setToast({ message, action, tone })
  }

  function replaceEntry(custo: CustoApi) {
    const updated = paraEntry(custo)
    setEntries((rows) => rows.map((row) => (row.id === updated.id ? updated : row)))
    return updated
  }

  function updateEntry(entryId: string, patch: Partial<Entry>) {
    setEntries((rows) => rows.map((row) => (row.id === entryId ? { ...row, ...patch } : row)))
  }

  async function reverse(target: Entry, justification?: string) {
    setBusy(true)
    try {
      replaceEntry(await estornarCusto(id, target.costId, justification))
      if (target.noteId) {
        listarNotas(id)
          .then((notas) => setReceipts(notas.map(paraReceipt)))
          .catch(() => undefined)
      }
      setReversingId(null)
      setParam('lancamento', null)
      notify(`Lançamento estornado. O custo do ${target.destination} foi recalculado.`)
    } catch (erro) {
      setReversingId(null)
      notify(apiMessage(erro, 'Não foi possível estornar agora. Tente de novo.'), undefined, 'error')
    } finally {
      setBusy(false)
    }
  }

  /** RF15: marca como pago na API; "Desfazer" volta para a situação anterior (RN12). */
  async function pay(target: Entry, paidOn: string) {
    const previous = target.payment
    setBusy(true)
    try {
      replaceEntry(await alterarPagamento(id, target.costId, { situacao: 'pago', data_pagamento: paidOn }))
      setPayingId(null)
      notify(
        `Pagamento registrado em ${isoToBr(paidOn)}. O custo do lote não muda.`,
        previous.status === 'payable'
          ? {
              label: 'Desfazer',
              onClick: () => {
                alterarPagamento(id, target.costId, {
                  situacao: 'a_pagar',
                  data_vencimento: previous.due.split('/').reverse().join('-'),
                })
                  .then(replaceEntry)
                  .catch(() => notify('Não foi possível desfazer agora.', undefined, 'error'))
              },
            }
          : undefined,
      )
    } catch (erro) {
      setPayingId(null)
      notify(apiMessage(erro, 'Não foi possível registrar o pagamento agora.'), undefined, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function saveEdit(
    target: Entry,
    patch: { description: string; value: number; categoryId: number; justification?: string },
  ) {
    try {
      replaceEntry(
        await editarCusto(id, target.costId, {
          descricao: patch.description,
          valor: patch.value.toFixed(2),
          categoria_id: patch.categoryId,
          justificativa: patch.justification ?? null,
        }),
      )
      setEditingId(null)
      notify(
        patch.justification
          ? 'Correção salva com a justificativa. Os totais e as margens do lote foram recalculados.'
          : 'Lançamento atualizado. Os totais do lote foram recalculados.',
      )
      // As contagens de uso das categorias mudam com a troca de categoria.
      listarCategorias(id)
        .then((categorias) => setCategories(categorias.map(paraCategory)))
        .catch(() => undefined)
    } catch (erro) {
      setEditingId(null)
      notify(apiMessage(erro, 'Não foi possível salvar agora. Tente de novo.'), undefined, 'error')
    }
  }

  /** RF14: grava o previsto; ele vai para A confirmar e não muda o custo (RN11). */
  async function savePredicted(draft: PredictedDraft) {
    const custo = await lancarPrevisto(id, {
      registro_id: draft.registroId,
      categoria_id: draft.categoriaId,
      descricao: draft.title,
      valor: draft.value.toFixed(2),
      data_prevista: draft.date,
      fornecedor: draft.supplier || null,
      periodicidade: draft.recurrence ? periodicityToApi(draft.recurrence) : null,
    })
    const item = paraPending(custo)
    setPending((rows) => [...rows, item])
    setParam('novo', null)
    notify(
      item.recurrence
        ? `Previsto ${item.recurrence.toLowerCase()} lançado para ${item.date}. Ao confirmar, o próximo é gerado.`
        : `Previsto lançado para ${item.date}. Ele aparece em A confirmar e não entra no custo.`,
    )
  }

  /** A recorrência gera o próximo previsto na API (RN14): a lista é lida de novo. */
  async function reloadPending() {
    const items = (await listarPrevistos(id)).map(paraPending)
    setPending(items)
    return items
  }

  function nextOf(items: PendingItem[], recurrenceId: number | null) {
    return items.find((row) => row.recurrenceId === recurrenceId && row.status === 'ativo')
  }

  /** RN11: o previsto passa a realizado e entra no custo do lote. */
  async function confirmPending(item: PendingItem, confirmacao: PendingConfirmation) {
    const custo = await confirmarPrevisto(id, item.costId, {
      valor: confirmacao.value.toFixed(2),
      data_compra: confirmacao.date,
      pagamento: confirmacao.payment,
    })
    setPending((rows) => rows.filter((row) => row.id !== item.id))
    setEntries((rows) => [paraEntry(custo), ...rows])
    const next = item.recurrenceId ? nextOf(await reloadPending(), item.recurrenceId) : undefined
    notify(
      `Confirmado. O valor entrou no custo do ${item.destination}.` +
        (next ? ` O próximo ficou previsto para ${next.date}.` : ''),
    )
  }

  /** RN14: a ocorrência não entra no custo e a recorrência segue com a próxima. */
  async function skipPending(item: PendingItem) {
    const pulo = await pularPrevisto(id, item.costId)
    const skipped = paraPending(pulo.pulado)
    const next = paraPending(pulo.seguinte)
    setPending((rows) => [...rows.map((row) => (row.id === skipped.id ? skipped : row)), next])
    notify(`${item.title} de ${shortDate(item.date)} pulada. A próxima ficou prevista para ${next.date}.`)
  }

  /** RN14: muda o previsto pendente e as próximas ocorrências; os confirmados não mudam. */
  async function changeFuture(item: PendingItem, change: { value: number; recurrence: Periodicity }) {
    await alterarRecorrencia(id, item.recurrenceId!, {
      valor: change.value.toFixed(2),
      periodicidade: periodicityToApi(change.recurrence),
    })
    await reloadPending()
    notify('Próximas ocorrências alteradas. O que já foi confirmado não mudou.')
  }

  async function endRecurrence(item: PendingItem) {
    const recorrencia = await encerrarRecorrencia(id, item.recurrenceId!)
    await reloadPending()
    notify(`Recorrência encerrada em ${isoToBr(recorrencia.encerrada_em ?? hojeIso())}.`)
  }

  async function editPending(item: PendingItem, change: { value: number; date: string }) {
    const custo = await editarPrevisto(id, item.costId, {
      descricao: item.title,
      valor: change.value.toFixed(2),
      categoria_id: item.categoryId,
      data_prevista: change.date,
    })
    const updated = paraPending(custo)
    setPending((rows) => rows.map((row) => (row.id === updated.id ? updated : row)))
    notify('Previsto atualizado.')
  }

  async function cancelPending(item: PendingItem) {
    const updated = paraPending(await cancelarPrevisto(id, item.costId))
    setPending((rows) => rows.map((row) => (row.id === updated.id ? updated : row)))
    notify('Previsto cancelado. Ele continua no histórico.')
  }

  const activePending = pending.filter((item) => item.status === 'ativo')
  const payables = entries.filter(isActivePayable)
  const counts: Record<string, number> = {
    confirmar: activePending.length,
    pagar: payables.length,
  }
  const paying = entries.find((entry) => entry.id === payingId) ?? null
  const reversing = entries.find((entry) => entry.id === reversingId) ?? null
  const editing = entries.find((entry) => entry.id === editingId) ?? null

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

  let content: ReactNode
  if (load === 'loading') {
    content = <StateView type="loading" title="Buscando os custos..." />
  } else if (load === 'error') {
    content = <StateView type="error" onAction={() => setAttempt((value) => value + 1)} />
  } else if (tab === 'lancamentos' && entries.length === 0) {
    content = (
      <StateView
        type="empty"
        title="Ainda não há custos nesta propriedade"
        text="Registre a primeira compra para acompanhar o custo de cada lote."
        actionLabel="Registrar compra"
        onAction={() => navigate(`${base}/custos/nova-compra`)}
      />
    )
  } else {
    content = (
      <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        {tab === 'lancamentos' && <EntriesTab entries={entries} />}
        {tab === 'notas' && (
          <ReceiptsTab
            receipts={receipts}
            entries={entries}
            onUpdate={(nota) => {
              const updated = paraReceipt(nota)
              setReceipts((rows) => rows.map((row) => (row.id === updated.id ? updated : row)))
              // O fornecedor da nota vale para os lançamentos dela.
              setEntries((rows) =>
                rows.map((row) =>
                  row.noteId === updated.id ? { ...row, supplier: updated.supplier } : row,
                ),
              )
            }}
            onDelete={(receiptId) => {
              setReceipts((rows) => rows.filter((row) => row.id !== receiptId))
              setParam('nota', null)
              notify('Nota excluída.')
            }}
            onToast={notify}
          />
        )}
        {tab === 'confirmar' && (
          <ConfirmTab
            items={pending}
            onConfirm={confirmPending}
            onEdit={editPending}
            onCancel={cancelPending}
            onSkip={skipPending}
            onChangeFuture={changeFuture}
            onEnd={endRecurrence}
            onToast={notify}
            onPredict={() => setParam('novo', 'previsto')}
          />
        )}
        {tab === 'pagar' && <PayablesTab entries={entries} onPay={setPayingId} />}
        {tab === 'projecao' && <ProjectionTab propertyId={id} />}
        {tab === 'categorias' && (
          <CategoriesTab categories={categories} setCategories={setCategories} onToast={notify} />
        )}
      </motion.div>
    )
  }

  return (
    <AppShell>
      <div className="costs-page">
        <header className="section-heading costs-heading">
          <div>
            <span className="eyebrow">DINHEIRO BEM CUIDADO</span>
            <h1>Custos</h1>
            <p>Registre gastos e acompanhe o custo de cada lote.</p>
          </div>
          <div className="heading-actions">
            {recursoLigado('custosPrevistos') &&
              (tab === 'lancamentos' || tab === 'confirmar' || tab === 'projecao') && (
                <Button
                  variant="secondary"
                  icon={<CalendarClock aria-hidden="true" />}
                  onClick={() => setParam('novo', 'previsto')}
                >
                  Lançar previsto
                </Button>
              )}
            <Button
              icon={<Camera aria-hidden="true" />}
              onClick={() => navigate(`${base}/custos/nova-compra`)}
            >
              Registrar compra
            </Button>
          </div>
        </header>
        <nav className="cost-tabs" aria-label="Áreas de custos" role="tablist">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? 'active' : ''}
              onClick={() => changeTab(key)}
            >
              {label}
              {counts[key] ? <b>{counts[key]}</b> : null}
            </button>
          ))}
        </nav>
        {content}
      </div>

      <EntryDetail
        entry={entries.find((entry) => entry.id === params.get('lancamento')) ?? null}
        onClose={() => setParam('lancamento', null)}
        onReverse={(entryId) => {
          setParam('lancamento', null)
          setReversingId(entryId)
        }}
        onPay={(entryId) => {
          setParam('lancamento', null)
          setPayingId(entryId)
        }}
        onEdit={(entryId) => {
          setParam('lancamento', null)
          setEditingId(entryId)
        }}
        onOpenNote={(noteId) => setParams(new URLSearchParams({ aba: 'notas', nota: noteId }))}
      />

      {paying && (
        <PayModal
          entry={paying}
          onClose={() => setPayingId(null)}
          busy={busy}
          onConfirm={(paidOn) => void pay(paying, paidOn)}
        />
      )}

      <Modal
        open={Boolean(reversing)}
        onClose={() => setReversingId(null)}
        title="Estornar este lançamento?"
      >
        {reversing && (
          <ReverseEntryForm
            entry={reversing}
            busy={busy}
            onClose={() => setReversingId(null)}
            onConfirm={(justification) => reverse(reversing, justification)}
          />
        )}
      </Modal>

      {editing && (
        <EditEntryModal
          key={editing.id}
          entry={editing}
          categories={categories.filter(
            (category) => category.active || category.id === editing.categoryId,
          )}
          onClose={() => setEditingId(null)}
          onSave={(patch) => saveEdit(editing, patch)}
        />
      )}

      {predictedOpen && (
        <PredictedCostModal
          propertyId={id}
          onClose={() => setParam('novo', null)}
          onSaved={savePredicted}
        />
      )}
      <Toast
        message={toast?.message ?? null}
        action={toast?.action}
        tone={toast?.tone}
        onClose={() => setToast(null)}
      />
    </AppShell>
  )
}

// ---------------------------------------------------------------------------
// Lançamentos
// ---------------------------------------------------------------------------

/** Período do filtro de Lançamentos, pela data de hoje (não pela data fixa do protótipo). */
function inPeriod(date: string, period: string) {
  if (!period) return true
  const today = hojeBr()
  if (period === '30') {
    const days = daysBetween(date, today)
    return days >= 0 && days <= 30
  }
  if (period === 'mes') return date.slice(3) === today.slice(3)
  if (period === 'ano') return date.slice(6) === today.slice(6)
  return true
}

function EntriesTab({ entries }: { entries: Entry[] }) {
  const [params, setParams] = useSearchParams()
  // Filtros por período, fornecedor, pagamento e destino: A9. "Vence em breve": A2.
  const filtersOn = recursoLigado('filtrosDeCustos')
  const dueDays = useDiasDeAviso()
  const only = (on: boolean, value: string) => (on ? value : '')
  const query = params.get('busca') || ''
  const period = only(filtersOn, params.get('periodo') || '')
  const payment = only(filtersOn, params.get('pagamento') || '')
  const due7 = params.get('vence7') === '1'
  const supplier = only(filtersOn, params.get('fornecedor') || '')
  const category = params.get('categoria') || ''
  const destination = only(filtersOn, params.get('lote') || '')
  const showReversed = params.get('estornados') === '1'
  const order = params.get('ordem') || 'recentes'

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: key === 'busca' })
  }

  function clearFilters() {
    const next = new URLSearchParams()
    setParams(next)
  }

  const rows = useMemo(() => {
    const filtered = entries.filter((entry) => {
      if (entry.reversedOn && !showReversed) return false
      if (query && !Object.values(entry).join(' ').toLowerCase().includes(query.toLowerCase()))
        return false
      if (!inPeriod(entry.date, period)) return false
      if (payment === 'pago' && entry.payment.status !== 'paid') return false
      if (payment === 'a-pagar' && entry.payment.status !== 'payable') return false
      if (payment === 'vencido' && !isOverdue(entry)) return false
      if (due7 && !(isActivePayable(entry) && daysUntilDue(entry) <= dueDays)) return false
      if (supplier && entry.supplier !== supplier) return false
      if (category && entry.category !== category) return false
      if (destination && entry.destination !== destination) return false
      return true
    })
    return filtered.sort((a, b) =>
      order === 'valor'
        ? b.value - a.value
        : parseBrDate(b.date).getTime() - parseBrDate(a.date).getTime(),
    )
  }, [entries, query, period, payment, due7, supplier, category, destination, showReversed, order])

  const counted = rows.filter((entry) => !entry.reversedOn)
  const total = counted.reduce((sum, entry) => sum + entry.value, 0)
  const paid = counted.filter((entry) => entry.payment.status === 'paid')
  const open = counted.filter((entry) => entry.payment.status === 'payable')
  const sum = (list: Entry[]) => list.reduce((acc, entry) => acc + entry.value, 0)
  const unique = (key: 'supplier' | 'category' | 'destination') =>
    Array.from(new Set(entries.map((entry) => entry[key]))).sort()
  const hasFilters = Boolean(
    query || period || payment || due7 || supplier || category || destination || showReversed,
  )

  return (
    <>
      <section className="cost-summary">
        <div>
          <span>Total no filtro</span>
          <strong>
            <i>R$</i> {decimal(total)}
          </strong>
          <small>Pago ou a pagar, tudo já está no custo</small>
        </div>
        {(
          <>
        <div>
          <span>Pago</span>
          <strong>
            <i>R$</i> {decimal(sum(paid))}
          </strong>
          <small>{plural(paid.length, 'lançamento', 'lançamentos')}</small>
        </div>
        <div>
          <span>A pagar</span>
          <strong>
            <i>R$</i> {decimal(sum(open))}
          </strong>
          <small>{plural(open.length, 'conta em aberto', 'contas em aberto')}</small>
        </div>
          </>
        )}
      </section>
      <section className="cost-toolbar">
        <label className="search-box">
          <span className="sr-only">Buscar lançamentos</span>
          <Search aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setParam('busca', event.target.value)}
            placeholder="Buscar descrição, fornecedor ou destino"
          />
          {query && (
            <button onClick={() => setParam('busca', null)} aria-label="Limpar busca">
              <X aria-hidden="true" />
            </button>
          )}
        </label>
        <label className="cost-order">
          Ordenar
          <select
            value={order}
            onChange={(event) =>
              setParam('ordem', event.target.value === 'recentes' ? null : event.target.value)
            }
          >
            <option value="recentes">Mais recentes</option>
            <option value="valor">Maior valor</option>
          </select>
        </label>
        <div className="cost-filter-row costs-filters">
          {filtersOn && (
          <FilterSelect
            label="Período"
            value={period}
            onChange={(value) => setParam('periodo', value)}
            options={[
              ['30', 'Últimos 30 dias'],
              ['mes', 'Este mês'],
              ['ano', 'Este ano'],
            ]}
          />
          )}
          {filtersOn && (
          <FilterSelect
            label="Pagamento"
            value={payment}
            onChange={(value) => setParam('pagamento', value)}
            options={[
              ['pago', 'Pago'],
              ['a-pagar', 'A pagar'],
              ['vencido', 'Vencido'],
            ]}
          />
          )}
          <button
            type="button"
            aria-pressed={due7}
            className={due7 ? 'active' : ''}
            onClick={() => setParam('vence7', due7 ? null : '1')}
          >
            <CalendarClock aria-hidden="true" />
            Vence em até {plural(dueDays, 'dia', 'dias')}
          </button>
          {filtersOn && (
          <FilterSelect
            label="Fornecedor"
            value={supplier}
            onChange={(value) => setParam('fornecedor', value)}
            options={unique('supplier').map((name) => [name, name])}
          />
          )}
          <FilterSelect
            label="Categoria"
            value={category}
            onChange={(value) => setParam('categoria', value)}
            options={unique('category').map((name) => [name, name])}
          />
          {filtersOn && (
          <FilterSelect
            label="Destino"
            value={destination}
            onChange={(value) => setParam('lote', value)}
            options={unique('destination').map((name) => [name, name])}
          />
          )}
        </div>
        <label className="inactive-filter">
          <input
            type="checkbox"
            checked={showReversed}
            onChange={(event) => setParam('estornados', event.target.checked ? '1' : null)}
          />
          Mostrar estornados
        </label>
        {hasFilters && (
          <button type="button" className="text-link" onClick={clearFilters}>
            Limpar filtros
          </button>
        )}
      </section>
      {rows.length ? (
        <div className="entry-list">
          {rows.map((entry) => (
            <button
              className={`entry-row entry-row--payment ${entry.reversedOn ? 'is-reversed' : ''}`}
              key={entry.id}
              onClick={() => setParam('lancamento', entry.id)}
            >
              <time>{shortDate(entry.date)}</time>
              <span className="entry-icon">
                {isLocked(entry) ? (
                  <Lock aria-hidden="true" />
                ) : (
                  <CircleDollarSign aria-hidden="true" />
                )}
              </span>
              <span className="entry-main">
                <strong>{entry.description}</strong>
                <small>
                  {entry.supplier} · por {entry.author}
                  {isLocked(entry) ? ' · somente leitura' : ''}
                </small>
              </span>
              <span className="category-chip">{entry.category}</span>
              <span className="entry-destination">{entry.destination}</span>
              <PaymentBadge entry={entry} />
              <b>{money(entry.value)}</b>
              <ChevronRight aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <StateView
          type="empty"
          title="Nenhum lançamento com estes filtros"
          text="Mude ou limpe os filtros para ver os lançamentos."
          actionLabel="Limpar filtros"
          onAction={clearFilters}
        />
      )}
    </>
  )
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  icon,
}: {
  label: string
  /** Quando informado, o filtro aparece só como ícone (o nome fica no tooltip e para leitores de tela). */
  icon?: ReactNode
  value: string
  onChange: (value: string | null) => void
  options: (readonly [string, string])[]
}) {
  return (
    <label className={`filter-chip ${value ? 'active' : ''} ${icon ? 'filter-chip--icon' : ''}`} title={label}>
      {icon}
      <span className={icon ? 'sr-only' : undefined}>{label}</span>
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">Todos</option>
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </label>
  )
}

function EntryDetail({
  entry,
  onClose,
  onReverse,
  onPay,
  onEdit,
  onOpenNote,
}: {
  entry: Entry | null
  onClose: () => void
  onOpenNote: (noteId: string) => void
  onReverse: (id: string) => void
  onPay: (id: string) => void
  onEdit: (id: string) => void
}) {
  const locked = Boolean(entry?.locked)
  const { id: propertyId } = useActiveProperty()
  return (
    <Modal open={Boolean(entry)} onClose={onClose} title="Detalhe do lançamento">
      {entry && (
        <div className="entry-detail">
          <div className="entry-detail__value">
            <PaymentBadge entry={entry} />
            <strong>
              <i>R$</i> {decimal(entry.value)}
            </strong>
          </div>
          <div className="detail-kv">
            <span>
              Descrição<strong>{entry.description}</strong>
            </span>
            <span>
              Destino<strong>{entry.destination}</strong>
            </span>
            <span>
              Fornecedor<strong>{entry.supplier}</strong>
            </span>
            <span>
              Categoria<strong>{entry.category}</strong>
            </span>
            <span>
              Data da compra<strong>{entry.date}</strong>
            </span>
            <span>
              Pagamento
              <strong>
                {entry.payment.status === 'paid'
                  ? `Pago em ${entry.payment.paidOn}`
                  : entry.payment.status === 'payable'
                    ? `A pagar · vence ${entry.payment.due}`
                    : 'Não informado'}
              </strong>
            </span>
            {recursoLigado('recorrencia') && (
              <span>
                Recorrência<strong>{entry.recurrence ?? 'Não recorrente'}</strong>
              </span>
            )}
          </div>
          {entry.noteId && (
            <button type="button" className="entry-note-link" onClick={() => onOpenNote(entry.noteId!)}>
              <FotoDaNota
                propriedadeId={propertyId}
                notaId={Number(entry.noteId)}
                alt={`Nota de ${entry.supplier} de ${entry.date}`}
              />
              <span>
                <FileText aria-hidden="true" /> Ver a nota desta compra
              </span>
            </button>
          )}
          <p className="authorship">
            Lançado por {entry.author}.
            {entry.reversedOn ? ` Estornado em ${entry.reversedOn}.` : ''}
          </p>
          {locked && !entry.reversedOn ? (
            <SoldLockBanner
              item="Lote"
              onCorrect={recursoLigado('correcaoJustificada') ? () => onEdit(entry.id) : undefined}
              onReverse={
                recursoLigado('correcaoJustificada') ? () => onReverse(entry.id) : undefined
              }
            />
          ) : entry.reversedOn ? (
            <p className="support-copy">
              Este lançamento foi estornado e não conta mais no custo do {entry.destination}.
            </p>
          ) : (
            <div className="modal__actions">
              <Button
                variant="ghost"
                icon={<Undo2 aria-hidden="true" />}
                onClick={() => onReverse(entry.id)}
              >
                Estornar
              </Button>
              {entry.payment.status !== 'paid' && !entry.reversedOn && (
                <Button
                  variant="secondary"
                  icon={<Check aria-hidden="true" />}
                  onClick={() => onPay(entry.id)}
                >
                  Marcar como pago
                </Button>
              )}
              <Button icon={<Edit3 aria-hidden="true" />} onClick={() => onEdit(entry.id)}>
                Editar
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function PayModal({
  entry,
  onClose,
  onConfirm,
  busy = false,
}: {
  entry: Entry
  onClose: () => void
  /** Data do pagamento em ISO (aaaa-mm-dd). */
  onConfirm: (paidOn: string) => void
  busy?: boolean
}) {
  const today = hojeIso()
  const purchase = entry.date.split('/').reverse().join('-')
  const [date, setDate] = useState(today)
  const [error, setError] = useState('')
  return (
    <Modal open onClose={onClose} title="Marcar como pago">
      <form
        className="form-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (!date) return setError('Informe a data do pagamento')
          if (date > today) return setError('A data do pagamento não pode ser futura')
          if (date < purchase) return setError('O pagamento não pode ser antes da data da compra')
          onConfirm(date)
        }}
      >
        <p className="modal-copy">
          {entry.description} · {entry.supplier} · {money(entry.value)}. Já está no custo do{' '}
          {entry.destination}; marcar como pago não muda o custo.
        </p>
        <Field
          label="Data do pagamento"
          type="date"
          min={purchase}
          max={today}
          value={date}
          error={error}
          onChange={(event) => {
            setDate(event.target.value)
            setError('')
          }}
        />
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy} icon={<Check aria-hidden="true" />}>
            {busy ? 'Salvando…' : 'Marcar como pago'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * RF16: estorno. Em lote vendido por inteiro, pede a justificativa (RN05, A13).
 */
function ReverseEntryForm({
  entry,
  busy,
  onClose,
  onConfirm,
}: {
  entry: Entry
  busy: boolean
  onClose: () => void
  onConfirm: (justification?: string) => void
}) {
  const [justification, setJustification] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const error = entry.locked && submitted ? justificationError(justification) : undefined
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setSubmitted(true)
        if (entry.locked && justificationError(justification)) return
        onConfirm(entry.locked ? justification.trim() : undefined)
      }}
    >
      <p className="modal-copy">
        O valor sai do custo do {entry.destination} e as margens são recalculadas.
      </p>
      <p className="support-copy">
        {entry.description} · {money(entry.value)}. O lançamento continua no histórico, marcado
        como estornado.
      </p>
      {entry.locked && (
        <JustificationField value={justification} onChange={setJustification} error={error} />
      )}
      <div className="modal__actions">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" variant="danger" icon={<Undo2 aria-hidden="true" />} disabled={busy}>
          {entry.locked ? 'Estornar com justificativa' : 'Estornar'}
        </Button>
      </div>
    </form>
  )
}

function EditEntryModal({
  entry,
  categories,
  onClose,
  onSave,
}: {
  entry: Entry
  categories: Category[]
  onClose: () => void
  onSave: (patch: {
    description: string
    value: number
    categoryId: number
    justification?: string
  }) => void
}) {
  const [description, setDescription] = useState(entry.description)
  const [value, setValue] = useState(decimal(entry.value))
  const [category, setCategory] = useState(entry.categoryId)
  const [justification, setJustification] = useState('')
  const [errors, setErrors] = useState<{
    description?: string
    value?: string
    justification?: string
  }>({})
  return (
    <Modal
      open
      onClose={onClose}
      title={entry.locked ? 'Corrigir com justificativa' : 'Editar lançamento'}
    >
      <form
        className="form-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const amount = parseMoney(value)
          const next = {
            description: description.trim() ? undefined : 'Informe a descrição',
            value: amount > 0 ? undefined : 'Informe o valor',
            justification: entry.locked ? justificationError(justification) : undefined,
          }
          setErrors(next)
          if (next.description || next.value || next.justification) return
          onSave({
            description: description.trim(),
            value: amount,
            categoryId: category,
            justification: entry.locked ? justification.trim() : undefined,
          })
        }}
      >
        <Field
          label="Descrição"
          value={description}
          error={errors.description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <Field
          label="Valor"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          error={errors.value}
          onChange={(event) => setValue(event.target.value)}
          suffix={<span className="field-suffix">R$</span>}
        />
        <label className="select-field">
          <span>Categoria</span>
          <select value={category} onChange={(event) => setCategory(Number(event.target.value))}>
            {categories.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
        {entry.locked && (
          <JustificationField
            value={justification}
            onChange={setJustification}
            error={errors.justification}
          />
        )}
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit">{entry.locked ? 'Salvar correção' : 'Salvar alterações'}</Button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Notas
// ---------------------------------------------------------------------------

function ReceiptsTab({
  receipts,
  entries,
  onUpdate,
  onDelete,
  onToast,
}: {
  receipts: Receipt[]
  entries: Entry[]
  onUpdate: (nota: NotaApi) => void
  onDelete: (id: string) => void
  onToast: (message: string, action?: ToastState['action'], tone?: ToastState['tone']) => void
}) {
  const [params, setParams] = useSearchParams()
  const { id: propertyId, base } = useActiveProperty()
  const navigate = useNavigate()
  const situation = params.get('situacao') || ''
  const openId = params.get('nota')
  const activeEntries = (receiptId: string) =>
    entries.filter((entry) => entry.noteId === receiptId && !entry.reversedOn)

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  const visible = receipts.filter((receipt) => {
    const linked = activeEntries(receipt.id)
    if (situation === 'pago')
      return linked.length > 0 && linked.every((entry) => entry.payment.status === 'paid')
    if (situation === 'a-pagar') return linked.some((entry) => entry.payment.status === 'payable')
    return true
  })
  const open = receipts.find((receipt) => receipt.id === openId) ?? null

  if (receipts.length === 0) {
    return (
      <StateView
        type="empty"
        title="Nenhuma nota guardada ainda"
        text="Ao registrar uma compra com a foto da nota, ela fica guardada aqui, só para os membros da propriedade."
        actionLabel="Registrar compra"
        onAction={() => navigate(`${base}/custos/nova-compra`)}
      />
    )
  }

  return (
    <>
      <section className="gallery-toolbar">
        <div>
          <span className="eyebrow">ARQUIVO DIGITAL</span>
          <h2>Suas notas em um só lugar</h2>
          <p>Fornecedor, autoria e lançamentos vinculados. Só os membros desta propriedade veem as fotos.</p>
        </div>
        <FilterSelect
          label="Pagamento dos lançamentos"
          icon={<WalletCards aria-hidden="true" />}
          value={situation}
          onChange={(value) => setParam('situacao', value)}
          options={[
            ['pago', 'Pago'],
            ['a-pagar', 'A pagar'],
          ]}
        />
      </section>
      {visible.length ? (
        <div className="receipt-gallery">
          {visible.map((receipt) => (
            <article className="receipt-card" key={receipt.id}>
              <button
                className="receipt-card__image"
                onClick={() => setParam('nota', receipt.id)}
                aria-label={`Abrir a nota de ${receipt.supplier} de ${receipt.date}`}
              >
                <FotoDaNota
                  propriedadeId={propertyId}
                  notaId={receipt.noteId}
                  alt={`Nota de ${receipt.supplier} de ${receipt.date}`}
                />
                <span>
                  <FileText aria-hidden="true" />{' '}
                  {plural(receipt.linked, 'lançamento ativo', 'lançamentos ativos')}
                </span>
              </button>
              <div className="receipt-card__body">
                <p>
                  <strong>{receipt.supplier}</strong>
                  <small>
                    {receipt.number ? `NF ${receipt.number}` : 'Sem número'} · {receipt.date}
                  </small>
                  <small>Por {receipt.author}</small>
                </p>
                <b>{money(receipt.total)}</b>
                <button
                  className="icon-button"
                  aria-label={`Ações da nota de ${receipt.supplier}`}
                  onClick={() => setParam('nota', receipt.id)}
                >
                  <MoreHorizontal aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <StateView
          type="empty"
          title="Nenhuma nota com este filtro"
          text="Mude o filtro de pagamento para ver outras notas."
          actionLabel="Ver todas"
          onAction={() => setParam('situacao', null)}
        />
      )}
      {open && (
        <ReceiptDetail
          key={open.id}
          receipt={open}
          linked={activeEntries(open.id)}
          onClose={() => setParam('nota', null)}
          onUpdate={onUpdate}
          onDelete={() => onDelete(open.id)}
          onToast={onToast}
        />
      )}
    </>
  )
}

function ReceiptDetail({
  receipt,
  linked,
  onClose,
  onUpdate,
  onDelete,
  onToast,
}: {
  receipt: Receipt
  linked: Entry[]
  onClose: () => void
  onUpdate: (nota: NotaApi) => void
  onDelete: () => void
  onToast: (message: string, action?: ToastState['action'], tone?: ToastState['tone']) => void
}) {
  const { id: propertyId } = useActiveProperty()
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [supplier, setSupplier] = useState(receipt.supplier)
  const [number, setNumber] = useState(receipt.number ?? '')
  const [supplierError, setSupplierError] = useState('')
  const [busy, setBusy] = useState(false)
  const [photoVersion, setPhotoVersion] = useState(0)

  async function saveData() {
    if (!supplier.trim()) return setSupplierError('Informe o fornecedor')
    setBusy(true)
    try {
      onUpdate(
        await editarNota(propertyId, receipt.noteId, {
          fornecedor: supplier.trim(),
          numero_documento: number.trim() || null,
        }),
      )
      setEditing(false)
      onToast('Dados da nota atualizados.')
    } catch (erro) {
      onToast(apiMessage(erro, 'Não foi possível salvar agora. Tente de novo.'), undefined, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function replacePhoto(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try {
      onUpdate(await trocarFotoDaNota(propertyId, receipt.noteId, await comprimirImagem(file)))
      setPhotoVersion((value) => value + 1)
      onToast('Foto da nota trocada.')
    } catch (erro) {
      onToast(
        erro instanceof ApiError
          ? apiMessage(erro, 'Não foi possível trocar a foto agora.')
          : erro instanceof Error
            ? erro.message
            : 'Não foi possível trocar a foto agora.',
        undefined,
        'error',
      )
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await excluirNota(propertyId, receipt.noteId)
      onDelete()
    } catch (erro) {
      setConfirmDelete(false)
      onToast(apiMessage(erro, 'Não foi possível excluir agora. Tente de novo.'), undefined, 'error')
    } finally {
      setBusy(false)
    }
  }

  if (confirmDelete) {
    return (
      <Modal open onClose={() => setConfirmDelete(false)} title="Excluir esta nota?">
        <p className="modal-copy">
          A nota de {receipt.supplier} de {receipt.date} não tem lançamentos ativos. A foto e os
          dados da nota serão removidos.
        </p>
        <div className="modal__actions">
          <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
            Voltar
          </Button>
          <Button variant="danger" onClick={remove} disabled={busy}>
            Excluir nota
          </Button>
        </div>
      </Modal>
    )
  }
  return (
    <Modal open onClose={onClose} title="Nota da compra">
      <div className="receipt-detail">
        <FotoDaNota
          propriedadeId={propertyId}
          notaId={receipt.noteId}
          versao={photoVersion}
          alt={`Nota de ${receipt.supplier} de ${receipt.date}`}
          className="receipt-detail__photo"
        />
        {editing ? (
          <form
            className="form-stack"
            noValidate
            onSubmit={(event: FormEvent) => {
              event.preventDefault()
              saveData()
            }}
          >
            <Field
              label="Fornecedor"
              value={supplier}
              error={supplierError || undefined}
              onChange={(event) => {
                setSupplier(event.target.value)
                setSupplierError('')
              }}
            />
            <Field
              label="Número da nota (opcional)"
              value={number}
              onChange={(event) => setNumber(event.target.value)}
            />
            <div className="modal__actions">
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Salvar dados
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="detail-kv">
              <span>
                Fornecedor<strong>{receipt.supplier}</strong>
              </span>
              <span>
                Número da nota<strong>{receipt.number ?? 'Sem número'}</strong>
              </span>
              <span>
                Data<strong>{receipt.date}</strong>
              </span>
              <span>
                Total da nota<strong>{money(receipt.total)}</strong>
              </span>
              <span>
                Autor<strong>{receipt.author}</strong>
              </span>
            </div>
            {receipt.difference !== 0 && (
              <p className="support-copy" role="note">
                <Info aria-hidden="true" />{' '}
                {receipt.difference > 0
                  ? `Os lançamentos somam ${money(receipt.total - receipt.difference)}: faltam ${money(receipt.difference)} para o total da nota.`
                  : `Os lançamentos passam o total da nota em ${money(-receipt.difference)}.`}
              </p>
            )}
            {linked.length > 0 && (
              <ul className="receipt-linked">
                {linked.map((entry) => (
                  <li key={entry.id}>
                    {entry.description} · {entry.destination} · {money(entry.value)}
                  </li>
                ))}
              </ul>
            )}
            {receipt.linked > 0 ? (
              <p className="support-copy">
                <Info aria-hidden="true" /> Esta nota tem{' '}
                {plural(receipt.linked, 'lançamento', 'lançamentos')}. Estorne os lançamentos antes
                de excluir a nota.
              </p>
            ) : (
              <p className="support-copy">Esta nota não tem lançamentos ativos.</p>
            )}
            <div className="modal__actions">
              <label className={`button button--secondary ${busy ? 'is-disabled' : ''}`}>
                <RefreshCw aria-hidden="true" />
                Trocar foto
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={busy}
                  onChange={(event) => {
                    replacePhoto(event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
              </label>
              <Button
                variant="secondary"
                icon={<Edit3 aria-hidden="true" />}
                onClick={() => setEditing(true)}
              >
                Editar dados
              </Button>
              {receipt.linked === 0 && (
                <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                  Excluir nota
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// A confirmar (previstos)
// ---------------------------------------------------------------------------

type PendingDialog =
  | { kind: 'confirm' | 'skip' | 'end' | 'cancel' | 'edit' | 'future'; item: PendingItem }
  | null

/** Valor, data ("aaaa-mm-dd") e pagamento efetivos da compra (RN11, RF15). */
export type PendingConfirmation = { value: number; date: string; payment: PagamentoApi }

/**
 * RF14 (A6): previstos da API. Confirmar, editar e cancelar gravam na API; pular, alterar as
 * próximas e encerrar são da recorrência (A7) e só aparecem em previstos recorrentes.
 */
function ConfirmTab({
  items,
  onConfirm,
  onEdit,
  onCancel,
  onSkip,
  onChangeFuture,
  onEnd,
  onToast,
  onPredict,
}: {
  items: PendingItem[]
  onConfirm: (item: PendingItem, confirmation: PendingConfirmation) => Promise<void>
  onEdit: (item: PendingItem, change: { value: number; date: string }) => Promise<void>
  onCancel: (item: PendingItem) => Promise<void>
  onSkip: (item: PendingItem) => Promise<void>
  onChangeFuture: (
    item: PendingItem,
    change: { value: number; recurrence: Periodicity },
  ) => Promise<void>
  onEnd: (item: PendingItem) => Promise<void>
  onToast: (message: string, action?: ToastState['action'], tone?: ToastState['tone']) => void
  onPredict: () => void
}) {
  const [params, setParams] = useSearchParams()
  const showHistory = params.get('historico') === '1'
  const [dialog, setDialog] = useState<PendingDialog>(null)
  const [busy, setBusy] = useState(false)
  const recurrenceOn = recursoLigado('recorrencia')

  /** Roda a ação na API; se falhar, mostra a mensagem e mantém a lista como estava. */
  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true)
    try {
      await action()
      setDialog(null)
    } catch (erro) {
      setDialog(null)
      onToast(apiMessage(erro, fallback), undefined, 'error')
    } finally {
      setBusy(false)
    }
  }

  const visible = items
    .filter((item) => showHistory || item.status === 'ativo')
    .sort((a, b) => parseBrDate(a.date).getTime() - parseBrDate(b.date).getTime())
  const hasActive = items.some((item) => item.status === 'ativo')

  return (
    <div className="confirm-layout">
      <aside className="confirm-notice">
        <CalendarClock aria-hidden="true" />
        <div>
          <strong>Previstos só entram no custo depois que você confirma.</strong>
          <p>
            Confira valor, data e pagamento.
            {recurrenceOn ? ' Pular uma ocorrência não encerra a recorrência.' : ''}
          </p>
        </div>
      </aside>
      <div className="pending-list">
        <div className="list-toolbar">
          <label className="inactive-filter">
            <input
              type="checkbox"
              checked={showHistory}
              onChange={(event) => {
                const next = new URLSearchParams(params)
                if (event.target.checked) next.set('historico', '1')
                else next.delete('historico')
                setParams(next)
              }}
            />
            {recurrenceOn ? 'Mostrar pulados, cancelados e encerrados' : 'Mostrar cancelados'}
          </label>
        </div>
        {!hasActive && (
          <StateView
            type="empty"
            title="Tudo confirmado por aqui."
            text="Lance um previsto para as compras que ainda vão acontecer. Ele só entra no custo quando você confirmar."
            actionLabel="Lançar previsto"
            onAction={onPredict}
          />
        )}
        {visible.map((item) => (
          <article
            className={`pending-card ${item.status !== 'ativo' ? 'is-history' : ''}`}
            key={item.id}
          >
            <div className="pending-date">
              <PendingBadge item={item} />
              <strong>{shortDate(item.date)}</strong>
            </div>
            <div className="pending-main">
              <span className="category-chip">{item.category}</span>
              <h2>{item.title}</h2>
              <p>
                {item.destination}
                {item.supplier ? ` · ${item.supplier}` : ''} ·{' '}
                {item.recurrence
                  ? `Recorrente · ${item.recurrence.toLowerCase()}`
                  : 'Previsto avulso'}
              </p>
            </div>
            <strong className="pending-value">{money(item.value)}</strong>
            <div className="pending-actions">
              {item.status === 'ativo' && item.locked && (
                <>
                  <span className="support-copy">
                    <Lock aria-hidden="true" /> Lote vendido: o previsto não entra mais no custo.
                  </span>
                  <button onClick={() => setDialog({ kind: 'cancel', item })}>
                    <Ban aria-hidden="true" />
                    Cancelar previsto
                  </button>
                </>
              )}
              {item.status === 'ativo' && !item.locked && (
                <>
                  <Button
                    icon={<Check aria-hidden="true" />}
                    onClick={() => setDialog({ kind: 'confirm', item })}
                  >
                    Confirmar
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<Edit3 aria-hidden="true" />}
                    onClick={() => setDialog({ kind: 'edit', item })}
                  >
                    Editar valor/data
                  </Button>
                  {item.recurrence ? (
                    <>
                      <button onClick={() => setDialog({ kind: 'skip', item })}>
                        <SkipForward aria-hidden="true" />
                        Pular desta vez
                      </button>
                      <button onClick={() => setDialog({ kind: 'future', item })}>
                        <Repeat aria-hidden="true" />
                        Alterar próximas ocorrências
                      </button>
                      <button onClick={() => setDialog({ kind: 'end', item })}>
                        <CalendarX aria-hidden="true" />
                        Encerrar recorrência
                      </button>
                    </>
                  ) : (
                    <button onClick={() => setDialog({ kind: 'cancel', item })}>
                      <Ban aria-hidden="true" />
                      Cancelar previsto
                    </button>
                  )}
                </>
              )}
            </div>
          </article>
        ))}
      </div>

      {dialog?.kind === 'confirm' && (
        <ConfirmPendingModal
          item={dialog.item}
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={(confirmation) =>
            run(
              () => onConfirm(dialog.item, confirmation),
              'Não foi possível confirmar agora. Tente de novo.',
            )
          }
        />
      )}

      <Modal
        open={dialog?.kind === 'skip'}
        onClose={() => setDialog(null)}
        title="Pular desta vez?"
      >
        {dialog?.kind === 'skip' && (
          <>
            <p className="modal-copy">
              Pular a {dialog.item.title} de {shortDate(dialog.item.date)}? Ela não entra no custo
              nem na projeção. A próxima continua prevista para{' '}
              {addPeriod(dialog.item.date, dialog.item.recurrence ?? 'Mensal')}.
            </p>
            <div className="modal__actions">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Voltar
              </Button>
              <Button
                icon={<SkipForward aria-hidden="true" />}
                disabled={busy}
                onClick={() =>
                  run(() => onSkip(dialog.item), 'Não foi possível pular agora. Tente de novo.')
                }
              >
                Pular desta vez
              </Button>
            </div>
          </>
        )}
      </Modal>

      <Modal
        open={dialog?.kind === 'end'}
        onClose={() => setDialog(null)}
        title="Encerrar recorrência?"
      >
        {dialog?.kind === 'end' && (
          <>
            <p className="modal-copy">
              Não serão criados novos previstos. O previsto de {shortDate(dialog.item.date)} também
              sai da lista.
            </p>
            <p className="support-copy">O que já foi confirmado continua no custo.</p>
            <div className="modal__actions">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Voltar
              </Button>
              <Button
                variant="danger"
                icon={<CalendarX aria-hidden="true" />}
                disabled={busy}
                onClick={() =>
                  run(
                    () => onEnd(dialog.item),
                    'Não foi possível encerrar agora. Tente de novo.',
                  )
                }
              >
                Encerrar recorrência
              </Button>
            </div>
          </>
        )}
      </Modal>

      <Modal
        open={dialog?.kind === 'cancel'}
        onClose={() => setDialog(null)}
        title="Cancelar previsto?"
      >
        {dialog?.kind === 'cancel' && (
          <>
            <p className="modal-copy">
              Cancelar o previsto {dialog.item.title} de {shortDate(dialog.item.date)}? Ele sai da
              lista e não entra no custo. Fica no histórico, em Mostrar cancelados.
            </p>
            <div className="modal__actions">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Voltar
              </Button>
              <Button
                variant="danger"
                icon={<Ban aria-hidden="true" />}
                disabled={busy}
                onClick={() =>
                  run(
                    () => onCancel(dialog.item),
                    'Não foi possível cancelar agora. Tente de novo.',
                  )
                }
              >
                Cancelar previsto
              </Button>
            </div>
          </>
        )}
      </Modal>

      {dialog?.kind === 'edit' && (
        <OccurrenceModal
          item={dialog.item}
          mode="edit"
          onClose={() => setDialog(null)}
          onSave={(change) =>
            run(
              () => onEdit(dialog.item, { value: change.value!, date: brToIso(change.date!) }),
              'Não foi possível salvar agora. Tente de novo.',
            )
          }
        />
      )}
      {dialog?.kind === 'future' && (
        <OccurrenceModal
          item={dialog.item}
          mode="future"
          onClose={() => setDialog(null)}
          onSave={(change) =>
            run(
              () =>
                onChangeFuture(dialog.item, {
                  value: change.value!,
                  recurrence: change.recurrence!,
                }),
              'Não foi possível alterar agora. Tente de novo.',
            )
          }
        />
      )}
    </div>
  )
}

function PendingBadge({ item }: { item: PendingItem }) {
  if (item.status === 'pulado')
    return (
      <span className="pending-badge pending-badge--skipped">
        <SkipForward aria-hidden="true" /> Pulado
      </span>
    )
  if (item.status === 'cancelado')
    return (
      <span className="pending-badge pending-badge--muted">
        <Ban aria-hidden="true" /> Cancelado
      </span>
    )
  if (item.status === 'encerrado')
    return (
      <span className="pending-badge pending-badge--muted">
        <CalendarX aria-hidden="true" /> Encerrada em {item.endedOn}
      </span>
    )
  return (
    <span className="pending-badge">
      <CalendarClock aria-hidden="true" /> Previsto
    </span>
  )
}

function ConfirmPendingModal({
  item,
  busy,
  onClose,
  onConfirm,
}: {
  item: PendingItem
  busy: boolean
  onClose: () => void
  onConfirm: (confirmation: PendingConfirmation) => void
}) {
  const today = hojeIso()
  const planned = brToIso(item.date)
  const [value, setValue] = useState(decimal(item.value))
  const [date, setDate] = useState(planned > today ? today : planned)
  const [payment, setPayment] = useState<'paid' | 'payable'>('paid')
  const [due, setDue] = useState('')
  const [errors, setErrors] = useState<{ value?: string; date?: string; due?: string }>({})
  return (
    <Modal open onClose={onClose} title={`Confirmar ${item.title}`}>
      <form
        className="form-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const amount = parseMoney(value)
          const next = {
            value: amount > 0 ? undefined : 'Informe o valor efetivo',
            date: !date
              ? 'Informe a data efetiva'
              : date > today
                ? 'A data efetiva não pode ser futura. Se ainda não aconteceu, deixe como previsto.'
                : undefined,
            due: !(payment === 'payable')
              ? undefined
              : !due
                ? 'Informe o vencimento'
                : due < date
                  ? 'O vencimento não pode ser antes da data da compra.'
                  : undefined,
          }
          setErrors(next)
          if (next.value || next.date || next.due) return
          onConfirm({
            value: amount,
            date,
            payment:
              payment === 'paid'
                ? { situacao: 'pago', data_pagamento: date }
                : { situacao: 'a_pagar', data_vencimento: due },
          })
        }}
      >
        <p className="modal-copy">
          Previsto para {item.date} · {item.destination}. Ao confirmar, o valor entra no custo.
        </p>
        <div className="form-grid">
          <Field
            label="Valor efetivo"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            error={errors.value}
            onChange={(event) => setValue(event.target.value)}
            suffix={<span className="field-suffix">R$</span>}
          />
          <Field
            label="Data efetiva"
            type="date"
            max={today}
            value={date}
            error={errors.date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <PaymentChoice value={payment} onChange={setPayment} />
        {payment === 'payable' && (
          <Field
            label="Data de vencimento"
            type="date"
            min={date}
            value={due}
            error={errors.due}
            onChange={(event) => setDue(event.target.value)}
          />
        )}
        <p className="support-copy">
          <Info aria-hidden="true" /> A foto da nota pode ser lançada depois, em Registrar compra.
        </p>
        <div className="modal__actions">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy} icon={<Check aria-hidden="true" />}>
            Confirmar
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Escolha Pago / A pagar (radiogroup). Exportada para Registrar compra. */
export function PaymentChoice({
  value,
  onChange,
  label = 'Situação de pagamento',
}: {
  value: 'paid' | 'payable'
  onChange: (value: 'paid' | 'payable') => void
  label?: string
}) {
  const options: ['paid' | 'payable', string, ReactNode][] = [
    ['paid', 'Pago', <Check aria-hidden="true" key="paid" />],
    ['payable', 'A pagar', <CalendarClock aria-hidden="true" key="payable" />],
  ]
  return (
    <fieldset className="payment-choice-group">
      <legend>{label}</legend>
      <div role="radiogroup" aria-label={label}>
        {options.map(([key, text, icon]) => (
          <label key={key} className={value === key ? 'active' : ''}>
            <input
              type="radio"
              name={`pagamento-${label}`}
              checked={value === key}
              onChange={() => onChange(key)}
            />
            {icon}
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function OccurrenceModal({
  item,
  mode,
  onClose,
  onSave,
}: {
  item: PendingItem
  mode: 'edit' | 'future'
  onClose: () => void
  onSave: (change: Partial<PendingItem>) => void
}) {
  const [value, setValue] = useState(decimal(item.value))
  const [date, setDate] = useState(brToIso(item.date))
  const [periodicity, setPeriodicity] = useState<Periodicity>(item.recurrence ?? 'Mensal')
  const [error, setError] = useState('')
  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'edit' ? 'Editar valor/data' : 'Alterar próximas ocorrências'}
    >
      <form
        className="form-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const amount = parseMoney(value)
          if (!(amount > 0)) return setError('Informe o valor')
          onSave(
            mode === 'edit'
              ? { value: amount, date: isoToBr(date) }
              : { value: amount, recurrence: periodicity },
          )
        }}
      >
        <p className="modal-copy">
          {mode === 'edit'
            ? `Muda só a ocorrência de ${item.date}. As próximas continuam como estão.`
            : 'Muda o valor e/ou a periodicidade daqui em diante. O que já foi confirmado não muda.'}
        </p>
        <Field
          label={mode === 'edit' ? 'Valor desta ocorrência' : 'Novo valor'}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          error={error}
          onChange={(event) => {
            setValue(event.target.value)
            setError('')
          }}
          suffix={<span className="field-suffix">R$</span>}
        />
        {mode === 'edit' ? (
          <Field
            label="Data prevista"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        ) : (
          <label className="select-field">
            <span>Periodicidade</span>
            <select
              value={periodicity}
              onChange={(event) => setPeriodicity(event.target.value as Periodicity)}
            >
              {periodicities.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
        )}
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit">Salvar</Button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// A pagar
// ---------------------------------------------------------------------------

function PayablesTab({ entries, onPay }: { entries: Entry[]; onPay: (id: string) => void }) {
  const dueDays = useDiasDeAviso()
  const rows = entries
    .filter(isActivePayable)
    .sort((a, b) => daysUntilDue(a) - daysUntilDue(b))
  const groups: [string, Entry[]][] = [
    ['Vencidos', rows.filter((entry) => daysUntilDue(entry) < 0)],
    [
      `Vencem em até ${plural(dueDays, 'dia', 'dias')}`,
      rows.filter((entry) => daysUntilDue(entry) >= 0 && daysUntilDue(entry) <= dueDays),
    ],
    ['Mais tarde', rows.filter((entry) => daysUntilDue(entry) > dueDays)],
  ]
  const sum = (list: Entry[]) => list.reduce((acc, entry) => acc + entry.value, 0)

  if (!rows.length) {
    return (
      <StateView
        type="empty"
        title="Nenhuma conta a pagar"
        text="Quando uma compra for registrada como A pagar, ela aparece aqui pelo vencimento."
        actionLabel=""
      />
    )
  }

  return (
    <>
      <section className="cost-summary payable-summary">
        <div>
          <span>Total a pagar</span>
          <strong>
            <i>R$</i> {decimal(sum(rows))}
          </strong>
          <small>{plural(rows.length, 'conta em aberto', 'contas em aberto')}</small>
        </div>
        <div>
          <span>Vencido</span>
          <strong>
            <i>R$</i> {decimal(sum(groups[0][1]))}
          </strong>
          <small>{plural(groups[0][1].length, 'conta', 'contas')}</small>
        </div>
        <div>
          <span>Próximos {plural(dueDays, 'dia', 'dias')}</span>
          <strong>
            <i>R$</i> {decimal(sum(groups[1][1]))}
          </strong>
          <small>{plural(groups[1][1].length, 'conta', 'contas')}</small>
        </div>
      </section>
      <p className="payable-note">
        <Info aria-hidden="true" /> Já está no custo do lote: aqui é só para não esquecer de pagar.
      </p>
      <div className="payable-groups">
        {groups.map(([title, list]) => (
          <section key={title} aria-label={title}>
            <h2>
              {title} <small>{plural(list.length, 'conta', 'contas')}</small>
            </h2>
            {list.length === 0 && <p className="payable-empty">Nenhuma conta neste grupo.</p>}
            {list.map((entry) => (
              <div key={entry.id}>
                <span>
                  <WalletCards aria-hidden="true" />
                </span>
                <p>
                  <strong>{entry.description}</strong>
                  <small>
                    {entry.supplier} · {entry.destination}
                  </small>
                  <PaymentBadge entry={entry} />
                </p>
                <b>{money(entry.value)}</b>
                <Button
                  variant="secondary"
                  icon={<Check aria-hidden="true" />}
                  onClick={() => onPay(entry.id)}
                >
                  Marcar como pago
                </Button>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Projeção
// ---------------------------------------------------------------------------

const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

const saidaLabels: Record<SaidaApi['tipo'], string> = {
  previsto: 'Previsto',
  a_pagar: 'A pagar',
  estimado: 'Estimado',
}

/**
 * RF19 (A8): projeção de saídas pela API. Previstos e contas a pagar no mês da data (os
 * atrasados no mês corrente) e as próximas ocorrências das recorrências, estimadas.
 */
function ProjectionTab({ propertyId }: { propertyId: string }) {
  const [params, setParams] = useSearchParams()
  const months = Number(params.get('meses') || '6')
  const lot = params.get('lote') || ''
  const selected = params.get('mes') || ''
  const [data, setData] = useState<ProjecaoApi | null>(null)
  const [failed, setFailed] = useState(false)
  const [lots, setLots] = useState<{ id: number; name: string }[]>([])
  const [recurrences, setRecurrences] = useState<RecorrenciaApi[]>([])

  useEffect(() => {
    let active = true
    Promise.all([listarRegistros(propertyId), listarRecorrencias(propertyId)])
      .then(([registros, recorrencias]) => {
        if (!active) return
        setLots(
          registros
            .filter((registro) => registro.ativo && registro.status !== 'encerrado')
            .map((registro) => ({ id: Number(registro.id), name: registro.identificacao })),
        )
        setRecurrences(recorrencias)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [propertyId])

  useEffect(() => {
    let active = true
    setFailed(false)
    obterProjecao(propertyId, months, lot ? Number(lot) : undefined)
      .then((projecao) => active && setData(projecao))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [propertyId, months, lot])

  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([key, value]) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
    setParams(next)
  }

  if (failed) return <StateView type="error" title="Não foi possível carregar a projeção." />
  if (!data) return <StateView type="loading" title="Calculando a projeção..." />

  const columns = data.meses.map((mes) => {
    const [year, month] = mes.mes.split('-').map(Number)
    return {
      key: mes.mes,
      label: monthNames[month - 1],
      year,
      payable: Number(mes.a_pagar),
      predicted: Number(mes.previsto) + Number(mes.estimado),
      estimated: Number(mes.estimado),
      total: Number(mes.total),
    }
  })
  const max = Math.max(...columns.map((column) => column.total), 1)
  const thousand = (value: number) => `R$ ${decimal(value / 1000, 1)} mil`
  const chosen = columns.find((column) => column.key === selected)
  const visible = data.saidas.filter((saida) => !chosen || saida.mes === chosen.key)
  const activeRecurrences = recurrences.filter(
    (recorrencia) => recorrencia.ativa && (!lot || String(recorrencia.registro_id) === lot),
  )
  const row = (saida: SaidaApi) => ({
    key: `${saida.tipo}-${saida.custo_id ?? saida.recorrencia_id}-${saida.data}`,
    title: saida.descricao,
    detail: [
      saida.atrasada ? `Atrasado · ${isoToBr(saida.data)}` : `${saidaLabels[saida.tipo]} · ${isoToBr(saida.data)}`,
      saida.registro,
    ].join(' · '),
    value: Number(saida.valor),
    late: saida.atrasada,
  })

  const groups: [string, ReactNode, ReturnType<typeof row>[]][] = [
    [
      'Recorrências ativas',
      <Repeat aria-hidden="true" key="r" />,
      activeRecurrences.map((recorrencia) => ({
        key: `r-${recorrencia.id}`,
        title: recorrencia.descricao,
        detail: `${periodicityFromApi(recorrencia.periodicidade)} · próxima ${shortDate(isoToBr(recorrencia.proxima_data))} · ${recorrencia.registro}`,
        value: Number(recorrencia.valor),
        late: false,
      })),
    ],
    [
      'Previstos e estimados',
      <CalendarClock aria-hidden="true" key="a" />,
      visible.filter((saida) => saida.tipo !== 'a_pagar').map(row),
    ],
    [
      'Contas a pagar',
      <WalletCards aria-hidden="true" key="p" />,
      visible.filter((saida) => saida.tipo === 'a_pagar').map(row),
    ],
  ]

  return (
    <>
      <section className="projection-hero">
        <div>
          <span className="eyebrow">PROJEÇÃO · PRÓXIMOS {months} MESES</span>
          <h2>
            <i>R$</i> {decimal(Number(data.total))}
          </h2>
          <p>Soma dos previstos e das contas a pagar, mês a mês.</p>
        </div>
        <div className="period-switch" role="group" aria-label="Período da projeção">
          {['3', '6', '12'].map((option) => (
            <button
              className={String(months) === option ? 'active' : ''}
              aria-pressed={String(months) === option}
              onClick={() => update({ meses: option, mes: '' })}
              key={option}
            >
              {option} meses
            </button>
          ))}
        </div>
        <label className={`filter-chip filter-chip--icon ${lot ? 'active' : ''}`} title="Filtrar por lote">
          <Filter aria-hidden="true" />
          <span className="sr-only">Lote</span>
          <select aria-label="Lote" value={lot} onChange={(event) => update({ lote: event.target.value })}>
            <option value="">Todos os lotes</option>
            {lots.map((record) => (
              <option key={record.id} value={record.id}>
                {record.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      <aside className="projection-explanation">
        <Info aria-hidden="true" />
        <p>
          <strong>
            Soma os gastos previstos, as contas a pagar e as próximas ocorrências das
            recorrências (estimadas). O que passou da data e não foi resolvido entra neste mês.
            Pagos, pulados e cancelados não entram.
          </strong>
        </p>
      </aside>
      <section className="projection-panel">
        <div
          className={`projection-chart projection-chart--${months}`}
          style={{ gridTemplateColumns: `repeat(${months}, minmax(0, 1fr))` }}
        >
          {columns.map((column) => (
            <button
              type="button"
              className={`projection-column ${chosen?.key === column.key ? 'is-selected' : ''}`}
              aria-pressed={chosen?.key === column.key}
              onClick={() => update({ mes: chosen?.key === column.key ? '' : column.key })}
              key={column.key}
            >
              <div
                className="projection-stack"
                style={{ height: `${Math.max((column.total / max) * 100, column.total ? 4 : 0)}%` }}
                aria-hidden="true"
              >
                {column.predicted > 0 && (
                  <i className="predicted-fill" style={{ flex: column.predicted }} />
                )}
                {column.payable > 0 && (
                  <i className="payable-fill" style={{ flex: column.payable }} />
                )}
              </div>
              <strong>{column.label}</strong>
              <small>{thousand(column.total)}</small>
              <span className="sr-only">
                {column.label}/{column.year}: a pagar {money(column.payable)}; previsto{' '}
                {money(column.predicted - column.estimated)}; estimado {money(column.estimated)}.
              </span>
            </button>
          ))}
        </div>
        <div className="projection-legend">
          <span>
            <i className="payable-fill" aria-hidden="true" />
            Conta a pagar (preenchido)
          </span>
          <span>
            <i className="predicted-fill" aria-hidden="true" />
            Previsto e estimado (hachurado)
          </span>
        </div>
        <p className="support-copy">
          {chosen
            ? `Mostrando ${chosen.label}/${chosen.year}. Toque no mês de novo para ver todos.`
            : 'Toque num mês para ver só os lançamentos dele.'}
        </p>
      </section>
      <div className="projection-groups">
        {groups.map(([title, icon, list]) => (
          <section className="recurring-list" key={title}>
            <div className="detail-panel__heading">
              <div>
                <span className="eyebrow">BASE DA PROJEÇÃO</span>
                <h2>{title}</h2>
              </div>
            </div>
            {list.length === 0 && <p className="payable-empty">Nada neste grupo.</p>}
            {list.map((item) => (
              <div key={item.key} className={item.late ? 'is-late' : undefined}>
                <span>{icon}</span>
                <p>
                  <strong>{item.title}</strong>
                  <small>{item.detail}</small>
                </p>
                <b>{money(item.value)}</b>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Categorias
// ---------------------------------------------------------------------------

function CategoriesTab({
  categories,
  setCategories,
  onToast,
}: {
  categories: Category[]
  setCategories: (updater: (rows: Category[]) => Category[]) => void
  onToast: (message: string, action?: ToastState['action'], tone?: ToastState['tone']) => void
}) {
  const [params, setParams] = useSearchParams()
  const { id: propertyId } = useActiveProperty()
  const colorOn = recursoLigado('corDaCategoria')
  const showInactive = params.get('inativas') === '1'
  const [modal, setModal] = useState<'add' | 'rename' | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<Category | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState('green')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function openModal(kind: 'add' | 'rename', category?: Category) {
    setName(category?.name ?? '')
    setColor(category?.color ?? 'green')
    setEditingId(category?.id ?? null)
    setError('')
    setModal(kind)
  }

  function put(updated: CategoriaApi) {
    const next = paraCategory(updated)
    setCategories((rows) =>
      rows.some((row) => row.id === next.id)
        ? rows.map((row) => (row.id === next.id ? next : row))
        : [...rows, next].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    )
  }

  async function save() {
    const trimmed = name.trim()
    if (!trimmed) return setError('Informe um nome')
    const duplicated = categories.some(
      (category) =>
        category.id !== editingId && category.name.toLowerCase() === trimmed.toLowerCase(),
    )
    if (duplicated) return setError('Já existe uma categoria com este nome')
    setSaving(true)
    try {
      if (modal === 'rename' && editingId !== null) {
        put(await renomearCategoria(propertyId, editingId, trimmed))
        onToast('Categoria atualizada.')
      } else {
        put(await criarCategoria(propertyId, trimmed))
        onToast('Categoria criada.')
      }
      setModal(null)
    } catch (erro) {
      setError(apiMessage(erro, 'Não foi possível salvar agora. Tente de novo.'))
    } finally {
      setSaving(false)
    }
  }

  async function setActive(category: Category, active: boolean) {
    try {
      put(await alterarCategoriaAtiva(propertyId, category.id, active))
      onToast(active ? 'Categoria reativada.' : `Categoria ${category.name} inativada.`)
    } catch (erro) {
      onToast(apiMessage(erro, 'Não foi possível mudar a categoria agora.'), undefined, 'error')
    }
  }

  async function confirmRemoval(category: Category) {
    setPendingRemoval(null)
    if (category.count) {
      await setActive(category, false)
      return
    }
    try {
      await excluirCategoria(propertyId, category.id)
      setCategories((rows) => rows.filter((row) => row.id !== category.id))
      onToast(`Categoria ${category.name} excluída.`)
    } catch (erro) {
      // Usada só por lançamentos estornados: a API pede para inativar.
      onToast(apiMessage(erro, 'Não foi possível excluir agora.'), undefined, 'error')
    }
  }

  return (
    <>
      <section className="gallery-toolbar">
        <div>
          <span className="eyebrow">ORGANIZAÇÃO</span>
          <h2>Categorias de custo</h2>
          <p>Nomes das categorias, sem perder o histórico dos lançamentos.</p>
        </div>
        <Button icon={<Plus aria-hidden="true" />} onClick={() => openModal('add')}>
          Nova categoria
        </Button>
      </section>
      <label className="inactive-filter">
        <input
          type="checkbox"
          checked={showInactive}
          onChange={(event) => {
            const next = new URLSearchParams(params)
            if (event.target.checked) next.set('inativas', '1')
            else next.delete('inativas')
            setParams(next)
          }}
        />
        Mostrar inativas
      </label>
      <div className="category-manager">
        {categories
          .filter((category) => category.active || showInactive)
          .map((category) => (
            <div className={!category.active ? 'is-inactive' : ''} key={category.id}>
              {colorOn && (
                <span
                  className={`category-color category-color--${category.color}`}
                  aria-hidden="true"
                />
              )}
              <p>
                <strong>
                  {category.name}{' '}
                  {category.suggested && <em className="suggested-badge">Sugerida</em>}
                </strong>
                <small>
                  {plural(category.count, 'lançamento', 'lançamentos')} ·{' '}
                  {category.active ? 'Ativa' : 'Inativa'}
                </small>
              </p>
              <Button
                variant="ghost"
                icon={<Edit3 aria-hidden="true" />}
                onClick={() => openModal('rename', category)}
              >
                Editar
              </Button>
              {category.active ? (
                <Button
                  variant={category.count ? 'secondary' : 'danger'}
                  onClick={() => setPendingRemoval(category)}
                >
                  {category.count ? 'Inativar' : 'Excluir'}
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => setActive(category, true)}>
                  Reativar
                </Button>
              )}
            </div>
          ))}
      </div>
      <Modal
        open={Boolean(pendingRemoval)}
        onClose={() => setPendingRemoval(null)}
        title={
          pendingRemoval
            ? `${pendingRemoval.count ? 'Inativar' : 'Excluir'} ${pendingRemoval.name}?`
            : ''
        }
      >
        {pendingRemoval && (
          <>
            <p className="modal-copy">
              {pendingRemoval.count
                ? `Ela some das opções de novas compras; os ${pendingRemoval.count} lançamentos continuam com esta categoria.`
                : 'Esta categoria não tem lançamentos. Ela será removida da lista.'}
            </p>
            <div className="modal__actions">
              <Button variant="ghost" onClick={() => setPendingRemoval(null)}>
                Voltar
              </Button>
              <Button
                variant={pendingRemoval.count ? 'primary' : 'danger'}
                onClick={() => confirmRemoval(pendingRemoval)}
              >
                {pendingRemoval.count ? 'Inativar' : 'Excluir'}
              </Button>
            </div>
          </>
        )}
      </Modal>
      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal === 'rename' ? 'Editar categoria' : 'Nova categoria'}
      >
        <form
          className="form-stack"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <Field
            label="Nome da categoria"
            value={name}
            error={error}
            onChange={(event) => {
              setName(event.target.value)
              setError('')
            }}
          />
          {colorOn && (
          <fieldset className="color-picker">
            <legend>Cor</legend>
            <div>
              {categoryColors.map(([key, label]) => (
                <button
                  type="button"
                  className={`category-color category-color--${key} ${color === key ? 'active' : ''}`}
                  key={key}
                  aria-label={label}
                  aria-pressed={color === key}
                  onClick={() => setColor(key)}
                >
                  {color === key && <Check aria-hidden="true" />}
                </button>
              ))}
            </div>
          </fieldset>
          )}
          <div className="modal__actions">
            <Button type="button" variant="ghost" onClick={() => setModal(null)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              Salvar
            </Button>
          </div>
        </form>
      </Modal>
    </>
  )
}
