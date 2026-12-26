import "./proposta.css"
import type { ReactNode } from "react"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: { default: "Proposta para o CardArtPicker", template: "%s · Proposta do CardArtPicker" },
  description: "Rotas de teste com as melhorias propostas para o CardArtPicker.",
  robots: { index: false, follow: false },
}

export default function PropostaLayout({ children }: { children: ReactNode }) {
  return <div className="pp" lang="pt-BR">{children}</div>
}
