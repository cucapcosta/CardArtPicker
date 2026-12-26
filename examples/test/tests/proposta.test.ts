import assert from "node:assert/strict"
import { test } from "node:test"
import JSZip from "jszip"
import { arteDaOpcao, idValido, ordenarOpcoes, recorte, temSangria, urlDaArte, type Arte } from "../lib/proposta/arte"
import { doLink, lerDeck, paraLink, type LinhaDeck } from "../lib/proposta/deck"
import { CARTA, dividir, montarFolha, PAPEIS, type Papel } from "../lib/proposta/folha"
import { lerLista, nomesDeBusca } from "../lib/proposta/lista"
import { montarPdf } from "../lib/proposta/pdf"
import { montarZip, nomeDeArquivo } from "../lib/proposta/zip"

const SF = "scryfall:11e12a84-e7be-4afc-a230-c2e644743fa8"
const MPC = "mpcfill:1J9UOxxd0f7bZiTP8YGeucvoAJ0CjezE8"

test("lista: lê exportações do Moxfield, Archidekt e Arena", () => {
  const { linhas, ignoradas } = lerLista([
    "About", "Name Meu deck", "", "Deck", "Sol Ring", "1x Brainstorm", "1 Sol Ring (C21) 472 *F*",
    "1x Lightning Bolt (2x2) 117 [Burn] ^Have,#37d67a^", "Sideboard:", "SB: 2 Duress", "1 Fire // Ice",
    "// comentário", "Fichas:", "2 Tesouro", "123",
  ].join("\n"))
  assert.deepEqual(linhas, [
    { quantidade: 1, nome: "Sol Ring", tipo: "card" },
    { quantidade: 1, nome: "Brainstorm", tipo: "card" },
    { quantidade: 1, nome: "Sol Ring", tipo: "card", set: "C21" },
    { quantidade: 1, nome: "Lightning Bolt", tipo: "card", set: "2X2" },
    { quantidade: 2, nome: "Duress", tipo: "card" },
    { quantidade: 1, nome: "Fire // Ice", tipo: "card" },
    { quantidade: 2, nome: "Tesouro", tipo: "token" },
  ])
  assert.deepEqual(ignoradas, [{ linha: 15, texto: "123" }])
})

test("lista: junta linhas repetidas e volta às cartas depois das fichas", () => {
  const { linhas } = lerLista("2 Forest\nTOKENS:\n1 Soldier\nSideboard\n3 forest\n1 +2 Mace")
  assert.deepEqual(linhas.map(l => [l.quantidade, l.nome, l.tipo]), [[5, "Forest", "card"], [1, "Soldier", "token"], [1, "+2 Mace", "card"]])
})

test("lista: carta de duas faces é procurada pela frente e depois pelo nome inteiro", () => {
  assert.deepEqual(nomesDeBusca("Arlinn, the Pack's Hope // Arlinn, the Moon's Fury"), ["Arlinn, the Pack's Hope", "Arlinn, the Pack's Hope // Arlinn, the Moon's Fury"])
  assert.deepEqual(nomesDeBusca("Sol Ring"), ["Sol Ring"])
})

test("arte: monta os endereços a partir do id e recusa ids estranhos", () => {
  assert.equal(urlDaArte(SF, "tela"), "https://cards.scryfall.io/normal/front/1/1/11e12a84-e7be-4afc-a230-c2e644743fa8.jpg")
  assert.equal(urlDaArte(SF, "folha300", "verso"), "https://cards.scryfall.io/png/back/1/1/11e12a84-e7be-4afc-a230-c2e644743fa8.png")
  assert.equal(urlDaArte(MPC, "original"), "https://lh3.googleusercontent.com/d/1J9UOxxd0f7bZiTP8YGeucvoAJ0CjezE8=w1600")
  for (const id of ["scryfall:../../x", "mpcfill:a/b?c=ddddddddd", "https://exemplo.com/a.png", "custom:abc"]) {
    assert.equal(idValido(id), false, id)
    assert.equal(urlDaArte(id, "tela"), null, id)
  }
  assert.equal(arteDaOpcao({ id: "custom:abc", sourceName: "Custom", cardName: "x", imageUrl: "data:", meta: {} }), null)
})

test("arte: separa a imagem com sangria da que já vem cortada", () => {
  assert.equal(temSangria(1600, 2176), true)
  assert.equal(temSangria(822, 1122), true)
  assert.equal(temSangria(744, 1040), false)
  assert.equal(temSangria(488, 680), false)
})

test("arte: o recorte tira a sangria e não estica imagem de outra proporção", () => {
  assert.deepEqual(Object.values(recorte(822, 1122)).map(Math.round), [36, 36, 750, 1050])
  const alta = recorte(500, 1000)
  assert.equal(alta.sl, 500)
  assert.ok(Math.abs(alta.sl / alta.sa - 63 / 88) < 1e-9)
  const larga = recorte(1000, 500)
  assert.equal(larga.sa, 500)
  assert.ok(Math.abs(larga.sx * 2 + larga.sl - 1000) < 1e-9)
})

test("arte: a carta pedida vem antes das que só têm uma parte com o nome", () => {
  const a = (n: number, nome: string, set: string): Arte => ({ id: `scryfall:0000000${n}-0000-0000-0000-000000000000`, nome, set, temVerso: false })
  const opcoes = [a(1, "Emeritus of Conflict // Lightning Bolt", "SOS"), a(2, "Lightning Bolt", "M10"), a(3, "Lightning Bolt", "2X2")]
  assert.deepEqual(ordenarOpcoes(opcoes, "Lightning Bolt").map(o => o.set), ["M10", "2X2", "SOS"])
  assert.deepEqual(ordenarOpcoes(opcoes, "lightning bolt", "2X2").map(o => o.set), ["2X2", "M10", "SOS"])
  assert.deepEqual(ordenarOpcoes(opcoes, "Raio").map(o => o.set), ["M10", "2X2", "SOS"])
})

const linha = (patch: Partial<LinhaDeck>): LinhaDeck =>
  ({ chave: "x", quantidade: 1, nome: "Sol Ring", tipo: "card", arte: null, escolhida: false, estado: "carregando", ...patch })

test("link: a lista volta com as mesmas artes, sem as do aparelho", async () => {
  const linhas = [
    linha({ quantidade: 4, nome: "Anel Solar", arte: { id: SF, nome: "Sol Ring", temVerso: false, set: "C21" }, estado: "pronta" }),
    linha({ nome: "Arlinn", arte: { id: MPC, nome: "Arlinn", temVerso: true }, estado: "pronta" }),
    linha({ nome: "Tesouro", tipo: "token", arte: { id: `local:${"a".repeat(32)}`, nome: "Tesouro", temVerso: false }, estado: "pronta" }),
  ]
  const trecho = await paraLink(linhas)
  assert.match(trecho, /^[A-Za-z0-9_-]+$/)
  const volta = await doLink(trecho)
  assert.deepEqual(volta.map(l => [l.quantidade, l.nome, l.tipo, l.arte?.id ?? null, l.arte?.nome ?? null, l.arte?.temVerso ?? null, l.estado]), [
    [4, "Anel Solar", "card", SF, "Sol Ring", false, "pronta"],
    [1, "Arlinn", "card", MPC, "Arlinn", true, "pronta"],
    [1, "Tesouro", "token", null, null, null, "carregando"],
  ])
})

test("link: um deck de 100 cartas diferentes cabe num endereço", async () => {
  const hex = (i: number) => [8, 4, 4, 4, 12].map((n, k) => Array.from({ length: n }, (_, j) => ((i * 7919 + k * 104729 + j * j * 31 + i * j) % 16).toString(16)).join("")).join("-")
  const linhas = Array.from({ length: 100 }, (_, i) => linha({ nome: `Carta ${hex(i).slice(0, 14)}`, arte: { id: `scryfall:${hex(i)}`, nome: "x", temVerso: false, set: "C21" }, estado: "pronta" }))
  assert.ok((await paraLink(linhas)).length < 8000)
})

test("link e lista salva: o que veio torto é descartado", async () => {
  assert.deepEqual(await doLink("isto-nao-e-um-link"), [])
  assert.deepEqual(lerDeck({ a: 1 }), [])
  assert.deepEqual(lerDeck([null, 3, { nome: "", quantidade: 1 }, { nome: "x", quantidade: 0 }, { nome: "x", quantidade: 1e9 }]), [])
  const [l] = lerDeck([{ nome: "x", quantidade: 1, arte: { id: "https://exemplo.com/x.png", nome: "x" }, estado: "pronta" }])
  assert.equal(l?.arte, null)
  assert.equal(l?.estado, "carregando")
})

test("folha: nove cartas em tamanho real, dentro do papel e sem se sobrepor", () => {
  for (const papel of Object.keys(PAPEIS) as Papel[]) for (const espaco of [0, 1, 3]) {
    const f = montarFolha(papel, espaco)
    if (papel !== "a3") assert.equal(f.porFolha, 9, `${papel} com ${espaco} mm`)
    for (const [i, p] of f.posicoes.entries()) {
      assert.ok(p.x >= 3.9 && p.y >= 3.9 && p.x + CARTA.largura <= f.largura - 3.9 && p.y + CARTA.altura <= f.altura - 3.9)
      for (const q of f.posicoes.slice(i + 1)) {
        assert.ok(Math.abs(p.x - q.x) >= CARTA.largura + espaco - 1e-9 || Math.abs(p.y - q.y) >= CARTA.altura + espaco - 1e-9)
      }
    }
    for (const m of f.marcas) for (const p of f.posicoes) {
      const mx = (m.x1 + m.x2) / 2, my = (m.y1 + m.y2) / 2
      const dentro = mx > p.x + 1e-6 && mx < p.x + CARTA.largura - 1e-6 && my > p.y + 1e-6 && my < p.y + CARTA.altura - 1e-6
      assert.equal(dentro, false, "linha de corte em cima de uma carta")
    }
  }
  assert.deepEqual(dividir([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
})

const juntar = (partes: Uint8Array[]) => Buffer.concat(partes)

test("pdf: índice aponta para cada objeto e a imagem repetida entra uma vez", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9])
  const folha = montarFolha("a4", 0)
  const pdf = juntar(montarPdf(folha, [["a", "a", "a", "a", "b", "b", "b", "b", "b"], ["b"]], new Map([
    ["a", { jpeg, largura: 744, altura: 1039 }], ["b", { jpeg, largura: 744, altura: 1039 }],
  ]), true))
  const texto = pdf.toString("latin1")
  const xref = Number(/startxref\n(\d+)\n%%EOF/.exec(texto)![1])
  assert.equal(texto.slice(xref, xref + 4), "xref")
  const entradas = [...texto.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]))
  assert.equal(entradas.length, 8)
  entradas.forEach((em, i) => assert.ok(texto.startsWith(`${i + 1} 0 obj\n`, em), `objeto ${i + 1}`))
  assert.equal(texto.match(/\/Subtype \/Image/g)?.length, 2)
  assert.equal(texto.match(/\/I\d+ Do/g)?.length, 10)
  assert.match(texto, /\/MediaBox \[0 0 595\.276 841\.890\]/)
  // 63 × 88 mm em pontos.
  assert.match(texto, /q 178\.583 0 0 249\.449 /)
  assert.match(texto, /\/PrintScaling \/None/)
  for (const m of texto.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
    const fim = m.index! + m[0].length + Number(m[1])
    assert.equal(texto.slice(fim, fim + 10), "\nendstream")
  }
})

test("zip: outro leitor abre e confere os arquivos", async () => {
  const zip = await JSZip.loadAsync(juntar(montarZip([
    { nome: "4x-anel-solar.jpg", dados: new Uint8Array([1, 2, 3]) },
    { nome: "1x-ação.png", dados: new Uint8Array(1000).fill(7) },
  ])), { checkCRC32: true })
  assert.deepEqual(Object.keys(zip.files), ["4x-anel-solar.jpg", "1x-ação.png"])
  assert.equal((await zip.file("1x-ação.png")!.async("uint8array")).length, 1000)
  assert.equal(nomeDeArquivo("Arlinn, the Pack's Hope // Ação"), "arlinn-the-pack-s-hope-acao")
})
