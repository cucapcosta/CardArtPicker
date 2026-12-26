"use client"

import { useRef, useState } from "react"
import { urlDaArte, type Arte, type Tamanho } from "@/lib/proposta/arte"
import { buscarPrimeiras, emFila } from "@/lib/proposta/busca"
import { EXEMPLO } from "@/lib/proposta/exemplo"
import { lerLista } from "@/lib/proposta/lista"
import { Carta } from "../Carta"

type Lado = { bytes: number; ms: number; chegaram: Arte[]; falhas: number; fim: boolean }
const VAZIO: Lado = { bytes: 0, ms: 0, chegaram: [], falhas: 0, fim: false }
const LADOS = [
  { id: "hoje", nome: "Hoje", tamanho: "original", explica: "A imagem de impressão, inteira, em cada carta da grade" },
  { id: "proposta", nome: "Proposta", tamanho: "tela", explica: "Uma imagem do tamanho da tela; a de impressão só entra no PDF" },
] as const satisfies ReadonlyArray<{ id: string; nome: string; tamanho: Tamanho; explica: string }>

const numero = (n: number, casas = 1) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas })
const mb = (bytes: number) => `${numero(bytes / 1_048_576)} MB`

export function Velocidade() {
  const [lados, setLados] = useState<Record<string, Lado>>({})
  const [estado, setEstado] = useState<"parado" | "medindo" | "falhou">("parado")
  const rodada = useRef(0)

  const medir = async () => {
    setEstado("medindo")
    setLados({})
    const vez = String(++rodada.current)
    const artes: Arte[] = []
    await buscarPrimeiras(
      lerLista(EXEMPLO).linhas.map((l, i) => ({ chave: String(i), ...l })),
      rs => { for (const r of rs) if (r.arte && r.arte !== "falhou") artes.push(r.arte) },
    )
    if (artes.length === 0) { setEstado("falhou"); return }
    // Um lado de cada vez, para um não tomar a conexão do outro.
    for (const l of LADOS) {
      const inicio = performance.now()
      let atual: Lado = VAZIO
      await emFila(artes, 6, async arte => {
        try {
          const r = await fetch(urlDaArte(arte.id, l.tamanho)!, { cache: "no-store" })
          if (!r.ok) throw new Error(String(r.status))
          const { size } = await r.blob()
          atual = { ...atual, bytes: atual.bytes + size, chegaram: [...atual.chegaram, arte] }
        } catch {
          atual = { ...atual, falhas: atual.falhas + 1 }
        }
        atual = { ...atual, ms: performance.now() - inicio }
        const agora = atual
        if (vez === String(rodada.current)) setLados(s => ({ ...s, [l.id]: agora }))
      })
      const agora = { ...atual, fim: true }
      setLados(s => ({ ...s, [l.id]: agora }))
    }
    setEstado("parado")
  }

  const hoje = lados.hoje
  const proposta = lados.proposta
  const maior = Math.max(hoje?.bytes ?? 0, proposta?.bytes ?? 0, 1)
  const vezes = hoje?.fim && proposta?.fim && proposta.bytes > 0 ? hoje.bytes / proposta.bytes : 0

  return (
    <main className="pp-main velo">
      <h1>A mesma lista, com a imagem do tamanho certo</h1>
      <p>
        O teste baixa as artes da lista de exemplo das duas formas, neste aparelho e nesta conexão.
        Gasta perto de 20 MB da sua internet.
      </p>
      <button type="button" className="pp-botao forte" disabled={estado === "medindo"} onClick={() => void medir()}>
        {estado === "medindo" ? "Medindo" : hoje ? "Medir de novo" : "Medir neste aparelho"}
      </button>
      {estado === "falhou" && <p className="pp-aviso atencao">A busca das cartas não respondeu. Tente de novo em um minuto.</p>}
      {vezes > 0 && <p className="velo-placar" aria-live="polite">A proposta baixa <strong>{numero(vezes, 0)} vezes menos</strong> dados.</p>}
      <div className="velo-lados">
        {LADOS.map(l => {
          const d = lados[l.id] ?? VAZIO
          return (
            <section key={l.id} aria-label={l.nome} className={l.id}>
              <h2>{l.nome}</h2>
              <p className="pp-fraco">{l.explica}</p>
              <div className="velo-trilho"><span style={{ width: `${(d.bytes / maior) * 100}%` }} /></div>
              <p className="velo-numeros"><strong>{mb(d.bytes)}</strong> em {numero(d.ms / 1000)} s</p>
              {d.falhas > 0 && <p className="pp-fraco">{d.falhas} não carregaram</p>}
              <div className="velo-cartas">
                {d.chegaram.map(a => <Carta key={a.id} arte={a} tamanho={l.tamanho} alt={a.nome} />)}
              </div>
            </section>
          )
        })}
      </div>
    </main>
  )
}
