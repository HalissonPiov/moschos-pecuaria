/*
 * Resumo da propriedade (pacote 9, RF30): totais vindos de GET /summary, registros do
 * Rebanho e cotação de referência (pacote 8).
 *
 * Vencimentos e "Marcar como pago" (A2), "A confirmar" e gastos previstos (A6) vêm do resumo.
 * Oculto até o pacote: "Simular venda" (A10). A evolução do custo mensal não tem requisito.
 * Parâmetro de URL: ?nova=<n> mostra o aviso de propriedade recém-cadastrada.
 */
import { CowIcon } from '@/features/herd/components/CattleIcons'
import { useEffect, useState, type CSSProperties } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  AlertTriangle,
  ArrowRight,
  Beef,
  Camera,
  CircleHelp,
  Package,
  Scale,
  Syringe,
  TrendingUp,
  WalletCards,
  Wheat,
} from 'lucide-react'
import { motion } from 'motion/react'
import AppShell from '@/shared/layout/AppShell'
import { Button, Modal, StateView, Toast } from '@/shared/ui/UI'
import { money, round2, type RecordStatus } from '@/shared/demo/data'
import type { ResumoApi, StatusRegistro } from '@/shared/api/contracts'
import { recursoLigado } from '@/shared/config/recursos'
import { propertyNotFoundCopy, useActiveProperty } from '@/shared/routing/navigation'
import { CalculationContent, ReferenceQuote, StatusBadge } from '@/shared/ui/BusinessRules'
import { useSessao } from '@/features/auth/session'
import { obterResumo } from '@/features/dashboard/api'
import { nomeDoMes, primeiroNome, saudacao } from '@/features/dashboard/model'
import { listarRegistros, type Registro } from '@/features/herd/api'
import { hojeIso, isoParaBr, paraLivestockRecord } from '@/features/herd/model'
import { alterarPagamento } from '@/features/costs/api'
import { ApiError } from '@/shared/api/client'
import { useCotacaoDeReferencia } from '@/features/market/model'
import { AggregateMarginNote } from '@/features/sales/pages/SalesPage'

const statusOrder: [RecordStatus, string][] = [
  ['Em produção', 'production'],
  ['Pronto para venda', 'ready'],
  ['Parcialmente vendido', 'partial'],
  ['Vendido', 'sold'],
  ['Encerrado', 'closed'],
]

/** Ícone pelas categorias sugeridas (RF11); as criadas pelo produtor usam o padrão. */
const categoryIcons: Record<string, typeof Wheat> = {
  Alimentação: Wheat,
  Suplementos: Package,
  Sanidade: Syringe,
}

/** Status da tela → status da API. */
const statusDaApi: Record<RecordStatus, StatusRegistro> = {
  'Em produção': 'em_producao',
  'Pronto para venda': 'pronto_para_venda',
  'Parcialmente vendido': 'parcialmente_vendido',
  Vendido: 'vendido',
  Encerrado: 'encerrado',
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

/**
 * O miolo da rosca cresce com o texto do total (o anel mantém 30 px): o valor nunca encosta na borda.
 * Largura estimada do número a 21 px (≈ 9,2 px por caractere); o miolo precisa caber o texto mais a
 * linha "Total" acima dele, por isso entra a corda do círculo a ±20 px do centro.
 */
function donutSize(text: string) {
  const largura = text.length * 9.2 + 20
  const miolo = Math.min(200, Math.max(112, Math.ceil(Math.hypot(largura, 40))))
  return { '--donut-inner': `${miolo}px`, '--donut-size': `${miolo + 60}px` } as CSSProperties
}

const donutColors = ['var(--green-dark)', 'var(--green)', 'var(--sand)', '#bec9b9']

export default function DashboardPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { base, property, id, found } = useActiveProperty()
  const { usuario } = useSessao()
  const [helpOpen, setHelpOpen] = useState(false)
  const [paying, setPaying] = useState<number | null>(null)
  // ?nova=<n>: chegou do cadastro de propriedade, que criou n categorias sugeridas (RF11).
  const createdCategories = Number(params.get('nova'))
  const [toast, setToast] = useState<string | null>(
    createdCategories > 0
      ? `Propriedade cadastrada. Criamos ${createdCategories} ${
          createdCategories === 1 ? 'categoria' : 'categorias'
        } de custo para você começar.`
      : null,
  )
  const [load, setLoad] = useState<'loading' | 'error' | 'ready'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [resumo, setResumo] = useState<ResumoApi | null>(null)
  const [registros, setRegistros] = useState<Registro[]>([])
  const { referencia } = useCotacaoDeReferencia(id)
  const quote = referencia?.cotacao ?? null

  useEffect(() => {
    if (!found) return
    let active = true
    setLoad('loading')
    Promise.all([obterResumo(id), listarRegistros(id)])
      .then(([dados, lista]) => {
        if (!active) return
        setResumo(dados)
        setRegistros(lista)
        setLoad('ready')
      })
      .catch(() => active && setLoad('error'))
    return () => {
      active = false
    }
  }, [id, found, attempt])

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

  // Registros ativos, como no Rebanho; os inativos não entram no Resumo.
  const records = registros.filter((registro) => registro.ativo).map((registro) => paraLivestockRecord(registro, id))
  const withBalance = records.filter((record) => record.balance > 0)
  const lotsStillSelling = records.filter((record) => record.hasSale && record.balance > 0)
  const visibleState = load === 'ready' ? (records.length ? null : 'empty') : load
  const agora = new Date()
  const todayLabel = agora
    .toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
    .toUpperCase()
  const nome = primeiroNome(usuario?.nome)

  // Custo por categoria (sem a aquisição) dos registros com animais, vindo da API (RF18).
  const sortedCategories: [string, number][] = (resumo?.custos_por_categoria ?? []).map((linha) => [
    linha.categoria,
    Number(linha.valor),
  ])
  const confirmedTotal = round2(sortedCategories.reduce((total, [, value]) => total + value, 0))
  const donutRows: [string, number][] = [
    ...sortedCategories.slice(0, 3),
    ...(sortedCategories.length > 3
      ? [['Outras', sortedCategories.slice(3).reduce((t, [, v]) => t + v, 0)] as [string, number]]
      : []),
  ]
  let cursor = 0
  const donutGradient = confirmedTotal
    ? `conic-gradient(${donutRows
        .map(([, value], index) => {
          const from = cursor
          cursor += (value / confirmedTotal) * 100
          return `${donutColors[index]} ${from.toFixed(2)}% ${cursor.toFixed(2)}%`
        })
        .join(', ')})`
    : undefined

  const monthTotal = Number(resumo?.custos_do_mes.total ?? 0)
  const monthCount = resumo?.custos_do_mes.quantidade ?? 0
  const monthName = resumo ? nomeDoMes(resumo.custos_do_mes.inicio) : ''
  const netMargin = resumo?.margem_liquida == null ? null : Number(resumo.margem_liquida)

  // RF15 (A2): marca como pago com a data de hoje e recarrega o Resumo.
  async function pagar(custoId: number) {
    setPaying(custoId)
    try {
      await alterarPagamento(id, custoId, { situacao: 'pago', data_pagamento: hojeIso() })
      setToast('Conta marcada como paga. O custo acumulado não mudou.')
      setAttempt((atual) => atual + 1)
    } catch (erro) {
      setToast(erro instanceof ApiError ? erro.message : 'Não foi possível registrar o pagamento.')
    } finally {
      setPaying(null)
    }
  }

  // RF14 (A6): previstos que chegaram à data e os dos próximos 30 dias, da API.
  const previstos = resumo?.previstos ?? []
  const toConfirm = previstos.filter((item) => item.a_confirmar).length
  const upcoming = previstos.filter((item) => !item.a_confirmar)
  const upcomingTotal = round2(upcoming.reduce((total, item) => total + Number(item.valor), 0))

  return (
    <AppShell>
      {visibleState ? (
        <>
          {/* T9: a página continua com um título principal quando só mostra o estado. */}
          <h1 className="sr-only">Resumo da {property.name}</h1>
          <StateView
            type={visibleState}
            title={
              visibleState === 'empty'
                ? 'Ainda não há lotes nesta propriedade'
                : visibleState === 'loading'
                  ? 'Montando o resumo'
                  : undefined
            }
            text={
              visibleState === 'empty'
                ? 'Cadastre o primeiro lote para ver cabeças, custos e margens no Resumo.'
                : undefined
            }
            actionLabel={visibleState === 'empty' ? 'Cadastrar lote' : undefined}
            onAction={() =>
              visibleState === 'empty'
                ? navigate(`${base}/rebanho/novo`)
                : setAttempt((atual) => atual + 1)
            }
          />
        </>
      ) : resumo ? (
        <motion.div
          className="dashboard"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <header className="dashboard__heading">
            <div>
              <span className="eyebrow">{todayLabel}</span>
              <h1>
                {saudacao(agora)}
                {nome ? `, ${nome}` : ''}.
              </h1>
              <p>Veja como está a {property.name} hoje.</p>
            </div>
            {quote && (
              <div className="market-pill">
                <span>
                  <TrendingUp aria-hidden="true" /> {quote.category} · {quote.market}
                </span>
                <strong>
                  {money(quote.value)} <small>/ @</small>
                </strong>
                <em>
                  registrada em {quote.date.slice(0, 5)},{' '}
                  {quote.age === 0 ? 'hoje' : quote.age === 1 ? 'há 1 dia' : `há ${quote.age} dias`} ·{' '}
                  {quote.source}
                </em>
              </div>
            )}
          </header>
          {referencia && <ReferenceQuote quote={quote} market={referencia.praca} />}

          <section className="metrics" aria-label="Indicadores principais">
            <Metric
              icon={<Beef aria-hidden="true" />}
              label="Cabeças em estoque"
              value={String(resumo.cabecas_em_estoque)}
              note={`em ${resumo.registros_com_saldo} ${
                resumo.registros_com_saldo === 1 ? 'lote ou animal' : 'lotes e animais'
              } com saldo`}
            />
            <Metric
              icon={<WalletCards aria-hidden="true" />}
              label="Custos do mês"
              value={money(monthTotal)}
              note={`lançados em ${monthName} · ${monthCount} ${monthCount === 1 ? 'lançamento' : 'lançamentos'}`}
            />
            <Metric
              icon={<Scale aria-hidden="true" />}
              label="Custo acumulado"
              value={money(Number(resumo.custo_acumulado))}
              note="dos lotes com animais · aquisição + custos lançados"
            />
            {netMargin === null ? (
              <Metric
                icon={<TrendingUp aria-hidden="true" />}
                label="Margem líquida das vendas"
                value="—"
                note="sem vendas ainda"
              />
            ) : (
              <Metric
                icon={<TrendingUp aria-hidden="true" />}
                label="Margem líquida das vendas"
                value={money(Math.abs(netMargin))}
                sign={netMargin < 0 ? '−' : '+'}
                positive={netMargin >= 0}
                onHelp={() => setHelpOpen(true)}
              >
                <AggregateMarginNote records={lotsStillSelling} onHelp={() => setHelpOpen(true)} />
              </Metric>
            )}
          </section>

          <section className="dashboard-status-panel">
            <div className="panel__heading">
              <div>
                <span className="eyebrow">REBANHO</span>
                <h2>Lotes por status</h2>
              </div>
            </div>
            <div className="status-segments">
              {statusOrder.map(([status, tone]) => {
                const count = resumo.registros_por_status[statusDaApi[status]] ?? 0
                return (
                  <button
                    key={status}
                    className={`status-segment status-segment--${tone}`}
                    style={{ flexGrow: Math.max(1, count) }}
                    aria-label={`${count} ${count === 1 ? 'registro' : 'registros'} em ${status}. Ver no Rebanho`}
                    onClick={() => navigate(`${base}/rebanho?status=${encodeURIComponent(status)}`)}
                  >
                    <strong>{count}</strong>
                    <StatusBadge status={status} />
                  </button>
                )
              })}
            </div>
          </section>

          <div className="dashboard-operational-grid">
            <section className="panel lot-cost-list">
              <div className="panel__heading">
                <div>
                  <span className="eyebrow">{quote ? 'COMPARATIVO COM A COTAÇÃO' : 'LOTES COM ANIMAIS'}</span>
                  <h2>Custo por lote</h2>
                </div>
              </div>
              {withBalance.length === 0 && (
                <p className="dashboard-note">Nenhum lote ou animal com saldo agora.</p>
              )}
              {withBalance.map((record) => {
                // RF27 e RN28: cotação de referência menos o equilíbrio do saldo, calculada na API.
                const diff = quote ? record.quoteDifference : null
                const loss = diff !== null && diff < 0
                return (
                  <button key={record.slug} onClick={() => navigate(`${base}/rebanho/${record.slug}`)}>
                    <p>
                      <strong>{record.name}</strong>
                      <small>
                        Acumulado {money(record.accumulatedCost)} · {money(record.costPerHead)} por
                        cabeça
                      </small>
                    </p>
                    <span className={loss ? 'cost-alert' : ''}>
                      {loss && <AlertTriangle aria-hidden="true" />}
                      {record.breakEven !== null ? `${money(record.breakEven)} / @` : '—'}
                      <small>
                        {record.breakEven === null
                          ? 'Informe o peso para ver o equilíbrio'
                          : diff === null || !quote
                            ? 'Ponto de equilíbrio do saldo'
                            : loss
                              ? `${money(Math.abs(diff))} / @ acima da cotação de ${money(quote.value)} / @: vender agora dá prejuízo`
                              : `Equilíbrio ${money(diff)} / @ abaixo da cotação de referência`}
                      </small>
                    </span>
                  </button>
                )
              })}
            </section>
            <section className="panel due-soon-list">
              <div className="panel__heading">
                <div>
                  <span className="eyebrow">AVISO DE {plural(resumo.dias_de_aviso, 'DIA', 'DIAS')}</span>
                  <h2>Próximos vencimentos</h2>
                </div>
                <button className="text-link" onClick={() => navigate(`${base}/custos?aba=pagar`)}>
                  Ver tudo
                </button>
              </div>
              {resumo.vencimentos.length ? (
                resumo.vencimentos.map((conta) => {
                  const dias = conta.dias_para_vencer
                  const vencida = dias < 0
                  const valor = money(Number(conta.valor))
                  const data = isoParaBr(conta.data_vencimento).slice(0, 5)
                  return (
                    <div className={vencida ? 'overdue' : ''} key={conta.custo_id}>
                      <p>
                        <strong>
                          {vencida && <AlertTriangle aria-hidden="true" />}
                          {conta.descricao} · {conta.registro}
                        </strong>
                        <small>
                          {vencida
                            ? `Vencida em ${data}, há ${plural(-dias, 'dia', 'dias')} · ${valor}`
                            : dias === 0
                              ? `Vence hoje · ${valor}`
                              : `Vence em ${data} · ${valor}`}
                        </small>
                      </p>
                      <Button
                        variant="secondary"
                        disabled={paying === conta.custo_id}
                        onClick={() => void pagar(conta.custo_id)}
                      >
                        {paying === conta.custo_id ? 'Salvando…' : 'Marcar como pago'}
                      </Button>
                    </div>
                  )
                })
              ) : (
                <p className="dashboard-note">
                  Nenhuma conta vence nos próximos {plural(resumo.dias_de_aviso, 'dia', 'dias')}.
                </p>
              )}
            </section>
          </div>

          {recursoLigado('custosPrevistos') && toConfirm > 0 && (
            <section className="confirm-banner">
              <div className="confirm-banner__number">{toConfirm}</div>
              <div>
                <span className="eyebrow">A CONFIRMAR</span>
                <h2>
                  {toConfirm === 1
                    ? 'Tem gasto previsto esperando você'
                    : `Tem ${toConfirm} gastos previstos esperando você`}
                </h2>
                <p>Confira se aconteceu e informe o valor final. Só depois ele entra no custo.</p>
              </div>
              <Button variant="secondary" onClick={() => navigate(`${base}/custos?aba=confirmar`)}>
                Revisar lançamentos <ArrowRight aria-hidden="true" />
              </Button>
            </section>
          )}

          <div
            className={`dashboard-grid ${
              recursoLigado('custosPrevistos') || recursoLigado('evolucaoDoCustoMensal')
                ? ''
                : 'dashboard-grid--duas'
            }`}
          >
          {recursoLigado('custosPrevistos') && (
            <section className="panel expenses-panel">
              <div className="panel__heading">
                <div>
                  <span className="eyebrow">PRÓXIMOS 30 DIAS · NÃO ENTRAM NO CUSTO</span>
                  <h2>Gastos previstos</h2>
                </div>
                <button
                  className="text-link"
                  onClick={() =>
                    navigate(
                      `${base}/custos?aba=${recursoLigado('projecaoDeSaidas') ? 'projecao' : 'confirmar'}`,
                    )
                  }
                >
                  Ver todos
                </button>
              </div>
              {upcoming.length ? (
                <>
                  <div className="expense-list">
                    {upcoming.map((item, index) => {
                      const Icon = categoryIcons[item.categoria] ?? Wheat
                      return (
                        <motion.div
                          className="expense-row"
                          key={item.custo_id}
                          initial={{ opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.08 * index }}
                        >
                          <time dateTime={item.data_prevista}>
                            {isoParaBr(item.data_prevista).slice(0, 5)}
                          </time>
                          <Icon aria-hidden="true" />
                          <div>
                            <strong>{item.descricao}</strong>
                            <span>
                              {item.categoria} · {item.registro}
                            </span>
                          </div>
                          <b>{money(Number(item.valor))}</b>
                        </motion.div>
                      )
                    })}
                  </div>
                  <div className="expense-total">
                    <span>Total previsto</span>
                    <strong>{money(upcomingTotal)}</strong>
                  </div>
                </>
              ) : (
                <p className="dashboard-note">Nenhum gasto previsto para os próximos 30 dias.</p>
              )}
            </section>
          )}
          {recursoLigado('evolucaoDoCustoMensal') && (
            <section className="panel chart-panel">
              <div className="panel__heading">
                <div>
                  <span className="eyebrow">ÚLTIMOS 6 MESES</span>
                  <h2>Evolução do custo mensal</h2>
                </div>
                <div className="chart-legend">
                  <i /> Confirmado <i /> Previsto
                </div>
              </div>
              <div className="line-chart">
                <div className="chart-y">
                  <span>20 mil</span>
                  <span>10 mil</span>
                  <span>0</span>
                </div>
                <svg
                  viewBox="0 0 760 190"
                  role="img"
                  aria-label="O custo mensal confirmado cresceu de maio a outubro"
                >
                  <path className="chart-gridline" d="M0 20H760M0 92H760M0 164H760" />
                  <path
                    className="chart-area"
                    d="M0 138 C70 124 90 132 145 108 S235 112 300 78 S395 90 455 58 S550 85 610 47 S700 55 760 28 V164 H0Z"
                  />
                  <path
                    className="chart-line"
                    d="M0 138 C70 124 90 132 145 108 S235 112 300 78 S395 90 455 58 S550 85 610 47 S700 55 760 28"
                  />
                  <path className="chart-predicted" d="M610 47 C675 42 720 32 760 28" />
                  {[
                    ['0', '138'],
                    ['145', '108'],
                    ['300', '78'],
                    ['455', '58'],
                    ['610', '47'],
                    ['760', '28'],
                  ].map(([cx, cy]) => (
                    <circle key={cx} cx={cx} cy={cy} r="5" />
                  ))}
                </svg>
                <div className="chart-x">
                  <span>Mai</span>
                  <span>Jun</span>
                  <span>Jul</span>
                  <span>Ago</span>
                  <span>Set</span>
                  <span>Out</span>
                </div>
              </div>
            </section>
          )}
            <section className="panel donut-panel">
              <div className="panel__heading">
                <div>
                  <span className="eyebrow">LOTES COM ANIMAIS · SEM A AQUISIÇÃO</span>
                  <h2>Custo confirmado por categoria</h2>
                </div>
              </div>
              <div className="donut-layout">
                <div
                  className="donut"
                  style={{ ...(donutGradient ? { background: donutGradient } : {}), ...donutSize(money(confirmedTotal)) }}
                  role="img"
                  aria-label={`${money(confirmedTotal)} em custos confirmados, por categoria`}
                >
                  <div>
                    <span>Total</span>
                    <strong>{money(confirmedTotal)}</strong>
                  </div>
                </div>
                <ul>
                  {donutRows.length === 0 && <li>Nenhum custo lançado nos lotes com animais.</li>}
                  {donutRows.map(([category, value], index) => (
                    <li key={category}>
                      <i className="dot" style={{ background: donutColors[index] }} aria-hidden="true" />
                      <span>
                        {category} · <span className="donut-amount">{money(value)}</span>
                      </span>
                      <strong>{Math.round((value / confirmedTotal) * 100)}%</strong>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>

          <section className="quick-actions">
            <div>
              <span className="eyebrow">FAÇA AGORA</span>
              <h2>Atalhos do dia a dia</h2>
            </div>
            <div className="quick-actions__buttons">
              <button onClick={() => navigate(`${base}/custos/nova-compra`)}>
                <Camera />
                <span>
                  <strong>Registrar compra</strong>
                  <small>Fotografe a nota em papel</small>
                </span>
                <ArrowRight />
              </button>
              <button onClick={() => navigate(`${base}/rebanho/novo`)}>
                <CowIcon />
                <span>
                  <strong>Novo lote</strong>
                  <small>Comece um novo acompanhamento</small>
                </span>
                <ArrowRight />
              </button>
              {recursoLigado('simuladorDeVenda') && (
                <button onClick={() => navigate(`${base}/vendas?aba=simulador`)}>
                  <TrendingUp />
                  <span>
                    <strong>Simular venda</strong>
                    <small>Veja quanto pode sobrar</small>
                  </span>
                  <ArrowRight />
                </button>
              )}
            </div>
          </section>
        </motion.div>
      ) : null}

      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Como calculamos">
        <CalculationContent />
      </Modal>
      <Toast message={toast} onClose={() => setToast(null)} />
    </AppShell>
  )
}

function Metric({
  icon,
  label,
  value,
  note,
  sign,
  positive,
  onHelp,
  children,
}: {
  icon: React.ReactNode
  label: string
  value: string
  note?: string
  sign?: string
  positive?: boolean
  onHelp?: () => void
  children?: React.ReactNode
}) {
  const isMoney = value.startsWith('R$ ')
  return (
    <article className={`metric ${positive ? 'metric--positive' : ''}`}>
      <div className="metric__top">
        <span>
          {icon}
          {label}
        </span>
        {onHelp && (
          <button className="icon-button" onClick={onHelp} aria-label="Como calculamos a margem">
            <CircleHelp aria-hidden="true" />
          </button>
        )}
      </div>
      <strong className="metric__value">
        {sign && <b>{sign}</b>}
        {isMoney ? (
          <>
            <i>R$</i> {value.slice(3)}
          </>
        ) : (
          value
        )}
      </strong>
      {children ?? <small>{note}</small>}
    </article>
  )
}
