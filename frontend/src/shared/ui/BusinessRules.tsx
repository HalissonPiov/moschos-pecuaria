import { useId, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CircleDot,
  CircleHelp,
  LockKeyhole,
  PackageCheck,
  RotateCcw,
  Sprout,
  TrendingUp,
} from 'lucide-react'
import type { LivestockRecord, RecordStatus } from '@/shared/demo/data'
import { isQuoteStale, money, QUOTE_STALE_DAYS, referenceQuote, round2 } from '@/shared/demo/data'
import { useActiveProperty } from '@/shared/routing/navigation'
import { Button, Field, Modal, Toast } from '@/shared/ui/UI'

const statusConfig = {
  'Em produção': { icon: Sprout, tone: 'production' },
  'Pronto para venda': { icon: PackageCheck, tone: 'ready' },
  'Parcialmente vendido': { icon: CircleDot, tone: 'partial' },
  Vendido: { icon: CheckCircle2, tone: 'sold' },
  Encerrado: { icon: Ban, tone: 'closed' },
} satisfies Record<RecordStatus, { icon: typeof Sprout; tone: string }>

export function StatusBadge({ status }: { status: RecordStatus }) {
  const { icon: Icon, tone } = statusConfig[status]
  return (
    <span className={`status-badge status-badge--${tone}`}>
      <Icon aria-hidden="true" />
      {status}
    </span>
  )
}

export function StatusAction({
  status,
  kind = 'Lote',
  onChange,
  prominent = false,
}: {
  status: RecordStatus
  /** Botão de destaque (primário e maior), para o cartão principal do lote. */
  prominent?: boolean
  /** Define o sujeito do aviso: "Lote …" ou "Animal …". */
  kind?: 'Lote' | 'Individual'
  /**
   * Sem onChange, o componente guarda o status localmente e avisa com um toast.
   * Se onChange devolver false (ou uma promessa de false), a troca falhou e não há aviso.
   */
  onChange?: (next: RecordStatus) => void | boolean | Promise<boolean>
}) {
  const [localStatus, setLocalStatus] = useState<RecordStatus>(status)
  const [toast, setToast] = useState<string | null>(null)
  const current = onChange ? status : localStatus
  if (current !== 'Em produção' && current !== 'Pronto para venda') {
    return (
      <p className="status-explainer">
        Este status é automático e muda conforme as vendas ou baixas.
      </p>
    )
  }
  const next: RecordStatus = current === 'Em produção' ? 'Pronto para venda' : 'Em produção'
  return (
    <div className={`status-action${prominent ? ' status-action--prominent' : ''}`}>
      {!onChange && <StatusBadge status={current} />}
      <Button
        variant={prominent ? 'primary' : 'secondary'}
        onClick={async () => {
          if (onChange) {
            if ((await onChange(next)) === false) return
          } else setLocalStatus(next)
          setToast(
            next === 'Pronto para venda'
              ? `${kind === 'Individual' ? 'Animal marcado' : 'Lote marcado'} como pronto para venda.`
              : `${kind === 'Individual' ? 'Animal voltou' : 'Lote voltou'} para em produção.`,
          )
        }}
      >
        {current === 'Em produção' ? 'Marcar como pronto para venda' : 'Voltar para em produção'}
      </Button>
      <small>Os status de venda e encerramento são definidos automaticamente.</small>
      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}

export function CalculationContent() {
  return (
    <div className="calculation-help">
      <p>O custo acompanha os animais que ainda estão no lote e usa somente valores confirmados.</p>
      <ol>
        <li>
          <span>1</span>
          <div>
            <strong>Atualizamos o custo por cabeça</strong>
            <p>
              Um lote de 10 cabeças gastou R$ 5.000,00. Você vendeu 3: cada cabeça custou R$ 500,00,
              então R$ 1.500,00 saíram com a venda. Depois você gastou mais R$ 700,00. Agora sobram
              R$ 4.200,00 para 7 cabeças: R$ 600,00 por cabeça.
            </p>
          </div>
        </li>
        <li>
          <span>2</span>
          <div>
            <strong>Calculamos as arrobas</strong>
            <p>
              Uma arroba equivale a 15 kg de carcaça. Quando há peso vivo, usamos: peso vivo ×
              rendimento de carcaça ÷ 15. O padrão da Fazenda da Baixada é 50%.
            </p>
          </div>
        </li>
        <li>
          <span>3</span>
          <div>
            <strong>Encontramos o ponto de equilíbrio</strong>
            <p>
              Somamos o custo por arroba às despesas de venda por arroba. Esse é o valor mínimo em
              R$ / @ para não ter prejuízo sobre custos diretos.
            </p>
          </div>
        </li>
        <li>
          <span>4</span>
          <div>
            <strong>Separamos previsto de confirmado</strong>
            <p>
              Um gasto previsto pode mudar ou nem acontecer. Por isso, só entra no custo depois que
              você confirma.
            </p>
          </div>
        </li>
      </ol>
      <div className="help-note">
        <AlertTriangle /> A margem considera só os custos ligados ao lote. Custos gerais da
        propriedade (diesel, cercas, trator) ainda não entram, então a margem real tende a ser
        menor.
      </div>
    </div>
  )
}

export function CalculationHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Como calculamos">
      <CalculationContent />
    </Modal>
  )
}

export function MarginLabel({
  balance,
  hasSale,
  onHelp,
}: {
  balance?: number
  /**
   * Há venda não estornada no registro. "parcial" só aparece com venda E saldo > 0.
   * Se não for informado, mantém o comportamento antigo (só o saldo) — passe sempre.
   */
  hasSale?: boolean
  onHelp: () => void
}) {
  const withBalance = typeof balance === 'number' && balance > 0
  const partial = withBalance && (hasSale ?? true)
  return (
    <span className="margin-label">
      sobre custos diretos
      {partial ? <b>parcial</b> : null}
      <button
        type="button"
        className="icon-button"
        onClick={onHelp}
        aria-label="Abrir Como calculamos"
      >
        <CircleHelp aria-hidden="true" />
      </button>
      {partial ? (
        <small>
          {balance === 1
            ? 'Ainda há 1 animal no lote. A margem final depende das próximas vendas.'
            : `Ainda há ${balance} animais no lote. A margem final depende das próximas vendas.`}
        </small>
      ) : null}
    </span>
  )
}

export type QuoteInfo = {
  category: string
  market: string
  value: number
  /** dd/mm/aaaa */
  date: string
  /** Dias desde a data da cotação. */
  age: number
  source: string
  /** RN27: mais de 7 dias. Sem o campo, vale a regra local. */
  stale?: boolean
}

export function ReferenceQuote({
  onRegister,
  quote = referenceQuote,
  market,
}: {
  /** Sem onRegister, o botão leva a /fazenda/:id/mercado?acao=registrar. */
  onRegister?: () => void
  /** null: nenhuma cotação registrada para a praça configurada (RN27). */
  quote?: QuoteInfo | null
  /** Praça configurada, para o estado sem cotação. */
  market?: string
}) {
  const navigate = useNavigate()
  const { base } = useActiveProperty()
  const register = onRegister ?? (() => navigate(`${base}/mercado?acao=registrar`))
  if (quote === null) {
    return (
      <article className="reference-quote">
        <div>
          <TrendingUp aria-hidden="true" />
          <span>
            <strong>Cotação de referência</strong>
            <small>
              Nenhuma cotação {market ? `de ${market} ` : ''}registrada. Registre a cotação da arroba
              para comparar com o ponto de equilíbrio dos seus lotes.
            </small>
          </span>
        </div>
        <div className="quote-stale">
          <AlertTriangle aria-hidden="true" />
          <span>
            <strong>Sem cotação de referência</strong>
            <small>Os comparativos aparecem depois do primeiro registro.</small>
          </span>
          <button type="button" onClick={register}>
            Registrar cotação
          </button>
        </div>
      </article>
    )
  }
  const stale = quote.stale ?? isQuoteStale(quote.age)
  return (
    <article className="reference-quote">
      <div>
        <TrendingUp aria-hidden="true" />
        <span>
          <strong>Cotação de referência</strong>
          <small>
            {quote.category} · {quote.market} · {money(quote.value)} / @ · registrada em{' '}
            {quote.date}, {quote.age === 0 ? 'hoje' : quote.age === 1 ? 'há 1 dia' : `há ${quote.age} dias`}{' '}
            · fonte: {quote.source}
          </small>
        </span>
      </div>
      {stale ? (
        <div className="quote-stale">
          <AlertTriangle aria-hidden="true" />
          <span>
            <strong>Pode estar desatualizada</strong>
            <small>Esta cotação tem mais de {QUOTE_STALE_DAYS} dias.</small>
          </span>
          <button type="button" onClick={register}>
            Registrar cotação de hoje
          </button>
        </div>
      ) : null}
    </article>
  )
}

type QuoteHelpTopic = 'quote' | 'cost' | 'breakEven' | 'status'

type QuoteHelp = {
  name: string
  summary: string
  steps: { title: string; text: string }[]
  example: string
  note?: string
}

/** Explicações do comparativo com a cotação (RF27, RN24, RN25, RN28): texto claro e um exemplo. */
const QUOTE_HELP: Record<QuoteHelpTopic, QuoteHelp> = {
  quote: {
    name: 'Cotação de referência',
    summary:
      'É o preço da arroba no mercado hoje. Usamos a cotação mais recente que você registrou em Mercado, para a praça configurada na propriedade.',
    steps: [
      {
        title: 'Você registra',
        text: 'Em Mercado, informe o preço da arroba da sua região, por exemplo o boi gordo em Minas Gerais.',
      },
      {
        title: 'Usamos a mais recente',
        text: `A última cotação registrada vira a referência dos comparativos. Com mais de ${QUOTE_STALE_DAYS} dias, avisamos que ela pode estar desatualizada.`,
      },
      {
        title: 'Comparamos com o seu custo',
        text: 'O valor fica ao lado do ponto de equilíbrio para mostrar se vender agora compensa.',
      },
    ],
    example:
      'Hoje você registrou a arroba de Minas Gerais a R$ 310,00. Esse é o valor de referência de todos os seus lotes, até você registrar outro.',
  },
  cost: {
    name: 'Custo por arroba',
    summary:
      'É quanto o lote custou, em média, para cada arroba que ainda tem no pasto. Conta só o que ainda não saiu com vendas.',
    steps: [
      {
        title: 'Pegamos o custo do saldo',
        text: 'O custo acumulado (aquisição e custos confirmados) menos o que já saiu com as vendas.',
      },
      {
        title: 'Estimamos as arrobas',
        text: 'Peso atual dos animais (última pesagem ou peso inicial) × rendimento de carcaça ÷ 15. O padrão é 50%.',
      },
      { title: 'Dividimos um pelo outro', text: 'Custo do saldo ÷ arrobas estimadas.' },
    ],
    example:
      'Lote de 10 bois, R$ 40.000,00 de custo e 480 kg cada. São 4.800 kg × 50% = 2.400 kg de carcaça ÷ 15 = 160 @. Então R$ 40.000,00 ÷ 160 @ = R$ 250,00 por arroba.',
  },
  breakEven: {
    name: 'Ponto de equilíbrio do saldo',
    summary:
      'É o menor preço de arroba que você pode aceitar sem ter prejuízo sobre os custos diretos do lote.',
    steps: [
      {
        title: 'Partimos do custo por arroba',
        text: 'É o mesmo valor do quadro ao lado.',
      },
      {
        title: 'Somamos as despesas de venda',
        text: 'Frete, comissão e taxas por arroba. O saldo ainda não foi vendido, então essas despesas não entram aqui: o equilíbrio do saldo é igual ao custo por arroba. Na venda registrada, elas entram.',
      },
    ],
    example:
      'O custo por arroba é R$ 250,00. Ao vender, você paga R$ 800,00 de frete e comissão pelas 160 @ (R$ 5,00 por @). O equilíbrio dessa venda sobe para R$ 255,00: abaixo disso, você perde dinheiro.',
  },
  status: {
    name: 'Cotação contra o ponto de equilíbrio',
    summary:
      'Compara a cotação de referência com o seu ponto de equilíbrio. A diferença é a folga, por arroba, que o mercado paga sobre o seu custo.',
    steps: [
      {
        title: 'Calculamos a diferença',
        text: 'Cotação de referência menos o ponto de equilíbrio do saldo.',
      },
      {
        title: 'Mostramos o resultado',
        text: 'Acima: vender hoje dá lucro sobre os custos diretos. Abaixo: vender hoje dá prejuízo. Igual: não há lucro nem prejuízo.',
      },
    ],
    example:
      'Cotação de R$ 310,00 e equilíbrio de R$ 250,00: a cotação está R$ 60,00 / @ acima. Com 160 @ no saldo, a folga estimada é de R$ 9.600,00 (60 × 160). Se a cotação fosse R$ 230,00, ficaria R$ 20,00 / @ abaixo, um prejuízo de R$ 3.200,00.',
    note: 'A comparação considera só os custos ligados ao lote. Custos gerais da propriedade ainda não entram.',
  },
}

export function QuoteHelpContent({ topic }: { topic: QuoteHelpTopic }) {
  const help = QUOTE_HELP[topic]
  return (
    <div className="calculation-help">
      <h3>{help.name}</h3>
      <p>{help.summary}</p>
      <ol>
        {help.steps.map((step, index) => (
          <li key={step.title}>
            <span>{index + 1}</span>
            <div>
              <strong>{step.title}</strong>
              <p>{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="help-example">
        <strong>Exemplo prático</strong>
        <p>{help.example}</p>
      </div>
      {help.note ? (
        <div className="help-note">
          <AlertTriangle /> {help.note}
        </div>
      ) : null}
    </div>
  )
}

function QuoteHelpButton({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="icon-button quote-help-button"
      aria-label={`Como calculamos: ${label}`}
      onClick={onOpen}
    >
      <CircleHelp aria-hidden="true" />
    </button>
  )
}

export function QuoteComparison({
  costPerArroba,
  breakEven,
  record,
  quoteValue = referenceQuote.value,
  breakEvenLabel = 'Ponto de equilíbrio',
}: {
  costPerArroba?: number | null
  breakEven?: number | null
  /** Usa costPerArroba e breakEven do registro. Registro sem saldo não mostra o comparativo. */
  record?: Pick<LivestockRecord, 'costPerArroba' | 'breakEven'>
  quoteValue?: number
  breakEvenLabel?: string
}) {
  const [helpTopic, setHelpTopic] = useState<QuoteHelpTopic | null>(null)
  const cost = record ? record.costPerArroba : costPerArroba
  const even = record ? record.breakEven : breakEven
  if (cost == null || even == null) return null
  const difference = round2(quoteValue - even)
  const tone = difference < 0 ? 'loss' : difference > 0 ? 'gain' : 'even'
  const Icon = tone === 'loss' ? AlertTriangle : tone === 'gain' ? TrendingUp : CircleDot
  return (
    <>
      <section className="quote-comparison" aria-label="Comparativo com a cotação de referência">
        <div>
          <span>
            Cotação de referência
            <QuoteHelpButton label="Cotação de referência" onOpen={() => setHelpTopic('quote')} />
          </span>
          <strong>{money(quoteValue)} / @</strong>
        </div>
        <div>
          <span>
            Custo por arroba
            <QuoteHelpButton label="Custo por arroba" onOpen={() => setHelpTopic('cost')} />
          </span>
          <strong>{money(cost)} / @</strong>
        </div>
        <div>
          <span>
            {breakEvenLabel}
            <QuoteHelpButton label={breakEvenLabel} onOpen={() => setHelpTopic('breakEven')} />
          </span>
          <strong>{money(even)} / @</strong>
        </div>
        <div className={`quote-${tone}`}>
          <Icon aria-hidden="true" />
          <span>
            <strong>
              {tone === 'loss'
                ? `${money(Math.abs(difference))} / @ abaixo`
                : tone === 'gain'
                  ? `${money(difference)} / @ acima`
                  : 'Empatada'}
            </strong>
            <small>
              {tone === 'loss'
                ? `A cotação está ${money(Math.abs(difference))} / @ abaixo do seu ponto de equilíbrio. Vender agora dá prejuízo.`
                : tone === 'gain'
                  ? `A cotação está ${money(difference)} / @ acima do seu ponto de equilíbrio.`
                  : 'A cotação está igual ao seu ponto de equilíbrio. Vender agora não dá lucro.'}
            </small>
          </span>
          <QuoteHelpButton label="status da cotação" onOpen={() => setHelpTopic('status')} />
        </div>
      </section>
    {/* Fora da seção: as regras de `.quote-comparison > div` pintariam o fundo do modal. */}
    <Modal open={helpTopic !== null} onClose={() => setHelpTopic(null)} title="Como calculamos">
      {helpTopic ? <QuoteHelpContent topic={helpTopic} /> : null}
    </Modal>
    </>
  )
}

/** RN05 (A13): a justificativa precisa explicar a correção. */
export const JUSTIFICATION_MIN = 10

export function justificationError(text: string) {
  return text.trim().length < JUSTIFICATION_MIN
    ? `Escreva pelo menos ${JUSTIFICATION_MIN} caracteres para justificar.`
    : undefined
}

/** Campo "Por que esta correção?" dos formulários de correção justificada (RN05, A13). */
export function JustificationField({
  value,
  onChange,
  error,
  name = 'justificativa',
}: {
  value: string
  onChange: (value: string) => void
  error?: string
  name?: string
}) {
  const fieldId = useId()
  const errorId = `${fieldId}-erro`
  const helpId = `${fieldId}-ajuda`
  return (
    <div className="textarea-field">
      <label htmlFor={fieldId}>
        <span>Por que esta correção?</span>
      </label>
      <textarea
        id={fieldId}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : helpId}
        placeholder={`Explique o motivo em pelo menos ${JUSTIFICATION_MIN} caracteres.`}
      />
      {error && (
        <small className="field__error" id={errorId}>
          {error}
        </small>
      )}
      <small className="support-copy" id={helpId}>
        A correção fica registrada com autor, data, justificativa e os valores de antes.
      </small>
    </div>
  )
}

/**
 * RN05: faixa do registro vendido por inteiro. Com a correção justificada (A13), oferece
 * corrigir e estornar; os formulários pedem a justificativa.
 */
export function SoldLockBanner({
  item = 'Lote',
  onCorrect,
  onReverse,
  hint,
}: {
  item?: string
  onCorrect?: () => void
  onReverse?: () => void
  hint?: string
}) {
  const actions = Boolean(onCorrect || onReverse)
  return (
    <section className="sold-lock">
      <LockKeyhole aria-hidden="true" />
      <div>
        <strong>{item} vendido. Os dados estão travados para manter o resultado correto.</strong>
        <small>
          {hint ??
            (actions
              ? 'Para mudar, use a correção com justificativa: ela fica registrada com os valores de antes.'
              : 'Custos e vendas ficam somente leitura.')}
        </small>
      </div>
      {onCorrect && (
        <Button variant="secondary" onClick={onCorrect}>
          Corrigir com justificativa
        </Button>
      )}
      {onReverse && (
        <Button variant="ghost" icon={<RotateCcw aria-hidden="true" />} onClick={onReverse}>
          Estornar com justificativa
        </Button>
      )}
    </section>
  )
}
