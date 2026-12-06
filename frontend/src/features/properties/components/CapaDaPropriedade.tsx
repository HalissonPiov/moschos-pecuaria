import { useEffect, useState } from 'react'
import { Building2, LoaderCircle } from 'lucide-react'
import { baixarCapa } from '@/features/properties/api'
import { useObjectUrl } from '@/features/costs/components/FotoDaNota'

/**
 * Foto de capa da propriedade, baixada pela API autenticada (RNF06). Sem capa, ou se ela não
 * carregar, mostra o desenho padrão. `versao` força baixar de novo depois de trocar a capa.
 */
export default function CapaDaPropriedade({
  propriedadeId,
  temCapa,
  alt,
  versao = 0,
}: {
  propriedadeId: string
  temCapa: boolean
  alt: string
  versao?: number
}) {
  const [arquivo, setArquivo] = useState<Blob | null>(null)
  const [falhou, setFalhou] = useState(false)
  const url = useObjectUrl(arquivo)

  useEffect(() => {
    let ativo = true
    setArquivo(null)
    setFalhou(false)
    if (!temCapa) return
    baixarCapa(propriedadeId)
      .then((foto) => ativo && setArquivo(foto))
      .catch(() => ativo && setFalhou(true))
    return () => {
      ativo = false
    }
  }, [propriedadeId, temCapa, versao])

  if (!temCapa || falhou) {
    return (
      <div className="cover-placeholder organic-placeholder" aria-hidden="true">
        <Building2 />
      </div>
    )
  }
  if (!url) {
    return (
      <div className="cover-placeholder" role="status" aria-label="Carregando a capa">
        <LoaderCircle className="spin" aria-hidden="true" />
      </div>
    )
  }
  return <img src={url} width={800} height={360} alt={alt} />
}
