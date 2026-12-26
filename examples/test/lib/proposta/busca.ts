import type { CardOption, CardType, SourceResult } from "cardartpicker"
import { arteDaOpcao, ordenarOpcoes, type Arte, type Fonte } from "./arte"
import { nomesDeBusca } from "./lista"

const API = "/api/cardartpicker"
export const POR_PAGINA = 100
const POR_PEDIDO = 60

type Pedido = { chave: string; nome: string; tipo: CardType; set?: string }

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init)
  if (!r.ok) throw new Error(`${r.status}`)
  return (await r.json()) as T
}

async function padroes(cartas: Array<{ name: string; type: CardType; setHint?: string }>): Promise<Record<string, CardOption | null>> {
  return json(`${API}/defaults`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cards: cartas }),
  })
}

/**
 * A primeira arte de cada carta. Entrega em partes, para a tela ir enchendo. `arte: null` quer dizer
 * que nenhuma fonte conhece a carta; falha de rede chega como `"falhou"`, que é outra coisa.
 */
export async function buscarPrimeiras(
  pedidos: Pedido[],
  aoChegar: (respostas: Array<{ chave: string; arte: Arte | null | "falhou" }>) => void,
): Promise<void> {
  // A resposta vem por nome: duas edições da mesma carta vão em pedidos separados.
  const lotes: Pedido[][] = []
  for (const p of pedidos) {
    const nome = nomesDeBusca(p.nome)[0]!.toLowerCase()
    const lote = lotes.find(l => l.length < POR_PEDIDO && !l.some(q => q.tipo === p.tipo && nomesDeBusca(q.nome)[0]!.toLowerCase() === nome))
    if (lote) lote.push(p)
    else lotes.push([p])
  }
  for (const lote of lotes) {
    try {
      const corpo = (nome: string, p: Pedido) => ({ name: nome, type: p.tipo, ...(p.set ? { setHint: p.set } : {}) })
      const achadas = await padroes(lote.map(p => corpo(nomesDeBusca(p.nome)[0]!, p)))
      const de = (r: Record<string, CardOption | null>, p: Pedido, nome: string) => {
        const o = r[`${p.tipo}:${nome.toLowerCase()}`]
        return o ? arteDaOpcao(o) : null
      }
      const respostas = lote.map(p => ({ chave: p.chave, arte: de(achadas, p, nomesDeBusca(p.nome)[0]!) }))
      const faltam = lote.filter((p, i) => respostas[i]!.arte === null && nomesDeBusca(p.nome).length > 1)
      if (faltam.length > 0) {
        const inteiras = await padroes(faltam.map(p => corpo(p.nome, p)))
        for (const p of faltam) respostas.find(r => r.chave === p.chave)!.arte = de(inteiras, p, p.nome)
      }
      aoChegar(respostas)
    } catch {
      aoChegar(lote.map(p => ({ chave: p.chave, arte: "falhou" as const })))
    }
  }
}

export type Pagina = { artes: Arte[]; total: Record<string, number>; temMais: boolean; semResposta: Fonte[] }

const paginas = new Map<string, Promise<Pagina>>()

/** Uma página de opções, juntando as fontes. Repetir o pedido na mesma visita não vai à rede de novo. */
export function buscarOpcoes(nome: string, tipo: CardType, pagina: number, set?: string): Promise<Pagina> {
  const frente = nomesDeBusca(nome)[0]!
  const chave = `${tipo}:${frente.toLowerCase()}:${set ?? ""}:${pagina}`
  const pronta = paginas.get(chave)
  if (pronta) return pronta
  const pedido = (async (): Promise<Pagina> => {
    const q = new URLSearchParams({ name: frente, type: tipo, offset: String(pagina * POR_PAGINA), limit: String(POR_PAGINA) })
    const r = await json<SourceResult[]>(`${API}/options?${q}`)
    const artes = r.flatMap(f => f.ok ? f.options : []).map(arteDaOpcao).filter((a): a is Arte => a !== null)
    return {
      artes: ordenarOpcoes(artes, frente, set),
      total: Object.fromEntries(r.flatMap(f => f.ok ? [[f.source, f.total]] : [])),
      temMais: r.some(f => f.ok && f.hasMore),
      semResposta: r.flatMap(f => f.ok ? [] : [f.source as Fonte]),
    }
  })()
  paginas.set(chave, pedido)
  // Uma fonte que falhou agora pode responder daqui a pouco: não guarda essa página.
  pedido.then(p => { if (p.semResposta.length > 0) paginas.delete(chave) }, () => paginas.delete(chave))
  return pedido
}

export async function emFila<T>(itens: T[], juntos: number, fazer: (item: T, i: number) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(juntos, itens.length) }, async () => {
    while (i < itens.length) {
      const atual = i++
      await fazer(itens[atual]!, atual)
    }
  }))
}
