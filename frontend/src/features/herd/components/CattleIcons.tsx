import type { SVGProps } from 'react'

/** Cabeça de gado de frente (chifres, orelhas e focinho), em traço único. Desenhada em 24 × 24. */
const cabeca = (
  <>
    <path d="M 9.46 2.22 C 7.62 3.92 5.54 5.77 6.23 7.62 C 6.69 8.77 7.38 9.23 7.62 9.55" />
    <path d="M 9.46 2.22 C 8.54 3.92 6.92 5.08 7.85 6.46 C 8.31 7.02 8.86 6.92 9.14 7.02" />
    <path d="M 7.52 9.69 C 5.54 8.31 3.69 7.62 2.08 8.77 C 1.62 9.46 2.08 10.62 3.46 11.31 C 4.85 12.09 6.23 11.77 7.38 11.54" />
    <path d="M 14.45 2.22 C 16.29 3.92 18.37 5.77 17.68 7.62 C 17.22 8.77 16.52 9.23 16.29 9.55" />
    <path d="M 14.45 2.22 C 15.37 3.92 16.98 5.08 16.06 6.46 C 15.60 7.02 15.05 6.92 14.77 7.02" />
    <path d="M 16.38 9.69 C 18.37 8.31 20.22 7.62 21.83 8.77 C 22.29 9.46 21.83 10.62 20.45 11.31 C 19.06 12.09 17.68 11.77 16.52 11.54" />
    <path d="M 9.14 7.02 C 10.38 5.63 13.43 5.63 14.77 7.02" />
    <path d="M 7.38 11.54 L 8.77 19.38 C 8.86 20.54 8.77 21.00 9.92 21.00 L 14.08 21.00 C 15.23 21.00 15.23 20.54 15.09 19.38 L 16.43 11.54" />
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
