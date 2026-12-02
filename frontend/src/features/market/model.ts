import { useCallback, useEffect, useState } from 'react'
import type { CotacaoApi, ReferenciaApi } from '@/shared/api/contracts'
import { isoParaBr } from '@/features/herd/model'
import { cotacaoDeReferencia } from '@/features/market/api'
import type { QuoteInfo } from '@/shared/ui/BusinessRules'

/** Linha do histórico da tela Mercado. */
export type QuoteRow = {
  id: string
  /** aaaa-mm-dd */
  date: string
  market: string
  /** Região dentro da praça; vazio é a cotação geral. */
  subMarket: string
  value: number
  source: string
}

/** "Minas Gerais" ou "Minas Gerais › Triângulo Mineiro". */
export function nomeDaPraca(praca: string, subPraca: string | null | undefined) {
  return subPraca ? `${praca} › ${subPraca}` : praca
}

export function paraQuoteRow(cotacao: CotacaoApi): QuoteRow {
  return {
    id: String(cotacao.id),
    date: cotacao.data_cotacao,
    market: cotacao.praca,
    subMarket: cotacao.sub_praca ?? '',
    value: Number(cotacao.valor_arroba),
    source: cotacao.fonte,
  }
}

/** Referência da praça configurada: a praça e a cotação, ou null se nenhuma foi registrada. */
export type Referencia = { praca: string; cotacao: QuoteInfo | null }

export function paraReferencia(api: ReferenciaApi): Referencia {
  const { cotacao } = api
  return {
    praca: api.praca,
    cotacao: cotacao
      ? {
          category: 'Boi gordo',
          market: nomeDaPraca(cotacao.praca, cotacao.sub_praca),
          value: Number(cotacao.valor_arroba),
          date: isoParaBr(cotacao.data_cotacao),
          age: api.dias ?? 0,
          source: cotacao.fonte,
          stale: api.desatualizada,
        }
      : null,
  }
}

/**
 * RN27: cotação de referência da propriedade ativa. Fica undefined enquanto carrega ou se
 * a API falhar; nesses casos as telas não mostram o comparativo.
 */
export function useCotacaoDeReferencia(propriedadeId: string) {
  const [referencia, setReferencia] = useState<Referencia | undefined>()
  const [versao, setVersao] = useState(0)

  useEffect(() => {
    if (!propriedadeId) return
    let vivo = true
    cotacaoDeReferencia(propriedadeId)
      .then((resposta) => {
        if (vivo) setReferencia(paraReferencia(resposta))
      })
      .catch(() => {
        if (vivo) setReferencia(undefined)
      })
    return () => {
      vivo = false
    }
  }, [propriedadeId, versao])

  const recarregar = useCallback(() => setVersao((atual) => atual + 1), [])
  return { referencia, recarregar }
}
