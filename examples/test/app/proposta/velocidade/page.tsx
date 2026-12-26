import type { Metadata } from "next"
import { Topo } from "../Topo"
import { Velocidade } from "./Velocidade"

export const metadata: Metadata = { title: "Velocidade" }

export default function Pagina() {
  return (
    <>
      <Topo atual="Velocidade" />
      <Velocidade />
    </>
  )
}
