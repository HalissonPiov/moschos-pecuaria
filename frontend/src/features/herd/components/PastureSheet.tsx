/*
 * Folha "Pastos" (Etapa 2.7, integrada no A3: RF06), aberta pelo botão "Pastos" do Rebanho.
 *
 * Parâmetros de URL (controlados pelo HerdPage):
 *   ?pastos=1                         abre a folha
 *   ?pastos=1&pastosInativos=1        mostra os pastos inativos
 */
import { useEffect, useState } from 'react'
import { Edit3, Plus, Power, RotateCcw, Trash2 } from 'lucide-react'
import GrassIcon from '@/features/herd/components/GrassIcon'
import { ApiError } from '@/shared/api/client'
import type { PastoApi } from '@/shared/api/contracts'
import { Button, Field, Modal, StateView, Toast } from '@/shared/ui/UI'
import {
  alterarPastoAtivo,
  criarPasto,
  editarPasto,
  excluirPasto,
} from '@/features/herd/api'
import { usePastos } from '@/features/herd/hooks'

type Pasture = {
  id: number
  name: string
  area: string
  areaValue: string | null
  animals: number
  /** Já teve animais (histórico): só pode ser inativado, não excluído. */
  hasHistory: boolean
  inactive: boolean
}

function daApi(pasto: PastoApi): Pasture {
  return {
    id: pasto.id,
    name: pasto.nome,
    area:
      pasto.area_hectares === null
        ? 'Área não informada'
        : `${Number(pasto.area_hectares).toLocaleString('pt-BR')} ha`,
    areaValue: pasto.area_hectares,
    animals: pasto.animais,
    hasHistory: pasto.tem_historico,
    inactive: !pasto.ativo,
  }
}

const MENSAGEM_FALHA = 'Não foi possível concluir agora. Tente de novo em instantes.'

type Dialog =
  | { kind: 'create' }
  | { kind: 'rename'; pasture: Pasture }
  | { kind: 'inactivate'; pasture: Pasture }
  | { kind: 'blocked'; pasture: Pasture }
  | { kind: 'delete'; pasture: Pasture }
  | null

export default function PastureSheet({
  open,
  onClose,
  propertyId,
  showInactive = false,
  onShowInactive,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  propertyId: string
  showInactive?: boolean
  onShowInactive?: (value: boolean) => void
  /** Avisa que a lista mudou, para o Rebanho atualizar o filtro por pasto. */
  onChanged?: () => void
}) {
  const { carga, recarregar, definir } = usePastos(propertyId)
  const list = carga.estado === 'pronto' ? carga.dados.map(daApi) : []
  const state = carga.estado === 'carregando' ? 'loading' : carga.estado === 'erro' ? 'error' : null
  const onRetry = recarregar
  const [dialog, setDialog] = useState<Dialog>(null)
  const [toast, setToast] = useState<string | null>(null)
  const visible = list.filter((p) => showInactive || !p.inactive)
  const inactiveCount = list.filter((p) => p.inactive).length

  /** Troca um pasto na lista pelo devolvido pela API. */
  function trocar(pasto: PastoApi) {
    if (carga.estado !== 'pronto') return
    const existe = carga.dados.some((item) => item.id === pasto.id)
    definir(
      existe
        ? carga.dados.map((item) => (item.id === pasto.id ? pasto : item))
        : [...carga.dados, pasto].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    )
    onChanged?.()
  }

  async function agir(acao: () => Promise<void>) {
    try {
      await acao()
    } catch (erro) {
      setToast(erro instanceof ApiError && erro.status !== 0 ? erro.message : MENSAGEM_FALHA)
    }
  }

  async function save(name: string, area: string) {
    const dados = { nome: name, area_hectares: area ? area.replace(',', '.') : null }
    const edicao = dialog?.kind === 'rename' ? dialog.pasture : null
    // Erros de nome repetido voltam ao formulário, que continua aberto.
    const pasto = edicao
      ? await editarPasto(propertyId, edicao.id, dados)
      : await criarPasto(propertyId, dados)
    trocar(pasto)
    setToast(edicao ? `Pasto renomeado para “${name}”.` : `Pasto “${name}” criado.`)
    setDialog(null)
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title="Pastos">
        <div className="pasture-sheet">
          <div className="pasture-sheet__intro">
            <p>Organize onde os animais estão. A área é opcional.</p>
            <Button icon={<Plus />} onClick={() => setDialog({ kind: 'create' })}>
              Novo pasto
            </Button>
          </div>
          {state === 'loading' || state === 'error' ? (
            <StateView type={state} onAction={onRetry} />
          ) : visible.length === 0 ? (
            <StateView
              type="empty"
              title="Cadastre seu primeiro pasto"
              text="Ex.: Piquete da Serra, Pasto do Córrego. Depois você indica onde cada animal está."
              actionLabel="Novo pasto"
              onAction={() => setDialog({ kind: 'create' })}
            />
          ) : (
            <ul className="pasture-list rb-pasture-list">
              {visible.map((pasture) => (
                <li key={pasture.name} className={pasture.inactive ? 'is-inactive' : ''}>
                  <span aria-hidden="true">
                    <GrassIcon />
                  </span>
                  <p>
                    <strong>
                      {pasture.name}
                      {pasture.inactive && <em className="rb-inactive-tag">Inativo</em>}
                    </strong>
                    <small>
                      {pasture.area} · {pasture.animals}{' '}
                      {pasture.animals === 1 ? 'animal' : 'animais'}
                    </small>
                  </p>
                  <div className="rb-pasture-actions">
                    {pasture.inactive ? (
                      <button
                        type="button"
                        onClick={() =>
                          agir(async () => {
                            trocar(await alterarPastoAtivo(propertyId, pasture.id, true))
                            setToast(`Pasto “${pasture.name}” reativado.`)
                          })
                        }
                      >
                        <RotateCcw aria-hidden="true" /> Reativar
                      </button>
                    ) : (
                      <>
                        <button type="button" onClick={() => setDialog({ kind: 'rename', pasture })}>
                          <Edit3 aria-hidden="true" /> Renomear
                        </button>
                        {pasture.hasHistory ? (
                          <button
                            type="button"
                            onClick={() =>
                              setDialog({ kind: pasture.animals ? 'blocked' : 'inactivate', pasture })
                            }
                          >
                            <Power aria-hidden="true" /> Inativar
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="rb-danger-link"
                            onClick={() => setDialog({ kind: 'delete', pasture })}
                          >
                            <Trash2 aria-hidden="true" /> Excluir
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(inactiveCount > 0 || showInactive) && (
            <label className={`filter-chip ${showInactive ? 'active' : ''}`}>
              <input
                className="chip-checkbox"
                type="checkbox"
                checked={showInactive}
                onChange={(event) => onShowInactive?.(event.target.checked)}
              />
              Mostrar inativos ({inactiveCount})
            </label>
          )}
          <p className="fine-print">
            Pastos que já tiveram animais são inativados, não excluídos. Com animais dentro, mova-os
            antes de inativar. Só pasto sem nenhum vínculo pode ser excluído.
          </p>
        </div>
      </Modal>

      <PastureForm
        open={dialog?.kind === 'create' || dialog?.kind === 'rename'}
        editing={dialog?.kind === 'rename' ? dialog.pasture : null}
        names={list.map((p) => p.name)}
        onClose={() => setDialog(null)}
        onSave={save}
      />

      <Modal
        open={dialog?.kind === 'blocked'}
        onClose={() => setDialog(null)}
        title="Mova os animais antes"
      >
        {dialog?.kind === 'blocked' && (
          <>
            <p className="modal-copy">
              O {dialog.pasture.name} tem {dialog.pasture.animals}{' '}
              {dialog.pasture.animals === 1 ? 'animal' : 'animais'}. Mude o pasto deles na aba
              Animais do lote (dá para editar vários de uma vez) e depois inative o pasto.
            </p>
            <div className="modal__actions">
              <Button onClick={() => setDialog(null)}>Entendi</Button>
            </div>
          </>
        )}
      </Modal>

      <Modal
        open={dialog?.kind === 'inactivate' || dialog?.kind === 'delete'}
        onClose={() => setDialog(null)}
        title={
          dialog?.kind === 'delete'
            ? `Excluir ${dialog.pasture.name}?`
            : dialog?.kind === 'inactivate'
              ? `Inativar ${dialog.pasture.name}?`
              : ''
        }
      >
        {(dialog?.kind === 'inactivate' || dialog?.kind === 'delete') && (
          <>
            <p className="modal-copy">
              {dialog.kind === 'delete'
                ? 'Este pasto não tem nenhum vínculo e será removido da lista.'
                : 'O pasto some das listas de escolha, mas o histórico dos animais que passaram por ele é mantido. Você pode reativá-lo com “Mostrar inativos”.'}
            </p>
            <div className="modal__actions">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                icon={dialog.kind === 'delete' ? <Trash2 /> : <Power />}
                onClick={() => {
                  const { id, name } = dialog.pasture
                  const excluir = dialog.kind === 'delete'
                  setDialog(null)
                  return agir(async () => {
                    if (excluir) {
                      await excluirPasto(propertyId, id)
                      if (carga.estado === 'pronto') definir(carga.dados.filter((p) => p.id !== id))
                      onChanged?.()
                      setToast(`Pasto “${name}” excluído.`)
                    } else {
                      trocar(await alterarPastoAtivo(propertyId, id, false))
                      setToast(`Pasto “${name}” inativado.`)
                    }
                  })
                }}
              >
                {dialog.kind === 'delete' ? 'Excluir pasto' : 'Inativar pasto'}
              </Button>
            </div>
          </>
        )}
      </Modal>
      <Toast message={toast} onClose={() => setToast(null)} />
    </>
  )
}

function PastureForm({
  open,
  editing,
  names,
  onClose,
  onSave,
}: {
  open: boolean
  editing: Pasture | null
  names: string[]
  onClose: () => void
  onSave: (name: string, area: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [area, setArea] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setName(editing?.name ?? '')
      setArea(editing?.areaValue ? String(Number(editing.areaValue)).replace('.', ',') : '')
      setSubmitted(false)
      setServerError(null)
    }
  }, [open, editing])
  const trimmed = name.trim()
  const duplicate = names.some(
    (other) => other.toLowerCase() === trimmed.toLowerCase() && other !== editing?.name,
  )
  const areaValue = area ? Number(area.replace(',', '.')) : 0
  const error = duplicate
    ? 'Já existe um pasto com este nome.'
    : submitted && !trimmed
      ? 'Informe o nome do pasto.'
      : (serverError ?? undefined)
  const areaError = area && !(areaValue > 0) ? 'Informe a área em hectares. Ex.: 12,5' : undefined
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Editar ${editing.name}` : 'Novo pasto'}>
      <form
        className="form-stack"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          setSubmitted(true)
          if (!trimmed || duplicate || areaError) return
          setSaving(true)
          setServerError(null)
          try {
            await onSave(trimmed, area)
          } catch (erro) {
            setServerError(erro instanceof ApiError && erro.status !== 0 ? erro.message : MENSAGEM_FALHA)
          } finally {
            setSaving(false)
          }
        }}
      >
        <Field
          label="Nome do pasto"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setServerError(null)
          }}
          error={error}
          placeholder="Ex.: Piquete Novo"
        />
        <Field
          label="Área (opcional)"
          inputMode="decimal"
          value={area}
          onChange={(event) => setArea(event.target.value)}
          error={areaError}
          suffix={<span className="field-suffix">ha</span>}
        />
        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Salvando...' : editing ? 'Salvar' : 'Criar pasto'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
