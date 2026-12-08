/*
 * Registrar compra — foto → dados da nota (com "Como foi pago?") → itens → revisar e salvar.
 *
 * Estado na rota:
 *   ?origem=camera|galeria|sem-nota   como a compra começou
 *   ?etapa=1|2|3|4|concluida          etapa atual (1 = foto; sem nota começa na 2)
 *
 *   ?lote=<id>     já escolhe o lote ou animal de destino (vem do detalhe do lote)
 *
 * Pacote 5: compra sem nota, com os itens gravados na API (um custo por item e por lote).
 * Resiliência (A14, RNF10): o que é digitado vira rascunho no aparelho (rascunho.ts) e a tela
 * pergunta se quer continuar ao voltar; a faixa "Sem conexão" segue os eventos online/offline do
 * navegador; se o envio falhar por falta de rede, a foto e os dados seguem na tela e
 * "Enviar a foto de novo" repete o envio sem refazer o lançamento.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  ArrowLeft,
  CalendarClock,
  Camera,
  Check,
  ChevronRight,
  Eye,
  FileImage,
  ImagePlus,
  Info,
  Lock,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  ScanLine,
  Split,
  Trash2,
  WifiOff,
  ZoomIn,
} from 'lucide-react'
import { motion } from 'motion/react'
import AppShell from '@/shared/layout/AppShell'
import { Button, Field, Modal, StateView, Toast } from '@/shared/ui/UI'
import { PaymentChoice } from '@/features/costs/pages/CostsPage'
import { useObjectUrl } from '@/features/costs/components/FotoDaNota'
import { comprimirImagem } from '@/shared/media/comprimirImagem'
import {
  addPeriod,
  isoToBr,
  parseMoney,
  periodicities,
  periodicityToApi,
  type Periodicity,
} from '@/features/costs/components/PredictedCostModal'
import { decimal, money } from '@/shared/demo/data'
import { propertyNotFoundCopy, useActiveProperty } from '@/shared/routing/navigation'
import { ApiError } from '@/shared/api/client'
import type { CategoriaApi, ItemDaCompraApi, PagamentoApi } from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import {
  criarCategoria,
  listarCategorias,
  listarFornecedores,
  obterSugestaoDoFornecedor,
  registrarCompra,
  registrarNota,
} from '@/features/costs/api'
import { listarRegistros } from '@/features/herd/api'
import { useOnline } from '@/shared/network/useOnline'
import { apagarRascunho, guardarRascunho, lerRascunho } from '@/features/costs/rascunho'
import { hojeIso } from '@/features/herd/model'
import { JustificationField, justificationError } from '@/shared/ui/BusinessRules'

/**
 * Lote ou animal que pode receber custo: ativo e não encerrado. O vendido por inteiro só
 * recebe com a correção justificada (RN05, A13; decidido em 04/12).
 */
type Destination = { id: string; name: string; kind: 'Lote' | 'Individual'; sold: boolean }

type Source = 'camera' | 'galeria' | 'sem-nota'
type PaymentMode = 'paid' | 'payable'

type PaymentState = { mode: PaymentMode; paidDate: string; dueDate: string }

type Item = {
  id: number
  description: string
  value: string
  category: string
  destination: string
  split: boolean
  shares: Record<string, string>
  recurring: boolean
  periodicity: Periodicity
  /** null = calculada pela periodicidade. */
  nextDate: string | null
  /** null = usa o pagamento da nota. */
  payment: PaymentState | null
}

type NoteState = {
  supplier: string
  number: string
  date: string
  total: string
  payment: PaymentState
}

function initialNote(): NoteState {
  return {
    supplier: '',
    number: '',
    date: hojeIso(),
    total: '',
    payment: { mode: 'paid', paidDate: '', dueDate: '' },
  }
}

function newItem(id: number, destination: string): Item {
  return {
    id,
    description: '',
    value: '',
    category: '',
    destination,
    split: false,
    shares: {},
    recurring: false,
    periodicity: 'Mensal',
    nextDate: null,
    payment: null,
  }
}

function nextDateOf(item: Item, purchaseDate: string) {
  return item.nextDate ?? brIso(addPeriod(isoToBr(purchaseDate), item.periodicity))
}
function brIso(value: string) {
  const [day, month, year] = value.split('/')
  return `${year}-${month}-${day}`
}
function paymentLabel(payment: PaymentState, purchaseDate: string) {
  return payment.mode === 'paid'
    ? `Pago em ${isoToBr(payment.paidDate || purchaseDate)}`
    : `A pagar · vence ${isoToBr(payment.dueDate)}`
}

/**
 * Lançamentos gerados por um item (um por lote quando dividido, RN08). O último lote fica
 * com os centavos que sobram do arredondamento, para a soma ser igual ao valor do item.
 */
/** RF15: "Pago" sem data vale a data da compra; "A pagar" leva o vencimento. */
function paraPagamentoApi(payment: PaymentState): PagamentoApi {
  return payment.mode === 'payable'
    ? { situacao: 'a_pagar', data_vencimento: payment.dueDate }
    : { situacao: 'pago', data_pagamento: payment.paidDate || null }
}

function postingsOf(item: Item) {
  const value = parseMoney(item.value) || 0
  if (!item.split) return [{ destination: item.destination, value, share: 100 }]
  const entries = Object.entries(item.shares)
  let assigned = 0
  return entries.map(([destination, share], index) => {
    const pct = parseMoney(share) || 0
    const part =
      index === entries.length - 1
        ? Math.round((value - assigned) * 100) / 100
        : Math.round(value * pct) / 100
    assigned += part
    return { destination, value: part, share: pct }
  })
}

export default function PurchasePage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { base, found, id: propertyId } = useActiveProperty()
  const draftOn = recursoLigado('rascunhoDaCompra')
  const [destinations, setDestinations] = useState<Destination[] | null>(null)
  const [categories, setCategories] = useState<CategoriaApi[]>([])
  const [suppliers, setSuppliers] = useState<string[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  // A foto fica só na memória desta tela: sem ela (ex.: recarregar), volta à escolha.
  const [photo, setPhoto] = useState<Blob | null>(null)
  const photoUrl = useObjectUrl(photo)
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const requested = (params.get('origem') as Source | null) ?? null
  const source = requested && requested !== 'sem-nota' && !photo ? null : requested
  const hasPhoto = (source === 'camera' || source === 'galeria') && photo !== null
  const rawStep = params.get('etapa')
  const done = rawStep === 'concluida'
  const step = Math.min(Math.max(Number(rawStep) || (hasPhoto ? 1 : 2), hasPhoto ? 1 : 2), 4)
  const online = useOnline()
  const offline = draftOn && !online

  const [note, setNote] = useState<NoteState>(initialNote)
  const [items, setItems] = useState<Item[]>([newItem(1, '')])
  // RNF10: rascunho encontrado ao abrir; enquanto o usuário não decide, nada o sobrescreve.
  const [draft, setDraft] = useState(() =>
    draftOn ? lerRascunho<NoteState, Item>(propertyId) : null,
  )
  const draftAvailable = draft !== null
  // Falha de rede no envio: a foto e os dados seguem na tela para repetir só o envio.
  const [sendFailed, setSendFailed] = useState(false)
  const [justification, setJustification] = useState('')

  useEffect(() => {
    if (!found) return
    let active = true
    Promise.all([listarRegistros(propertyId), listarCategorias(propertyId), listarFornecedores(propertyId)])
      .then(([registros, categorias, fornecedores]) => {
        if (!active) return
        const correction = recursoLigado('correcaoJustificada')
        const open = registros
          .filter(
            (registro) =>
              registro.ativo &&
              registro.status !== 'encerrado' &&
              (registro.status !== 'vendido' || correction),
          )
          .map((registro) => ({
            id: registro.id,
            name: registro.identificacao,
            kind: registro.modo_registro === 'lote' ? ('Lote' as const) : ('Individual' as const),
            sold: registro.status === 'vendido',
          }))
          // Os vendidos ficam no fim da lista: lançar neles é exceção.
          .sort((a, b) => Number(a.sold) - Number(b.sold))
        setDestinations(open)
        setCategories(categorias)
        setSuppliers(fornecedores.map((fornecedor) => fornecedor.nome))
        const preferred =
          open.find((registro) => registro.id === params.get('lote')) ??
          open.find((registro) => !registro.sold)
        setItems((rows) =>
          rows.map((row) => (row.destination ? row : { ...row, destination: preferred?.name ?? '' })),
        )
      })
      .catch(() => active && setLoadFailed(true))
    return () => {
      active = false
    }
    // Carrega uma vez por propriedade; ?lote= só escolhe o destino inicial.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, found])

  async function save() {
    if (!destinations) return
    const ids = new Map(destinations.map((registro) => [registro.name, Number(registro.id)]))
    const categoryIds = new Map(categories.map((categoria) => [categoria.nome, categoria.id]))
    const itens: ItemDaCompraApi[] = items.flatMap((item) =>
      postingsOf(item)
        .filter((posting) => posting.value > 0)
        .map((posting) => ({
          registro_id: ids.get(posting.destination) ?? 0,
          categoria_id: categoryIds.get(item.category) ?? 0,
          descricao: item.description.trim() || item.category,
          valor: posting.value.toFixed(2),
          // RF15: o pagamento do item, ou o da nota quando o item não define o seu.
          pagamento: paraPagamentoApi(item.payment ?? note.payment),
          // RF13 (A7): a compra se repete; a próxima data é a mostrada no item.
          // Lote vendido não recebe compra recorrente (o item valida antes).
          recorrencia:
            recursoLigado('recorrencia') && item.recurring
              ? {
                  periodicidade: periodicityToApi(item.periodicity),
                  proxima_data: nextDateOf(item, note.date),
                }
              : null,
        })),
    )
    // RN05 (A13): custo em lote vendido por inteiro vai com a justificativa da revisão.
    const soldIds = new Set(destinations.filter((d) => d.sold).map((d) => Number(d.id)))
    const justificativa = itens.some((item) => soldIds.has(item.registro_id))
      ? justification.trim()
      : null
    setSaving(true)
    try {
      if (hasPhoto && photo) {
        await registrarNota(
          propertyId,
          {
            fornecedor: note.supplier.trim(),
            numero_documento: note.number.trim() || null,
            data_compra: note.date,
            valor_total: (parseMoney(note.total) || 0).toFixed(2),
            itens,
            justificativa,
          },
          photo,
        )
      } else {
        await registrarCompra(propertyId, {
          fornecedor: note.supplier.trim() || null,
          data_compra: note.date,
          itens,
          justificativa,
        })
      }
      apagarRascunho(propertyId)
      setSendFailed(false)
      go({ etapa: 'concluida' })
      setToast({ message: 'Compra salva. O custo já entrou nos destinos escolhidos.' })
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 0) setSendFailed(true)
      setToast({
        message:
          erro instanceof ApiError && [0, 409, 422].includes(erro.status)
            ? erro.message
            : 'Não foi possível salvar a compra agora. Tente de novo em instantes.',
        tone: 'error',
      })
    } finally {
      setSaving(false)
    }
  }
  const [compressing, setCompressing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [zoomed, setZoomed] = useState(false)
  const [toast, setToast] = useState<{ message: string; tone?: 'success' | 'error' } | null>(
    null,
  )

  function go(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([key, value]) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
    setParams(next)
  }

  // RNF10: guarda o que foi digitado, sem a foto, a cada mudança (depois de decidir o rascunho antigo).
  const dirty =
    note.supplier.trim() !== '' ||
    note.number.trim() !== '' ||
    note.total.trim() !== '' ||
    items.some((item) => item.description.trim() !== '' || item.value.trim() !== '' || item.category !== '')
  useEffect(() => {
    if (!draftOn || draftAvailable || done || !dirty) return
    const espera = setTimeout(() => {
      guardarRascunho(propertyId, {
        salvoEm: new Date().toISOString(),
        etapa: step,
        teveFoto: hasPhoto,
        nota: note,
        itens: items,
      })
    }, 400)
    return () => clearTimeout(espera)
  }, [draftOn, draftAvailable, done, dirty, propertyId, step, hasPhoto, note, items])

  function chooseSource(next: Source) {
    if (next === 'sem-nota') {
      go({ origem: next, etapa: '2' })
      return
    }
    // A câmera abre direto no celular (capture); a galeria abre o seletor de arquivos.
    ;(next === 'camera' ? cameraInput : galleryInput).current?.click()
  }

  /** RNF07: reduz a foto no aparelho antes de seguir; a etapa seguinte depende da origem. */
  async function receivePhoto(origin: 'camera' | 'galeria', file: File | undefined) {
    if (!file) return
    const fromNoPhoto = source === 'sem-nota'
    setCompressing(true)
    setProgress(30)
    try {
      const reduced = await comprimirImagem(file)
      setProgress(100)
      setPhoto(reduced)
      setRotation(0)
      go({ origem: origin, etapa: fromNoPhoto ? '2' : '1' })
    } catch (erro) {
      setToast({
        message: erro instanceof Error ? erro.message : 'Não foi possível usar esta foto.',
        tone: 'error',
      })
    } finally {
      setCompressing(false)
    }
  }

  function retake() {
    setPhoto(null)
    go({ origem: null, etapa: null })
  }

  function restart() {
    apagarRascunho(propertyId)
    setPhoto(null)
    setNote(initialNote())
    setItems([newItem(1, destinations?.[0]?.name ?? '')])
    setParams(new URLSearchParams())
  }

  function updateItem(id: number, patch: Partial<Item>) {
    setItems((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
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

  const totalSteps = hasPhoto ? 4 : 3
  const stepNumber = hasPhoto ? step : step - 1

  return (
    <AppShell>
      <div className="purchase-page">
        <header className="purchase-header">
          <button className="back-link" onClick={() => navigate(`${base}/custos`)}>
            <ArrowLeft aria-hidden="true" /> Voltar para custos
          </button>
          <div>
            <span className="eyebrow">NOVA COMPRA</span>
            <h1>Registrar compra</h1>
            <p>Da nota ao custo do lote, sem complicação.</p>
          </div>
          {!done && source && (
            <div className="purchase-progress">
              <span>
                Etapa {stepNumber} de {totalSteps}
              </span>
              <div aria-hidden="true">
                {Array.from({ length: totalSteps }, (_, index) => (
                  <i className={index < stepNumber ? 'active' : ''} key={index} />
                ))}
              </div>
            </div>
          )}
        </header>
        {draft && !done && (
          <aside className="draft-banner">
            <Save aria-hidden="true" />
            <span>
              <strong>
                Continuar a compra iniciada{' '}
                {new Date(draft.salvoEm).toLocaleDateString('pt-BR') === new Date().toLocaleDateString('pt-BR')
                  ? 'hoje'
                  : `em ${new Date(draft.salvoEm).toLocaleDateString('pt-BR')}`}{' '}
                às{' '}
                {new Date(draft.salvoEm).toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                ?
              </strong>
              <small>
                O rascunho ficou guardado neste aparelho.
                {draft.teveFoto ? ' A foto da nota não fica guardada: anexe de novo se quiser.' : ''}
              </small>
            </span>
            <Button
              variant="secondary"
              onClick={() => {
                setNote(draft.nota)
                setItems(draft.itens)
                setPhoto(null)
                go({ origem: 'sem-nota', etapa: String(Math.max(2, draft.etapa)) })
                setDraft(null)
                setToast({ message: 'Compra retomada de onde você parou.' })
              }}
            >
              Continuar
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                apagarRascunho(propertyId)
                setDraft(null)
                setToast({ message: 'Rascunho descartado.' })
              }}
            >
              Descartar
            </Button>
          </aside>
        )}
        {offline && (
          <aside className="offline-banner" role="status">
            <WifiOff aria-hidden="true" />
            <span>
              <strong>Sem conexão. Nada do que você preencheu foi perdido.</strong>
            </span>
          </aside>
        )}
        {sendFailed && !done && hasPhoto && (
          <aside className="upload-error" role="alert">
            <WifiOff aria-hidden="true" />
            <span>
              <strong>Não conseguimos enviar a foto.</strong>
              <small>Os dados da compra e a foto seguem aqui. Nada foi lançado ainda.</small>
            </span>
            <Button variant="secondary" disabled={saving || offline} onClick={() => save()}>
              Enviar a foto de novo
            </Button>
          </aside>
        )}

        {loadFailed ? (
          <StateView type="error" onAction={() => window.location.reload()} />
        ) : destinations === null ? (
          <StateView type="loading" title="Preparando a compra..." />
        ) : destinations.length === 0 ? (
          <StateView
            type="empty"
            title="Cadastre um lote ou animal antes"
            text="Todo custo fica num lote ou animal ativo, que ainda não foi vendido."
            actionLabel="Ir para o rebanho"
            onAction={() => navigate(`${base}/rebanho/novo`)}
          />
        ) : done ? (
          <Success
            hasPhoto={hasPhoto}
            items={items}
            purchaseDate={note.date}
            onRestart={restart}
            onDone={() => navigate(`${base}/custos`)}
          />
        ) : compressing ? (
          <Compressing progress={progress} />
        ) : source === null ? (
          <SourceChoice onChoose={chooseSource} />
        ) : (
          <div className={`purchase-workspace ${!hasPhoto ? 'purchase-workspace--no-photo' : ''}`}>
            {hasPhoto && (
              <ReceiptAside
                photoUrl={photoUrl}
                rotation={rotation}
                onOpen={() => setPhotoOpen(true)}
                onRotate={() => setRotation((value) => (value + 90) % 360)}
                onRetake={retake}
              />
            )}
            <motion.main
              className="purchase-form"
              key={step}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
            >
              {(
                <>
                  {step === 1 && (
                    <PhotoStep
                      photoUrl={photoUrl}
                      rotation={rotation}
                      onNext={() => go({ etapa: '2' })}
                      onRetake={retake}
                    />
                  )}
                  {step === 2 && (
                    <NoteDataStep
                      note={note}
                      setNote={setNote}
                      suppliers={suppliers}
                      noPhoto={!hasPhoto}
                      onAttach={() => galleryInput.current?.click()}
                      onNext={() => go({ etapa: '3' })}
                      onBack={() => (hasPhoto ? go({ etapa: '1' }) : retake())}
                      onPredicted={() => navigate(`${base}/custos?aba=confirmar&novo=previsto`)}
                    />
                  )}
                  {step === 3 && (
                    <ItemsStep
                      destinations={destinations}
                      categories={categories}
                      onCategoryCreated={(categoria) =>
                        setCategories((rows) => [...rows, categoria])
                      }
                      note={note}
                      items={items}
                      setItems={setItems}
                      updateItem={updateItem}
                      hasPhoto={hasPhoto}
                      onNext={() => go({ etapa: '4' })}
                      onBack={() => go({ etapa: '2' })}
                    />
                  )}
                  {step === 4 && (
                    <ReviewStep
                      hasPhoto={hasPhoto}
                      photoUrl={photoUrl}
                      note={note}
                      items={items}
                      soldNames={(destinations ?? []).filter((d) => d.sold).map((d) => d.name)}
                      justification={justification}
                      onJustification={setJustification}
                      saving={saving}
                      onBack={() => go({ etapa: '3' })}
                      onSave={() => {
                        if (offline) {
                          setToast({
                            message:
                              'Sem conexão. A compra fica guardada no aparelho; tente salvar de novo quando a conexão voltar.',
                            tone: 'error',
                          })
                          return
                        }
                        save()
                      }}
                    />
                  )}
                </>
              )}
            </motion.main>
          </div>
        )}
      </div>
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        aria-label="Tirar foto da nota com a câmera"
        tabIndex={-1}
        onChange={(event) => {
          receivePhoto('camera', event.target.files?.[0])
          event.target.value = ''
        }}
      />
      <input
        ref={galleryInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Escolher a foto da nota na galeria"
        tabIndex={-1}
        onChange={(event) => {
          receivePhoto('galeria', event.target.files?.[0])
          event.target.value = ''
        }}
      />
      <Modal open={photoOpen} onClose={() => setPhotoOpen(false)} title="Foto da nota">
        <div className="receipt-fullscreen">
          <div
            className="receipt-photo"
            style={{ transform: `rotate(${rotation}deg) scale(${zoomed ? 1.4 : 1})` }}
          >
            {photoUrl && <img src={photoUrl} alt="Foto da nota" />}
          </div>
          <div className="photo-tools">
            <Button
              variant="secondary"
              icon={<ZoomIn aria-hidden="true" />}
              aria-pressed={zoomed}
              onClick={() => setZoomed(!zoomed)}
            >
              {zoomed ? 'Afastar' : 'Aproximar'}
            </Button>
            <Button
              variant="secondary"
              icon={<RotateCw aria-hidden="true" />}
              onClick={() => setRotation((value) => (value + 90) % 360)}
            >
              Girar
            </Button>
          </div>
        </div>
      </Modal>
      <Toast message={toast?.message ?? null} tone={toast?.tone} onClose={() => setToast(null)} />
    </AppShell>
  )
}

function SourceChoice({ onChoose }: { onChoose: (source: Source) => void }) {
  return (
    <section className="source-choice">
      <div className="source-choice__intro">
        <span className="eyebrow">COMO QUER COMEÇAR?</span>
        <h2>A nota ajuda você a guardar cada detalhe</h2>
        <p>Escolha uma opção. Você poderá revisar tudo antes de salvar.</p>
      </div>
      <div className="source-grid">
        <button className="source-card source-card--featured" onClick={() => onChoose('camera')}>
          <span>
            <Camera aria-hidden="true" />
          </span>
          <div>
            <strong>Tirar foto da nota</strong>
            <small>Abra a câmera e enquadre o documento</small>
          </div>
          <ChevronRight aria-hidden="true" />
        </button>
        <button className="source-card" onClick={() => onChoose('galeria')}>
          <span>
            <ImagePlus aria-hidden="true" />
          </span>
          <div>
            <strong>Escolher da galeria</strong>
            <small>Use uma foto que já está no aparelho</small>
          </div>
          <ChevronRight aria-hidden="true" />
        </button>
        <button className="source-card" onClick={() => onChoose('sem-nota')}>
          <span>
            <FileImage aria-hidden="true" />
          </span>
          <div>
            <strong>Lançar sem nota</strong>
            <small>Registre o custo e anexe uma foto depois</small>
          </div>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <div className="privacy-note">
        <Lock aria-hidden="true" />
        <span>
          <strong>Sua privacidade vem primeiro</strong>
          <small>Só os membros desta propriedade veem as fotos das notas.</small>
        </span>
      </div>
      <button className="auto-read" disabled>
        <ScanLine aria-hidden="true" />
        <span>
          <strong>Ler nota automaticamente</strong>
          <small>Em breve</small>
        </span>
      </button>
    </section>
  )
}

function ReceiptAside({
  photoUrl,
  rotation,
  onOpen,
  onRotate,
  onRetake,
}: {
  photoUrl: string | null
  rotation: number
  onOpen: () => void
  onRotate: () => void
  onRetake: () => void
}) {
  return (
    <aside className="receipt-aside compact">
      <div className="receipt-aside__heading">
        <span>
          <Eye aria-hidden="true" /> NOTA SEMPRE À VISTA
        </span>
        <button onClick={onOpen}>
          <Maximize2 aria-hidden="true" />
          Ampliar
        </button>
      </div>
      <button className="receipt-photo" onClick={onOpen} aria-label="Ampliar a foto da nota">
        {photoUrl && (
          <img src={photoUrl} alt="Foto da nota" style={{ transform: `rotate(${rotation}deg)` }} />
        )}
        <span>
          <ZoomIn aria-hidden="true" /> Toque para ampliar
        </span>
      </button>
      <div className="receipt-aside__actions">
        <button onClick={onRotate}>
          <RotateCw aria-hidden="true" />
          Girar
        </button>
        <button onClick={onRetake}>
          <RefreshCw aria-hidden="true" />
          Refazer
        </button>
      </div>
      <p>
        <Lock aria-hidden="true" /> Só os membros desta propriedade veem as fotos das notas.
      </p>
    </aside>
  )
}

function Compressing({ progress }: { progress: number }) {
  return (
    <div className="compressing" role="status" aria-live="polite">
      <span>
        <FileImage aria-hidden="true" />
      </span>
      <h2>Reduzindo o tamanho da imagem…</h2>
      <p>Assim a foto abre mais rápido, sem perder a leitura.</p>
      <div>
        <i style={{ transform: `scaleX(${progress / 100})` }} />
      </div>
      <strong>{progress}%</strong>
    </div>
  )
}

function StepHeading({ number, title, text }: { number: string; title: string; text: string }) {
  return (
    <div className="purchase-step-heading">
      <span>{number}</span>
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
    </div>
  )
}

function PhotoStep({
  photoUrl,
  rotation,
  onNext,
  onRetake,
}: {
  photoUrl: string | null
  rotation: number
  onNext: () => void
  onRetake: () => void
}) {
  return (
    <>
      <StepHeading
        number="01"
        title="Confira a foto"
        text="Veja se todas as informações estão nítidas antes de continuar."
      />
      <div className="photo-mobile-preview">
        {photoUrl && (
          <img src={photoUrl} alt="Foto da nota" style={{ transform: `rotate(${rotation}deg)` }} />
        )}
      </div>
      <div className="framing-tip">
        <Info aria-hidden="true" />
        <p>
          <strong>Deixe a nota inteira na foto, com boa luz.</strong>
          <small>Evite sombras e confira se o valor total aparece.</small>
        </p>
      </div>
      <div className="form-footer">
        <Button variant="ghost" icon={<RefreshCw aria-hidden="true" />} onClick={onRetake}>
          Refazer
        </Button>
        <Button onClick={onNext}>
          Usar esta foto <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </>
  )
}

const FUTURE_PAYMENT_ERROR = 'A data do pagamento não pode ser futura'

/** Pago com data depois de hoje: o campo tem `max`, mas a digitação não respeita. */
function futurePayment(payment: PaymentState) {
  return payment.mode === 'paid' && Boolean(payment.paidDate) && payment.paidDate > hojeIso()
}

/** Pagamento: escolha + data (pago) ou vencimento (a pagar). */
function PaymentFields({
  payment,
  purchaseDate,
  dueError,
  paidError,
  onChange,
  label,
}: {
  payment: PaymentState
  purchaseDate: string
  dueError?: string
  /** Erro da data do pagamento (ex.: data futura). */
  paidError?: string
  onChange: (payment: PaymentState) => void
  label: string
}) {
  return (
    <>
      <PaymentChoice
        label={label}
        value={payment.mode}
        onChange={(mode) => onChange({ ...payment, mode })}
      />
      {payment.mode === 'paid' ? (
        <Field
          label="Data do pagamento"
          type="date"
          min={purchaseDate || undefined}
          max={hojeIso()}
          value={payment.paidDate || purchaseDate}
          error={paidError}
          onChange={(event) => onChange({ ...payment, paidDate: event.target.value })}
        />
      ) : (
        <Field
          label="Vencimento"
          type="date"
          min={purchaseDate || undefined}
          value={payment.dueDate}
          error={dueError}
          onChange={(event) => onChange({ ...payment, dueDate: event.target.value })}
        />
      )}
    </>
  )
}

function NoteDataStep({
  note,
  setNote,
  suppliers,
  noPhoto,
  onAttach,
  onNext,
  onBack,
  onPredicted,
}: {
  note: NoteState
  setNote: (note: NoteState) => void
  suppliers: string[]
  noPhoto: boolean
  onAttach: () => void
  onNext: () => void
  onBack: () => void
  onPredicted: () => void
}) {
  const [dueError, setDueError] = useState('')
  const [paidError, setPaidError] = useState('')
  const today = hojeIso()
  const predictedOn = recursoLigado('custosPrevistos')
  const futureDate = note.date > today
  const [dateError, setDateError] = useState('')
  const [supplierError, setSupplierError] = useState('')
  const [totalError, setTotalError] = useState('')
  function validate() {
    if (!note.date) {
      setDateError('Informe a data da compra')
      return
    }
    if (futureDate) return
    // Com foto, a nota guarda fornecedor e total (RF09); sem foto, os dois são opcionais.
    const total = parseMoney(note.total)
    const missingSupplier = !noPhoto && !note.supplier.trim()
    const badTotal = note.total.trim()
      ? !(total > 0)
      : !noPhoto
    setSupplierError(missingSupplier ? 'Informe o fornecedor da nota' : '')
    setTotalError(badTotal ? 'Informe o valor total da nota. Ex.: 2.400,00' : '')
    if (missingSupplier || badTotal) return
    if (futurePayment(note.payment)) {
      setPaidError(FUTURE_PAYMENT_ERROR)
      return
    }
    if (note.payment.mode === 'payable' && !note.payment.dueDate) {
      setDueError('Informe o vencimento')
      return
    }
    onNext()
  }
  return (
    <>
      <StepHeading
        number={noPhoto ? '01' : '02'}
        title={noPhoto ? 'Dados da compra' : 'Dados da nota'}
        text="Identifique a compra para encontrar esta nota facilmente depois."
      />
      {noPhoto && (
        <button className="attach-later" onClick={onAttach}>
          <ImagePlus aria-hidden="true" />
          <span>
            <strong>Anexar foto agora</strong>
            <small>Ou continue e anexe depois</small>
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      )}
      <div className="form-section purchase-section">
        <Field
          label={noPhoto ? 'Fornecedor (opcional)' : 'Fornecedor'}
          autoComplete="organization"
          value={note.supplier}
          placeholder="Comece a digitar para ver sugestões"
          error={supplierError || undefined}
          onChange={(event) => {
            setNote({ ...note, supplier: event.target.value })
            setSupplierError('')
          }}
          list="purchase-suppliers"
        />
        <datalist id="purchase-suppliers">
          {suppliers.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        {!noPhoto && (
          <Field
            label="Número da nota (opcional)"
            placeholder="Ex.: 18492"
            autoComplete="off"
            inputMode="numeric"
            value={note.number}
            onChange={(event) => setNote({ ...note, number: event.target.value })}
          />
        )}
        <div className="form-grid">
          <Field
            label="Data da compra"
            type="date"
            value={note.date}
            max={today}
            error={
              futureDate
                ? predictedOn
                  ? 'A compra ainda não aconteceu? Use Lançar previsto.'
                  : 'A data da compra não pode ser futura.'
                : dateError || undefined
            }
            onChange={(event) => {
              setNote({ ...note, date: event.target.value })
              setDateError('')
            }}
          />
          <Field
            label={noPhoto ? 'Valor total (opcional)' : 'Valor total'}
            inputMode="decimal"
            autoComplete="off"
            value={note.total}
            error={totalError || undefined}
            onChange={(event) => {
              setNote({ ...note, total: event.target.value })
              setTotalError('')
            }}
            suffix={<span className="field-suffix">R$</span>}
          />
        </div>
        {futureDate && predictedOn && (
          <button className="inline-shortcut" onClick={onPredicted}>
            <CalendarClock aria-hidden="true" /> Lançar previsto
          </button>
        )}
      </div>
      <section className="form-section purchase-section payment-note">
        <PaymentFields
          label="Como foi pago?"
          payment={note.payment}
          purchaseDate={note.date}
          dueError={dueError}
          paidError={paidError}
          onChange={(payment) => {
            setNote({ ...note, payment })
            setDueError('')
            setPaidError('')
          }}
        />
        <p className="field-help">
          Vale para todos os itens. Em Itens e custos, use “Definir por item” para mudar em uma
          linha.
        </p>
        <p className="payment-note__copy">
          <Info aria-hidden="true" /> Pago ou a pagar, a compra já entra no custo do lote. A
          situação serve para lembrar dos vencimentos.
        </p>
      </section>
      <div className="form-footer">
        <Button variant="ghost" onClick={onBack}>
          Voltar
        </Button>
        <Button onClick={validate} disabled={futureDate}>
          Continuar <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </>
  )
}

type ItemErrors = Record<
  number,
  { category?: string; value?: string; split?: string; due?: string; paid?: string; next?: string }
>

function ItemsStep({
  destinations,
  categories: apiCategories,
  onCategoryCreated,
  note,
  items,
  setItems,
  updateItem,
  hasPhoto,
  onNext,
  onBack,
}: {
  destinations: Destination[]
  categories: CategoriaApi[]
  onCategoryCreated: (categoria: CategoriaApi) => void
  note: NoteState
  items: Item[]
  setItems: (updater: (rows: Item[]) => Item[]) => void
  updateItem: (id: number, patch: Partial<Item>) => void
  hasPhoto: boolean
  onNext: () => void
  onBack: () => void
}) {
  const { id: propertyId } = useActiveProperty()
  const [errors, setErrors] = useState<ItemErrors>({})
  const categories = apiCategories.filter((categoria) => categoria.ativa).map((c) => c.nome)

  /** RF11: a categoria nova é criada na API na hora, com a confirmação do usuário (RN15). */
  async function createCategory(name: string) {
    const categoria = await criarCategoria(propertyId, name)
    onCategoryCreated(categoria)
    return categoria.nome
  }
  const noteTotal = parseMoney(note.total)
  const itemsTotal = items.reduce((sum, item) => sum + (parseMoney(item.value) || 0), 0)
  // RN08: com o total informado, avisa quando a soma dos itens for diferente (sem bloquear).
  const missing =
    Number.isNaN(noteTotal) || !note.total.trim()
      ? 0
      : Math.round((noteTotal - itemsTotal) * 100) / 100

  function validate() {
    const next: ItemErrors = {}
    items.forEach((item) => {
      const itemErrors: ItemErrors[number] = {}
      if (!item.category) itemErrors.category = 'Escolha a categoria'
      if (!(parseMoney(item.value) > 0)) itemErrors.value = 'Informe o valor do item'
      if (item.split) {
        const sum = Object.values(item.shares).reduce((acc, share) => acc + (parseMoney(share) || 0), 0)
        if (Object.keys(item.shares).length < 2) itemErrors.split = 'Escolha pelo menos dois lotes'
        else if (Math.abs(sum - 100) > 0.01) itemErrors.split = 'A divisão precisa somar 100%'
      }
      if (!item.destination && !item.split) itemErrors.split = 'Escolha o lote ou animal'
      if (item.payment?.mode === 'payable' && !item.payment.dueDate)
        itemErrors.due = 'Informe o vencimento'
      if (item.payment && futurePayment(item.payment)) itemErrors.paid = FUTURE_PAYMENT_ERROR
      if (recursoLigado('recorrencia') && item.recurring && nextDateOf(item, note.date) <= note.date)
        itemErrors.next = 'A próxima data precisa ser depois da compra'
      if (
        item.recurring &&
        destinations.some((d) => d.sold && (d.name === item.destination || item.shares[d.name]))
      )
        itemErrors.next = 'Lote vendido não recebe compra recorrente'
      if (Object.keys(itemErrors).length) next[item.id] = itemErrors
    })
    setErrors(next)
    if (!Object.keys(next).length) onNext()
  }

  return (
    <>
      <StepHeading
        number={hasPhoto ? '03' : '02'}
        title="Itens e custos"
        text="Diga o que foi comprado e para onde esse custo deve ir."
      />
      {hasPhoto && (
        <div className="read-banner">
          <ScanLine aria-hidden="true" />
          <span>
            <strong>Confira os itens olhando a foto ao lado</strong>
            <small>A leitura automática da nota ainda não está disponível.</small>
          </span>
          <b>EM BREVE</b>
        </div>
      )}
      {items.map((item, index) => (
        <ItemEditor
          key={item.id}
          item={item}
          index={index}
          note={note}
          categories={categories}
          destinations={destinations}
          errors={errors[item.id] ?? {}}
          canRemove={items.length > 1}
          onRemove={() => setItems((rows) => rows.filter((row) => row.id !== item.id))}
          onChange={(patch) => {
            updateItem(item.id, patch)
            setErrors((current) => ({ ...current, [item.id]: {} }))
          }}
          onAddCategory={createCategory}
        />
      ))}
      <Button
        variant="secondary"
        icon={<Plus aria-hidden="true" />}
        className="add-item-button"
        onClick={() =>
          setItems((rows) => [
            ...rows,
            newItem(Math.max(...rows.map((row) => row.id)) + 1, destinations[0]?.name ?? ''),
          ])
        }
      >
        Adicionar outro item
      </Button>
      {missing !== 0 && (
        <div className="sum-warning">
          <Info aria-hidden="true" />
          <span>
            <strong>
              {missing > 0
                ? `Falta lançar ${money(missing)}`
                : `Os itens passam o total ${hasPhoto ? 'da nota' : 'informado'} em ${money(-missing)}`}
            </strong>
            <small>
              Soma dos itens: {money(itemsTotal)} · Total {hasPhoto ? 'da nota' : 'informado'}:{' '}
              {money(noteTotal)}
            </small>
          </span>
          <em>Isso não impede salvar</em>
        </div>
      )}
      {hasPhoto && (
      <section className="bill-section bill-section--disabled">
        <button disabled aria-disabled="true">
          <span>
            <strong>Boleto desta nota</strong>
            <small>Registrar o boleto pela linha digitável</small>
          </span>
          <b>Em breve</b>
        </button>
      </section>
      )}
      <div className="form-footer">
        <Button variant="ghost" onClick={onBack}>
          Voltar
        </Button>
        <Button onClick={validate}>
          Revisar compra <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </>
  )
}

function ItemEditor({
  item,
  index,
  note,
  categories,
  destinations,
  errors,
  canRemove,
  onRemove,
  onChange,
  onAddCategory,
}: {
  item: Item
  index: number
  note: NoteState
  categories: string[]
  destinations: Destination[]
  errors: ItemErrors[number]
  canRemove: boolean
  onRemove: () => void
  onChange: (patch: Partial<Item>) => void
  onAddCategory: (name: string) => Promise<string>
}) {
  const suggestionsOn = recursoLigado('sugestaoPorFornecedor')
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newCategory, setNewCategory] = useState('')
  const [newCategoryError, setNewCategoryError] = useState('')
  const { id: propertyId } = useActiveProperty()
  const supplierKey = note.supplier.replace(' (locação)', '').trim()
  const [suggestion, setSuggestion] = useState<{ description: string; category: string } | null>(null)
  // RF12: busca a sugestão do fornecedor digitado; nada é gravado até a compra ser confirmada.
  useEffect(() => {
    if (!suggestionsOn || !supplierKey) {
      setSuggestion(null)
      return
    }
    let atual = true
    const espera = setTimeout(() => {
      obterSugestaoDoFornecedor(propertyId, supplierKey)
        .then((achada) => {
          if (atual) setSuggestion(achada ? { description: achada.descricao, category: achada.categoria } : null)
        })
        .catch(() => {
          if (atual) setSuggestion(null)
        })
    }, 250)
    return () => {
      atual = false
      clearTimeout(espera)
    }
  }, [suggestionsOn, supplierKey, propertyId])
  const showSuggestion = suggestionsOn && suggestion && !item.category
  // A divisão entre lotes é só entre os que não foram vendidos.
  const lots = destinations.filter((record) => record.kind === 'Lote' && !record.sold)
  const recurringOn = recursoLigado('recorrencia')
  const label = `ITEM ${String(index + 1).padStart(2, '0')}`

  function toggleSplit() {
    if (item.split) {
      onChange({ split: false, shares: {} })
      return
    }
    const [first, second] = lots
    const shares: Record<string, string> = {}
    if (first) shares[first.name] = second ? '60' : '100'
    if (second) shares[second.name] = '40'
    onChange({ split: true, shares })
  }

  return (
    <section className="item-editor" aria-label={label}>
      <div className="item-editor__top">
        <span>{label}</span>
        {canRemove && (
          <button aria-label={`Remover ${label.toLowerCase()}`} onClick={onRemove}>
            <Trash2 aria-hidden="true" />
          </button>
        )}
      </div>
      <Field
        label="Descrição do item"
        autoComplete="off"
        value={item.description}
        placeholder={
          suggestionsOn && suggestion ? suggestion.description : 'Ex.: Sal mineral proteinado'
        }
        onChange={(event) => onChange({ description: event.target.value })}
      />
      {showSuggestion && (
        <>
          <div className="suggested-label">
            <RefreshCw aria-hidden="true" /> Sugerido pela última compra de {supplierKey}
          </div>
          <button
            className="suggestion-card"
            onClick={() =>
              onChange({
                category: suggestion.category,
                description: item.description || suggestion.description,
              })
            }
          >
            <span>
              <strong>{suggestion.description}</strong>
              <small>Categoria {suggestion.category}</small>
            </span>
            Usar sugestão
          </button>
        </>
      )}
      <div className="form-grid">
        <Field
          label="Valor"
          inputMode="decimal"
          autoComplete="off"
          value={item.value}
          error={errors.value}
          onChange={(event) => onChange({ value: event.target.value })}
          suffix={<span className="field-suffix">R$</span>}
        />
        {!item.split && (
          <label className="select-field">
            <span>Destino</span>
            <select
              value={item.destination}
              onChange={(event) => onChange({ destination: event.target.value })}
            >
              {destinations.map((record) => (
                <option key={record.name} value={record.name}>
                  {record.sold ? `${record.name} (vendido)` : record.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="field-help">
        O custo fica no lote. Se a compra foi para um animal de dentro de um lote, escolha o lote:
        o valor é dividido entre todas as cabeças.
      </p>
      <fieldset className="category-choice">
        <legend>Categoria</legend>
        <div>
          {categories.map((option) => (
            <button
              type="button"
              aria-pressed={item.category === option}
              className={item.category === option ? 'active' : ''}
              key={option}
              onClick={() => onChange({ category: option })}
            >
              {item.category === option && <Check aria-hidden="true" />}
              {option}
            </button>
          ))}
          <button
            type="button"
            aria-expanded={newCategoryOpen}
            onClick={() => setNewCategoryOpen(!newCategoryOpen)}
          >
            <Plus aria-hidden="true" /> nova categoria
          </button>
        </div>
        {newCategoryOpen && (
          <div className="new-category-inline">
            <Field
              label="Nome da nova categoria"
              value={newCategory}
              error={newCategoryError}
              onChange={(event) => {
                setNewCategory(event.target.value)
                setNewCategoryError('')
              }}
            />
            <Button
              variant="secondary"
              disabled={creating}
              onClick={async () => {
                const name = newCategory.trim()
                if (!name) return setNewCategoryError('Informe um nome')
                if (categories.some((option) => option.toLowerCase() === name.toLowerCase()))
                  return setNewCategoryError('Já existe uma categoria com este nome')
                setCreating(true)
                try {
                  onChange({ category: await onAddCategory(name) })
                  setNewCategory('')
                  setNewCategoryOpen(false)
                } catch (erro) {
                  setNewCategoryError(
                    erro instanceof ApiError && erro.status === 409
                      ? erro.message
                      : 'Não foi possível criar a categoria agora.',
                  )
                } finally {
                  setCreating(false)
                }
              }}
            >
              Criar e usar
            </Button>
          </div>
        )}
        {errors.category && (
          <small className="field__error" role="alert">
            {errors.category}
          </small>
        )}
      </fieldset>
      <button
        type="button"
        aria-pressed={item.split}
        className={`split-button ${item.split ? 'active' : ''}`}
        onClick={toggleSplit}
      >
        <Split aria-hidden="true" />
        <span>
          <strong>Dividir entre lotes</strong>
          <small>Cria um lançamento para cada lote</small>
        </span>
        <i>{item.split && <Check aria-hidden="true" />}</i>
      </button>
      {item.split && (
        <div className="split-box">
          {lots.map((lot) => {
            const checked = lot.name in item.shares
            const share = item.shares[lot.name] ?? ''
            const value = ((parseMoney(item.value) || 0) * (parseMoney(share) || 0)) / 100
            return (
              <div className="split-row" key={lot.name}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => {
                      const shares = { ...item.shares }
                      if (event.target.checked) shares[lot.name] = '0'
                      else delete shares[lot.name]
                      onChange({ shares })
                    }}
                  />
                  {lot.name}
                </label>
                {checked && (
                  <>
                    <Field
                      label={`Percentual de ${lot.name}`}
                      inputMode="decimal"
                      value={share}
                      onChange={(event) =>
                        onChange({ shares: { ...item.shares, [lot.name]: event.target.value } })
                      }
                      suffix={<span className="field-suffix">%</span>}
                    />
                    <span>{money(value)}</span>
                  </>
                )}
              </div>
            )
          })}
          {errors.split && (
            <small className="field__error" role="alert">
              {errors.split}
            </small>
          )}
        </div>
      )}
      {recurringOn && (
      <label className="recurring-toggle">
        <span>
          <strong>Compra recorrente</strong>
          <small>Cria o próximo previsto para você confirmar</small>
        </span>
        <input
          type="checkbox"
          checked={item.recurring}
          onChange={(event) => onChange({ recurring: event.target.checked })}
        />
        <i />
      </label>
      )}
      {recurringOn && item.recurring && (
        <div className="recurring-fields">
          <label className="select-field">
            <span>Periodicidade</span>
            <select
              value={item.periodicity}
              onChange={(event) =>
                onChange({ periodicity: event.target.value as Periodicity, nextDate: null })
              }
            >
              {periodicities.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <Field
            label="Próxima data prevista"
            type="date"
            value={nextDateOf(item, note.date)}
            error={errors.next}
            onChange={(event) => onChange({ nextDate: event.target.value })}
          />
          <small className="field-help">
            Calculada pela periodicidade a partir da data da compra. Você pode mudar.
          </small>
        </div>
      )}
      <section className="item-payment">
        {item.payment ? (
          <>
            <PaymentFields
              label={`Pagamento do ${label.toLowerCase()}`}
              payment={item.payment}
              purchaseDate={note.date}
              dueError={errors.due}
              paidError={errors.paid}
              onChange={(payment) => onChange({ payment })}
            />
            <button type="button" className="text-link" onClick={() => onChange({ payment: null })}>
              Usar o pagamento da nota
            </button>
          </>
        ) : (
          <p>
            <span>
              Pagamento: <strong>{paymentLabel(note.payment, note.date)}</strong> (igual à nota)
            </span>
            <button
              type="button"
              className="text-link"
              onClick={() => onChange({ payment: { ...note.payment } })}
            >
              Definir por item
            </button>
          </p>
        )}
      </section>
    </section>
  )
}

function ReviewStep({
  hasPhoto,
  photoUrl,
  note,
  items,
  soldNames,
  justification,
  onJustification,
  saving,
  onBack,
  onSave,
}: {
  hasPhoto: boolean
  photoUrl: string | null
  note: NoteState
  items: Item[]
  /** Destinos vendidos por inteiro: o custo neles pede a justificativa (RN05, A13). */
  soldNames: string[]
  justification: string
  onJustification: (value: string) => void
  saving: boolean
  onBack: () => void
  onSave: () => void
}) {
  const recurringOn = recursoLigado('recorrencia')
  const rows = items.flatMap((item) =>
    postingsOf(item).map((posting) => ({ item, ...posting })),
  )
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  const noteTotal = parseMoney(note.total)
  const difference =
    Number.isNaN(noteTotal) || !note.total.trim() ? null : Math.round((noteTotal - total) * 100) / 100
  const totalLabel = hasPhoto ? 'total da nota' : 'valor total informado'
  // RN08: a diferença não bloqueia, mas o usuário confirma antes de salvar.
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const soldHere = Array.from(
    new Set(rows.map((row) => row.destination).filter((name) => soldNames.includes(name))),
  )
  const justificationProblem = soldHere.length ? justificationError(justification) : undefined

  function requestSave() {
    setSubmitted(true)
    if (justificationProblem) return
    if (difference) {
      setConfirmOpen(true)
      return
    }
    onSave()
  }

  return (
    <>
      <StepHeading
        number={hasPhoto ? '04' : '03'}
        title="Revise e salve"
        text="Confira cada lançamento que entra no custo."
      />
      <section className="review-card">
        <div className="review-note">
          {hasPhoto ? (
            <div className="review-thumb">
              {photoUrl && <img src={photoUrl} alt="Foto da nota" />}
            </div>
          ) : (
            <div className="review-no-photo">
              <FileImage aria-hidden="true" />
              <span>
                Sem foto
              </span>
            </div>
          )}
          <div>
            <span>FORNECEDOR</span>
            <strong>{note.supplier || 'Sem fornecedor'}</strong>
            <small>
              {isoToBr(note.date)}
              {note.number ? ` · NF ${note.number}` : ''}
              {Number.isNaN(noteTotal) || !note.total.trim()
                ? ''
                : ` · Total informado ${money(noteTotal)}`}
            </small>
          </div>
        </div>
        {rows.map((row, index) => {
          const payment = row.item.payment ?? note.payment
          return (
            <div className="review-posting" key={`${row.item.id}-${row.destination}`}>
              <span className="review-posting__title">
                Lançamento {index + 1}
                <strong>{row.item.description.trim() || row.item.category}</strong>
              </span>
              <span>
                Destino
                <strong>
                  {row.destination}
                  {row.item.split ? ` (${decimal(row.share, 0)}%)` : ''}
                </strong>
              </span>
              <span>
                Categoria<strong>{row.item.category}</strong>
              </span>
              <span>
                Valor<strong>{money(row.value)}</strong>
              </span>
              {recurringOn && (
                <span>
                  Recorrência
                  <strong>
                    {row.item.recurring
                      ? `${row.item.periodicity} · próxima ${isoToBr(nextDateOf(row.item, note.date))}`
                      : 'Não recorrente'}
                  </strong>
                </span>
              )}
              <span>
                Pagamento<strong>{paymentLabel(payment, note.date)}</strong>
              </span>
            </div>
          )
        })}
        <div className="review-total">
          <span>
            Total dos lançamentos
            {difference ? <small>Diferença para a nota: {money(difference)}</small> : null}
          </span>
          <strong>{money(total)}</strong>
        </div>
      </section>
      <div className="save-note">
        <Check aria-hidden="true" />
        <p>
          <strong>Pronto para salvar</strong>
          <small>O custo passa a contar nos destinos escolhidos.</small>
        </p>
      </div>
      {recursoLigado('rascunhoDaCompra') && (
        <p className="integration-note">
          Se a conexão cair, manteremos o rascunho neste aparelho para você tentar novamente.
        </p>
      )}
      {soldHere.length > 0 && (
        <section className="review-correction">
          <p className="modal-copy">
            {soldHere.join(' e ')} {soldHere.length === 1 ? 'já foi vendido' : 'já foram vendidos'}{' '}
            por inteiro. O custo só entra como correção com justificativa e muda o resultado da
            venda.
          </p>
          <JustificationField
            value={justification}
            onChange={onJustification}
            error={submitted ? justificationProblem : undefined}
          />
        </section>
      )}
      <div className="form-footer">
        <Button variant="ghost" onClick={onBack}>
          Voltar e editar
        </Button>
        <Button icon={<Check aria-hidden="true" />} onClick={requestSave} disabled={saving}>
          {saving ? 'Salvando...' : 'Salvar compra'}
        </Button>
      </div>
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Os itens não fecham com o total"
      >
        {difference !== null && (
          <>
            <p className="modal-copy">
              {difference > 0
                ? `Faltam ${money(difference)} para os itens chegarem ao ${totalLabel}.`
                : `Os itens passam o ${totalLabel} em ${money(-difference)}.`}
            </p>
            <p className="support-copy">
              Soma dos itens: {money(total)} · Total informado: {money(noteTotal)}. Só os itens
              entram no custo dos lotes.
            </p>
            <div className="modal__actions">
              <Button
                variant="ghost"
                onClick={() => {
                  setConfirmOpen(false)
                  onBack()
                }}
              >
                Voltar e ajustar os itens
              </Button>
              <Button
                icon={<Check aria-hidden="true" />}
                onClick={() => {
                  setConfirmOpen(false)
                  onSave()
                }}
              >
                Salvar mesmo assim
              </Button>
            </div>
          </>
        )}
      </Modal>
    </>
  )
}

function Success({
  hasPhoto,
  items,
  purchaseDate,
  onRestart,
  onDone,
}: {
  hasPhoto: boolean
  items: Item[]
  purchaseDate: string
  onRestart: () => void
  onDone: () => void
}) {
  const postings = items.flatMap(postingsOf)
  const total = postings.reduce((sum, posting) => sum + posting.value, 0)
  const destinations = Array.from(new Set(postings.map((posting) => posting.destination)))
  const recurring = recursoLigado('recorrencia') ? items.filter((item) => item.recurring) : []
  const summary: ReactNode[] = recurring.map((item) => (
    <div key={item.id}>
      <CalendarClock aria-hidden="true" />
      <span>
        <small>
          {item.description || 'Item'} · {item.periodicity}
        </small>
        <strong>Próximo previsto em {isoToBr(nextDateOf(item, purchaseDate))}</strong>
      </span>
    </div>
  ))
  return (
    <motion.section
      className="purchase-success"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
    >
      <span>
        <Check aria-hidden="true" />
      </span>
      <div className="eyebrow">COMPRA SALVA</div>
      <h2>Tudo certo por aqui</h2>
      <p>
        O custo de <strong>{money(total)}</strong> já entrou em {destinations.join(' e ')}.
        {hasPhoto ? ' A nota está guardada com segurança.' : ''}
      </p>
      {summary.length > 0 && <div className="success-summary">{summary}</div>}
      <div className="success-actions">
        <Button icon={<Plus aria-hidden="true" />} onClick={onRestart}>
          Registrar outra
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Ver lançamentos
        </Button>
      </div>
    </motion.section>
  )
}
