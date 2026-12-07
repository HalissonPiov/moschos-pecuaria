/*
 * Data de nascimento do animal (RF03, RF06). Na mesma linha, a caixa "Data aproximada" troca a
 * data completa pelo ano previsto: o ano é gravado como 1º de janeiro, com `nascimento_estimado`.
 */
import { useState } from 'react'
import { Field } from '@/shared/ui/UI'

export type Nascimento = { data: string; estimado: boolean }

export default function BirthDateField({
  value,
  onChange,
  today,
  error,
  disabled = false,
}: {
  value: Nascimento
  onChange: (value: Nascimento) => void
  today: string
  error?: string
  disabled?: boolean
}) {
  const anoAtual = Number(today.slice(0, 4))
  const [ano, setAno] = useState(value.estimado ? value.data.slice(0, 4) : '')
  const anoErro =
    value.estimado && ano && !/^\d{4}$/.test(ano)
      ? 'Informe o ano com 4 dígitos. Ex.: 2023'
      : value.estimado && /^\d{4}$/.test(ano) && Number(ano) > anoAtual
        ? 'O ano de nascimento não pode ser futuro.'
        : undefined

  function alternar(estimado: boolean) {
    if (estimado) {
      const base = value.data ? value.data.slice(0, 4) : ''
      setAno(base)
      onChange({ data: base ? `${base}-01-01` : '', estimado: true })
    } else {
      onChange({ data: value.data, estimado: false })
    }
  }

  return (
    <div className="birth-field">
      {value.estimado ? (
        <Field
          label="Ano de nascimento (aproximado)"
          inputMode="numeric"
          maxLength={4}
          placeholder="Ex.: 2023"
          value={ano}
          onChange={(event) => {
            const texto = event.target.value.replace(/\D/g, '').slice(0, 4)
            setAno(texto)
            onChange({ data: texto.length === 4 ? `${texto}-01-01` : '', estimado: true })
          }}
          error={anoErro ?? error}
          disabled={disabled}
        />
      ) : (
        <Field
          label="Data de nascimento"
          type="date"
          max={today}
          value={value.data}
          onChange={(event) => onChange({ data: event.target.value, estimado: false })}
          error={error}
          disabled={disabled}
        />
      )}
      <label className="approximate-check">
        <input type="checkbox" checked={value.estimado} disabled={disabled}
          onChange={(event) => alternar(event.target.checked)}
        />
        Data aproximada
      </label>
    </div>
  )
}
