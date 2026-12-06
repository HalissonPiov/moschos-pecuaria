import { useEffect, useState } from 'react'
import { Edit3 } from 'lucide-react'
import type { CorrecaoApi } from '@/shared/api/contracts'
import { listarCorrecoes } from '@/features/sales/api'
import { isoParaBr } from '@/features/herd/model'
import { decimal, money } from '@/shared/demo/data'

const acoes: Record<CorrecaoApi['acao'], string> = {
  lancamento: 'Custo lançado depois da venda total',
  edicao: 'Edição',
  estorno: 'Estorno',
}

/** Na ordem em que aparecem: o que mais muda o resultado vem primeiro. */
const rotulos: Record<string, [string, 'dinheiro' | 'data' | 'numero' | 'texto']> = {
  valor: ['Valor', 'dinheiro'],
  descricao: ['Descrição', 'texto'],
  categoria: ['Categoria', 'texto'],
  data_compra: ['Data da compra', 'data'],
  preco_arroba: ['Preço da @', 'dinheiro'],
  quantidade: ['Cabeças', 'numero'],
  arrobas: ['Arrobas', 'numero'],
  data_venda: ['Data da venda', 'data'],
  despesas: ['Despesas', 'dinheiro'],
  custo_alocado: ['Custo alocado', 'dinheiro'],
}

function formatar(chave: string, valor: string | number | null) {
  if (valor === null || valor === '') return '—'
  const tipo = rotulos[chave]?.[1] ?? 'texto'
  if (tipo === 'dinheiro') return money(Number(valor))
  if (tipo === 'data') return isoParaBr(String(valor))
  if (tipo === 'numero') return decimal(Number(valor), Number.isInteger(Number(valor)) ? 0 : 2)
  return String(valor)
}

/**
 * RN05 (A13): correções justificadas dos custos e das vendas do registro, com os valores de
 * antes. Fica no detalhe do lote enquanto a aba Histórico (A4) não existe (decidido em 04/12).
 */
export default function LotCorrections({
  propertyId,
  registroId,
  locked,
}: {
  propertyId: string
  registroId: string
  locked: boolean
}) {
  const [items, setItems] = useState<CorrecaoApi[] | null>(null)

  useEffect(() => {
    let active = true
    listarCorrecoes(propertyId, registroId)
      .then((lista) => active && setItems(lista))
      .catch(() => active && setItems([]))
    return () => {
      active = false
    }
  }, [propertyId, registroId])

  if (!items || (!items.length && !locked)) return null
  return (
    <section className="lot-corrections" aria-labelledby="lot-corrections-title">
      <div className="detail-panel__heading">
        <div>
          <span className="eyebrow">RN05 · REGISTRO DE AUDITORIA</span>
          <h2 id="lot-corrections-title">Correções com justificativa</h2>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="payable-empty">
          Nenhuma correção. Para corrigir um custo ou uma venda, abra-o e use Corrigir com
          justificativa.
        </p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <Edit3 aria-hidden="true" />
              <div>
                <strong>
                  {item.entidade === 'venda' ? 'Venda' : 'Custo'} · {acoes[item.acao]}
                </strong>
                <small>
                  {isoParaBr(item.criado_em.slice(0, 10))} · por {item.autor ?? '—'}
                </small>
                <p>“{item.justificativa}”</p>
                {item.valores_anteriores && (
                  <dl>
                    {Object.keys(rotulos)
                      .filter((chave) => chave in item.valores_anteriores!)
                      .map((chave) => [chave, item.valores_anteriores![chave]] as const)
                      .map(([chave, valor]) => (
                        <div key={chave}>
                          <dt>{rotulos[chave][0]} antes</dt>
                          <dd>{formatar(chave, valor)}</dd>
                        </div>
                      ))}
                  </dl>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
