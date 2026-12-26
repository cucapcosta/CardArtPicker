/** Tamanho de uma carta de Magic depois do corte, em mm. */
export const CARTA = { largura: 63, altura: 88 }

export const PAPEIS = {
  a4: { nome: "A4", largura: 210, altura: 297 },
  carta: { nome: "Carta (Letter)", largura: 215.9, altura: 279.4 },
  a3: { nome: "A3", largura: 297, altura: 420 },
} as const

export type Papel = keyof typeof PAPEIS

/** Margem que toda impressora comum consegue deixar em branco. */
const MARGEM_MINIMA = 4

export type Posicao = { x: number; y: number }
export type Marca = { x1: number; y1: number; x2: number; y2: number }

export type Folha = {
  largura: number
  altura: number
  colunas: number
  linhas: number
  porFolha: number
  /** Canto superior esquerdo de cada carta, em mm a partir do canto superior esquerdo do papel. */
  posicoes: Posicao[]
  /** Linhas de corte. Ficam fora das cartas: nas margens e no espaço entre elas. */
  marcas: Marca[]
}

export function montarFolha(papel: Papel, espaco: number): Folha {
  const { largura, altura } = PAPEIS[papel]
  const cabem = (total: number, lado: number) =>
    Math.max(1, Math.floor((total - 2 * MARGEM_MINIMA + espaco) / (lado + espaco)))
  const colunas = cabem(largura, CARTA.largura)
  const linhas = cabem(altura, CARTA.altura)
  const blocoL = colunas * CARTA.largura + (colunas - 1) * espaco
  const blocoA = linhas * CARTA.altura + (linhas - 1) * espaco
  const x0 = (largura - blocoL) / 2
  const y0 = (altura - blocoA) / 2

  const xs = Array.from({ length: colunas }, (_, c) => x0 + c * (CARTA.largura + espaco))
  const ys = Array.from({ length: linhas }, (_, l) => y0 + l * (CARTA.altura + espaco))
  const posicoes = ys.flatMap(y => xs.map(x => ({ x, y })))

  const bordasX = [...new Set(xs.flatMap(x => [x, x + CARTA.largura]))]
  const bordasY = [...new Set(ys.flatMap(y => [y, y + CARTA.altura]))]
  const marcas: Marca[] = []
  const AFASTA = 0.5
  for (const x of bordasX) {
    marcas.push({ x1: x, y1: 0, x2: x, y2: y0 - AFASTA })
    marcas.push({ x1: x, y1: y0 + blocoA + AFASTA, x2: x, y2: altura })
    if (espaco > 0) for (const y of ys.slice(1)) marcas.push({ x1: x, y1: y - espaco, x2: x, y2: y })
  }
  for (const y of bordasY) {
    marcas.push({ x1: 0, y1: y, x2: x0 - AFASTA, y2: y })
    marcas.push({ x1: x0 + blocoL + AFASTA, y1: y, x2: largura, y2: y })
    if (espaco > 0) for (const x of xs.slice(1)) marcas.push({ x1: x - espaco, y1: y, x2: x, y2: y })
  }
  return { largura, altura, colunas, linhas, porFolha: colunas * linhas, posicoes, marcas }
}

export function dividir<T>(itens: T[], porFolha: number): T[][] {
  const folhas: T[][] = []
  for (let i = 0; i < itens.length; i += porFolha) folhas.push(itens.slice(i, i + porFolha))
  return folhas
}
