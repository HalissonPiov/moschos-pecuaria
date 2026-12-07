import type { SVGProps } from 'react'

/** Ícone de pasto (touceira de grama), no mesmo traço dos ícones lucide do sistema. */
export default function GrassIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M2 21h20" />
      <path d="M3.5 21C2.5 16 3 12.5 5.5 9.5c2 3 3 7.5 3 11.5" />
      <path d="M9 21C8 14 10 7 13.5 3c1.5 5 1.5 11 1.5 18" />
      <path d="M15.5 21c0-5 2-9 5.5-11.5.5 4.5-.5 8.5-1.5 11.5" />
    </svg>
  )
}
