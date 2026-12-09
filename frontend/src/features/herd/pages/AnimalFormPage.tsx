/*
 * Cadastro e edição de lote ou animal (Etapa 2.2), integrados no pacote 4 (RF03, RF04, RN01, RN06).
 *
 * Rotas: /fazenda/:propriedadeId/rebanho/novo  e  /fazenda/:propriedadeId/rebanho/:registroId/editar
 * Parâmetros de URL:
 *   ?passo=1..4     passo do cadastro (na edição começa no 2; modo e quantidade não mudam).
 *                   O passo 3 é a Documentação: a Guia de Trânsito Animal (GTA), opcional, em
 *                   imagem, PDF ou XML. Os outros documentos e as anotações (M4 e M5) continuam
 *                   ocultos atrás dos recursos.
 *   ?modo=animal    começa o cadastro em "Um animal"
 */
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Beef,
  Check,
  FileImage,
  FileSpreadsheet,
  FileText,
  Power,
  Trash2,
  Upload,
  Users,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { ApiError } from '@/shared/api/client'
import type { DadosDoAnimalApi, DadosDoAnimalEditadoApi, OrigemRegistro, PastoApi, Sexo } from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import { propertyNotFoundCopy, useActiveProperty } from '@/shared/routing/navigation'
import AppShell from '@/shared/layout/AppShell'
import { SoldLockBanner } from '@/shared/ui/BusinessRules'
import { Button, Field, Modal, StateView, Toast } from '@/shared/ui/UI'
import {
  alterarAtivo,
  baixarGtaDoRegistro,
  cadastrarRegistro,
  editarAnimaisEmMassa,
  editarAnimal,
  editarRegistro,
  enviarGtaDoRegistro,
  excluirRegistro,
  removerGtaDoRegistro,
  type RegistroDetalhe,
} from '@/features/herd/api'
import { GtaField, salvarArquivo } from '@/shared/ui/GtaField'
import BirthDateField from '@/features/herd/components/BirthDateField'
import {
  type AnimalFields,
  IndividualFields,
  PastureField,
  SelectField,
  animalHasData,
  breedOptions,
  emptyAnimal,
} from '@/features/herd/components/AnimalFieldsForm'
import { CowIcon, HerdIcon } from '@/features/herd/components/CattleIcons'
import PastureSheet from '@/features/herd/components/PastureSheet'
import { usePastos, useRegistro } from '@/features/herd/hooks'
import {
  decimalParaApi,
  decimalParaCampo,
  hojeIso,
  isoParaBr,
  padraoDecimal,
  rotuloSexo,
} from '@/features/herd/model'

type Attachment = {
  id: number
  name: string
  size: string
  type: 'image' | 'pdf' | 'sheet'
}

/** Campos que a API pode recusar, com o passo onde cada um aparece. */
type ServerField = 'quantidade' | 'identificacao' | 'data_formacao' | 'custo_aquisicao' | 'brinco' | 'data_nascimento'
const stepOfField: Record<ServerField, number> = {
  quantidade: 1,
  identificacao: 2,
  data_formacao: 2,
  custo_aquisicao: 2,
  brinco: 2,
  data_nascimento: 2,
}

const NAO_INFORMADO = 'Não informado'
type ReviewItem = [string, string]

/** Pares rótulo e valor da revisão final. */
function ReviewList({ items }: { items: ReviewItem[] }) {
  return (
    <dl>
      {items.map(([rotulo, valor]) => (
        <div key={rotulo}>
          <dt>{rotulo}</dt>
          <dd className={valor === NAO_INFORMADO ? 'review-empty' : undefined}>{valor}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Todos os dados de um animal na revisão; o peso só entra quando é do animal (cadastro individual). */
function reviewAnimal(a: AnimalFields, pasturesOn: boolean, comPeso: boolean): ReviewItem[] {
  const nascimento = a.nascimento ? `${isoParaBr(a.nascimento)}${a.estimado ? ' (aproximada)' : ''}` : ''
  return [
    ['Nome', a.nome.trim() || NAO_INFORMADO],
    ['Brinco', a.brinco.trim() || NAO_INFORMADO],
    ['Sexo', a.sexo ? rotuloSexo[a.sexo] : NAO_INFORMADO],
    ['Raça', a.raca || NAO_INFORMADO],
    ['Cor', a.cor.trim() || NAO_INFORMADO],
    ['Nascimento', nascimento || NAO_INFORMADO],
    ...(comPeso ? ([['Peso inicial', a.peso.trim() ? `${a.peso.trim()} kg` : NAO_INFORMADO]] as ReviewItem[]) : []),
    ...(pasturesOn ? ([['Pasto', a.pasto || NAO_INFORMADO]] as ReviewItem[]) : []),
    ['Observação', a.observacao.trim() || NAO_INFORMADO],
  ]
}

/** Linha da lista "animal por animal" do cadastro de lote. */
type AnimalRow = { uid: number; fields: AnimalFields }

export default function AnimalFormPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { registroId } = useParams()
  const editing = location.pathname.endsWith('/editar')
  const { id: propertyId, base, found } = useActiveProperty()
  const { carga } = useRegistro(propertyId, editing ? registroId : undefined)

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
  if (!editing) return <RecordForm key="novo" />
  if (carga.estado === 'carregando') {
    return (
      <AppShell>
        <StateView type="loading" title="Carregando o registro" text="Buscando os dados do lote ou animal." />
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
          <StateView type="error" onAction={() => window.location.reload()} />
        )}
      </AppShell>
    )
  }
  return <RecordForm key={carga.dados.id} record={carga.dados} />
}

function RecordForm({ record }: { record?: RegistroDetalhe }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { id: propertyId, base } = useActiveProperty()
  const editing = Boolean(record)
  const documentsOn = recursoLigado('documentosDoLote')
  const notesOn = recursoLigado('anotacoesDoLote')
  const detailsOn = documentsOn || notesOn
  const bulkOn = recursoLigado('edicaoDosAnimais')
  const pasturesOn = recursoLigado('pastos')
  const { carga: cargaPastos, recarregar: recarregarPastos } = usePastos(propertyId)
  const [pastosAbertos, setPastosAbertos] = useState(false)
  const pastos: PastoApi[] = cargaPastos.estado === 'pronto' ? cargaPastos.dados : []
  const pastureOptions = pastos.filter((pasto) => pasto.ativo).map((pasto) => pasto.nome)
  const pastoId = (nome: string) => pastos.find((pasto) => pasto.nome === nome)?.id
  const today = hojeIso()

  const steps = [
    ...(editing ? [] : [{ number: 1, label: 'Como acompanha' }]),
    { number: 2, label: 'Dados' },
    { number: 3, label: 'Documentação' },
    { number: 4, label: 'Revisar' },
  ]
  const requested = Number(params.get('passo')) || steps[0].number
  const step = steps.some((item) => item.number === requested)
    ? requested
    : requested === 3
      ? 4
      : steps[0].number
  const stepIndex = steps.findIndex((item) => item.number === step)
  function setStep(next: number) {
    const updated = new URLSearchParams(params)
    updated.set('passo', String(next))
    setParams(updated)
  }
  const afterData = 3

  const [mode, setMode] = useState<'individual' | 'lot'>(
    record ? (record.modo_registro === 'individual' ? 'individual' : 'lot') : params.get('modo') === 'animal' ? 'individual' : 'lot',
  )
  const [quantity, setQuantity] = useState(record ? record.cabecas_total : mode === 'individual' ? 1 : 10)
  const [identification, setIdentification] = useState(record?.identificacao ?? '')
  const [formationDate, setFormationDate] = useState(record?.data_formacao ?? today)
  const [origin, setOrigin] = useState<OrigemRegistro>(record?.origem ?? 'aquisicao')
  const [acquisition, setAcquisition] = useState(
    record && Number(record.custo_aquisicao) > 0 ? decimalParaCampo(record.custo_aquisicao) : '',
  )
  const [weight, setWeight] = useState('')
  const [animal, setAnimal] = useState<AnimalFields>(emptyAnimal)
  const [notes, setNotes] = useState('')
  const [observation, setObservation] = useState(record?.observacao ?? '')
  const [dataMode, setDataMode] = useState<'todos' | 'cada'>('todos')
  const [rows, setRows] = useState<AnimalRow[]>([])
  const nextUid = useRef(1)
  const [bulk, setBulk] = useState({ pasto: '', raca: '', sexo: '' as '' | Sexo })
  const [files, setFiles] = useState<Attachment[]>([])
  const [gtaFile, setGtaFile] = useState<File | null>(null)
  const [gtaError, setGtaError] = useState<string | null>(null)
  const [removeGta, setRemoveGta] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverErrors, setServerErrors] = useState<Partial<Record<ServerField, string>>>({})
  const [dangerOpen, setDangerOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  function clearServerError(field: ServerField) {
    if (serverErrors[field]) setServerErrors({ ...serverErrors, [field]: undefined })
  }

  const noun = mode === 'lot' ? 'lote' : 'animal'
  const perAnimal = !editing && mode === 'lot' && dataMode === 'cada'
  const rowList: AnimalRow[] = Array.from(
    { length: perAnimal ? Math.max(0, quantity) : 0 },
    (_, index) => rows[index] ?? { uid: -(index + 1), fields: emptyAnimal },
  )
  function setRow(index: number, fields: AnimalFields) {
    setRows(rowList.map((row, i) => (i === index ? { ...row, fields } : row)))
  }
  // Dá um id estável a cada linha assim que ela existe, para a edição não remontar o campo.
  useEffect(() => {
    if (perAnimal && rowList.some((row) => row.uid < 0)) {
      setRows(rowList.map((row) => (row.uid < 0 ? { ...row, uid: nextUid.current++ } : row)))
    }
  })
  function rowErrors(fields: AnimalFields, index: number) {
    const brinco = fields.brinco.trim().toLowerCase()
    const repetido = brinco
      ? rowList.findIndex((other, i) => i !== index && other.fields.brinco.trim().toLowerCase() === brinco)
      : -1
    return {
      tag: repetido >= 0 ? `Brinco repetido no animal #${String(repetido + 1).padStart(2, '0')}.` : undefined,
      birth: fields.nascimento && fields.nascimento > today ? 'A data de nascimento não pode ser futura.' : undefined,
      weight:
        fields.peso && (!padraoDecimal.test(fields.peso.trim()) || Number(decimalParaApi(fields.peso)) <= 0)
          ? 'Informe o peso em kg. Ex.: 320'
          : undefined,
    }
  }
  const rowsInvalid = rowList.some((row, index) => {
    const erros = rowErrors(row.fields, index)
    return Boolean(erros.tag || erros.birth || erros.weight)
  })
  const futureDate = formationDate > today
  const quantityError =
    serverErrors.quantidade ??
    (mode === 'lot' && !(Number.isInteger(quantity) && quantity >= 2)
      ? 'Um lote precisa ter pelo menos 2 cabeças (número inteiro).'
      : undefined)
  const identificationError =
    serverErrors.identificacao ?? (submitted && !identification.trim() ? 'Informe uma identificação.' : undefined)
  const dateError =
    serverErrors.data_formacao ??
    (futureDate
      ? 'A data de formação não pode ser futura.'
      : submitted && !formationDate
        ? 'Informe a data de formação.'
        : undefined)
  const acquisitionError =
    serverErrors.custo_aquisicao ??
    (origin === 'aquisicao' && acquisition && !padraoDecimal.test(acquisition.trim())
      ? 'Use só números, com vírgula nos centavos. Ex.: 41.800,00'
      : undefined)
  const weightText = mode === 'lot' ? weight : animal.peso
  const weightError =
    weightText && (!padraoDecimal.test(weightText.trim()) || Number(decimalParaApi(weightText)) <= 0)
      ? 'Informe o peso em kg. Ex.: 320'
      : undefined
  const birthError =
    serverErrors.data_nascimento ??
    (animal.nascimento && animal.nascimento > today ? 'A data de nascimento não pode ser futura.' : undefined)
  const tagError = serverErrors.brinco
  const step2Invalid =
    !identification.trim() ||
    Boolean(serverErrors.identificacao) ||
    futureDate ||
    !formationDate ||
    Boolean(acquisitionError) ||
    (!editing && Boolean(weightError)) ||
    (!editing && mode === 'individual' && (Boolean(birthError) || Boolean(tagError))) ||
    rowsInvalid

  function next2() {
    setSubmitted(true)
    if (step2Invalid) return
    setStep(afterData)
  }

  function animalEditPayload(a: AnimalFields): DadosDoAnimalEditadoApi {
    return {
      nome: a.nome.trim(),
      brinco: a.brinco.trim(),
      sexo: a.sexo || null,
      raca: a.raca,
      cor: a.cor.trim(),
      data_nascimento: a.nascimento || null,
      nascimento_estimado: Boolean(a.nascimento) && a.estimado,
      peso_inicial_kg: a.peso.trim() ? decimalParaApi(a.peso) : null,
      pasto_id: pasturesOn ? (pastoId(a.pasto) ?? null) : null,
      observacao: a.observacao.trim(),
    }
  }

  function animalPayload(): DadosDoAnimalApi {
    return {
      nome: animal.nome.trim(),
      brinco: animal.brinco.trim(),
      sexo: animal.sexo || null,
      raca: animal.raca,
      cor: animal.cor.trim(),
      data_nascimento: animal.nascimento || null,
      nascimento_estimado: Boolean(animal.nascimento) && animal.estimado,
      observacao: animal.observacao.trim(),
      pasto_id: pasturesOn ? (pastoId(animal.pasto) ?? null) : null,
    }
  }

  async function finish() {
    setSubmitted(true)
    if (step2Invalid || (!editing && quantityError)) {
      setStep(!editing && quantityError ? 1 : 2)
      return
    }
    const dados = {
      identificacao: identification.trim(),
      data_formacao: formationDate,
      origem: origin,
      custo_aquisicao: origin === 'aquisicao' && acquisition ? decimalParaApi(acquisition) : '0.00',
      ...(mode === 'lot' ? { observacao: observation.trim() } : {}),
    }
    setSaving(true)
    try {
      const saved = record
        ? await editarRegistro(propertyId, record.id, dados)
        : await cadastrarRegistro(propertyId, {
            ...dados,
            modo_registro: mode === 'lot' ? 'lote' : 'individual',
            quantidade: mode === 'lot' ? quantity : 1,
            peso_inicial_kg: weightText && !perAnimal ? decimalParaApi(weightText) : null,
            ...(mode === 'individual' ? { animal: animalPayload() } : {}),
          })
      const aviso = record ? 'editado' : mode === 'lot' ? 'lote' : 'animal'
      // RF06: dados dos animais do lote, depois de salvar o registro.
      const todos = bulkOn && !record && mode === 'lot' && !perAnimal
      const campos = {
        ...(bulk.raca ? { raca: bulk.raca } : {}),
        ...(bulk.sexo ? { sexo: bulk.sexo } : {}),
        ...(pasturesOn && pastoId(bulk.pasto) !== undefined ? { pasto_id: pastoId(bulk.pasto) } : {}),
      }
      try {
        // GTA opcional: vai depois do registro, que precisa existir para recebê-la.
        if (gtaFile) await enviarGtaDoRegistro(propertyId, saved.id, gtaFile)
        else if (removeGta && record?.gta) await removerGtaDoRegistro(propertyId, saved.id)
        if (todos && Object.keys(campos).length > 0) {
          await editarAnimaisEmMassa(propertyId, saved.id, {
            animais: saved.animais.map((item) => item.id),
            ...campos,
          })
        }
        if (perAnimal) {
          // Um animal por vez: os dados de cada linha vão para o animal de mesma ordem.
          const criados = [...saved.animais].sort((a, b) => a.ordem - b.ordem)
          for (let index = 0; index < rowList.length; index += 1) {
            const alvo = criados[index]
            if (alvo && animalHasData(rowList[index].fields)) {
              await editarAnimal(propertyId, saved.id, alvo.id, animalEditPayload(rowList[index].fields))
            }
          }
        }
      } catch {
        // O registro já foi salvo: o usuário completa os dados na tela do lote.
        navigate(`${base}/rebanho/${saved.id}?aba=geral&salvo=parcial`)
        return
      }
      navigate(`${base}/rebanho/${saved.id}?aba=geral&salvo=${aviso}`)
    } catch (erro) {
      setSaving(false)
      if (erro instanceof ApiError && erro.campo && erro.campo in stepOfField) {
        const field = erro.campo as ServerField
        setServerErrors({ ...serverErrors, [field]: erro.message })
        setStep(editing && field === 'quantidade' ? 2 : stepOfField[field])
        return
      }
      setToast(
        erro instanceof ApiError && erro.status === 0
          ? erro.message
          : erro instanceof ApiError && [400, 409, 422].includes(erro.status)
            ? erro.message
            : 'Não foi possível salvar agora. Tente de novo em instantes.',
      )
    }
  }

  async function confirmDanger() {
    if (!record) return
    const linked = record.tem_vinculos
    try {
      if (linked) await alterarAtivo(propertyId, record.id, false)
      else await excluirRegistro(propertyId, record.id)
      navigate(`${base}/rebanho`, {
        state: { aviso: linked ? `${record.identificacao} inativado.` : `${record.identificacao} excluído.` },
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

  const title = record ? record.identificacao : 'Cadastrar no rebanho'
  const linked = record?.tem_vinculos ?? false
  const detailUrl = record ? `${base}/rebanho/${record.id}?aba=geral` : `${base}/rebanho`

  return (
    <AppShell>
      <div className="record-form-page">
        <header className="record-form-heading">
          <button type="button" className="back-link" onClick={() => navigate(detailUrl)}>
            ← {record ? `Voltar para ${record.identificacao}` : 'Voltar para o rebanho'}
          </button>
          <span className="eyebrow">{editing ? `EDITAR ${noun.toUpperCase()}` : 'NOVO REGISTRO'}</span>
          <h1>{title}</h1>
          <p>Dados individuais são opcionais e não entram nos cálculos.</p>
        </header>

        {record?.status === 'vendido' ? (
          <SoldLockBanner item={record.modo_registro === 'individual' ? 'Animal' : 'Lote'} />
        ) : record && !record.ativo ? (
          <StateView
            type="empty"
            title={`${record.identificacao} está inativo`}
            text="Reative o registro no detalhe ou no Rebanho para voltar a editá-lo."
            actionLabel="Abrir o registro"
            onAction={() => navigate(detailUrl)}
          />
        ) : (
          <>
            <ol
              className={`stepper ${steps.length === 4 ? 'stepper--four' : ''}`}
              aria-label={`Etapa ${stepIndex + 1} de ${steps.length}`}
            >
              {steps.map(({ number, label }, index) => (
                <li
                  key={label}
                  className={stepIndex >= index ? 'active' : ''}
                  aria-current={step === number ? 'step' : undefined}
                >
                  <i>{index + 1}</i>
                  <b>{label}</b>
                </li>
              ))}
            </ol>

            <AnimatePresence mode="wait">
              {step === 1 && !editing && (
                <motion.section
                  className="type-step"
                  key="mode"
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                >
                  <div className="type-choices" role="radiogroup" aria-label="Como você acompanha este gado">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'individual'}
                      className={mode === 'individual' ? 'active' : ''}
                      onClick={() => {
                        setMode('individual')
                        setQuantity(1)
                      }}
                    >
                      <CowIcon aria-hidden="true" />
                      <span>
                        <strong>Um animal</strong>
                        <small>Quantidade fixa: 1 animal</small>
                      </span>
                      <i />
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'lot'}
                      className={mode === 'lot' ? 'active' : ''}
                      onClick={() => {
                        setMode('lot')
                        setQuantity(Math.max(2, quantity))
                      }}
                    >
                      <HerdIcon aria-hidden="true" className="herd-icon" />
                      <span>
                        <strong>Um lote de animais</strong>
                        <small>Cria um animal para cada cabeça</small>
                      </span>
                      <i />
                    </button>
                  </div>
                  {mode === 'lot' && (
                    <Field
                      label="Quantas cabeças?"
                      inputMode="numeric"
                      value={quantity || ''}
                      onChange={(event) => {
                        clearServerError('quantidade')
                        setQuantity(Number(event.target.value.replace(/\D/g, '')))
                      }}
                      error={submitted || quantity ? quantityError : undefined}
                      suffix={<span className="field-suffix">cabeças</span>}
                    />
                  )}
                  <div className="form-footer">
                    <span />
                    <Button
                      onClick={() => {
                        if (quantityError) {
                          setSubmitted(true)
                          return
                        }
                        setStep(2)
                      }}
                    >
                      Continuar
                    </Button>
                  </div>
                </motion.section>
              )}

              {step === 2 && (
                <motion.section
                  className="record-form"
                  key="data"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                >
                  {record && (
                    <div className="locked-form-note">
                      <Beef aria-hidden="true" />
                      <span>
                        <strong>
                          {record.modo_registro === 'individual'
                            ? 'Animal individual · 1 cabeça'
                            : `Lote · ${record.cabecas_total} cabeças · saldo ${record.saldo}`}
                        </strong>
                        <small>O modo e a quantidade não mudam na edição.</small>
                      </span>
                    </div>
                  )}
                  <section className="form-section">
                    <div className="form-section__heading">
                      <span>02</span>
                      <div>
                        <h2>Dados do registro</h2>
                        <p>Identificação, formação e origem.</p>
                      </div>
                    </div>
                    <div className="form-grid">
                      <Field
                        label="Identificação"
                        value={identification}
                        maxLength={80}
                        onChange={(event) => {
                          clearServerError('identificacao')
                          setIdentification(event.target.value)
                        }}
                        placeholder={mode === 'lot' ? 'Ex.: Lote Safra 25' : 'Ex.: Boi 048'}
                        error={identificationError}
                      />
                      <Field
                        label="Data de formação"
                        type="date"
                        value={formationDate}
                        max={today}
                        onChange={(event) => {
                          clearServerError('data_formacao')
                          setFormationDate(event.target.value)
                        }}
                        error={dateError}
                      />
                    </div>
                    <div className="role-choices origin-choices" role="radiogroup" aria-label="Origem">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={origin === 'nascimento'}
                        className={origin === 'nascimento' ? 'active' : ''}
                        onClick={() => setOrigin('nascimento')}
                      >
                        <Beef aria-hidden="true" />
                        <span>
                          <strong>Nascimento na propriedade</strong>
                          <small>Animais nascidos nesta fazenda.</small>
                        </span>
                        <i aria-hidden="true">{origin === 'nascimento' && <Check />}</i>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={origin === 'aquisicao'}
                        className={origin === 'aquisicao' ? 'active' : ''}
                        onClick={() => setOrigin('aquisicao')}
                      >
                        <Beef aria-hidden="true" />
                        <span>
                          <strong>Compra</strong>
                          <small>Animais comprados de terceiros.</small>
                        </span>
                        <i aria-hidden="true">{origin === 'aquisicao' && <Check />}</i>
                      </button>
                    </div>
                    {origin === 'aquisicao' && (
                      <>
                        <Field
                          label="Custo de aquisição (opcional)"
                          inputMode="decimal"
                          value={acquisition}
                          placeholder="0,00"
                          onChange={(event) => {
                            clearServerError('custo_aquisicao')
                            setAcquisition(event.target.value)
                          }}
                          error={acquisitionError}
                          suffix={<span className="field-suffix">R$</span>}
                        />
                        <p className="field-help">Entra no custo do {noun}.</p>
                      </>
                    )}
                    {!editing && mode === 'lot' && (
                      <div
                        className="role-choices data-mode-choices"
                        role="radiogroup"
                        aria-label="Como preencher os dados dos animais"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={dataMode === 'todos'}
                          className={dataMode === 'todos' ? 'active' : ''}
                          onClick={() => setDataMode('todos')}
                        >
                          <Users aria-hidden="true" />
                          <span>
                            <strong>Os mesmos dados para todos</strong>
                            <small>Peso, raça, sexo e pasto valem para o lote inteiro.</small>
                          </span>
                          <i aria-hidden="true">{dataMode === 'todos' && <Check />}</i>
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={dataMode === 'cada'}
                          className={dataMode === 'cada' ? 'active' : ''}
                          onClick={() => setDataMode('cada')}
                        >
                          <Beef aria-hidden="true" />
                          <span>
                            <strong>Dados de cada animal</strong>
                            <small>Preencha um por um: brinco, nascimento, peso e mais.</small>
                          </span>
                          <i aria-hidden="true">{dataMode === 'cada' && <Check />}</i>
                        </button>
                      </div>
                    )}
                    {perAnimal && (
                      <div className="animal-rows">
                        <div className="animal-rows__head">
                          <strong>Dados de cada animal</strong>
                          <small>
                            {quantity} animais, conforme a quantidade informada. Preencha só o que souber; o que ficar vazio pode ser completado depois.
                          </small>
                        </div>
                        <div
                          className="animal-rows__list"
                          role="list"
                          aria-label="Animais do lote"
                                          tabIndex={0}
                        >
                          {rowList.map((row, index) => {
                            const erros = rowErrors(row.fields, index)
                            return (
                              <div className="animal-row" role="listitem" key={row.uid}>
                                <div className="animal-row__title">
                                  <strong>Animal #{String(index + 1).padStart(2, '0')}</strong>
                                </div>
                                <IndividualFields
                                  compact
                                  value={row.fields}
                                  onChange={(next) => setRow(index, next)}
                                  today={today}
                                  weightError={erros.weight}
                                  birthError={erros.birth}
                                  tagError={erros.tag}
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
                    {!editing && mode === 'lot' && !perAnimal && (
                      <>
                        <Field
                          label="Peso médio inicial (opcional)"
                          inputMode="decimal"
                          value={weight}
                          onChange={(event) => setWeight(event.target.value)}
                          error={weightError}
                          suffix={<span className="field-suffix">kg</span>}
                        />
                        <p className="field-help">Vale para todos os animais criados.</p>
                        {bulkOn && (
                          <div className="optional-animal-block">
                            <div>
                              <strong>Para todos os animais (opcional)</strong>
                              <small>Você pode mudar animal por animal depois.</small>
                            </div>
                            <div className="form-grid">
                              {pasturesOn && (
                                <PastureField
                                  options={pastureOptions}
                                  value={bulk.pasto}
                                  onChange={(pasto) => setBulk({ ...bulk, pasto })}
                                  onManage={() => setPastosAbertos(true)}
                                />
                              )}
                              <SelectField
                                label="Raça"
                                options={breedOptions}
                                value={bulk.raca}
                                onChange={(raca) => setBulk({ ...bulk, raca })}
                              />
                              <SelectField
                                label="Sexo"
                                options={['Macho', 'Fêmea']}
                                value={bulk.sexo === 'macho' ? 'Macho' : bulk.sexo === 'femea' ? 'Fêmea' : ''}
                                onChange={(sexo) =>
                                  setBulk({ ...bulk, sexo: sexo === 'Macho' ? 'macho' : sexo === 'Fêmea' ? 'femea' : '' })
                                }
                              />
                            </div>
                          </div>
                        )}
                      </>
                    )}
                    {mode === 'lot' && (
                      <label className="textarea-field lot-observation">
                        <span>Observações (opcional)</span>
                        <textarea
                          maxLength={1000}
                          rows={4}
                          value={observation}
                          onChange={(event) => setObservation(event.target.value)}
                        />
                        <small aria-live="polite">{observation.length}/1000 caracteres</small>
                      </label>
                    )}
                    {!editing && mode === 'individual' && (
                      <IndividualFields
                        value={animal}
                        onChange={(next) => {
                          if (next.brinco !== animal.brinco) clearServerError('brinco')
                          if (next.nascimento !== animal.nascimento) clearServerError('data_nascimento')
                          setAnimal(next)
                        }}
                        today={today}
                        weightError={weightError}
                        birthError={birthError}
                        tagError={tagError}
                        pasturesOn={pasturesOn}
                        pastureOptions={pastureOptions}
                        onManagePastures={() => setPastosAbertos(true)}
                      />
                    )}
                  </section>
                  <div className="form-footer">
                    <Button
                      variant="ghost"
                      onClick={() => (record ? navigate(detailUrl) : setStep(1))}
                    >
                      {editing ? 'Cancelar' : 'Voltar'}
                    </Button>
                    <Button onClick={next2}>Continuar</Button>
                  </div>
                </motion.section>
              )}

              {step === 3 && (
                <motion.section
                  className="record-form"
                  key="details"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                >
                  <section className="form-section">
                    <div className="form-section__heading">
                      <span>03</span>
                      <div>
                        <h2>Documentação</h2>
                        <p>Tudo aqui é opcional. Você pode pular e anexar depois.</p>
                      </div>
                    </div>
                    <div className="gta-section">
                      <strong>Guia de Trânsito Animal (GTA)</strong>
                      <p className="field-help">
                        Anexe a GTA que acompanhou {mode === 'lot' ? 'os animais' : 'o animal'}: foto, PDF ou o XML
                        emitido.
                      </p>
                      <GtaField
                        arquivo={gtaFile}
                        onArquivo={setGtaFile}
                        anexada={record?.gta && !removeGta ? record.gta : null}
                        onRemoverAnexada={() => setRemoveGta(true)}
                        onBaixarAnexada={
                          record?.gta
                            ? () => {
                                void salvarArquivo(baixarGtaDoRegistro(propertyId, record.id), record.gta!.nome).catch(
                                  () => setToast('Não foi possível baixar a GTA agora.'),
                                )
                              }
                            : undefined
                        }
                        erro={gtaError}
                        onErro={setGtaError}
                      />
                    </div>
                    {documentsOn && (
                    <>
                    <button
                      type="button"
                      className="document-upload"
                      onClick={() => {
                        setFiles([...files, { id: Date.now(), name: 'planilha_animais.xlsx', size: '42 KB', type: 'sheet' }])
                        setToast('Documento anexado.')
                      }}
                    >
                      <Upload aria-hidden="true" />
                      <span>
                        <strong>Anexar documento</strong>
                        <small>Foto, PDF ou planilha · até 10 MB</small>
                      </span>
                    </button>
                    {files.length === 0 ? (
                      <p className="field-help">Nenhum documento anexado.</p>
                    ) : (
                      <ul className="attachment-list">
                        {files.map((file) => (
                          <li key={file.id}>
                            {file.type === 'pdf' ? (
                              <FileText aria-hidden="true" />
                            ) : file.type === 'sheet' ? (
                              <FileSpreadsheet aria-hidden="true" />
                            ) : (
                              <FileImage aria-hidden="true" />
                            )}
                            <span>
                              <strong>{file.name}</strong>
                              <small>{file.size}</small>
                            </span>
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => setFiles(files.filter((item) => item.id !== file.id))}
                              aria-label={`Remover ${file.name}`}
                            >
                              <Trash2 aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    </>
                    )}
                    {notesOn && (
                    <label className="textarea-field">
                      <span>Anotações</span>
                      <textarea
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                        rows={5}
                        placeholder="Informações importantes sobre o registro..."
                      />
                    </label>
                    )}
                  </section>
                  <div className="form-footer">
                    <Button variant="ghost" onClick={() => setStep(2)}>
                      Voltar
                    </Button>
                    <Button onClick={() => setStep(4)}>Revisar</Button>
                  </div>
                </motion.section>
              )}

              {step === 4 && (
                <motion.section
                  className="record-form"
                  key="review"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                >
                  <section className="form-section record-review">
                    <span className="eyebrow">REVISE ANTES DE SALVAR</span>
                    <h2>{identification || 'Sem identificação'}</h2>
                    <ReviewList
                      items={[
                        ['Modo', mode === 'lot' ? 'Lote' : 'Individual'],
                        ['Formação', isoParaBr(formationDate) || '—'],
                        [
                          'Origem',
                          `${origin === 'aquisicao' ? 'Compra' : 'Nascimento na propriedade'}${
                            origin === 'aquisicao' && acquisition ? ` · R$ ${acquisition}` : ''
                          }`,
                        ],
                        ['Quantidade', `${quantity} ${quantity === 1 ? 'animal' : 'animais'}`],
                        ...(mode === 'lot' && !perAnimal
                          ? ([['Peso médio inicial', weight.trim() ? `${weight.trim()} kg` : NAO_INFORMADO]] as ReviewItem[])
                          : []),
                        ...(mode === 'lot' ? ([['Observação do lote', observation.trim() || NAO_INFORMADO]] as ReviewItem[]) : []),
                        [
                          'GTA',
                          gtaFile?.name ?? (record?.gta && !removeGta ? record.gta.nome : 'Não anexada'),
                        ],
                      ]}
                    />
                    {!editing && mode === 'individual' && (
                      <>
                        <h3>Dados do animal</h3>
                        <ReviewList items={reviewAnimal(animal, pasturesOn, true)} />
                      </>
                    )}
                    {!editing && mode === 'lot' && !perAnimal && bulkOn && (
                      <>
                        <h3>Dados aplicados a todos os animais</h3>
                        <ReviewList
                          items={[
                            ['Raça', bulk.raca || NAO_INFORMADO],
                            ['Sexo', bulk.sexo ? rotuloSexo[bulk.sexo] : NAO_INFORMADO],
                            ...(pasturesOn ? ([['Pasto', bulk.pasto || NAO_INFORMADO]] as ReviewItem[]) : []),
                          ]}
                        />
                      </>
                    )}
                    {perAnimal && (
                      <>
                        <h3>
                          Dados dos animais ({rowList.filter((row) => animalHasData(row.fields)).length} de {quantity}{' '}
                          preenchidos)
                        </h3>
                        {rowList.map((row, index) => (
                          <div key={row.uid} className="review-animal">
                            <strong>Animal #{String(index + 1).padStart(2, '0')}</strong>
                            <ReviewList items={reviewAnimal(row.fields, pasturesOn, false)} />
                          </div>
                        ))}
                      </>
                    )}
                    {!editing && (
                      <div className="creation-note">
                        <Users aria-hidden="true" />
                        <p>
                          <strong>
                            {mode === 'lot'
                              ? `Vamos criar ${quantity} animais neste lote.`
                              : 'Vamos criar 1 animal.'}
                          </strong>
                          <small>Você pode completar os dados de cada um quando quiser.</small>
                        </p>
                      </div>
                    )}
                  </section>
                  <div className="form-footer">
                    <Button variant="ghost" onClick={() => setStep(3)}>
                      Voltar
                    </Button>
                    <Button onClick={finish} disabled={saving}>
                      {saving
                        ? 'Salvando...'
                        : editing
                          ? 'Salvar alterações'
                          : mode === 'lot'
                            ? 'Cadastrar lote'
                            : 'Cadastrar animal'}
                    </Button>
                  </div>
                </motion.section>
              )}
            </AnimatePresence>

            {record && (
              <section className="danger-zone">
                <div>
                  <h2>Outras ações</h2>
                  <p>
                    {linked
                      ? `Este ${noun} tem histórico, por isso será inativado e não excluído.`
                      : `Este ${noun} não tem custos, vendas nem movimentações e pode ser excluído.`}
                  </p>
                </div>
                <Button
                  variant="danger"
                  icon={linked ? <Power /> : <Trash2 />}
                  onClick={() => setDangerOpen(true)}
                >
                  {linked ? `Inativar ${noun}` : `Excluir ${noun}`}
                </Button>
              </section>
            )}
          </>
        )}
      </div>
      {record && (
        <Modal
          open={dangerOpen}
          onClose={() => setDangerOpen(false)}
          title={linked ? `Inativar ${record.identificacao}?` : `Excluir ${record.identificacao}?`}
        >
          <p className="modal-copy">
            {linked
              ? `O ${noun} sai das listas de escolha, mas animais, custos, vendas e movimentações são preservados. Você pode reativá-lo com “Mostrar inativos” no Rebanho.`
              : `O ${noun} e os animais dele serão removidos. Esta ação não pode ser desfeita.`}
          </p>
          <div className="modal__actions">
            <Button variant="ghost" onClick={() => setDangerOpen(false)}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={confirmDanger}>
              {linked ? `Inativar ${noun}` : `Excluir ${noun}`}
            </Button>
          </div>
        </Modal>
      )}
      {pasturesOn && pastosAbertos && (
        <PastureSheet
          open={pastosAbertos}
          onClose={() => setPastosAbertos(false)}
          propertyId={propertyId}
          onChanged={recarregarPastos}
        />
      )}
      <Toast message={toast} tone="error" onClose={() => setToast(null)} />
    </AppShell>
  )
}
