/** Saudação pela hora local: até 11h59 bom dia, até 17h59 boa tarde, depois boa noite. */
export function saudacao(agora: Date = new Date()) {
  const hora = agora.getHours()
  if (hora < 12) return 'Bom dia'
  if (hora < 18) return 'Boa tarde'
  return 'Boa noite'
}

/** "João Batista" → "João". */
export function primeiroNome(nome: string | null | undefined) {
  return nome?.trim().split(/\s+/)[0] ?? ''
}

/** "2026-12-01" → "dezembro". */
export function nomeDoMes(inicio: string) {
  const [ano, mes] = inicio.split('-').map(Number)
  return new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long' })
}
