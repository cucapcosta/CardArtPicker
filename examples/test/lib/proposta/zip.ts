const TABELA = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(dados: Uint8Array): number {
  let c = 0xffffffff
  for (const b of dados) c = TABELA[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** ZIP sem compressão, feito no aparelho: JPEG e PNG já são comprimidos, tentar de novo só gasta tempo. */
export function montarZip(arquivos: Array<{ nome: string; dados: Uint8Array }>): Uint8Array[] {
  const partes: Uint8Array[] = []
  const indice: Uint8Array[] = []
  let posicao = 0
  for (const { nome, dados } of arquivos) {
    const nomeBytes = new TextEncoder().encode(nome)
    const crc = crc32(dados)
    const comum = (v: DataView, em: number) => {
      v.setUint16(em, 20, true)
      v.setUint16(em + 2, 0x0800, true) // nomes em UTF-8
      v.setUint16(em + 4, 0, true)
      v.setUint16(em + 6, 0, true)
      v.setUint16(em + 8, 0x21, true) // 1980-01-01, a menor data que o formato aceita
      v.setUint32(em + 10, crc, true)
      v.setUint32(em + 14, dados.byteLength, true)
      v.setUint32(em + 18, dados.byteLength, true)
      v.setUint16(em + 22, nomeBytes.byteLength, true)
    }
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    comum(local, 4)
    partes.push(new Uint8Array(local.buffer), nomeBytes, dados)

    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    comum(central, 6)
    central.setUint32(42, posicao, true)
    indice.push(new Uint8Array(central.buffer), nomeBytes)
    posicao += 30 + nomeBytes.byteLength + dados.byteLength
  }
  const tamanhoIndice = indice.reduce((s, p) => s + p.byteLength, 0)
  const fim = new DataView(new ArrayBuffer(22))
  fim.setUint32(0, 0x06054b50, true)
  fim.setUint16(8, arquivos.length, true)
  fim.setUint16(10, arquivos.length, true)
  fim.setUint32(12, tamanhoIndice, true)
  fim.setUint32(16, posicao, true)
  return [...partes, ...indice, new Uint8Array(fim.buffer)]
}

export function nomeDeArquivo(nome: string): string {
  const limpo = nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  return limpo.slice(0, 80) || "carta"
}
