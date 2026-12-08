import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '@/shared/api/client'
import type { MovimentacaoApi, PastoApi } from '@/shared/api/contracts'
import {
  listarMovimentacoes,
  listarPastos,
  listarRegistros,
  obterRegistro,
  type Registro,
  type RegistroDetalhe,
} from '@/features/herd/api'

export type Carga<T> =
  | { estado: 'carregando' }
  | { estado: 'erro'; naoEncontrado: boolean }
  | { estado: 'pronto'; dados: T }

/**
 * Carrega da API ao montar e quando a chave muda. `definir` troca os dados sem nova
 * requisição (resposta de uma alteração); `recarregar` busca de novo.
 */
function useCarga<T>(chave: string, carregar: () => Promise<T>) {
  const [carga, setCarga] = useState<Carga<T> & { chave: string }>({
    estado: 'carregando',
    chave,
  })
  const [versao, setVersao] = useState(0)

  useEffect(() => {
    let ativo = true
    carregar()
      .then((dados) => ativo && setCarga({ estado: 'pronto', dados, chave }))
      .catch((erro: unknown) => {
        const naoEncontrado =
          erro instanceof ApiError && (erro.status === 404 || erro.status === 422)
        if (ativo) setCarga({ estado: 'erro', naoEncontrado, chave })
      })
    return () => {
      ativo = false
    }
    // A chave identifica o que carregar; carregar muda a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, versao])

  const recarregar = useCallback(() => {
    setCarga({ estado: 'carregando', chave })
    setVersao((atual) => atual + 1)
  }, [chave])
  const definir = useCallback((dados: T) => setCarga({ estado: 'pronto', dados, chave }), [chave])

  // Enquanto a chave nova não carregou, não mostra os dados da anterior.
  const atual: Carga<T> = carga.chave === chave ? carga : { estado: 'carregando' }
  return { carga: atual, recarregar, definir }
}

export function useRegistros(propriedadeId: string) {
  return useCarga<Registro[]>(propriedadeId, () => listarRegistros(propriedadeId))
}

export function useRegistro(propriedadeId: string, registroId: string | undefined) {
  return useCarga<RegistroDetalhe>(`${propriedadeId}/${registroId ?? ''}`, () =>
    registroId
      ? obterRegistro(propriedadeId, registroId)
      : Promise.reject(new ApiError('Lote ou animal não encontrado.', 404)),
  )
}

/** RF06: pastos da propriedade, com `definir` para trocar a lista depois de uma alteração. */
export function usePastos(propriedadeId: string) {
  return useCarga<PastoApi[]>(propriedadeId, () => listarPastos(propriedadeId))
}

/** RF07: entradas e baixas do registro. */
export function useMovimentacoes(propriedadeId: string, registroId: string) {
  return useCarga<MovimentacaoApi[]>(`${propriedadeId}/${registroId}/movimentacoes`, () =>
    listarMovimentacoes(propriedadeId, registroId),
  )
}
