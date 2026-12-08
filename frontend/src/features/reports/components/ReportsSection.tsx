/*
 * Relatórios de custos e margens por registro e por período (RF30).
 * A prévia e o arquivo (CSV ou PDF) vêm do mesmo endpoint, com os mesmos filtros.
 */
import { useEffect, useState } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import type { ColunaRelatorioApi, RelatorioApi, TipoRelatorioApi } from '@/shared/api/contracts'
import { listarRegistros, type Registro } from '@/features/herd/api'
import { baixarRelatorio, obterRelatorio, type FormatoRelatorio } from '@/features/reports/api'
import {
  intervaloDoPeriodo,
  nomeDoArquivo,
  PERIODOS_DO_RELATORIO,
  type PeriodoDoRelatorio,
} from '@/features/reports/model'
import { decimal, money } from '@/shared/demo/data'
import { Button, StateView } from '@/shared/ui/UI'

type Previa =
  | { estado: 'carregando' }
  | { estado: 'erro'; mensagem: string }
  | { estado: 'pronto'; relatorio: RelatorioApi }

const TIPOS: Record<TipoRelatorioApi, string> = {
  custos: 'Custos por registro',
  margens: 'Margens por registro',
}

const EXPLICACAO: Record<TipoRelatorioApi, string> = {
  custos:
    'aquisição e custos lançados no período, mais o custo acumulado de cada registro até hoje.',
  margens: 'margem das vendas feitas no período, sem as estornadas.',
}

function celula(coluna: ColunaRelatorioApi, valor: string | number | null | undefined) {
  if (valor === null || valor === undefined) return '—'
  if (coluna.formato === 'dinheiro') return money(Number(valor))
  if (coluna.formato === 'inteiro') return decimal(Number(valor), 0)
  return String(valor)
}

export default function ReportsSection({
  propertyId,
  onNotify,
}: {
  propertyId: string
  onNotify: (mensagem: string) => void
}) {
  const [tipo, setTipo] = useState<TipoRelatorioApi>('custos')
  const [periodo, setPeriodo] = useState<PeriodoDoRelatorio>('Este ano')
  const [registroId, setRegistroId] = useState('todos')
  const [formato, setFormato] = useState<FormatoRelatorio>('csv')
  const [registros, setRegistros] = useState<Registro[]>([])
  const [previa, setPrevia] = useState<Previa>({ estado: 'carregando' })
  const [tentativa, setTentativa] = useState(0)
  const [baixando, setBaixando] = useState(false)

  useEffect(() => {
    let ativo = true
    listarRegistros(propertyId)
      .then((lista) => ativo && setRegistros(lista))
      .catch(() => undefined)
    return () => {
      ativo = false
    }
  }, [propertyId])

  const consulta = () => ({
    tipo,
    ...intervaloDoPeriodo(periodo),
    ...(registroId === 'todos' ? {} : { registro_id: Number(registroId) }),
  })

  useEffect(() => {
    let ativo = true
    setPrevia({ estado: 'carregando' })
    obterRelatorio(propertyId, consulta())
      .then((relatorio) => ativo && setPrevia({ estado: 'pronto', relatorio }))
      .catch((erro: unknown) => {
        if (!ativo) return
        setPrevia({
          estado: 'erro',
          mensagem:
            erro instanceof ApiError && [404, 422].includes(erro.status)
              ? erro.message
              : 'Sua conexão pode ter oscilado. Use "Tentar de novo" abaixo.',
        })
      })
    return () => {
      ativo = false
    }
    // consulta() só lê o que já está na lista de dependências.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, tipo, periodo, registroId, tentativa])

  async function baixar() {
    setBaixando(true)
    try {
      const { de, ate, ...resto } = consulta()
      const arquivo = await baixarRelatorio(propertyId, { ...resto, de, ate }, formato)
      const endereco = URL.createObjectURL(arquivo)
      const link = document.createElement('a')
      link.href = endereco
      link.download = nomeDoArquivo(tipo, de, ate, formato)
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(endereco)
      onNotify(`Relatório baixado (${formato.toUpperCase()}).`)
    } catch (erro) {
      onNotify(
        erro instanceof ApiError && [404, 422].includes(erro.status)
          ? erro.message
          : 'Não foi possível baixar o relatório agora. Tente de novo.',
      )
    } finally {
      setBaixando(false)
    }
  }

  const vazio = previa.estado === 'pronto' && previa.relatorio.linhas.length === 0
  const falhou = previa.estado === 'erro'

  return (
    <>
      <div className="report-filters">
        <label className="select-field" htmlFor="report-type">
          <span>Tipo</span>
          <select
            id="report-type"
            value={tipo}
            onChange={(event) => setTipo(event.target.value as TipoRelatorioApi)}
          >
            {Object.entries(TIPOS).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </select>
        </label>
        <label className="select-field" htmlFor="report-period">
          <span>Período</span>
          <select
            id="report-period"
            value={periodo}
            onChange={(event) => setPeriodo(event.target.value as PeriodoDoRelatorio)}
          >
            {PERIODOS_DO_RELATORIO.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label className="select-field" htmlFor="report-lot">
          <span>Registros</span>
          <select
            id="report-lot"
            value={registroId}
            onChange={(event) => setRegistroId(event.target.value)}
          >
            <option value="todos">Todos os lotes e animais</option>
            {registros.map((registro) => (
              <option key={registro.id} value={registro.id}>
                {registro.identificacao}
              </option>
            ))}
          </select>
        </label>
        <label className="select-field" htmlFor="report-format">
          <span>Formato</span>
          <select
            id="report-format"
            value={formato}
            onChange={(event) => setFormato(event.target.value as FormatoRelatorio)}
          >
            <option value="csv">CSV</option>
            <option value="pdf">PDF</option>
          </select>
        </label>
      </div>
      {previa.estado === 'carregando' && (
        <StateView type="loading" title="Preparando seu relatório…" text="Leva só um instante." />
      )}
      {previa.estado === 'erro' && (
        <div className="report-state error" role="alert">
          <strong>Não foi possível gerar o relatório</strong>
          <small>{previa.mensagem}</small>
        </div>
      )}
      {vazio && (
        <div className="report-state">
          <strong>Nenhum dado neste período</strong>
          <small>Escolha outro período ou outros registros.</small>
        </div>
      )}
      {previa.estado === 'pronto' && !vazio && (
        <div className="report-preview">
          <table>
            <caption className="sr-only">Prévia do relatório {TIPOS[tipo].toLowerCase()}</caption>
            <thead>
              <tr>
                {previa.relatorio.colunas.map((coluna) => (
                  <th key={coluna.chave} scope="col">
                    {coluna.rotulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previa.relatorio.linhas.map((linha, indice) => (
                <tr key={indice}>
                  {previa.relatorio.colunas.map((coluna, posicao) =>
                    posicao === 0 ? (
                      <th key={coluna.chave} scope="row">
                        {celula(coluna, linha[coluna.chave])}
                      </th>
                    ) : (
                      <td key={coluna.chave}>{celula(coluna, linha[coluna.chave])}</td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                {previa.relatorio.colunas.map((coluna, posicao) =>
                  posicao === 0 ? (
                    <th key={coluna.chave} scope="row">
                      Total
                    </th>
                  ) : (
                    <td key={coluna.chave}>
                      {coluna.chave in previa.relatorio.totais
                        ? celula(coluna, previa.relatorio.totais[coluna.chave])
                        : ''}
                    </td>
                  ),
                )}
              </tr>
            </tfoot>
          </table>
          <p className="report-preview__period">
            {periodo}: {EXPLICACAO[tipo]}
          </p>
        </div>
      )}
      <div className="settings-actions">
        {falhou ? (
          <Button onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</Button>
        ) : (
          <Button
            icon={
              baixando ? (
                <LoaderCircle className="spin" aria-hidden="true" />
              ) : (
                <Download aria-hidden="true" />
              )
            }
            disabled={baixando || previa.estado === 'carregando' || vazio}
            onClick={baixar}
          >
            {baixando ? 'Preparando seu relatório…' : `Baixar ${formato.toUpperCase()}`}
          </Button>
        )}
      </div>
    </>
  )
}
