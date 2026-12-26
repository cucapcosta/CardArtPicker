import Link from "next/link"

const PAGINAS = [
  { href: "/proposta", nome: "Proposta" },
  { href: "/proposta/montador", nome: "Montador" },
  { href: "/proposta/imprimir", nome: "Imprimir" },
  { href: "/proposta/velocidade", nome: "Velocidade" },
] as const

export function Topo({ atual }: { atual: (typeof PAGINAS)[number]["nome"] }) {
  return (
    <header className="pp-topo">
      <span className="pp-marca">CardArtPicker <em>em teste</em></span>
      <nav aria-label="Páginas de teste">
        {PAGINAS.map(p => (
          <Link key={p.href} href={p.href} aria-current={p.nome === atual ? "page" : undefined}>{p.nome}</Link>
        ))}
      </nav>
    </header>
  )
}
