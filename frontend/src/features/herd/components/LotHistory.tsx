/*
 * Histórico do lote ou animal e atividade recente (A4, RF07): tudo vem da API, na ordem do mais
 * novo para o mais antigo. Reúne formação, entradas, baixas, custos, previstos pulados, vendas,
 * estornos, mudanças automáticas de status e correções justificadas.
 *
 * Parâmetros de URL: ?tipo= ?periodo=
 */
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CircleDot,
  Edit3,
  Filter,
  RotateCcw,
  SkipForward,
  TrendingUp,
  Wheat,
} from 'lucide-react'
import type { CorrecaoApi, CustoApi, MovimentacaoApi, VendaApi } from '@/shared/api/contracts'
import { money } from '@/shared/demo/data'
import { StateView } from '@/shared/ui/UI'
import { listarCustos } from '@/features/costs/api'
import { listarCorrecoes, listarVendas } from '@/features/sales/api'
import { listarMovimentacoes, type RegistroDetalhe } from '@/features/herd/api'
import { hojeIso, isoParaBr } from '@/features/herd/model'

export type HistoryEvent = {
  id: string
  type: string
  /** Data do acontecimento, AAAA-MM-DD: ordena e filtra. */
  iso: string
  date: string
  title: string
  text: string
  icon: typeof Wheat
  badge?: string
  /** Id da baixa que ainda pode ser estornada. */
  estornavel?: number
}

type Dados = {
  custos: CustoApi[]
  vendas: VendaApi[]
  movimentos: MovimentacaoApi[]
  correcoes: CorrecaoApi[]
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

export function montarEventos(registro: RegistroDetalhe, dados: Dados): HistoryEvent[] {
  const individual = registro.modo_registro === 'individual'
  const eventos: HistoryEvent[] = []
  const add = (evento: Omit<HistoryEvent, 'date'>) =>
    eventos.push({ ...evento, date: isoParaBr(evento.iso) })

  const entradas = dados.movimentos.filter((item) => item.tipo === 'entrada')
  const custoDasEntradas = entradas.reduce((total, item) => total + Number(item.custo_aquisicao), 0)
  const formacao = registro.cabecas_total - entradas.reduce((total, item) => total + item.quantidade, 0)
  const aquisicao = Number(registro.aquisicao) - custoDasEntradas
  if (formacao > 0) {
    add({
      id: 'formacao',
      type: 'Entradas',
      iso: registro.data_formacao,
      title: individual ? 'Animal cadastrado' : `Lote formado com ${formacao} animais`,
      text: aquisicao > 0 ? `Aquisição ${money(aquisicao)}` : 'Sem custo de aquisição',
      icon: ArrowUpRight,
    })
  }

  for (const mov of dados.movimentos) {
    const autor = mov.autor ? ` · lançado por ${mov.autor}` : ''
    if (mov.tipo === 'entrada') {
      add({
        id: `mov-${mov.id}`,
        type: 'Entradas',
        iso: mov.data_movimentacao,
        title: `Entrada de ${plural(mov.quantidade, 'animal', 'animais')}`,
        text:
          (Number(mov.custo_aquisicao) > 0 ? `Custo de aquisição ${money(Number(mov.custo_aquisicao))}` : 'Sem custo') +
          autor,
        icon: ArrowUpRight,
      })
      continue
    }
    const motivo = mov.tipo === 'baixa_morte' ? 'morte' : 'descarte'
    add({
      id: `mov-${mov.id}`,
      type: 'Baixas',
      iso: mov.data_movimentacao,
      title: `Baixa por ${motivo} · ${plural(mov.quantidade, 'animal', 'animais')}`,
      text:
        (mov.tipo === 'baixa_morte' && Number(mov.custo_perdido) > 0
          ? `Perda de ${money(Number(mov.custo_perdido))}, o custo segue no lote`
          : 'Custo mantido no lote') + autor,
      icon: ArrowDownLeft,
      badge: mov.estornada_em ? 'Estornada' : undefined,
      estornavel: mov.estornada_em ? undefined : mov.id,
    })
    if (mov.estornada_em) {
      add({
        id: `mov-${mov.id}-estorno`,
        type: 'Estornos',
        iso: mov.estornada_em.slice(0, 10),
        title: `Baixa de ${isoParaBr(mov.data_movimentacao)} estornada`,
        text: `${plural(mov.quantidade, 'animal voltou', 'animais voltaram')} ao saldo`,
        icon: RotateCcw,
      })
    }
  }

  for (const custo of dados.custos) {
    if (custo.natureza === 'previsto') {
      if (custo.situacao_previsto === 'pulado') {
        add({
          id: `custo-${custo.id}`,
          type: 'Previstos',
          iso: custo.data_compra,
          title: `${custo.descricao} · previsto de ${isoParaBr(custo.data_compra)} pulado`,
          text: 'Não entrou no custo',
          icon: SkipForward,
          badge: 'Pulado',
        })
      }
      continue
    }
    add({
      id: `custo-${custo.id}`,
      type: 'Custos',
      iso: custo.data_compra,
      title: `${custo.descricao} · ${money(Number(custo.valor))}`,
      text:
        `${custo.categoria}${custo.fornecedor ? ` · ${custo.fornecedor}` : ''}` +
        (custo.autor ? ` · lançado por ${custo.autor}` : ''),
      icon: Wheat,
      badge: custo.estornado_em ? 'Estornada' : undefined,
    })
    if (custo.estornado_em) {
      add({
        id: `custo-${custo.id}-estorno`,
        type: 'Estornos',
        iso: custo.estornado_em.slice(0, 10),
        title: `Custo "${custo.descricao}" estornado`,
        text: `${money(Number(custo.valor))} saiu do custo acumulado`,
        icon: RotateCcw,
      })
    }
  }

  for (const venda of dados.vendas) {
    add({
      id: `venda-${venda.id}`,
      type: 'Vendas',
      iso: venda.data_venda,
      title: `Venda de ${plural(venda.quantidade, 'animal', 'animais')}${venda.comprador ? ` · ${venda.comprador}` : ''}`,
      text:
        `Margem líquida sobre custos diretos: ${Number(venda.margem_liquida) >= 0 ? '+' : '−'} ${money(Math.abs(Number(venda.margem_liquida)))}` +
        (venda.autor ? ` · lançado por ${venda.autor}` : ''),
      icon: TrendingUp,
      badge: venda.estornada_em ? 'Estornada' : undefined,
    })
    if (venda.estornada_em) {
      add({
        id: `venda-${venda.id}-estorno`,
        type: 'Estornos',
        iso: venda.estornada_em.slice(0, 10),
        title: `Venda de ${isoParaBr(venda.data_venda)} estornada`,
        text: `${plural(venda.quantidade, 'animal voltou', 'animais voltaram')} ao saldo`,
        icon: RotateCcw,
      })
    } else {
      add({
        id: `venda-${venda.id}-status`,
        type: 'Status',
        iso: venda.data_venda,
        title: 'Status alterado automaticamente',
        text:
          venda.saldo_apos === 0
            ? 'Vendido: o saldo chegou a zero com a venda'
            : `Parcialmente vendido após a venda de ${plural(venda.quantidade, 'animal', 'animais')}`,
        icon: CircleDot,
      })
    }
  }

  const baixas = dados.movimentos.filter((item) => item.tipo !== 'entrada' && !item.estornada_em)
  if (registro.status === 'encerrado' && baixas.length > 0) {
    add({
      id: 'status-encerrado',
      type: 'Status',
      iso: baixas.map((item) => item.data_movimentacao).sort().at(-1) ?? registro.data_formacao,
      title: 'Status alterado automaticamente',
      text: 'Encerrado: todos os animais saíram por baixa, sem venda',
      icon: CircleDot,
    })
  }

  for (const correcao of dados.correcoes) {
    add({
      id: `correcao-${correcao.id}`,
      type: 'Correções',
      iso: correcao.criado_em.slice(0, 10),
      title: `Correção com justificativa · ${correcao.entidade === 'custo' ? 'custo' : 'venda'} (${
        correcao.acao === 'lancamento' ? 'lançamento' : correcao.acao === 'estorno' ? 'estorno' : 'edição'
      })`,
      text: `“${correcao.justificativa}”${correcao.autor ? ` · por ${correcao.autor}` : ''}`,
      icon: Edit3,
      badge: 'Correção',
    })
  }
  return eventos.sort((a, b) => b.iso.localeCompare(a.iso) || b.id.localeCompare(a.id))
}

type Carga = { estado: 'carregando' } | { estado: 'erro' } | { estado: 'pronto'; eventos: HistoryEvent[] }

/** Eventos do registro, buscados de novo quando o saldo ou o status mudam. */
export function useHistorico(propertyId: string, registro: RegistroDetalhe, ligado: boolean) {
  const [carga, setCarga] = useState<Carga>({ estado: 'carregando' })
  const chave = `${registro.id}/${registro.saldo}/${registro.cabecas_total}/${registro.status}/${registro.custo_acumulado}`
  useEffect(() => {
    if (!ligado) return
    let ativo = true
    Promise.all([
      listarCustos(propertyId, registro.id),
      listarVendas(propertyId, registro.id),
      listarMovimentacoes(propertyId, registro.id),
      listarCorrecoes(propertyId, registro.id),
    ])
      .then(([custos, vendas, movimentos, correcoes]) => {
        if (ativo) setCarga({ estado: 'pronto', eventos: montarEventos(registro, { custos, vendas, movimentos, correcoes }) })
      })
      .catch(() => ativo && setCarga({ estado: 'erro' }))
    return () => {
      ativo = false
    }
    // O registro inteiro muda a cada edição; a chave resume o que altera o histórico.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, chave, ligado])
  return carga
}

const historyTypes = [
  'Todos',
  'Custos',
  'Vendas',
  'Entradas',
  'Baixas',
  'Estornos',
  'Previstos',
  'Status',
  'Correções',
]

function diasAte(iso: string, hoje: string) {
  return Math.round((new Date(`${hoje}T12:00:00`).getTime() - new Date(`${iso}T12:00:00`).getTime()) / 86400000)
}

export function History({
  individual,
  carga,
  onEstornar,
}: {
  individual: boolean
  carga: Carga
  /** Quando informado, as baixas ativas ganham o botão "Estornar baixa". */
  onEstornar?: (movimentacaoId: number) => void
}) {
  const [params, setParams] = useSearchParams()
  const filter = params.get('tipo') || 'Todos'
  const period = params.get('periodo') || 'Todo o período'
  const hoje = hojeIso()
  if (carga.estado === 'carregando') {
    return (
      <section className="detail-panel full-panel">
        <StateView type="loading" title="Carregando o histórico" text="Reunindo o que aconteceu." />
      </section>
    )
  }
  if (carga.estado === 'erro') {
    return (
      <section className="detail-panel full-panel">
        <StateView type="error" onAction={() => window.location.reload()} />
      </section>
    )
  }
  const events = carga.eventos.filter(
    (event) =>
      (filter === 'Todos' || event.type === filter) &&
      (period === 'Todo o período' ||
        (period === 'Últimos 30 dias' ? diasAte(event.iso, hoje) <= 30 : event.iso.slice(0, 4) === hoje.slice(0, 4))),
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
          <h2>Histórico do {individual ? 'animal' : 'lote'}</h2>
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
          <select value={period} onChange={(event) => set('periodo', event.target.value, 'Todo o período')}>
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
          {events.map(({ id, date, title, text, icon: Icon, badge, estornavel }) => (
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
              {onEstornar && estornavel !== undefined && (
                <button type="button" className="timeline__action" onClick={() => onEstornar(estornavel)}>
                  <RotateCcw aria-hidden="true" />
                  Estornar baixa
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
