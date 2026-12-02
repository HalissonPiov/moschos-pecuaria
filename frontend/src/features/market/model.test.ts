import { describe, expect, it } from 'vitest'
import { nomeDaPraca, paraQuoteRow, paraReferencia } from './model'

const cotacao = {
  id: 4,
  data_cotacao: '2026-11-06',
  praca: 'Minas Gerais',
  sub_praca: null,
  valor_arroba: '318.00',
  fonte: 'Escritório local',
  criado_em: '2026-11-06T12:00:00Z',
}

describe('modelo do mercado', () => {
  it('converte a cotação para o histórico', () => {
    expect(paraQuoteRow(cotacao)).toEqual({
      id: '4',
      date: '2026-11-06',
      market: 'Minas Gerais',
      subMarket: '',
      value: 318,
      source: 'Escritório local',
    })
    expect(paraQuoteRow({ ...cotacao, sub_praca: 'Triângulo Mineiro' }).subMarket).toBe('Triângulo Mineiro')
  })

  it('nomeia a praça com a sub-praça', () => {
    expect(nomeDaPraca('Minas Gerais', null)).toBe('Minas Gerais')
    expect(nomeDaPraca('Minas Gerais', 'Triângulo Mineiro')).toBe('Minas Gerais › Triângulo Mineiro')
  })

  it('converte a referência com a data por extenso e o aviso de desatualizada (RN27)', () => {
    expect(paraReferencia({ praca: 'Minas Gerais', cotacao, dias: 14, desatualizada: true })).toEqual({
      praca: 'Minas Gerais',
      cotacao: {
        category: 'Boi gordo',
        market: 'Minas Gerais',
        value: 318,
        date: '06/11/2026',
        age: 14,
        source: 'Escritório local',
        stale: true,
      },
    })
    expect(
      paraReferencia({ praca: 'Minas Gerais', cotacao: null, dias: null, desatualizada: false }),
    ).toEqual({ praca: 'Minas Gerais', cotacao: null })
  })
})
