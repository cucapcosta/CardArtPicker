import type { CardOption } from "cardartpicker"
import { CARTA } from "./folha"

export type Fonte = "Scryfall" | "MPC Fill" | "Sua arte"
export type Face = "frente" | "verso"

/** O mínimo para remontar a imagem de uma carta. Cabe no aparelho e num link. */
export type Arte = {
  /** `scryfall:<uuid>`, `mpcfill:<id do Drive>` ou `local:<chave>` (arquivo guardado neste aparelho). */
  id: string
  nome: string
  temVerso: boolean
  set?: string
  numero?: string
  artista?: string
  dpi?: number
}

const ID_SCRYFALL = /^scryfall:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
const ID_MPC = /^mpcfill:([A-Za-z0-9_-]{10,80})$/
const ID_LOCAL = /^local:[a-z0-9]{8,40}$/

export function idValido(id: string): boolean {
  return ID_SCRYFALL.test(id) || ID_MPC.test(id) || ID_LOCAL.test(id)
}

export function fonteDe(arte: Pick<Arte, "id">): Fonte {
  if (arte.id.startsWith("scryfall:")) return "Scryfall"
  if (arte.id.startsWith("mpcfill:")) return "MPC Fill"
  return "Sua arte"
}

export function arteDaOpcao(o: CardOption): Arte | null {
  if (!idValido(o.id)) return null
  return {
    id: o.id,
    nome: o.cardName,
    temVerso: Boolean(o.backImageUrl),
    ...(o.meta.setCode ? { set: o.meta.setCode } : {}),
    ...(o.meta.collectorNumber ? { numero: o.meta.collectorNumber } : {}),
    ...(o.meta.artist ? { artista: o.meta.artist } : {}),
    ...(o.meta.dpi ? { dpi: o.meta.dpi } : {}),
  }
}

/** `miniatura`: grade de opções. `tela`: carta na lista. `folha300`/`folha600`: impressão. `original`: o que o site usa hoje. */
export type Tamanho = "miniatura" | "tela" | "folha300" | "folha600" | "original"

const SCRYFALL: Record<Tamanho, [versao: string, extensao: string]> = {
  miniatura: ["normal", "jpg"],
  tela: ["normal", "jpg"],
  folha300: ["png", "png"],
  folha600: ["png", "png"],
  original: ["png", "png"],
}

// `-rj` pede JPEG ao Google: parte das artes do MPC Fill é PNG, que pesa várias vezes mais.
const MPC: Record<Tamanho, string> = {
  miniatura: "w360-rj",
  tela: "w520-rj",
  folha300: "w900",
  folha600: "w1700",
  original: "w1600",
}

/** Endereço da imagem, montado do id. null para arte guardada no aparelho (ver `guardado.ts`). */
export function urlDaArte(id: string, tamanho: Tamanho, face: Face = "frente"): string | null {
  const s = ID_SCRYFALL.exec(id)?.[1]
  if (s) {
    const [versao, extensao] = SCRYFALL[tamanho]
    return `https://cards.scryfall.io/${versao}/${face === "verso" ? "back" : "front"}/${s[0]}/${s[1]}/${s}.${extensao}`
  }
  const m = ID_MPC.exec(id)?.[1]
  // O endereço direto do Google aceita leitura pelo navegador; o drive.google.com/thumbnail, não.
  if (m) return `https://lh3.googleusercontent.com/d/${m}=${MPC[tamanho]}`
  return null
}

/** Rota de reserva, pelo servidor, quando o navegador não consegue ler a imagem direto. */
export function urlPeloServidor(url: string): string {
  return `/api/cardartpicker/img?u=${encodeURIComponent(url)}`
}

/**
 * Medidas do MPC: 822 × 1122 px com sangria, 750 × 1050 px depois do corte. O Scryfall já vem
 * cortado (745 × 1040). A proporção separa os dois sem depender da fonte.
 */
const SANGRIA = { x: 36 / 822, y: 36 / 1122 }
const PROPORCAO_LIMITE = 0.7245

export function temSangria(largura: number, altura: number): boolean {
  return altura > 0 && largura / altura > PROPORCAO_LIMITE && largura / altura < 0.76
}

/**
 * O pedaço da imagem que vira a carta de 63 × 88 mm. Tira a sangria quando há; uma imagem de outra
 * proporção perde as sobras em vez de esticar, igual à prévia na tela.
 */
export function recorte(largura: number, altura: number): { sx: number; sy: number; sl: number; sa: number } {
  if (temSangria(largura, altura)) {
    const sx = largura * SANGRIA.x
    const sy = altura * SANGRIA.y
    return { sx, sy, sl: largura - 2 * sx, sa: altura - 2 * sy }
  }
  const proporcao = CARTA.largura / CARTA.altura
  const sl = Math.min(largura, altura * proporcao)
  const sa = Math.min(altura, largura / proporcao)
  return { sx: (largura - sl) / 2, sy: (altura - sa) / 2, sl, sa }
}

const frenteDe = (nome: string) => nome.split(" // ")[0]!

/**
 * Põe primeiro as artes da carta pedida: o Scryfall também devolve cartas que só têm uma parte com
 * esse nome. Pedido em português não bate com o nome em inglês; aí vale o nome que mais aparece.
 */
export function ordenarOpcoes(opcoes: Arte[], pedido: string, set?: string): Arte[] {
  const oficiais = opcoes.filter(a => fonteDe(a) === "Scryfall").map(a => a.nome.toLowerCase())
  let quer = pedido.toLowerCase()
  if (!oficiais.some(nome => nome === quer || frenteDe(nome) === quer)) {
    const vezes = new Map<string, number>()
    for (const nome of oficiais) vezes.set(nome, (vezes.get(nome) ?? 0) + 1)
    quer = [...vezes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? quer
  }
  const nota = (a: Arte): number => {
    if (fonteDe(a) !== "Scryfall") return 0
    const nome = a.nome.toLowerCase()
    const certa = nome === quer || frenteDe(nome) === quer
    return (certa ? 2 : 0) + (certa && set && a.set === set ? 1 : 0)
  }
  return opcoes.map((a, i) => ({ a, i, n: nota(a) })).sort((x, y) => y.n - x.n || x.i - y.i).map(x => x.a)
}
