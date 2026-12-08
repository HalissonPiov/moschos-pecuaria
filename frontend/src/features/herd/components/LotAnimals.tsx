/*
 * Aba Animais do detalhe do lote (Etapa 2.4 e 2.5).
 *
 * Parâmetros de URL (todos opcionais, abrem direto por link):
 *   ?buscaAnimal=   busca por nome ou brinco
 *   ?situacao=      Em estoque | Vendido | Baixado (morte) | Baixado (descarte)
 *   ?pastoAnimal=   nome do pasto
 *   ?raca=          raça
 *   ?dados=         Com dados | Sem dados
 *   ?animal=07      abre o detalhe do animal #07
 * Os animais e os pastos vêm da API pelo LotDetailPage (pacotes 4 e A3). A edição de um animal,
 * a edição em massa, o pasto e as pesagens de cada animal gravam pela API (RF06 e RF08).
 */
import BirthDateField from '@/features/herd/components/BirthDateField'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Beef, Check, ChevronDown, Edit3, Plus, Scale, Search, Trash2, TrendingUp, X } from 'lucide-react'
import { decimal, salesForRecord, type LivestockRecord } from '@/shared/demo/data'
import { hojeIso } from '@/features/herd/model'
import { safraAnimals, type LotAnimal } from '@/shared/demo/livestock'
import { ApiError } from '@/shared/api/client'
import type { AnimaisEmMassaApi, PastoApi, Sexo } from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import {
  editarAnimaisEmMassa,
  editarAnimal,
  excluirPesagem,
  listarPesagens,
  registrarPesagem,
  type RegistroDetalhe,
} from '@/features/herd/api'
import { Button, Field, Modal, StateView, Toast } from '@/shared/ui/UI'

// ---------------------------------------------------------------------------
// Animais por registro
// ---------------------------------------------------------------------------

/**
 * Animais de demonstração de cada registro, usados pela aba Movimentações (A4) enquanto
 * ela não é integrada. Só o Lote Safra 24 tem dados individuais nos dados de exemplo.
 */
export function animalsForRecord(record: Pick<LivestockRecord, 'slug' | 'original' | 'status' | 'pasture' | 'balance'>): LotAnimal[] {
  if (record.slug === 'lote-safra-24') return safraAnimals
  const situation: LotAnimal['situation'] =
    record.status === 'Vendido'
      ? 'Vendido'
      : record.status === 'Encerrado'
        ? 'Baixado (descarte)'
        : 'Em estoque'
  return Array.from({ length: record.original }, (_, index) => ({
    id: index + 1,
    order: `#${String(index + 1).padStart(2, '0')}`,
    name: '',
    tag: '',
    sex: '',
    breed: '',
    color: '',
    birthDate: '',
    approximateDate: false,
    pasture: situation === 'Em estoque' ? record.pasture : '',
    initialWeight: null,
    currentWeight: null,
    note: '',
    situation,
  }))
}

export function animalHasData(animal: LotAnimal) {
  return Boolean(animal.name || animal.tag)
}

/** Pesagem do animal (RF08); a data vai em ISO e aparece como dd/mm/aaaa. */
type Weighing = { id: number; date: string; weight: number; note: string }

/** Brincos em uso fora deste lote (inclui animal vendido). */
/** "o animal #02" → "pelo animal #02"; "um animal …" → "por um animal …". */
function byOwner(owner: string) {
  if (owner.startsWith('o ')) return `pelo ${owner.slice(2)}`
  if (owner.startsWith('a ')) return `pela ${owner.slice(2)}`
  return `por ${owner}`
}

const normalizeTag = (tag: string) => tag.trim().replace(/^0+/, '')

/** Hoje, no fuso local: idade e datas de nascimento e pesagem. */
const TODAY_ISO = hojeIso()

function isoToBr(iso: string) {
  return iso ? iso.split('-').reverse().join('/') : ''
}

function ageFrom(iso: string) {
  if (!iso) return ''
  const [year, month] = iso.split('-').map(Number)
  const [ty, tm] = TODAY_ISO.split('-').map(Number)
  const months = (ty - year) * 12 + (tm - month)
  if (months < 0) return ''
  const y = Math.floor(months / 12)
  const m = months % 12
  const parts = [y ? `${y} ${y === 1 ? 'ano' : 'anos'}` : '', m ? `${m} ${m === 1 ? 'mês' : 'meses'}` : '']
  return parts.filter(Boolean).join(' e ') || 'menos de 1 mês'
}

const breedOptions = ['Nelore', 'Cruzado', 'Angus x Nelore']

// ---------------------------------------------------------------------------

export default function LotAnimals({
  record,
  animals,
  propertyId,
  pastos,
  onChange,
}: {
  record: LivestockRecord
  animals: LotAnimal[]
  propertyId: string
  pastos: PastoApi[]
  /** Troca o registro carregado pelo devolvido depois de uma alteração. */
  onChange: (registro: RegistroDetalhe) => void
}) {
  const pastureOptions = pastos.filter((pasto) => pasto.ativo).map((pasto) => pasto.nome)
  const editOn = recursoLigado('edicaoDosAnimais')
  const pasturesOn = recursoLigado('pastos')
  const [params, setParams] = useSearchParams()
  const [selected, setSelected] = useState<number[]>([])
  const [bulkOpen, setBulkOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const breedOptions = useMemo(
    () => Array.from(new Set(animals.map((animal) => animal.breed).filter(Boolean))).sort(),
    [animals],
  )
  const query = params.get('buscaAnimal') || ''
  const situation = params.get('situacao') || ''
  const pasture = params.get('pastoAnimal') || ''
  const breed = params.get('raca') || ''
  const dataState = params.get('dados') || ''
  // ?animal= é a ordem do animal no lote (#07 → 07), não o id do banco.
  const openOrder = Number(params.get('animal')) || 0
  const detail = animals.find((animal) => Number(animal.order.slice(1)) === openOrder) ?? null

  function update(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: key.startsWith('busca') })
  }
  function clearFilters() {
    const next = new URLSearchParams(params)
    ;['buscaAnimal', 'situacao', 'pastoAnimal', 'raca', 'dados'].forEach((key) => next.delete(key))
    setParams(next)
  }

  const inStock = animals.filter((animal) => animal.situation === 'Em estoque')
  const withData = inStock.filter(animalHasData).length
  const filtered = animals.filter((animal) => {
    const hasData = animalHasData(animal)
    return (
      `${animal.name} ${animal.tag} ${animal.order}`.toLowerCase().includes(query.toLowerCase()) &&
      (!situation || animal.situation === situation) &&
      (!pasturesOn || !pasture || animal.pasture === pasture) &&
      (!breed || animal.breed === breed) &&
      (!dataState || (dataState === 'Com dados' ? hasData : !hasData))
    )
  })
  const filterCount = [query, situation, pasturesOn && pasture, breed, dataState].filter(Boolean).length

  if (animals.length === 0) {
    return (
      <StateView
        type="empty"
        title="Este lote ainda não tem animais"
        text="Registre uma entrada em Movimentações para criar os animais do lote."
        actionLabel=""
      />
    )
  }

  return (
    <section className="animals-tab">
      <div className="animals-heading">
        <div>
          <span className="eyebrow">DADOS OPCIONAIS</span>
          <h2>
            {withData} de {inStock.length} animais com dados individuais
          </h2>
          <p>
            {animals.length} animais no lote. Os dados abaixo não alteram custo, saldo ou margem.
          </p>
        </div>
        {editOn && inStock.length > 0 && !record.locked && (
          <Button
            variant="secondary"
            onClick={() => setSelected(inStock.map((animal) => animal.id))}
          >
            Selecionar todos em estoque
          </Button>
        )}
      </div>
      <div className="animal-toolbar">
        <label className="search-box">
          <span className="sr-only">Buscar por nome ou brinco</span>
          <Search aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => update('buscaAnimal', event.target.value)}
            placeholder="Buscar por nome ou brinco"
          />
          {query && (
            <button type="button" onClick={() => update('buscaAnimal', '')} aria-label="Limpar busca">
              <X aria-hidden="true" />
            </button>
          )}
        </label>
        <AnimalFilter
          label="Situação"
          value={situation}
          options={['Em estoque', 'Vendido', 'Baixado (morte)', 'Baixado (descarte)']}
          onChange={(value) => update('situacao', value)}
        />
        {pasturesOn && (
          <AnimalFilter
            label="Pasto"
            value={pasture}
            options={pastureOptions}
            onChange={(value) => update('pastoAnimal', value)}
          />
        )}
        <AnimalFilter
          label="Raça"
          value={breed}
          options={breedOptions}
          onChange={(value) => update('raca', value)}
        />
        <AnimalFilter
          label="Dados"
          value={dataState}
          options={['Com dados', 'Sem dados']}
          onChange={(value) => update('dados', value)}
        />
        {filterCount > 0 && (
          <button type="button" className="clear-filters" onClick={clearFilters}>
            Limpar filtros
          </button>
        )}
      </div>
      {editOn && selected.length > 0 && (
        <div className="bulk-bar">
          <span>
            <Check aria-hidden="true" />
            {selected.length} {selected.length === 1 ? 'selecionado' : 'selecionados'}
          </span>
          <Button icon={<Edit3 />} onClick={() => setBulkOpen(true)}>
            Editar selecionados
          </Button>
          <button type="button" onClick={() => setSelected([])}>
            Limpar seleção
          </button>
        </div>
      )}
      {filtered.length === 0 ? (
        <div className="no-results">
          <Search aria-hidden="true" />
          <h2>Nenhum animal para este filtro</h2>
          <p>Tente outra busca ou remova algum filtro.</p>
          <Button variant="secondary" onClick={clearFilters}>
            Limpar filtros
          </Button>
        </div>
      ) : (
        <div
          className={`animal-table ${pasturesOn ? '' : 'animal-table--sem-pasto'}`}
          role="table"
          aria-label={`Animais do ${record.name}`}
        >
          <div className="animal-table__head" role="row">
            <span role="columnheader">
              <span className="sr-only">Selecionar</span>
            </span>
            <span role="columnheader">Animal</span>
            <span role="columnheader">Sexo</span>
            <span role="columnheader">Raça</span>
            {pasturesOn && <span role="columnheader">Pasto</span>}
            <span role="columnheader">Peso atual</span>
            <span role="columnheader">Situação</span>
          </div>
          {filtered.map((animal) => {
            const hasData = animalHasData(animal)
            const readonly = !editOn || animal.situation !== 'Em estoque' || record.locked
            return (
              <article key={animal.id} className={readonly ? 'readonly' : ''} role="row">
                <label role="cell">
                  {editOn && (
                    <input
                      type="checkbox"
                      checked={selected.includes(animal.id)}
                      disabled={readonly}
                      aria-label={`Selecionar ${animal.order}`}
                      onChange={(event) =>
                        setSelected(
                          event.target.checked
                            ? [...selected, animal.id]
                            : selected.filter((id) => id !== animal.id),
                        )
                      }
                    />
                  )}
                  <span className="animal-order">{animal.order}</span>
                </label>
                <button
                  type="button"
                  role="cell"
                  className="animal-identity"
                  onClick={() => update('animal', animal.order.slice(1))}
                >
                  <strong>
                    {hasData ? animal.name || `Brinco ${animal.tag}` : 'Sem identificação'}
                  </strong>
                  <small>
                    {hasData
                      ? animal.tag
                        ? `Brinco ${animal.tag}`
                        : 'Sem brinco'
                      : readonly
                        ? 'Ver dados'
                        : 'Toque para completar'}
                  </small>
                </button>
                <span role="cell" data-label="Sexo">{animal.sex || '—'}</span>
                <span role="cell" data-label="Raça">{animal.breed || '—'}</span>
                {pasturesOn && (
                  <span role="cell" data-label="Pasto">
                    {animal.pasture || '—'}
                  </span>
                )}
                <strong role="cell" data-label="Peso">
                  {animal.currentWeight ? `${animal.currentWeight} kg` : '—'}
                </strong>
                <span
                  role="cell"
                  data-label="Situação"
                  className={`animal-situation rb-situation rb-situation--${
                    animal.situation === 'Em estoque'
                      ? 'stock'
                      : animal.situation === 'Vendido'
                        ? 'sold'
                        : 'out'
                  }`}
                >
                  {animal.situation === 'Em estoque' ? (
                    <Beef aria-hidden="true" />
                  ) : animal.situation === 'Vendido' ? (
                    <Check aria-hidden="true" />
                  ) : (
                    <X aria-hidden="true" />
                  )}
                  {animal.situation}
                </span>
              </article>
            )
          })}
        </div>
      )}
      <BulkEdit
        open={bulkOpen}
        count={selected.length}
        pastos={pastos}
        onClose={() => setBulkOpen(false)}
        onApply={async (campos) => {
          const registro = await editarAnimaisEmMassa(propertyId, record.slug, {
            animais: selected,
            ...campos,
          })
          onChange(registro)
          setBulkOpen(false)
          setToast(
            `Dados aplicados ${selected.length === 1 ? 'ao animal selecionado' : `aos ${selected.length} animais selecionados`}.`,
          )
          setSelected([])
        }}
      />
      {detail && (
        <AnimalDetail
          key={detail.id}
          animal={detail}
          animals={animals}
          locked={record.locked}
          editable={editOn}
          recordSlug={record.slug}
          propertyId={propertyId}
          pastos={pastos}
          onClose={() => update('animal', '')}
          onWeighed={onChange}
          onSaved={(registro, message) => {
            onChange(registro)
            update('animal', '')
            setToast(message)
          }}
        />
      )}
      <Toast message={toast} onClose={() => setToast(null)} />
    </section>
  )
}

function AnimalFilter({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: string[]
  onChange: (value: string) => void
}) {
  return (
    <label className={`filter-chip ${value ? 'active' : ''}`}>
      <span>{value || label}</span>
      <ChevronDown aria-hidden="true" />
      <select
        value={value}
        aria-label={`Filtrar por ${label.toLowerCase()}`}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{label}: todos</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  )
}

const rotuloParaSexo: Record<string, Sexo> = { Macho: 'macho', Fêmea: 'femea' }

function BulkEdit({
  open,
  count,
  pastos,
  onClose,
  onApply,
}: {
  open: boolean
  count: number
  pastos: PastoApi[]
  onClose: () => void
  onApply: (campos: Omit<AnimaisEmMassaApi, 'animais'>) => Promise<void>
}) {
  const pastureOptions = pastos.filter((pasto) => pasto.ativo).map((pasto) => pasto.nome)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [sex, setSex] = useState('')
  const [breed, setBreed] = useState('')
  const [pasture, setPasture] = useState('')
  const [color, setColor] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    if (open) {
      setSex('')
      setBreed('')
      setPasture('')
      setColor('')
      setError(false)
      setFailure(null)
    }
  }, [open])
  const label = count === 1 ? 'Aplicar ao animal selecionado' : `Aplicar aos ${count} animais selecionados`
  return (
    <Modal open={open} onClose={onClose} title="Editar animais selecionados">
      <form
        className="form-stack"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          if (!sex && !breed && !pasture && !color.trim()) {
            setError(true)
            return
          }
          const pastoId = pastos.find((item) => item.nome === pasture)?.id
          setSaving(true)
          setFailure(null)
          try {
            await onApply({
              ...(sex ? { sexo: rotuloParaSexo[sex] } : {}),
              ...(breed ? { raca: breed } : {}),
              ...(color.trim() ? { cor: color.trim() } : {}),
              ...(pastoId !== undefined ? { pasto_id: pastoId } : {}),
            })
          } catch (erro) {
            setFailure(
              erro instanceof ApiError && [404, 409, 422].includes(erro.status)
                ? erro.message
                : 'Não foi possível aplicar agora. Tente de novo em instantes.',
            )
          } finally {
            setSaving(false)
          }
        }}
      >
        <p className="modal-copy">
          Só os campos preenchidos abaixo serão aplicados. Dados já existentes nos outros campos
          serão mantidos.
        </p>
        <div className="form-grid">
          <label className="select-field">
            <span>Sexo</span>
            <select value={sex} onChange={(event) => setSex(event.target.value)}>
              <option value="">Não alterar</option>
              <option>Macho</option>
              <option>Fêmea</option>
            </select>
          </label>
          <label className="select-field">
            <span>Raça</span>
            <select value={breed} onChange={(event) => setBreed(event.target.value)}>
              <option value="">Não alterar</option>
              {breedOptions.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <label className="select-field">
            <span>Pasto</span>
            <select value={pasture} onChange={(event) => setPasture(event.target.value)}>
              <option value="">Não alterar</option>
              {pastureOptions.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <Field
            label="Cor"
            placeholder="Deixe vazio para não alterar"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
        </div>
        {error && (
          <p className="field__error" role="alert">
            Preencha pelo menos um campo para aplicar.
          </p>
        )}
        {failure && (
          <p className="field__error" role="alert">
            {failure}
          </p>
        )}
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Aplicando...' : label}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function WeightChart({ items }: { items: Weighing[] }) {
  if (items.length < 2) return null
  const weights = items.map((item) => item.weight)
  const min = Math.min(...weights)
  const max = Math.max(...weights)
  const span = max - min || 1
  const points = items.map((item, index) => {
    const x = 10 + (index * 340) / (items.length - 1)
    const y = 86 - ((item.weight - min) / span) * 70
    return [x, y] as const
  })
  return (
    <svg
      className="weight-chart"
      viewBox="0 0 360 100"
      role="img"
      aria-label={`Evolução de peso: de ${weights[0]} kg em ${isoToBr(items[0].date)} para ${weights[weights.length - 1]} kg em ${isoToBr(items[items.length - 1].date)}`}
    >
      <path d={`M${points.map(([x, y]) => `${x} ${y}`).join(' L')}`} />
      {points.map(([x, y], index) => (
        <circle key={index} cx={x} cy={y} r="4" />
      ))}
    </svg>
  )
}

function AnimalDetail({
  animal,
  animals,
  locked,
  editable,
  recordSlug,
  propertyId,
  pastos,
  onClose,
  onSaved,
  onWeighed,
}: {
  animal: LotAnimal
  animals: LotAnimal[]
  locked: boolean
  /** Edição dos dados do animal (A3, RF06). */
  editable: boolean
  recordSlug: string
  propertyId: string
  pastos: PastoApi[]
  onClose: () => void
  onSaved: (registro: RegistroDetalhe, message: string) => void
  /** Pesagem gravada ou excluída: o registro volta com o peso atual e as arrobas do saldo. */
  onWeighed: (registro: RegistroDetalhe) => void
}) {
  const pastureOptions = pastos
    .filter((pasto) => pasto.ativo || pasto.nome === animal.pasture)
    .map((pasto) => pasto.nome)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<{ campo: string | null; message: string } | null>(null)
  const readonly = !editable || animal.situation !== 'Em estoque' || locked
  const [name, setName] = useState(animal.name)
  const [tag, setTag] = useState(animal.tag)
  const [sex, setSex] = useState(animal.sex)
  const [breed, setBreed] = useState(animal.breed)
  const [color, setColor] = useState(animal.color)
  const [birth, setBirth] = useState({ data: animal.birthDate, estimado: animal.approximateDate })
  const birthDate = birth.data
  const approximate = birth.estimado
  const [pasture, setPasture] = useState(animal.pasture)
  const [note, setNote] = useState(animal.note)
  const weighingsOn = recursoLigado('pesagens')
  const [items, setItems] = useState<Weighing[]>([])
  const [weighingsState, setWeighingsState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [weighingError, setWeighingError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [weightOpen, setWeightOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const normalized = normalizeTag(tag)
  const sameTag = normalized
    ? animals.find((other) => other.id !== animal.id && other.tag && normalizeTag(other.tag) === normalized)
    : undefined
  const tagError = sameTag
    ? `Brinco ${tag.trim()} já está em uso ${byOwner(`o animal ${sameTag.order}`)}.`
    : serverError?.campo === 'brinco'
      ? serverError.message
      : undefined
  const birthError =
    birthDate && birthDate > TODAY_ISO
      ? 'A data de nascimento não pode ser futura.'
      : serverError?.campo === 'data_nascimento'
        ? serverError.message
        : undefined
  const age = ageFrom(birthDate)
  useEffect(() => {
    if (!weighingsOn) return
    let active = true
    listarPesagens(propertyId, recordSlug, animal.id)
      .then((lista) => {
        if (!active) return
        setItems(
          lista.map((p) => ({ id: p.id, date: p.data_pesagem, weight: Number(p.peso_kg), note: p.observacao ?? '' })),
        )
        setWeighingsState('ready')
      })
      .catch(() => active && setWeighingsState('error'))
    return () => {
      active = false
    }
  }, [weighingsOn, propertyId, recordSlug, animal.id, reload])
  const current = animal.currentWeight
  const sale = animal.situation === 'Vendido' ? getSaleText(recordSlug) : null

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`${animal.order} · ${animal.name || (animal.tag ? `Brinco ${animal.tag}` : 'Sem identificação')}`}
      >
        <form
          className="animal-detail"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault()
            if (tagError || birthError) return
            setSaving(true)
            setServerError(null)
            try {
              const registro = await editarAnimal(propertyId, recordSlug, animal.id, {
                nome: name.trim(),
                brinco: tag.trim(),
                sexo: sex ? rotuloParaSexo[sex] : null,
                raca: breed,
                cor: color.trim(),
                data_nascimento: birthDate || null,
                nascimento_estimado: Boolean(birthDate) && approximate,
                peso_inicial_kg: animal.initialWeight === null ? null : String(animal.initialWeight),
                pasto_id: pastos.find((item) => item.nome === pasture)?.id ?? null,
                observacao: note.trim(),
              })
              onSaved(registro, 'Dados do animal salvos.')
            } catch (erro) {
              setServerError({
                campo: erro instanceof ApiError ? (erro.campo ?? null) : null,
                message:
                  erro instanceof ApiError && [404, 409, 422].includes(erro.status)
                    ? erro.message
                    : 'Não foi possível salvar agora. Tente de novo em instantes.',
              })
            } finally {
              setSaving(false)
            }
          }}
        >
          {readonly && (editable || animal.situation !== 'Em estoque' || locked) && (
            <div className="readonly-animal">
              <Beef aria-hidden="true" />
              <span>
                <strong>Somente leitura</strong>
                <small>
                  {sale ??
                    (animal.situation === 'Em estoque'
                      ? 'Lote vendido: os dados estão travados.'
                      : `${animal.situation}. O custo deste animal ficou com os que permaneceram no lote.`)}
                </small>
              </span>
            </div>
          )}
          <div className="form-grid">
            <Field label="Nome (opcional)" value={name} onChange={(e) => setName(e.target.value)} disabled={readonly} />
            <Field
              label="Brinco (opcional)"
              value={tag}
              inputMode="numeric"
              onChange={(event) => setTag(event.target.value)}
              disabled={readonly}
              error={tagError}
            />
            <label className="select-field">
              <span>Sexo</span>
              <select value={sex} onChange={(e) => setSex(e.target.value)} disabled={readonly}>
                <option value="">Não informado</option>
                <option>Macho</option>
                <option>Fêmea</option>
              </select>
            </label>
            <label className="select-field">
              <span>Raça</span>
              <select value={breed} onChange={(e) => setBreed(e.target.value)} disabled={readonly}>
                <option value="">Não informada</option>
                {breedOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </label>
            <Field label="Cor" value={color} onChange={(e) => setColor(e.target.value)} disabled={readonly} />
            <BirthDateField
              value={birth}
              onChange={setBirth}
              today={TODAY_ISO}
              disabled={readonly}
              error={birthError}
            />
          </div>
          {age && !birthError && (
            <p className="field-help">
              Idade calculada: {approximate ? 'cerca de ' : ''}
              {age}
            </p>
          )}
          {recursoLigado('pastos') && (
            <label className="select-field">
              <span>Pasto</span>
              <select value={pasture} onChange={(e) => setPasture(e.target.value)} disabled={readonly}>
                <option value="">Não informado</option>
                {pastureOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </label>
          )}
          <label className="textarea-field">
            <span>Observação</span>
            <textarea
              maxLength={1000}
              value={note}
              disabled={readonly}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
            />
            <small aria-live="polite">{note.length}/1000 caracteres</small>
          </label>
          {recursoLigado('pesagens') ? (
            <section className="weighing-section" aria-labelledby={`pesagens-${animal.id}`}>
              <div className="detail-panel__heading">
                <div>
                  <span className="eyebrow">EVOLUÇÃO</span>
                  <h2 id={`pesagens-${animal.id}`}>Pesagens</h2>
                </div>
                {!readonly && (
                  <Button
                    type="button"
                    variant="secondary"
                    icon={<Plus />}
                    onClick={() => setWeightOpen(true)}
                  >
                    Registrar pesagem
                  </Button>
                )}
              </div>
              <p className="weighing-note">A pesagem é por animal; o lote não tem pesagem coletiva.</p>
              {weighingError && (
                <p className="field__error" role="alert">
                  {weighingError}
                </p>
              )}
              <div className="weight-current">
                <Scale aria-hidden="true" />
                <span>
                  <small>Peso atual {items.length ? '(última pesagem)' : current ? '(peso inicial)' : ''}</small>
                  <strong>{current ? `${decimal(current, 0)} kg` : 'Não informado'}</strong>
                </span>
              </div>
              {weighingsState === 'error' ? (
                <p className="rb-empty-line">Não foi possível carregar as pesagens agora.</p>
              ) : weighingsState === 'loading' ? (
                <p className="rb-empty-line">Carregando as pesagens...</p>
              ) : items.length === 0 ? (
                <p className="rb-empty-line">
                  Nenhuma pesagem registrada ainda.
                  {!readonly && ' Use “Registrar pesagem” para acompanhar o ganho de peso.'}
                </p>
              ) : (
                <>
                  <WeightChart items={items} />
                  <div className="weighing-list">
                    {[...items].reverse().map((item) => (
                      <div key={item.id}>
                        <time>{isoToBr(item.date)}</time>
                        <strong>{decimal(item.weight, item.weight % 1 ? 2 : 0)} kg</strong>
                        <span>{item.note || '—'}</span>
                        {!readonly && (
                          <button
                            type="button"
                            className="weighing-remove"
                            aria-label={`Excluir a pesagem de ${isoToBr(item.date)}`}
                            onClick={async () => {
                              setWeighingError(null)
                              try {
                                onWeighed(await excluirPesagem(propertyId, recordSlug, animal.id, item.id))
                                setReload((n) => n + 1)
                                setToast('Pesagem excluída. O peso atual foi atualizado.')
                              } catch (erro) {
                                setWeighingError(
                                  erro instanceof ApiError && [404, 409, 422].includes(erro.status)
                                    ? erro.message
                                    : 'Não foi possível excluir agora. Tente de novo em instantes.',
                                )
                              }
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          ) : (
            <div className="weight-current">
              <Scale aria-hidden="true" />
              <span>
                <small>Peso inicial</small>
                <strong>{current ? `${decimal(current, 0)} kg` : 'Não informado'}</strong>
              </span>
            </div>
          )}
          {serverError && !['brinco', 'data_nascimento'].includes(serverError.campo ?? '') && (
            <p className="field__error" role="alert">
              {serverError.message}
            </p>
          )}
          <div className="modal__actions">
            <Button type="button" variant="ghost" onClick={onClose}>
              {readonly ? 'Fechar' : 'Cancelar'}
            </Button>
            {!readonly && (
              <Button type="submit" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar dados do animal'}
              </Button>
            )}
          </div>
        </form>
      </Modal>
      <WeighingModal
        open={weightOpen}
        onClose={() => setWeightOpen(false)}
        onSave={async (item) => {
          const registro = await registrarPesagem(propertyId, recordSlug, animal.id, {
            data_pesagem: item.date,
            peso_kg: String(item.weight),
            observacao: item.note || null,
          })
          onWeighed(registro)
          setReload((n) => n + 1)
          setWeightOpen(false)
          setToast('Pesagem registrada. O peso atual foi atualizado.')
        }}
      />
      <Toast message={toast} onClose={() => setToast(null)} />
    </>
  )
}

function getSaleText(recordSlug: string) {
  const sale = salesForRecord(recordSlug)[0]
  return sale ? `Vendido em ${sale.date} para ${sale.buyer}.` : 'Vendido.'
}

function WeighingModal({
  open,
  onClose,
  onSave,
}: {
  open: boolean
  onClose: () => void
  onSave: (item: Omit<Weighing, 'id'>) => Promise<void>
}) {
  const [date, setDate] = useState(TODAY_ISO)
  const [weight, setWeight] = useState('')
  const [note, setNote] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setSaving(false)
      setServerError(null)
      setDate(TODAY_ISO)
      setWeight('')
      setNote('')
      setSubmitted(false)
    }
  }, [open])
  const value = Number(weight.replace(',', '.'))
  const weightError = submitted && !(value > 0) ? 'Informe um peso maior que zero, em kg.' : undefined
  const dateError = !date
    ? submitted
      ? 'Informe a data da pesagem.'
      : undefined
    : date > TODAY_ISO
      ? 'A data da pesagem não pode ser futura.'
      : undefined
  return (
    <Modal open={open} onClose={onClose} title="Registrar pesagem">
      <form
        className="form-stack"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          setSubmitted(true)
          if (!(value > 0) || !date || date > TODAY_ISO) return
          setSaving(true)
          setServerError(null)
          try {
            await onSave({ date, weight: value, note: note.trim() })
          } catch (erro) {
            setServerError(
              erro instanceof ApiError && [404, 409, 422].includes(erro.status)
                ? erro.message
                : 'Não foi possível registrar agora. Tente de novo em instantes.',
            )
            setSaving(false)
          }
        }}
      >
        <Field
          label="Data"
          type="date"
          max={TODAY_ISO}
          value={date}
          onChange={(event) => setDate(event.target.value)}
          error={dateError}
        />
        <Field
          label="Peso"
          inputMode="decimal"
          value={weight}
          placeholder="Ex.: 480"
          onChange={(event) => setWeight(event.target.value)}
          suffix={<span className="field-suffix">kg</span>}
          error={weightError}
        />
        <Field label="Observação (opcional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        {serverError && (
          <p className="field__error" role="alert">
            {serverError}
          </p>
        )}
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" icon={<TrendingUp />} disabled={saving}>
            {saving ? 'Registrando...' : 'Registrar pesagem'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
