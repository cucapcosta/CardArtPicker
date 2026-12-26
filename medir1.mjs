import { chromium, devices } from "playwright"
import { mkdirSync, writeFileSync } from "node:fs"
mkdirSync("out", { recursive: true })
const URL0 = "https://mtg.forjadeguerra.com.br/"
const out = {}
const b = await chromium.launch()
for (const [nome, ctxOpts] of [["celular", { ...devices["iPhone 13"], defaultBrowserType: undefined }], ["desktop", { viewport: { width: 1440, height: 900 } }]]) {
  const ctx = await b.newContext(ctxOpts)
  const p = await ctx.newPage()
  const cdp = await ctx.newCDPSession(p)
  await cdp.send("Network.enable")
  const reqs = new Map()
  cdp.on("Network.responseReceived", e => reqs.set(e.requestId, { url: e.response.url, type: e.type, mime: e.response.mimeType, bytes: 0 }))
  cdp.on("Network.loadingFinished", e => { const r = reqs.get(e.requestId); if (r) r.bytes = e.encodedDataLength })
  const soma = () => { const s = {}; for (const r of reqs.values()) { const h = new URL(r.url).host; (s[h] ??= { n: 0, kB: 0 }).n++; s[h].kB += Math.round(r.bytes / 1024) } return s }
  const t0 = Date.now()
  await p.goto(URL0, { waitUntil: "networkidle" })
  const abrir = { ms: Date.now() - t0, rede: soma() }
  await p.screenshot({ path: `out/${nome}-0.png` })
  const t1 = Date.now()
  await p.getByRole("button", { name: /summon/ }).click()
  await p.waitForFunction(() => document.querySelectorAll("main img").length > 10, null, { timeout: 60000 }).catch(() => {})
  const padraoMs = Date.now() - t1
  for (let i = 0; i < 25; i++) { await p.mouse.wheel(0, 700); await p.waitForTimeout(250) }
  await p.waitForFunction(() => [...document.images].every(i => i.complete), null, { timeout: 60000 }).catch(() => {})
  const altura = await p.evaluate(() => document.documentElement.scrollHeight)
  const larguraRolavel = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  const imgs = await p.evaluate(() => [...document.images].map(i => ({ s: i.src.slice(0, 90), n: i.naturalWidth, w: i.clientWidth })))
  const botaoBaixar = await p.getByRole("button", { name: /prints/ }).isVisible()
  await p.evaluate(() => scrollTo(0, 0))
  await p.screenshot({ path: `out/${nome}-1.png`, fullPage: true })
  out[nome] = { abrir, padraoMs, rede: soma(), altura, larguraRolavel, botaoBaixar, imgs, fontes: await p.locator("text=/^(Scryfall|MPC Fill)$/i").allTextContents() }
  if (nome === "desktop") {
    out.cors = await p.evaluate(async () => {
      const id = "11e12a84-e7be-4afc-a230-c2e644743fa8"
      const alvos = { png: `https://cards.scryfall.io/png/front/1/1/${id}.png`, large: `https://cards.scryfall.io/large/front/1/1/${id}.jpg`, normal: `https://cards.scryfall.io/normal/front/1/1/${id}.jpg`, small: `https://cards.scryfall.io/small/front/1/1/${id}.jpg`,
        w1600: "https://drive.google.com/thumbnail?id=1J9UOxxd0f7bZiTP8YGeucvoAJ0CjezE8&sz=w1600", w800: "https://drive.google.com/thumbnail?id=1J9UOxxd0f7bZiTP8YGeucvoAJ0CjezE8&sz=w800", w400: "https://drive.google.com/thumbnail?id=1J9UOxxd0f7bZiTP8YGeucvoAJ0CjezE8&sz=w400" }
      const r = {}
      for (const [k, u] of Object.entries(alvos)) {
        const t = performance.now()
        try { const x = await fetch(u); const bl = await x.blob(); const im = await createImageBitmap(bl); r[k] = { ok: x.ok, tipo: bl.type, kB: Math.round(bl.size / 1024), dim: `${im.width}x${im.height}`, ms: Math.round(performance.now() - t) } } catch (e) { r[k] = String(e) }
      }
      const t = performance.now()
      try { const x = await fetch("/api/cardartpicker/img?u=" + encodeURIComponent(alvos.w400)); const bl = await x.blob(); r.proxy = { ok: x.ok, tipo: bl.type, kB: Math.round(bl.size / 1024), ms: Math.round(performance.now() - t) } } catch (e) { r.proxy = String(e) }
      return r
    })
    const t2 = Date.now()
    try {
      const [d] = await Promise.all([p.waitForEvent("download", { timeout: 90000 }), p.getByRole("button", { name: /prints/ }).click()])
      const { statSync } = await import("node:fs"); const f = await d.path()
      out.zip = { ms: Date.now() - t2, kB: Math.round(statSync(f).size / 1024) }
    } catch (e) { out.zip = String(e) }
    const h = async m => { const x = await ctx.request[m === "GET" ? "get" : "head"](URL0); return x.headers() }
    out.headers = await h("GET")
  }
  await ctx.close()
}
await b.close()
writeFileSync("out/dados.json", JSON.stringify(out, null, 1))
console.log(JSON.stringify(out, null, 1))
