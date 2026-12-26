import { CARTA, type Folha } from "./folha"

export type ImagemPdf = { jpeg: Uint8Array; largura: number; altura: number }

const PT_POR_MM = 72 / 25.4
const n = (mm: number) => (mm * PT_POR_MM).toFixed(3)

/**
 * PDF com as cartas em tamanho real. Só o que a folha precisa: imagens JPEG, posições e linhas
 * de corte. Cada imagem entra uma vez no arquivo, mesmo que a carta se repita.
 */
export function montarPdf(folha: Folha, paginas: string[][], imagens: Map<string, ImagemPdf>, cortes: boolean): Uint8Array[] {
  const texto = new TextEncoder()
  const partes: Uint8Array[] = []
  const inicio: number[] = []
  let tamanho = 0
  const poe = (p: string | Uint8Array) => {
    const b = typeof p === "string" ? texto.encode(p) : p
    partes.push(b)
    tamanho += b.byteLength
  }
  const objeto = (id: number, ...conteudo: Array<string | Uint8Array>) => {
    inicio[id] = tamanho
    poe(`${id} 0 obj\n`)
    for (const c of conteudo) poe(c)
    poe("\nendobj\n")
  }

  const chaves = [...imagens.keys()]
  const idImagem = new Map(chaves.map((k, i) => [k, 3 + i]))
  const idPagina = (i: number) => 3 + chaves.length + i * 2

  // Os bytes acima de 127 no comentário avisam que o arquivo é binário.
  poe("%PDF-1.4\n%")
  poe(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
  // PrintScaling /None: o leitor já abre a impressão em 100%, sem "ajustar à página".
  objeto(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>")
  objeto(2, `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${idPagina(i)} 0 R`).join(" ")}] >>`)
  for (const k of chaves) {
    const img = imagens.get(k)!
    objeto(
      idImagem.get(k)!,
      `<< /Type /XObject /Subtype /Image /Width ${img.largura} /Height ${img.altura} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.byteLength} >>\nstream\n`,
      img.jpeg,
      "\nendstream",
    )
  }
  paginas.forEach((cartas, i) => {
    const linhas: string[] = []
    if (cortes) {
      linhas.push("0.5 G 0.25 w")
      for (const m of folha.marcas) {
        linhas.push(`${n(m.x1)} ${n(folha.altura - m.y1)} m ${n(m.x2)} ${n(folha.altura - m.y2)} l S`)
      }
    }
    const usadas = new Set<string>()
    cartas.forEach((k, vaga) => {
      const pos = folha.posicoes[vaga]
      const id = idImagem.get(k)
      if (!pos || id === undefined) return
      usadas.add(k)
      const y = folha.altura - pos.y - CARTA.altura
      linhas.push(`q ${n(CARTA.largura)} 0 0 ${n(CARTA.altura)} ${n(pos.x)} ${n(y)} cm /I${id} Do Q`)
    })
    const conteudo = texto.encode(linhas.join("\n"))
    const recursos = [...usadas].map(k => `/I${idImagem.get(k)} ${idImagem.get(k)} 0 R`).join(" ")
    objeto(
      idPagina(i),
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(folha.largura)} ${n(folha.altura)}] /Resources << /XObject << ${recursos} >> >> /Contents ${idPagina(i) + 1} 0 R >>`,
    )
    objeto(idPagina(i) + 1, `<< /Length ${conteudo.byteLength} >>\nstream\n`, conteudo, "\nendstream")
  })

  const total = 3 + chaves.length + paginas.length * 2
  const xref = tamanho
  poe(`xref\n0 ${total}\n0000000000 65535 f \n`)
  for (let id = 1; id < total; id++) poe(`${String(inicio[id]).padStart(10, "0")} 00000 n \n`)
  poe(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return partes
}
