import type { CardType } from "cardartpicker"
import { idValido, type Arte } from "./arte"

export type EstadoLinha = "carregando" | "pronta" | "nao-achou" | "falhou"

export type LinhaDeck = {
  chave: string
  quantidade: number
  nome: string
  tipo: CardType
  set?: string
  arte: Arte | null
  /** Escolhida pela pessoa: a troca automática de fonte não mexe nela. */
  escolhida: boolean
  estado: EstadoLinha
}

export const CHAVE_DECK = "cap:proposta:deck:v1"

let contador = 0
export const novaChave = () => `${Date.now().toString(36)}-${(contador++).toString(36)}`

const texto = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max

function lerArte(v: unknown): Arte | null {
  if (typeof v !== "object" || v === null) return null
  const a = v as Record<string, unknown>
  if (!texto(a.id, 120) || !idValido(a.id) || !texto(a.nome, 200)) return null
  return {
    id: a.id,
    nome: a.nome,
    temVerso: a.temVerso === true,
    ...(texto(a.set, 10) ? { set: a.set } : {}),
    ...(texto(a.numero, 20) ? { numero: a.numero } : {}),
    ...(texto(a.artista, 120) ? { artista: a.artista } : {}),
    ...(typeof a.dpi === "number" ? { dpi: a.dpi } : {}),
  }
}

/** Lê linhas vindas do aparelho ou de um link, e descarta o que não tiver a forma esperada. */
export function lerDeck(v: unknown): LinhaDeck[] {
  if (!Array.isArray(v)) return []
  return v.slice(0, 1000).flatMap((bruta): LinhaDeck[] => {
    if (typeof bruta !== "object" || bruta === null) return []
    const l = bruta as Record<string, unknown>
    const quantidade = Number(l.quantidade)
    if (!texto(l.nome, 200) || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 250) return []
    const arte = lerArte(l.arte)
    return [{
      chave: novaChave(),
      quantidade,
      nome: l.nome,
      tipo: l.tipo === "token" ? "token" : "card",
      ...(texto(l.set, 10) ? { set: l.set } : {}),
      arte,
      escolhida: arte !== null && l.escolhida === true,
      // Sem arte, a tela procura de novo ao abrir.
      estado: arte ? "pronta" : l.estado === "nao-achou" ? "nao-achou" : "carregando",
    }]
  })
}

type Compacta = [quantidade: number, nome: string, tipo: 0 | 1, id: string | 0, nomeDaArte: string | 0, verso: 0 | 1, set: string | 0]

async function passar(dados: Uint8Array, fluxo: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const saida = new Blob([dados as BlobPart]).stream().pipeThrough(fluxo as ReadableWritablePair<Uint8Array, Uint8Array>)
  return new Uint8Array(await new Response(saida).arrayBuffer())
}

/**
 * A lista e as artes escolhidas num trecho que cabe no link, sem nada guardado no servidor.
 * Artes enviadas do aparelho ficam de fora: só existem onde foram abertas.
 */
export async function paraLink(linhas: LinhaDeck[]): Promise<string> {
  const compactas = linhas.map((l): Compacta => {
    const a = l.arte && !l.arte.id.startsWith("local:") ? l.arte : null
    return [l.quantidade, l.nome, l.tipo === "token" ? 1 : 0, a?.id ?? 0, a && a.nome !== l.nome ? a.nome : 0, a?.temVerso ? 1 : 0, a?.set ?? l.set ?? 0]
  })
  const bytes = await passar(new TextEncoder().encode(JSON.stringify(compactas)), new CompressionStream("deflate-raw"))
  let binario = ""
  for (const b of bytes) binario += String.fromCharCode(b)
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export async function doLink(trecho: string): Promise<LinhaDeck[]> {
  if (trecho.length > 60_000) return []
  try {
    const binario = atob(trecho.replace(/-/g, "+").replace(/_/g, "/"))
    const bytes = await passar(Uint8Array.from(binario, c => c.charCodeAt(0)), new DecompressionStream("deflate-raw"))
    if (bytes.byteLength > 1_000_000) return []
    const lido = JSON.parse(new TextDecoder().decode(bytes)) as unknown
    if (!Array.isArray(lido)) return []
    return lerDeck(lido.map(c => {
      if (!Array.isArray(c)) return null
      const [quantidade, nome, tipo, id, nomeDaArte, verso, set] = c as unknown[]
      return {
        quantidade, nome, tipo: tipo === 1 ? "token" : "card", set, escolhida: true,
        arte: id ? { id, nome: nomeDaArte || nome, temVerso: verso === 1, set } : null,
      }
    }))
  } catch {
    return []
  }
}

export const totalDeCartas = (linhas: LinhaDeck[]) => linhas.reduce((s, l) => s + l.quantidade, 0)
