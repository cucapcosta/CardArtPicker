import { chromium } from "playwright"
import { mkdirSync, writeFileSync } from "node:fs"
mkdirSync("out", { recursive: true })
const b = await chromium.launch()
const p = await (await b.newContext()).newPage()
await p.goto("https://mtg.forjadeguerra.com.br/")
const r = await p.evaluate(async () => {
  const ids = ["1taR38keSBJgplwmZkX3NETXQSblhPYSh", "1J9UOxxd0f7bZiTP8YGeucvoAJ0CjezE8", "16VO6vTugY_gZwFJuNfveOQefYOYV2qEs"]
  const r = {}
  const pega = async (k, u) => { const t = performance.now(); try { const x = await fetch(u); const bl = await x.blob(); let dim = ""; try { const im = await createImageBitmap(bl); dim = im.width + "x" + im.height } catch {} r[k] = { ok: x.ok, tipo: bl.type, kB: Math.round(bl.size / 1024), dim, ms: Math.round(performance.now() - t) } } catch (e) { r[k] = String(e) } }
  for (const id of ids) for (const w of [400, 500, 900, 1600]) {
    await pega(`lh3 ${id.slice(0, 5)} ${w}`, `https://lh3.googleusercontent.com/d/${id}=w${w}`)
  }
  for (const id of ids) for (const w of [500, 1600]) await pega(`proxy ${id.slice(0, 5)} ${w}`, "/api/cardartpicker/img?u=" + encodeURIComponent(`https://drive.google.com/thumbnail?id=${id}&sz=w${w}`))
  const post = async (rota, c) => (await fetch("/api/cardartpicker/" + rota, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) })).json()
  r.parse = await post("parse", { text: "Sol Ring\n1x Brainstorm\n1 Sol Ring (C21) 472 *F*\nDeck\nSideboard\nSB: 2 Duress\n1x Lightning Bolt (2x2) 117 [Burn]\n1 Fire // Ice\nFichas:\n2 Tesouro" })
  const d = await post("defaults", { cards: [{ name: "Fire", type: "card" }, { name: "Fire // Ice", type: "card" }, { name: "Arlinn, the Pack's Hope", type: "card" }, { name: "Raio", type: "card" }, { name: "Cultivate", type: "card" }] })
  r.def = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v && [v.sourceName, v.cardName, v.imageUrl, !!v.backImageUrl]]))
  for (const n of ["Sol Ring", "Forest"]) { const t = performance.now(); const x = await (await fetch(`/api/cardartpicker/options?name=${encodeURIComponent(n)}&type=card&offset=0&limit=100`)).text(); r["opt " + n] = { kB: Math.round(x.length / 1024), ms: Math.round(performance.now() - t), t: JSON.parse(x).map(s => [s.source, s.ok, s.total, s.options?.length]), nomes: JSON.parse(x).map(s => [...new Set((s.options ?? []).map(o => o.cardName))].slice(0, 4)) } }
  return r
})
await b.close()
writeFileSync("out/dados.json", JSON.stringify(r, null, 1))
