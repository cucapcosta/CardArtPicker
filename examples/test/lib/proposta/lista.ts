import type { CardType } from "cardartpicker"

/** Uma linha da lista, com as cópias juntas: "4 Lightning Bolt" é uma linha só, não quatro. */
export type LinhaLida = {
  quantidade: number
  nome: string
  tipo: CardType
  set?: string
}

export type ListaLida = {
  linhas: LinhaLida[]
  /** Linhas que parecem carta mas não deu para entender; a tela mostra em vez de sumir com elas. */
  ignoradas: Array<{ linha: number; texto: string }>
}

const FICHAS = /^(tokens?|fichas?)\s*:?$/i
const SECAO =
  /^(deck|main(board)?|principal|commanders?|comandantes?|companion|companheiro|sideboard|reserva|maybeboard|considering|about|sobre)\s*(\(\d+\))?\s*:?$/i
const QUANTIDADE_MAXIMA = 250

/** Tira o que Moxfield e Archidekt põem depois da carta: acabamento, categoria e cor da etiqueta. */
function semEnfeites(texto: string): string {
  return texto
    .replace(/\s+\*[A-Z]+\*/g, "")
    .replace(/\s+\^[^^]*\^/g, "")
    .replace(/\s+\[[^\]]*\]/g, "")
    .replace(/\s+#\S.*$/, "")
    .trim()
}

export function lerLista(texto: string): ListaLida {
  const juntas = new Map<string, LinhaLida>()
  const ignoradas: ListaLida["ignoradas"] = []
  let tipo: CardType = "card"

  texto.split(/\r?\n/).forEach((bruta, i) => {
    let linha = bruta.trim()
    if (linha === "" || linha.startsWith("//") || linha.startsWith("#")) return
    if (FICHAS.test(linha)) { tipo = "token"; return }
    if (SECAO.test(linha)) { tipo = "card"; return }
    // Cabeçalho do Arena: "About" seguido de "Name Nome do deck".
    if (/^name\s/i.test(linha) && juntas.size === 0) return

    linha = semEnfeites(linha.replace(/^SB:\s*/i, ""))
    const partes = /^(?:(\d+)\s*[xX]?\s+)?(.*?)(?:\s+\(([A-Za-z0-9]{2,6})\)(?:\s+\S+)?)?$/.exec(linha)
    const nome = partes?.[2]?.trim() ?? ""
    const quantidade = partes?.[1] === undefined ? 1 : Number(partes[1])
    if (!/\p{L}/u.test(nome) || quantidade < 1 || quantidade > QUANTIDADE_MAXIMA) {
      ignoradas.push({ linha: i + 1, texto: bruta.trim() })
      return
    }
    const set = partes?.[3]?.toUpperCase()
    const chave = `${tipo}:${nome.toLowerCase()}:${set ?? ""}`
    const igual = juntas.get(chave)
    if (igual) igual.quantidade += quantidade
    else juntas.set(chave, { quantidade, nome, tipo, ...(set ? { set } : {}) })
  })

  return { linhas: [...juntas.values()], ignoradas }
}

/** Nomes a tentar, em ordem. Carta de duas faces é achada pela frente; o nome inteiro fica de reserva. */
export function nomesDeBusca(nome: string): string[] {
  const frente = nome.split(/\s*\/\/\s*/)[0]!.trim()
  return frente !== "" && frente !== nome ? [frente, nome] : [nome]
}
