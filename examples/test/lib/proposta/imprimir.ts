import { fonteDe, recorte, urlDaArte, urlPeloServidor, type Arte, type Face, type Tamanho } from "./arte"
import { CARTA } from "./folha"
import { lerArteLocal } from "./guardado"
import type { ImagemPdf } from "./pdf"

let pausaAte = 0

/** Lê a imagem direto da fonte, insistindo; se não der, pede ao servidor. */
export async function baixarImagem(arte: Arte, face: Face, tamanho: Tamanho): Promise<Blob> {
  if (fonteDe(arte) === "Sua arte") {
    const b = await lerArteLocal(arte.id)
    if (!b) throw new Error("a imagem não está mais neste aparelho")
    return b
  }
  const url = urlDaArte(arte.id, tamanho, face)
  if (!url) throw new Error("arte sem endereço")
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    await new Promise(r => setTimeout(r, Math.max(0, pausaAte - Date.now())))
    // A última tentativa é pelo servidor, para o navegador que não consegue ler a imagem direto.
    const r = await fetch(tentativa < 4 ? url : urlPeloServidor(url)).catch(() => null)
    if (r?.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) return await r.blob()
    if (r?.status === 404) break
    // O Google recusa por alguns segundos quem pede muitas imagens seguidas: todas esperam juntas.
    if (tentativa < 3) pausaAte = Math.max(pausaAte, Date.now() + 1000 * 2 ** tentativa)
  }
  throw new Error("a imagem não carregou")
}

const lado = (mm: number, dpi: number) => Math.round((mm / 25.4) * dpi)

/** A carta no tamanho do corte, 63 × 88 mm: sem a sangria e com os cantos preenchidos de preto. */
export async function prepararCarta(imagem: Blob, dpi: number): Promise<ImagemPdf> {
  const bitmap = await createImageBitmap(imagem)
  try {
    const largura = lado(CARTA.largura, dpi)
    const altura = lado(CARTA.altura, dpi)
    const tela = document.createElement("canvas")
    tela.width = largura
    tela.height = altura
    const c = tela.getContext("2d")
    if (!c) throw new Error("o navegador não abriu a área de desenho")
    // JPEG não tem transparência, e as cartas do Scryfall têm os cantos vazados.
    c.fillStyle = "#000"
    c.fillRect(0, 0, largura, altura)
    c.imageSmoothingQuality = "high"
    const { sx, sy, sl, sa } = recorte(bitmap.width, bitmap.height)
    c.drawImage(bitmap, sx, sy, sl, sa, 0, 0, largura, altura)
    const jpeg = await new Promise<Blob | null>(r => tela.toBlob(r, "image/jpeg", 0.92))
    // Solta a memória já: no celular, dezenas de telas grandes abertas derrubam a página.
    tela.width = tela.height = 0
    if (!jpeg) throw new Error("a imagem não pôde ser convertida")
    return { jpeg: new Uint8Array(await jpeg.arrayBuffer()), largura, altura }
  } finally {
    bitmap.close()
  }
}

export function entregar(partes: Uint8Array[], tipo: string, nome: string): number {
  const blob = new Blob(partes as BlobPart[], { type: tipo })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  return blob.size
}
