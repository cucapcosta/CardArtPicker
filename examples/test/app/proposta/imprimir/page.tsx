import type { Metadata } from "next"
import { Topo } from "../Topo"
import { Imprimir } from "./Imprimir"

export const metadata: Metadata = { title: "Imprimir" }

export default function Pagina() {
  return (
    <>
      <Topo atual="Imprimir" />
      <Imprimir />
    </>
  )
}
