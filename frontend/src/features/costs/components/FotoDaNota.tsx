import { useEffect, useState } from 'react'
import { FileImage, LoaderCircle } from 'lucide-react'
import { baixarFotoDaNota } from '@/features/costs/api'

/** Endereço local temporário de um arquivo (revogado quando o componente sai da tela). */
export function useObjectUrl(arquivo: Blob | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!arquivo) {
      setUrl(null)
      return
    }
    const endereco = URL.createObjectURL(arquivo)
    setUrl(endereco)
    return () => URL.revokeObjectURL(endereco)
  }, [arquivo])
  return url
}

/**
 * Foto da nota baixada pela API autenticada (RNF06): o <img> não envia o token, então a
 * imagem vem como arquivo e vira um endereço local. `versao` força baixar de novo (troca de foto).
 */
export default function FotoDaNota({
  propriedadeId,
  notaId,
  alt,
  versao = 0,
  className = '',
}: {
  propriedadeId: string
  notaId: number
  alt: string
  versao?: number
  className?: string
}) {
  const [arquivo, setArquivo] = useState<Blob | null>(null)
  const [falhou, setFalhou] = useState(false)
  const url = useObjectUrl(arquivo)

  useEffect(() => {
    let ativo = true
    setFalhou(false)
    baixarFotoDaNota(propriedadeId, notaId)
      .then((foto) => ativo && setArquivo(foto))
      .catch(() => ativo && setFalhou(true))
    return () => {
      ativo = false
    }
  }, [propriedadeId, notaId, versao])

  if (falhou) {
    return (
      <span className={`nota-foto nota-foto--vazia ${className}`} role="img" aria-label={`${alt} (não carregou)`}>
        <FileImage aria-hidden="true" />
        <small>Não foi possível abrir a foto.</small>
      </span>
    )
  }
  if (!url) {
    return (
      <span className={`nota-foto nota-foto--vazia ${className}`} role="status" aria-label="Carregando a foto">
        <LoaderCircle className="spin" aria-hidden="true" />
      </span>
    )
  }
  return <img className={`nota-foto ${className}`} src={url} alt={alt} />
}
