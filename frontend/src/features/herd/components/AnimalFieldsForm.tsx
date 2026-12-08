/** Campos de dados do animal, compartilhados pelo cadastro e pela entrada de animais (RF03, RF07). */
import { Field } from '@/shared/ui/UI'
import type { DadosDoAnimalEditadoApi, Sexo } from '@/shared/api/contracts'
import { decimalParaApi } from '@/features/herd/model'
import BirthDateField from '@/features/herd/components/BirthDateField'

/** Dados opcionais do animal no cadastro individual (RF03, RN06). */
export type AnimalFields = {
  nome: string
  brinco: string
  sexo: '' | Sexo
  raca: string
  cor: string
  nascimento: string
  estimado: boolean
  peso: string
  pasto: string
  observacao: string
}

export const emptyAnimal: AnimalFields = {
  nome: '',
  brinco: '',
  sexo: '',
  raca: '',
  cor: '',
  nascimento: '',
  estimado: false,
  peso: '',
  pasto: '',
  observacao: '',
}

export const breedOptions = ['Nelore', 'Cruzado', 'Angus x Nelore']

export function animalHasData(a: AnimalFields) {
  return Boolean(
    a.nome.trim() || a.brinco.trim() || a.sexo || a.raca || a.cor || a.nascimento || a.peso.trim() || a.pasto || a.observacao.trim(),
  )
}


/** Pasto com atalho para criar ou gerenciar pastos sem sair do cadastro. */
export function PastureField({
  options,
  value,
  onChange,
  onManage,
}: {
  options: string[]
  value?: string
  onChange: (value: string) => void
  onManage: () => void
}) {
  return (
    <div className="pasture-field">
      <SelectField label="Pasto" options={options} value={value} onChange={onChange} />
      <p className="field-help">
        {options.length === 0 ? 'Nenhum pasto cadastrado. ' : ''}
        <button type="button" className="text-button" onClick={onManage}>
          {options.length === 0 ? 'Criar pasto' : 'Gerenciar pastos'}
        </button>
      </p>
    </div>
  )
}

export function SelectField({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: string[]
  value?: string
  onChange?: (value: string) => void
}) {
  return (
    <label className="select-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange?.(event.target.value)}>
        <option value="">Não informar</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  )
}

export function IndividualFields({
  value,
  onChange,
  today,
  weightError,
  birthError,
  tagError,
  pasturesOn,
  pastureOptions,
  onManagePastures,
  compact = false,
}: {
  value: AnimalFields
  onChange: (value: AnimalFields) => void
  today: string
  weightError?: string
  birthError?: string
  tagError?: string
  pasturesOn: boolean
  pastureOptions: string[]
  onManagePastures: () => void
  compact?: boolean
}) {
  const set = <K extends keyof AnimalFields>(key: K, next: AnimalFields[K]) =>
    onChange({ ...value, [key]: next })
  return (
    <div className={compact ? 'individual-fields individual-fields--compact' : 'individual-fields'}>
      {!compact && (
        <div>
          <strong>Dados do animal (opcionais)</strong>
          <small>Nenhum destes campos entra nos cálculos.</small>
        </div>
      )}
      <div className="form-grid">
        <Field label="Nome" maxLength={80} value={value.nome} onChange={(e) => set('nome', e.target.value)} />
        <Field
          label="Brinco"
          inputMode="numeric"
          maxLength={40}
          value={value.brinco}
          onChange={(e) => set('brinco', e.target.value)}
          error={tagError}
        />
        <label className="select-field">
          <span>Sexo</span>
          <select value={value.sexo} onChange={(e) => set('sexo', e.target.value as AnimalFields['sexo'])}>
            <option value="">Não informar</option>
            <option value="macho">Macho</option>
            <option value="femea">Fêmea</option>
          </select>
        </label>
        <SelectField label="Raça" options={breedOptions} value={value.raca} onChange={(raca) => set('raca', raca)} />
        <Field label="Cor" maxLength={40} value={value.cor} onChange={(e) => set('cor', e.target.value)} />
        <BirthDateField
          value={{ data: value.nascimento, estimado: value.estimado }}
          onChange={(next) => onChange({ ...value, nascimento: next.data, estimado: next.estimado })}
          today={today}
          error={birthError}
        />
        <Field
          label="Peso inicial"
          inputMode="decimal"
          value={value.peso}
          onChange={(e) => set('peso', e.target.value)}
          error={weightError}
          suffix={<span className="field-suffix">kg</span>}
        />
        {pasturesOn && (
          <PastureField
            options={pastureOptions}
            value={value.pasto}
            onChange={(pasto) => set('pasto', pasto)}
            onManage={onManagePastures}
          />
        )}
      </div>
      <label className="textarea-field">
        <span>Observação</span>
        <textarea
          maxLength={1000}
          rows={4}
          value={value.observacao}
          onChange={(e) => set('observacao', e.target.value)}
        />
        <small aria-live="polite">{value.observacao.length}/1000 caracteres</small>
      </label>
    </div>
  )
}

/** Corpo do PUT de um animal a partir dos campos do formulário. */
export function animalEditPayload(
  a: AnimalFields,
  pastoId: number | null,
): DadosDoAnimalEditadoApi {
  return {
    nome: a.nome.trim(),
    brinco: a.brinco.trim(),
    sexo: a.sexo || null,
    raca: a.raca,
    cor: a.cor.trim(),
    data_nascimento: a.nascimento || null,
    nascimento_estimado: Boolean(a.nascimento) && a.estimado,
    peso_inicial_kg: a.peso.trim() ? decimalParaApi(a.peso) : null,
    pasto_id: pastoId,
    observacao: a.observacao.trim(),
  }
}
