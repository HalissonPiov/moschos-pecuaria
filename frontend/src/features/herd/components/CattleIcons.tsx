import type { SVGProps } from 'react'

/** Cabeça de gado de frente, no traço dos ícones lucide. Desenhada em 24 × 24. */
const cabeca = (
  <>
    <path d="M7.5 7.5c1.6-.9 7.4-.9 9 0l1.4 3.8c.3 2.8-.9 4.8-2.1 6.2-.7.9-1.2 2.2-3.8 2.2s-3.1-1.3-3.8-2.2C7 16.1 5.8 14.1 6.1 11.3z" />
    <path d="M7.7 9.2 3.3 8.4c-.7 1.5.1 3.2 2.8 3.9" />
    <path d="m16.3 9.2 4.4-.8c.7 1.5-.1 3.2-2.8 3.9" />
    <path d="M8.9 7.3C8.5 5.6 7.2 4.4 5.6 4" />
    <path d="M15.1 7.3c.4-1.7 1.7-2.9 3.3-3.3" />
    <path d="M9.2 16c0-1.1 1.2-1.9 2.8-1.9s2.8.8 2.8 1.9-1.2 2.1-2.8 2.1S9.2 17.1 9.2 16z" />
    <path d="M10.9 16h.01M13.1 16h.01M9.6 11.2h.01M14.4 11.2h.01" strokeWidth="1.9" />
  </>
)

const base = {
  xmlns: 'http://www.w3.org/2000/svg',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

/** Uma cabeça de gado: o animal individual. */
export function CowIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base} width="24" height="24" viewBox="0 0 24 24" {...props}>
      {cabeca}
    </svg>
  )
}

/** Três cabeças de gado lado a lado: o lote. A do meio é maior. */
export function HerdIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base} width="48" height="24" viewBox="0 0 48 24" {...props}>
      <g transform="translate(-1 7.8) scale(.6)" strokeWidth="2.5">
        {cabeca}
      </g>
      <g transform="translate(12 0)">{cabeca}</g>
      <g transform="translate(35 7.8) scale(.6)" strokeWidth="2.5">
        {cabeca}
      </g>
    </svg>
  )
}
