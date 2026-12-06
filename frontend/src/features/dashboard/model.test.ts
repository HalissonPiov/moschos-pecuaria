import { describe, expect, it } from 'vitest'
import { nomeDoMes, primeiroNome, saudacao } from './model'

describe('modelo do resumo', () => {
  it.each([
    [6, 'Bom dia'],
    [11, 'Bom dia'],
    [12, 'Boa tarde'],
    [17, 'Boa tarde'],
    [18, 'Boa noite'],
    [0, 'Bom dia'],
  ])('às %ih diz %s', (hora, texto) => {
    expect(saudacao(new Date(2026, 11, 2, hora, 30))).toBe(texto)
  })

  it('usa o primeiro nome e o nome do mês', () => {
    expect(primeiroNome('  João Batista ')).toBe('João')
    expect(primeiroNome(null)).toBe('')
    expect(nomeDoMes('2026-12-01')).toBe('dezembro')
  })
})
