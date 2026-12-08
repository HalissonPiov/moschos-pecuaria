import { hojeIso } from '@/features/herd/model'

export const PERIODOS_DO_RELATORIO = [
  'Este ano',
  'Últimos 12 meses',
  'Ano passado',
  'Desde o início',
] as const
export type PeriodoDoRelatorio = (typeof PERIODOS_DO_RELATORIO)[number]

const iso = (ano: number, mes: number, dia: number) =>
  `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`

/** Intervalo do período, com as duas pontas incluídas. "Desde o início" vale até 10 anos atrás. */
export function intervaloDoPeriodo(periodo: PeriodoDoRelatorio, hoje = hojeIso()) {
  const [ano, mes, dia] = hoje.split('-').map(Number)
  switch (periodo) {
    case 'Este ano':
      return { de: iso(ano, 1, 1), ate: hoje }
    case 'Últimos 12 meses': {
      // Do dia seguinte ao de hoje no ano passado, para fechar 12 meses.
      const inicio = new Date(ano - 1, mes - 1, dia + 1, 12)
      return { de: hojeIso(inicio), ate: hoje }
    }
    case 'Ano passado':
      return { de: iso(ano - 1, 1, 1), ate: iso(ano - 1, 12, 31) }
    case 'Desde o início':
      return { de: iso(ano - 9, 1, 1), ate: hoje }
  }
}

export function nomeDoArquivo(tipo: string, de: string, ate: string, formato: string) {
  return `relatorio-${tipo}-${de}-${ate}.${formato}`
}
