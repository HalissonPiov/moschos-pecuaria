import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { money } from '@/shared/demo/data'
import { isoParaBr } from '@/features/herd/model'
import { nomeDaPraca, type QuoteRow } from '@/features/market/model'

function descrever(quote: QuoteRow) {
  return `${isoParaBr(quote.date)} · ${nomeDaPraca(quote.market, quote.subMarket)} · ${quote.source}`
}

/**
 * Legenda com a cotação salva que deu o preço da venda e, recolhido, o menu para usar outra.
 * O menu fica sobreposto ao formulário; Esc ou um clique fora fecham sem mudar o preço.
 */
export function SavedQuotePicker({
  quotes,
  selectedId,
  onPick,
}: {
  /** Da mais recente para a mais antiga. */
  quotes: QuoteRow[]
  /** Cotação usada no preço; vazio quando o preço foi digitado. */
  selectedId: string
  onPick: (quote: QuoteRow) => void
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selected = quotes.find((quote) => quote.id === selectedId)

  useEffect(() => {
    if (!open) return
    wrapperRef.current
      ?.querySelector<HTMLElement>('[aria-checked="true"], [role="menuitemradio"]')
      ?.focus()
    function closeOutside(event: MouseEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOutside)
    return () => document.removeEventListener('mousedown', closeOutside)
  }, [open])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return
    if (event.key === 'Escape') {
      // Fecha só o menu, não o painel da venda.
      event.stopPropagation()
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = Array.from(
      wrapperRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [],
    )
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1
    items[(next + items.length) % items.length]?.focus()
  }

  function pick(quote: QuoteRow) {
    onPick(quote)
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div className="saved-quote" ref={wrapperRef} onKeyDown={onKeyDown}>
      <p className="saved-quote__caption">
        {selected ? (
          <>
            Cotação usada: <strong>{descrever(selected)}</strong>
          </>
        ) : (
          'Preço digitado, sem cotação salva.'
        )}
      </p>
      <button
        ref={triggerRef}
        type="button"
        className="inline-shortcut saved-quote__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((atual) => !atual)}
      >
        Usar outra cotação salva
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <ul id={menuId} role="menu" aria-label="Cotações salvas em Mercado" className="saved-quote__menu">
          {quotes.map((quote) => (
            <li key={quote.id} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={quote.id === selectedId}
                onClick={() => pick(quote)}
              >
                <span>{descrever(quote)}</span>
                <strong>{money(quote.value)} / @</strong>
                {quote.id === selectedId && <Check aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
