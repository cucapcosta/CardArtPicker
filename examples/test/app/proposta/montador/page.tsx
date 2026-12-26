import type { Metadata } from "next"
import { Topo } from "../Topo"
import { Montador } from "./Montador"

export const metadata: Metadata = { title: "Montador" }

export default function Pagina() {
  return (
    <>
      <Topo atual="Montador" />
      <Montador />
    </>
  )
}
