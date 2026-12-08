/*
 * Aba Movimentações do detalhe do lote (Etapa 2.6, integrada no A4: RF07, RN03, RN34) e a
 * escolha "Quais animais saíram?" (2.8).
 *
 * Parâmetros de URL:
 *   ?estornadas=1   mostra as baixas estornadas (ocultas por padrão)
 * Entradas e baixas vêm da API; cada uma recarrega o saldo do registro. Entrada não se estorna.
 */
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowDown, ArrowUp, Beef, Check, LockKeyhole, RotateCcw, Sprout, Users } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import type { AnimalApi, MovimentacaoApi, PastoApi } from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import { useActiveProperty } from '@/shared/routing/navigation'
import { money, type LivestockRecord } from '@/shared/demo/data'
import { Button, Field, Modal, StateView, Toast } from '@/shared/ui/UI'
import {
  type AnimalFields,
  IndividualFields,
  animalEditPayload,
  animalHasData as camposTemDados,
  emptyAnimal,
} from '@/features/herd/components/AnimalFieldsForm'
import PastureSheet from '@/features/herd/components/PastureSheet'
import {
  editarAnimal,
  estornarMovimentacao,
  listarMovimentacoes,
  obterRegistro,
  registrarBaixa,
  registrarEntrada,
  type RegistroDetalhe,
} from '@/features/herd/api'
import { usePastos, useMovimentacoes } from '@/features/herd/hooks'
import { decimalParaApi, hojeIso, isoParaBr, padraoDecimal } from '@/features/herd/model'

type Movement = {
  id: number | string
  kind: 'formacao' | 'entrada' | 'baixa'
  date: string
  isoDate: string
  heads: number
  type?: 'Morte' | 'Descarte'
  cost?: number
  loss?: number
  author: string
  note?: string
  reversedAt?: string
}

const sortKey = (iso: string) => iso

/** RN06 e RN32: o mesmo critério do back-end para "tem dados individuais". */
function animalHasData(animal: AnimalApi) {
  return Boolean(
    animal.nome ||
      animal.brinco ||
      animal.sexo ||
      animal.raca ||
      animal.cor ||
      animal.data_nascimento ||
      animal.pasto_id ||
      animal.observacao,
  )
}

function toMovement(item: MovimentacaoApi): Movement {
  return {
    id: item.id,
    kind: item.tipo === 'entrada' ? 'entrada' : 'baixa',
    date: isoParaBr(item.data_movimentacao),
    isoDate: item.data_movimentacao,
    heads: item.quantidade,
    type: item.tipo === 'baixa_morte' ? 'Morte' : item.tipo === 'baixa_descarte' ? 'Descarte' : undefined,
    cost: Number(item.custo_aquisicao) > 0 ? Number(item.custo_aquisicao) : undefined,
    loss: Number(item.custo_perdido) > 0 ? Number(item.custo_perdido) : undefined,
    author: item.autor ?? '—',
    note: item.observacao ?? undefined,
    reversedAt: item.estornada_em ? isoParaBr(item.estornada_em.slice(0, 10)) : undefined,
  }
}

/** Mensagem da API, para o erro que não pertence a um campo do formulário. */
function failureText(erro: unknown) {
  return erro instanceof ApiError && [400, 404, 409, 422].includes(erro.status)
    ? erro.message
    : 'Não foi possível salvar agora. Tente de novo em instantes.'
}

export default function LotMovements({
  registro,
  record,
  onChange,
}: {
  registro: RegistroDetalhe
  record: LivestockRecord
  onChange: (registro: RegistroDetalhe) => void
}) {
  const { id: propertyId } = useActiveProperty()
  const individual = record.kind === 'Individual'
  const [params, setParams] = useSearchParams()
  const showReversed = params.get('estornadas') === '1'
  const { carga, recarregar, definir } = useMovimentacoes(propertyId, registro.id)
  const [action, setAction] = useState<'entry' | 'removal' | null>(null)
  const [reverseTarget, setReverseTarget] = useState<Movement | null>(null)
  const [reverseError, setReverseError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  if (carga.estado === 'carregando') {
    return (
      <section className="movements-tab">
        <StateView type="loading" title="Carregando as movimentações" text="Buscando entradas e baixas." />
      </section>
    )
  }
  if (carga.estado === 'erro') {
    return (
      <section className="movements-tab">
        <StateView type="error" onAction={recarregar} />
      </section>
    )
  }

  const balance = registro.saldo
  const entradas = carga.dados.filter((item) => item.tipo === 'entrada')
  const formacaoHeads = registro.cabecas_total - entradas.reduce((total, item) => total + item.quantidade, 0)
  const movements: Movement[] = [
    ...(formacaoHeads > 0
      ? [
          {
            id: 'formacao',
            kind: 'formacao' as const,
            date: isoParaBr(registro.data_formacao),
            isoDate: registro.data_formacao,
            heads: formacaoHeads,
            cost: Number(registro.aquisicao) - entradas.reduce((t, e) => t + Number(e.custo_aquisicao), 0) || undefined,
            author: '—',
          },
        ]
      : []),
    ...carga.dados.map(toMovement),
  ]
  const canChange = !record.locked && !record.inactive
  const visible = movements
    .filter((m) => showReversed || !m.reversedAt)
    .sort((a, b) => sortKey(b.isoDate).localeCompare(sortKey(a.isoDate)))
  const hiddenReversed = movements.filter((m) => m.reversedAt).length

  function toggleReversed(value: boolean) {
    const next = new URLSearchParams(params)
    if (value) next.set('estornadas', '1')
    else next.delete('estornadas')
    setParams(next)
  }

  /** Depois de cada movimentação: lista e saldo do registro vêm de novo da API. */
  async function refresh() {
    const [lista, detalhe] = await Promise.all([
      listarMovimentacoes(propertyId, registro.id),
      obterRegistro(propertyId, registro.id),
    ])
    definir(lista)
    onChange(detalhe)
  }

  return (
    <section className="movements-tab">
      {record.locked ? (
        <div className="rb-lock-note">
          <LockKeyhole aria-hidden="true" />
          <p>
            <strong>Movimentações travadas</strong>
            <span>O lote foi vendido. Entradas e baixas ficam somente para consulta.</span>
          </p>
        </div>
      ) : canChange ? (
        <div className={`movement-actions ${individual ? 'movement-actions--single' : ''}`}>
          {!individual && (
            <button type="button" onClick={() => setAction('entry')}>
              <ArrowUp aria-hidden="true" />
              <span>
                <strong>Entrada de animais</strong>
                <small>Adicione novas cabeças ao lote.</small>
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAction('removal')}
            disabled={balance === 0}
            aria-describedby={balance === 0 ? 'baixa-sem-saldo' : undefined}
          >
            <ArrowDown aria-hidden="true" />
            <span>
              <strong>Baixa de {individual ? 'animal' : 'animais'}</strong>
              <small id="baixa-sem-saldo">
                {balance === 0 ? 'Sem animais no saldo.' : 'Registre morte ou descarte.'}
              </small>
            </span>
          </button>
        </div>
      ) : null}

      {hiddenReversed > 0 && (
        <label className={`filter-chip rb-reversed-toggle ${showReversed ? 'active' : ''}`}>
          <input
            className="chip-checkbox"
            type="checkbox"
            checked={showReversed}
            onChange={(event) => toggleReversed(event.target.checked)}
          />
          Mostrar estornadas ({hiddenReversed})
        </label>
      )}

      {visible.length === 0 ? (
        <StateView
          type="empty"
          title="Nenhuma movimentação ainda"
          text={
            individual
              ? 'Baixas por morte ou descarte deste animal aparecem aqui.'
              : 'Entradas de animais e baixas por morte ou descarte aparecem aqui.'
          }
          actionLabel=""
        />
      ) : (
        <div className="movement-list">
          {visible.map((movement) => (
            <div key={movement.id} className={movement.reversedAt ? 'is-reversed' : ''}>
              <span
                className={`movement-icon ${movement.kind === 'baixa' ? 'removal' : 'entry'}`}
                aria-hidden="true"
              >
                {movement.kind === 'formacao' ? <Sprout /> : movement.kind === 'entrada' ? <ArrowUp /> : <ArrowDown />}
              </span>
              <p>
                <strong>
                  {movement.kind === 'formacao'
                    ? individual
                      ? 'Cadastro do animal'
                      : `Formação do lote · ${movement.heads} animais`
                    : movement.kind === 'entrada'
                      ? `Entrada de ${movement.heads} ${movement.heads === 1 ? 'animal' : 'animais'}`
                      : `Baixa por ${movement.type?.toLowerCase()}`}
                </strong>
                <small>
                  {movement.date}
                  {movement.kind === 'baixa'
                    ? ` · ${movement.heads} ${movement.heads === 1 ? 'animal' : 'animais'}`
                    : ''}
                  {movement.cost ? ` · custo de aquisição ${money(movement.cost)}` : ''}
                  {movement.loss && !movement.reversedAt ? ` · perda de ${money(movement.loss)}` : ''}
                  {movement.kind === 'formacao' ? '' : ` · lançado por ${movement.author}`}
                </small>
                {movement.note && <small>{movement.note}</small>}
              </p>
              <b>
                {movement.kind === 'baixa' ? '−' : '+'} {movement.heads}
              </b>
              {movement.reversedAt ? (
                <em className="rb-reversed-badge">
                  <RotateCcw aria-hidden="true" /> Estornada em {movement.reversedAt}
                </em>
              ) : movement.kind !== 'baixa' ? (
                movement.kind === 'entrada' ? (
                  <em>Não pode ser estornada</em>
                ) : null
              ) : canChange ? (
                <button type="button" onClick={() => setReverseTarget(movement)}>
                  <RotateCcw aria-hidden="true" />
                  Estornar baixa
                </button>
              ) : (
                <em>Somente leitura</em>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="movement-cost-note">
        Animais baixados não levam custo. O custo continua no lote e passa para os que ficaram.
      </p>

      <EntryModal
        open={action === 'entry'}
        onClose={() => setAction(null)}
        propertyId={propertyId}
        onSave={async (dados, linhas, pastoId) => {
          const entrada = await registrarEntrada(propertyId, registro.id, dados)
          let parcial = false
          if (linhas) {
            try {
              const detalhe = await obterRegistro(propertyId, registro.id)
              // Um animal por vez: cada linha vai para o animal de mesma ordem.
              for (let i = 0; i < linhas.length; i += 1) {
                const alvo = detalhe.animais.find((a) => a.ordem === entrada.animais[i])
                if (alvo && camposTemDados(linhas[i])) {
                  await editarAnimal(propertyId, registro.id, alvo.id, animalEditPayload(linhas[i], pastoId(linhas[i].pasto)))
                }
              }
            } catch {
              parcial = true
            }
          }
          await refresh()
          setAction(null)
          setToast(
            parcial
              ? 'A entrada foi salva, mas nem todos os dados dos animais. Complete na aba Animais.'
              : `${dados.quantidade} ${dados.quantidade === 1 ? 'animal criado' : 'animais criados'} no lote.`,
          )
        }}
      />
      <RemovalModal
        open={action === 'removal'}
        registro={registro}
        individual={individual}
        balance={balance}
        onClose={() => setAction(null)}
        onSave={async (dados) => {
          await registrarBaixa(propertyId, registro.id, dados)
          await refresh()
          setAction(null)
          setToast(
            dados.tipo === 'morte'
              ? 'Baixa registrada. O custo das cabeças que morreram é uma perda e segue no lote.'
              : 'Baixa registrada. O custo continua no lote e passou para os animais que ficaram.',
          )
        }}
      />
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => {
          setReverseTarget(null)
          setReverseError(null)
        }}
        title="Estornar esta baixa?"
      >
        <p className="modal-copy">
          {reverseTarget?.heads === 1 ? 'O animal volta' : `Os ${reverseTarget?.heads} animais voltam`}{' '}
          ao saldo do lote e o custo volta a ser dividido entre {reverseTarget?.heads === 1 ? 'ele' : 'eles'}.
          A baixa continua na lista, esmaecida, com o selo “Estornada”.
        </p>
        {reverseError && (
          <p className="field__error" role="alert">
            {reverseError}
          </p>
        )}
        <div className="modal__actions">
          <Button
            variant="ghost"
            onClick={() => {
              setReverseTarget(null)
              setReverseError(null)
            }}
          >
            Cancelar
          </Button>
          <Button
            variant="danger"
            icon={<RotateCcw />}
            onClick={async () => {
              if (!reverseTarget || typeof reverseTarget.id !== 'number') return
              try {
                await estornarMovimentacao(propertyId, registro.id, reverseTarget.id)
                await refresh()
                setReverseTarget(null)
                setReverseError(null)
                setToast('Baixa estornada. Os animais voltaram ao saldo.')
              } catch (erro) {
                setReverseError(failureText(erro))
              }
            }}
          >
            Estornar baixa
          </Button>
        </div>
      </Modal>
      <Toast message={toast} onClose={() => setToast(null)} />
    </section>
  )
}

function EntryModal({
  open,
  propertyId,
  onClose,
  onSave,
}: {
  open: boolean
  propertyId: string
  onClose: () => void
  onSave: (
    dados: { data_movimentacao: string; quantidade: number; custo_aquisicao: string; observacao: string | null },
    linhas: AnimalFields[] | null,
    pastoId: (nome: string) => number | null,
  ) => Promise<void>
}) {
  const pasturesOn = recursoLigado('pastos')
  const { carga: cargaPastos, recarregar: recarregarPastos } = usePastos(propertyId)
  const [pastosAbertos, setPastosAbertos] = useState(false)
  const pastos: PastoApi[] = cargaPastos.estado === 'pronto' ? cargaPastos.dados : []
  const pastureOptions = pastos.filter((p) => p.ativo).map((p) => p.nome)
  const pastoId = (nome: string) => (pasturesOn ? (pastos.find((p) => p.nome === nome)?.id ?? null) : null)
  const [perAnimal, setPerAnimal] = useState(false)
  const [rows, setRows] = useState<AnimalFields[]>([])
  const today = hojeIso()
  const [date, setDate] = useState(today)
  const [quantity, setQuantity] = useState('5')
  const [cost, setCost] = useState('')
  const [note, setNote] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<{ campo: string | null; message: string } | null>(null)
  useEffect(() => {
    if (open) {
      setDate(today)
      setQuantity('5')
      setCost('')
      setNote('')
      setPerAnimal(false)
      setRows([])
      setSubmitted(false)
      setServerError(null)
    }
  }, [open, today])
  const heads = Number(quantity)
  const rowList: AnimalFields[] = Array.from(
    { length: perAnimal && Number.isInteger(heads) && heads >= 1 ? Math.min(heads, 1000) : 0 },
    (_, i) => rows[i] ?? emptyAnimal,
  )
  const setRow = (i: number, next: AnimalFields) => setRows(rowList.map((r, j) => (j === i ? next : r)))
  const rowError = (r: AnimalFields, i: number) => {
    const tag = r.brinco.trim().toLowerCase()
    const dup = tag ? rowList.findIndex((o, j) => j !== i && o.brinco.trim().toLowerCase() === tag) : -1
    return {
      tag: dup >= 0 ? `Brinco repetido no animal #${String(dup + 1).padStart(2, '0')}.` : undefined,
      birth: r.nascimento && r.nascimento > today ? 'A data de nascimento não pode ser futura.' : undefined,
      weight:
        r.peso && (!padraoDecimal.test(r.peso.trim()) || Number(decimalParaApi(r.peso)) <= 0)
          ? 'Informe o peso em kg. Ex.: 320'
          : undefined,
    }
  }
  const rowsInvalid = rowList.some((r, i) => {
    const e = rowError(r, i)
    return Boolean(e.tag || e.birth || e.weight)
  })
  const quantityError =
    serverError?.campo === 'quantidade'
      ? serverError.message
      : submitted && !(Number.isInteger(heads) && heads >= 1)
        ? 'Informe quantas cabeças entraram (número inteiro, mínimo 1).'
        : undefined
  const dateError =
    serverError?.campo === 'data_movimentacao'
      ? serverError.message
      : date > today
        ? 'A data da entrada não pode ser futura.'
        : submitted && !date
          ? 'Informe a data.'
          : undefined
  const costError =
    serverError?.campo === 'custo_aquisicao'
      ? serverError.message
      : cost && !padraoDecimal.test(cost.trim())
        ? 'Use só números, com vírgula nos centavos. Ex.: 5.200,00'
        : undefined
  const generalError =
    serverError && !['quantidade', 'data_movimentacao', 'custo_aquisicao'].includes(serverError.campo ?? '')
      ? serverError.message
      : undefined
  return (
    <Modal open={open} onClose={onClose} title="Entrada de animais">
      <form
        className="form-stack"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          setSubmitted(true)
          if (!(Number.isInteger(heads) && heads >= 1) || !date || date > today || costError || rowsInvalid) return
          setSaving(true)
          setServerError(null)
          try {
            await onSave({
              data_movimentacao: date,
              quantidade: heads,
              custo_aquisicao: cost.trim() ? decimalParaApi(cost) : '0.00',
              observacao: note.trim() || null,
            }, perAnimal ? rowList : null, pastoId)
          } catch (erro) {
            setServerError({
              campo: erro instanceof ApiError ? (erro.campo ?? null) : null,
              message: failureText(erro),
            })
          } finally {
            setSaving(false)
          }
        }}
      >
        <div className="form-grid">
          <Field
            label="Data"
            type="date"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            error={dateError}
          />
          <Field
            label="Quantidade"
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={quantityError}
            suffix={<span className="field-suffix">cabeças</span>}
          />
        </div>
        <Field
          label="Custo de aquisição (opcional)"
          inputMode="decimal"
          value={cost}
          placeholder="0,00"
          onChange={(e) => setCost(e.target.value)}
          error={costError}
          suffix={<span className="field-suffix">R$</span>}
        />
        <div className="role-choices data-mode-choices" role="radiogroup" aria-label="Como preencher os dados dos animais">
          <button type="button" role="radio" aria-checked={!perAnimal} className={!perAnimal ? 'active' : ''} onClick={() => setPerAnimal(false)}>
            <Users aria-hidden="true" />
            <span>
              <strong>Só a quantidade</strong>
              <small>Completa os dados depois, na aba Animais.</small>
            </span>
            <i aria-hidden="true">{!perAnimal && <Check />}</i>
          </button>
          <button type="button" role="radio" aria-checked={perAnimal} className={perAnimal ? 'active' : ''} onClick={() => setPerAnimal(true)}>
            <Beef aria-hidden="true" />
            <span>
              <strong>Dados de cada animal</strong>
              <small>Brinco, nascimento, peso e mais, um por um.</small>
            </span>
            <i aria-hidden="true">{perAnimal && <Check />}</i>
          </button>
        </div>
        {perAnimal && (
          <div className="animal-rows">
            <div className="animal-rows__head">
              <strong>Dados de cada animal</strong>
              <small>
                {rowList.length} {rowList.length === 1 ? 'animal' : 'animais'}. Preencha só o que souber.
              </small>
            </div>
            <div className="animal-rows__list" role="list" aria-label="Animais da entrada" tabIndex={0}>
              {rowList.map((row, i) => {
                const e = rowError(row, i)
                return (
                  <div className="animal-row" role="listitem" key={i}>
                    <div className="animal-row__title">
                      <strong>Animal novo {String(i + 1).padStart(2, '0')}</strong>
                    </div>
                    <IndividualFields
                      compact
                      value={row}
                      onChange={(next) => setRow(i, next)}
                      today={today}
                      weightError={e.weight}
                      birthError={e.birth}
                      tagError={e.tag}
                      pasturesOn={pasturesOn}
                      pastureOptions={pastureOptions}
                      onManagePastures={() => setPastosAbertos(true)}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <label className="textarea-field">
          <span>Observação da entrada</span>
          <textarea rows={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <p className="help-note">
          Entradas não podem ser estornadas. O custo de aquisição entra no custo do lote.
        </p>
        {generalError && (
          <p className="field__error" role="alert">
            {generalError}
          </p>
        )}
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar entrada'}
          </Button>
        </div>
      </form>
      {pasturesOn && pastosAbertos && (
        <PastureSheet
          open={pastosAbertos}
          onClose={() => setPastosAbertos(false)}
          propertyId={propertyId}
          onChanged={recarregarPastos}
        />
      )}
    </Modal>
  )
}

function RemovalModal({
  open,
  registro,
  individual,
  balance,
  onClose,
  onSave,
}: {
  open: boolean
  registro: RegistroDetalhe
  individual: boolean
  balance: number
  onClose: () => void
  onSave: (dados: {
    tipo: 'morte' | 'descarte'
    data_movimentacao: string
    quantidade: number
    animais: number[] | null
    observacao: string | null
  }) => Promise<void>
}) {
  const today = hojeIso()
  const stock = registro.animais.filter((animal) => animal.situacao === 'em_estoque')
  const [type, setType] = useState<'morte' | 'descarte'>('morte')
  const [date, setDate] = useState(today)
  const [quantity, setQuantity] = useState(1)
  const [note, setNote] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<{ campo: string | null; message: string } | null>(null)
  useEffect(() => {
    if (open) {
      setType('morte')
      setDate(today)
      setQuantity(1)
      setNote('')
      setSelected([])
      setSubmitted(false)
      setServerError(null)
    }
  }, [open, today])
  const quantityInvalid = !Number.isInteger(quantity) || quantity < 1
  const balanceError = quantity > balance
  // RN32: com dados individuais e baixa parcial, quem escolhe os animais é o usuário.
  const manual = !individual && quantity < stock.length && stock.some(animalHasData)
  const selectionError = manual && selected.length !== quantity
  const dateError =
    serverError?.campo === 'data_movimentacao'
      ? serverError.message
      : date > today
        ? 'A data da baixa não pode ser futura.'
        : undefined
  const generalError =
    serverError && !['data_movimentacao', 'quantidade', 'animais'].includes(serverError.campo ?? '')
      ? serverError.message
      : undefined
  return (
    <Modal open={open} onClose={onClose} title={individual ? `Baixa do ${registro.identificacao}` : 'Baixa de animais'}>
      <form
        className="form-stack"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          setSubmitted(true)
          if (quantityInvalid || balanceError || selectionError || dateError || !date) return
          setSaving(true)
          setServerError(null)
          try {
            await onSave({
              tipo: type,
              data_movimentacao: date,
              quantidade: individual ? 1 : quantity,
              animais: manual ? selected : null,
              observacao: note.trim() || null,
            })
          } catch (erro) {
            setServerError({
              campo: erro instanceof ApiError ? (erro.campo ?? null) : null,
              message: failureText(erro),
            })
          } finally {
            setSaving(false)
          }
        }}
      >
        <div className="form-grid">
          <label className="select-field">
            <span>Tipo</span>
            <select value={type} onChange={(e) => setType(e.target.value as 'morte' | 'descarte')}>
              <option value="morte">Morte</option>
              <option value="descarte">Descarte</option>
            </select>
          </label>
          <Field
            label="Data"
            type="date"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            error={dateError}
          />
          {!individual && (
            <Field
              label="Quantidade"
              inputMode="numeric"
              value={quantity || ''}
              onChange={(event) => setQuantity(Number(event.target.value))}
              error={
                serverError?.campo === 'quantidade'
                  ? serverError.message
                  : balanceError
                    ? `O saldo é de ${balance} ${balance === 1 ? 'animal' : 'animais'}.`
                    : submitted && quantityInvalid
                      ? 'Informe quantos animais saíram (mínimo 1).'
                      : undefined
              }
              suffix={<span className="field-suffix">cabeças</span>}
            />
          )}
        </div>
        <label className="textarea-field">
          <span>Observação</span>
          <textarea rows={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {individual ? (
          <p className="help-note">O {registro.identificacao} sai do saldo e o registro fica encerrado.</p>
        ) : (
          !quantityInvalid &&
          !balanceError && (
            <AnimalExitSelector
              manual={manual}
              quantity={quantity}
              selected={selected}
              setSelected={setSelected}
              error={(submitted && selectionError) || serverError?.campo === 'animais'}
              message={serverError?.campo === 'animais' ? serverError.message : undefined}
              animals={stock}
            />
          )
        )}
        <p className="help-note">
          O custo {individual ? 'deste animal' : 'desses animais'} continua no lote e passa para os
          que ficaram.
        </p>
        {generalError && (
          <p className="field__error" role="alert">
            {generalError}
          </p>
        )}
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Salvando...' : 'Registrar baixa'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * "Quais animais saíram?" (Etapa 2.8). Sem dados individuais (ou baixando o saldo todo), a escolha
 * é automática pela ordem de cadastro. Com dados e baixa parcial, lista com contador (RN32).
 */
function AnimalExitSelector({
  manual,
  quantity,
  selected,
  setSelected,
  error,
  message,
  animals,
}: {
  manual: boolean
  quantity: number
  selected: number[]
  setSelected: (ids: number[]) => void
  error: boolean
  message?: string
  animals: AnimalApi[]
}) {
  if (!manual) {
    const chosen = animals.slice(0, quantity).map((animal) => `#${String(animal.ordem).padStart(2, '0')}`)
    return (
      <div className="automatic-selection">
        <Users aria-hidden="true" />
        <p>
          <strong>Quais animais saíram?</strong>
          <span>
            Vamos escolher {quantity} {quantity === 1 ? 'animal' : 'animais'} pela ordem de cadastro.
          </span>
          <small>{chosen.join(', ')}</small>
        </p>
      </div>
    )
  }
  const ok = selected.length === quantity
  return (
    <fieldset className="exit-selector">
      <legend className="sr-only">Quais animais saíram?</legend>
      <div>
        <strong aria-hidden="true">Quais animais saíram?</strong>
        <span className={ok ? 'selection-ok' : ''} aria-live="polite">
          {ok && <Check aria-hidden="true" />}
          {selected.length} de {quantity} selecionados{ok ? ' · ok' : ''}
        </span>
      </div>
      {animals.map((animal) => (
        <label key={animal.id}>
          <input
            type="checkbox"
            checked={selected.includes(animal.id)}
            onChange={(event) =>
              setSelected(
                event.target.checked
                  ? [...selected, animal.id]
                  : selected.filter((id) => id !== animal.id),
              )
            }
          />
          <span>
            <strong>
              #{String(animal.ordem).padStart(2, '0')} · {animal.nome || 'Sem identificação'}
            </strong>
            <small>
              {animal.brinco ? `Brinco ${animal.brinco}` : 'Sem brinco'}
              {animal.raca ? ` · ${animal.raca}` : ''}
            </small>
          </span>
          {selected.includes(animal.id) && <Check aria-hidden="true" />}
        </label>
      ))}
      {error && (
        <p className="field__error" role="alert">
          {message ??
            `Selecione exatamente ${quantity} ${quantity === 1 ? 'animal' : 'animais'}. Agora há ${selected.length} ${selected.length === 1 ? 'selecionado' : 'selecionados'}.`}
        </p>
      )}
    </fieldset>
  )
}
