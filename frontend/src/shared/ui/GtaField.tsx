/*
 * Guia de Trânsito Animal (GTA): campo opcional do cadastro do registro e da venda.
 * Aceita imagem (JPEG, PNG ou WebP), PDF ou XML, até 8 MB. O arquivo só é enviado depois que
 * o registro ou a venda é salvo; a API confere o tipo pelo conteúdo.
 */
import { useRef } from 'react'
import { Download, FileCode2, FileImage, FileText, Trash2, Upload } from 'lucide-react'

export const GTA_MAX_BYTES = 8 * 1024 * 1024
export const GTA_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf,.pdf,application/xml,text/xml,.xml'
const EXTENSOES = ['jpg', 'jpeg', 'png', 'webp', 'pdf', 'xml']

export type GtaAnexada = { nome: string; tipo: string }

/** Problema do arquivo escolhido, ou null se pode ser enviado. */
export function problemaDaGta(arquivo: File): string | null {
  const extensao = arquivo.name.split('.').pop()?.toLowerCase() ?? ''
  if (!EXTENSOES.includes(extensao)) return 'Escolha uma imagem (JPEG, PNG ou WebP), um PDF ou um XML.'
  if (arquivo.size > GTA_MAX_BYTES) return 'O arquivo é grande demais. Escolha um de até 8 MB.'
  if (arquivo.size === 0) return 'O arquivo está vazio.'
  return null
}

function tamanho(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

export function IconeDaGta({ nome }: { nome: string }) {
  const extensao = nome.split('.').pop()?.toLowerCase()
  if (extensao === 'pdf') return <FileText aria-hidden="true" />
  if (extensao === 'xml') return <FileCode2 aria-hidden="true" />
  return <FileImage aria-hidden="true" />
}

function rotulo(nome: string) {
  const extensao = nome.split('.').pop()?.toLowerCase()
  return extensao === 'pdf' ? 'PDF' : extensao === 'xml' ? 'XML' : 'Imagem'
}

/** Baixa um arquivo autenticado com o nome dele (a API manda como anexo). */
export async function salvarArquivo(conteudo: Promise<Blob>, nome: string) {
  const url = URL.createObjectURL(await conteudo)
  const link = document.createElement('a')
  link.href = url
  link.download = nome
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function GtaField({
  arquivo,
  onArquivo,
  anexada,
  onRemoverAnexada,
  onBaixarAnexada,
  erro,
  onErro,
}: {
  /** Arquivo novo escolhido, ainda não enviado. */
  arquivo: File | null
  onArquivo: (arquivo: File | null) => void
  /** GTA já salva (na edição), se houver e não foi marcada para remover. */
  anexada?: GtaAnexada | null
  onRemoverAnexada?: () => void
  onBaixarAnexada?: () => void
  erro: string | null
  onErro: (erro: string | null) => void
}) {
  const entrada = useRef<HTMLInputElement>(null)
  function escolher(lista: FileList | null) {
    const escolhido = lista?.[0]
    if (entrada.current) entrada.current.value = ''
    if (!escolhido) return
    const problema = problemaDaGta(escolhido)
    onErro(problema)
    if (!problema) onArquivo(escolhido)
  }
  return (
    <div className="gta-field">
      <input
        ref={entrada}
        type="file"
        accept={GTA_ACCEPT}
        hidden
        aria-label="Arquivo da GTA"
        onChange={(event) => escolher(event.target.files)}
      />
      {arquivo ? (
        <div className="attachment-list">
          <div>
            <IconeDaGta nome={arquivo.name} />
            <span>
              <strong>{arquivo.name}</strong>
              <small>
                {rotulo(arquivo.name)} · {tamanho(arquivo.size)} · enviada ao salvar
              </small>
            </span>
            <button
              type="button"
              className="icon-button"
              onClick={() => onArquivo(null)}
              aria-label={`Remover ${arquivo.name}`}
            >
              <Trash2 aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : anexada ? (
        <div className="attachment-list">
          <div>
            <IconeDaGta nome={anexada.nome} />
            <span>
              <strong>{anexada.nome}</strong>
              <small>{rotulo(anexada.nome)} · GTA anexada</small>
            </span>
            {onBaixarAnexada && (
              <button
                type="button"
                className="icon-button gta-field__download"
                onClick={onBaixarAnexada}
                aria-label={`Baixar ${anexada.nome}`}
              >
                <Download aria-hidden="true" />
              </button>
            )}
            {onRemoverAnexada && (
              <button
                type="button"
                className="icon-button"
                onClick={onRemoverAnexada}
                aria-label={`Remover ${anexada.nome}`}
              >
                <Trash2 aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : null}
      <button type="button" className="document-upload" onClick={() => entrada.current?.click()}>
        <Upload aria-hidden="true" />
        <span>
          <strong>{arquivo || anexada ? 'Trocar a GTA' : 'Anexar GTA'}</strong>
          <small>Imagem, PDF ou XML · até 8 MB · opcional</small>
        </span>
      </button>
      {erro && (
        <p className="field__error" role="alert">
          {erro}
        </p>
      )}
    </div>
  )
}
