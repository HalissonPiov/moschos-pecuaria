import { useEffect, useState, type FormEvent } from 'react'
import { CalendarClock, Info } from 'lucide-react'
import { Button, Field, Modal, StateView } from '@/shared/ui/UI'
import { ApiError } from '@/shared/api/client'
import type { CategoriaApi, PeriodicidadeApi } from '@/shared/api/contracts'
import { listarCategorias, listarFornecedores } from '@/features/costs/api'
import { listarRegistros } from '@/features/herd/api'
import { hojeIso } from '@/features/herd/model'
import { recursoLigado } from '@/shared/config/recursos'
import { TODAY, parseBrDate, recordsForProperty, suppliers } from '@/shared/demo/data'
import { useActiveProperty } from '@/shared/routing/navigation'

// ---------------------------------------------------------------------------
// Utilitários de custos compartilhados por CostsPage e PurchasePage
// ---------------------------------------------------------------------------

export const periodicities = [
  'Semanal',
  'Quinzenal',
  'Mensal',
  'Bimestral',
  'Trimestral',
  'Semestral',
  'Anual',
] as const
export type Periodicity = (typeof periodicities)[number]

/** "mensal" → "Mensal" (RF13, A7). */
export function periodicityFromApi(value: PeriodicidadeApi): Periodicity {
  return (value.charAt(0).toUpperCase() + value.slice(1)) as Periodicity
}

/** "Mensal" → "mensal". */
export function periodicityToApi(value: Periodicity): PeriodicidadeApi {
  return value.toLowerCase() as PeriodicidadeApi
}

/** "dd/mm/aaaa" → "aaaa-mm-dd" (valor de input type=date). */
export function brToIso(value: string) {
  const [day, month, year] = value.split('/')
  return `${year}-${month}-${day}`
}

/** "aaaa-mm-dd" → "dd/mm/aaaa". */
export function isoToBr(value: string) {
  if (!value) return ''
  const [year, month, day] = value.split('-')
  return `${day}/${month}/${year}`
}

/** "dd/mm/aaaa" → "dd/mm". */
export function shortDate(value: string) {
  return value.slice(0, 5)
}

function formatDate(date: Date) {
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${day}/${month}/${date.getFullYear()}`
}

/**
 * Próxima data de uma recorrência ("dd/mm/aaaa"), como a API calcula (A7): sem o dia no mês de
 * destino, vale o último dia do mês (31/01 mensal vira 28/02).
 */
export function addPeriod(value: string, periodicity: string) {
  const date = parseBrDate(value)
  const months: Record<string, number> = {
    Mensal: 1,
    Bimestral: 2,
    Trimestral: 3,
    Semestral: 6,
    Anual: 12,
  }
  if (periodicity === 'Semanal') date.setDate(date.getDate() + 7)
  else if (periodicity === 'Quinzenal') date.setDate(date.getDate() + 15)
  else {
    const day = date.getDate()
    date.setDate(1)
    date.setMonth(date.getMonth() + (months[periodicity] ?? 1))
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    date.setDate(Math.min(day, lastDay))
  }
  return formatDate(date)
}

/** Hoje dos dados de demonstração. Só as abas ainda ocultas (Projeção, A8) usam. */
export const TODAY_ISO = brToIso(TODAY)

/** "1.234,56" → 1234.56 (NaN quando inválido). */
export function parseMoney(value: string) {
  const clean = value.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')
  return clean ? Number(clean) : Number.NaN
}

/** Destinos dos dados de demonstração. Só a Projeção (A8, oculta) usa. */
export function useActiveDestinations() {
  const { id } = useActiveProperty()
  return recordsForProperty(id).filter(
    (record) => record.status !== 'Vendido' && record.status !== 'Encerrado',
  )
}

export const supplierOptions = suppliers.map((name) => name.replace(' (locação)', ''))

export type PredictedDraft = {
  title: string
  value: number
  /** "aaaa-mm-dd" */
  date: string
  registroId: number
  categoriaId: number
  supplier: string
  recurrence: Periodicity | null
}

type Errors = Partial<Record<'title' | 'value' | 'date' | 'category' | 'destination', string>>

type Destination = { id: string; name: string }

/**
 * RF14 (A6): lança um custo previsto. Lotes, animais, categorias e fornecedores vêm da API.
 * Com "Repetir" (RF13, A7), o previsto é o primeiro de uma recorrência.
 */
export default function PredictedCostModal({
  propertyId,
  onClose,
  onSaved,
}: {
  propertyId: string
  onClose: () => void
  /** Grava o previsto; se falhar, a mensagem aparece no formulário. */
  onSaved: (draft: PredictedDraft) => Promise<void>
}) {
  const [destinations, setDestinations] = useState<Destination[] | null>(null)
  const [categories, setCategories] = useState<CategoriaApi[]>([])
  const [supplierNames, setSupplierNames] = useState<string[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [title, setTitle] = useState('')
  const [value, setValue] = useState('')
  const [date, setDate] = useState('')
  const [category, setCategory] = useState('')
  const [destination, setDestination] = useState('')
  const [supplier, setSupplier] = useState('')
  const [recurring, setRecurring] = useState(false)
  const [periodicity, setPeriodicity] = useState<Periodicity>('Mensal')
  const [errors, setErrors] = useState<Errors>({})
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const today = hojeIso()

  useEffect(() => {
    let active = true
    Promise.all([
      listarRegistros(propertyId),
      listarCategorias(propertyId),
      listarFornecedores(propertyId),
    ])
      .then(([registros, categorias, fornecedores]) => {
        if (!active) return
        const open = registros
          .filter(
            (registro) =>
              registro.ativo && registro.status !== 'vendido' && registro.status !== 'encerrado',
          )
          .map((registro) => ({ id: registro.id, name: registro.identificacao }))
        setDestinations(open)
        setDestination((atual) => atual || (open[0]?.id ?? ''))
        setCategories(categorias.filter((categoria) => categoria.ativa))
        setSupplierNames(fornecedores.map((fornecedor) => fornecedor.nome))
      })
      .catch(() => active && setLoadFailed(true))
    return () => {
      active = false
    }
  }, [propertyId])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const next: Errors = {}
    const amount = parseMoney(value)
    if (!title.trim()) next.title = 'Informe a descrição'
    if (!(amount > 0)) next.value = 'Informe o valor previsto'
    if (!date) next.date = 'Informe a data prevista'
    else if (date <= today) next.date = 'A data prevista precisa ser futura'
    if (!category) next.category = 'Escolha a categoria'
    if (!destination) next.destination = 'Escolha o lote ou animal'
    setErrors(next)
    if (Object.keys(next).length) return
    setBusy(true)
    setFailure('')
    try {
      await onSaved({
        title: title.trim(),
        value: amount,
        date,
        registroId: Number(destination),
        categoriaId: Number(category),
        supplier: supplier.trim(),
        recurrence: recurring ? periodicity : null,
      })
    } catch (erro) {
      setFailure(
        erro instanceof ApiError && erro.status !== 500
          ? erro.message
          : 'Não foi possível lançar o previsto agora. Tente de novo.',
      )
    } finally {
      setBusy(false)
    }
  }

  let content
  if (loadFailed) {
    content = <StateView type="error" title="Não foi possível carregar os lotes e as categorias." />
  } else if (destinations === null) {
    content = <StateView type="loading" title="Buscando lotes e categorias..." />
  } else if (destinations.length === 0) {
    content = (
      <StateView
        type="empty"
        title="Nenhum lote ou animal pode receber um previsto"
        text="Só lotes e animais ativos e com saldo recebem custos."
      />
    )
  } else {
    content = (
      <form className="form-stack predicted-form" noValidate onSubmit={submit}>
        <aside className="inline-notice">
          <CalendarClock aria-hidden="true" />
          <p>
            <strong>Previsto não entra no custo. Ele aparece em A confirmar até você confirmar a compra.</strong>
          </p>
        </aside>
        {failure && (
          <p className="field__error" role="alert">
            {failure}
          </p>
        )}
        <Field
          label="Descrição"
          name="predicted-description"
          placeholder="Ex.: Sal mineral"
          value={title}
          error={errors.title}
          onChange={(event) => {
            setTitle(event.target.value)
            setErrors({ ...errors, title: undefined })
          }}
        />
        <div className="form-grid">
          <Field
            label="Valor previsto"
            name="predicted-value"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={value}
            error={errors.value}
            onChange={(event) => {
              setValue(event.target.value)
              setErrors({ ...errors, value: undefined })
            }}
            suffix={<span className="field-suffix">R$</span>}
          />
          <Field
            label="Data prevista"
            name="predicted-date"
            type="date"
            min={addIsoDay(today)}
            value={date}
            error={errors.date}
            onChange={(event) => {
              setDate(event.target.value)
              setErrors({ ...errors, date: undefined })
            }}
          />
        </div>
        <div className="form-grid">
          <label className="select-field">
            <span>Categoria</span>
            <select
              value={category}
              aria-invalid={Boolean(errors.category)}
              onChange={(event) => {
                setCategory(event.target.value)
                setErrors({ ...errors, category: undefined })
              }}
            >
              <option value="">Selecione</option>
              {categories.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.nome}
                </option>
              ))}
            </select>
            {errors.category && (
              <small className="field__error" role="alert">
                {errors.category}
              </small>
            )}
          </label>
          <label className="select-field">
            <span>Destino</span>
            <select
              value={destination}
              aria-invalid={Boolean(errors.destination)}
              onChange={(event) => {
                setDestination(event.target.value)
                setErrors({ ...errors, destination: undefined })
              }}
            >
              {destinations.map((record) => (
                <option key={record.id} value={record.id}>
                  {record.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Field
          label="Fornecedor (opcional)"
          name="predicted-supplier"
          list="predicted-suppliers"
          placeholder="Comece a digitar"
          value={supplier}
          onChange={(event) => setSupplier(event.target.value)}
        />
        <datalist id="predicted-suppliers">
          {supplierNames.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        {recursoLigado('recorrencia') && (
          <>
            <label className="check-row">
              <input
                type="checkbox"
                checked={recurring}
                onChange={(event) => setRecurring(event.target.checked)}
              />
              Repetir
            </label>
            {recurring && (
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
          </>
        )}
        <p className="support-copy">
          <Info aria-hidden="true" /> Somente lotes e animais ativos desta propriedade podem
          receber um previsto.
        </p>
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy} icon={<CalendarClock aria-hidden="true" />}>
            Lançar previsto
          </Button>
        </div>
      </form>
    )
  }

  return (
    <Modal open onClose={onClose} title="Lançar previsto">
      {content}
    </Modal>
  )
}

function addIsoDay(iso: string) {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(year, month - 1, day + 1, 12)
  return brToIso(formatDate(date))
}
