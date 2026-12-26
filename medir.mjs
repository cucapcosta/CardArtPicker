import { chromium, devices } from "playwright"
import { mkdirSync, writeFileSync } from "node:fs"
mkdirSync("out", { recursive: true })
const U = "https://mtg.forjadeguerra.com.br", out = { erros: [], http: {} }
const passo = async (n, f) => { try { out[n] = (await f()) ?? "ok" } catch (e) { out.erros.push(n + ": " + String(e).slice(0, 300)) } }
const b = await chromium.launch()
const ctx = await b.newContext({ ...devices["iPhone 13"], acceptDownloads: true }); const p = await ctx.newPage()
p.on("response", r => { if (r.status() >= 400) { const k = r.status() + " " + new URL(r.url()).host; out.http[k] = (out.http[k] ?? 0) + 1 } })
await passo("proposta", async () => { await p.goto(U + "/proposta", { waitUntil: "networkidle" }); await p.screenshot({ path: "out/proposta.png", fullPage: true }); return { robots: await p.getAttribute('meta[name="robots"]', "content"), botoes: await p.locator(".pp-botao").allTextContents() } })
await passo("montador", async () => {
  await p.goto(U + "/proposta/montador", { waitUntil: "networkidle" }); await p.getByRole("button", { name: "Exemplo" }).click()
  await p.waitForFunction(() => document.querySelectorAll(".mont-foto").length > 8 && !document.body.innerText.includes("procurando"), null, { timeout: 40000 }); await p.waitForTimeout(6000)
  await p.screenshot({ path: "out/montador.png" })
  const o = await p.locator(".mont-origem").allTextContents()
  await p.getByRole("button", { name: "Trocar a arte de Lightning Bolt" }).click(); await p.waitForSelector(".opc-grade li"); await p.waitForTimeout(2000); await p.screenshot({ path: "out/opcoes.png" }); await p.keyboard.press("Escape")
  return o
})
await passo("imprimir", async () => {
  await p.getByRole("link", { name: "Imprimir", exact: true }).last().click(); await p.waitForSelector(".impr-folha"); await p.waitForTimeout(1500); await p.screenshot({ path: "out/imprimir.png" })
  const [d] = await Promise.all([p.waitForEvent("download", { timeout: 40000 }), p.getByRole("button", { name: "Baixar PDF" }).click()]); await d.saveAs("/tmp/x.pdf"); await p.waitForTimeout(500)
  return await p.locator(".pp-aviso").allTextContents()
})
await passo("velocidade", async () => { await p.goto(U + "/proposta/velocidade"); await p.getByRole("button", { name: "Medir" }).click(); await p.waitForSelector(".velo-placar", { timeout: 40000 }); return [await p.locator(".velo-placar").textContent(), await p.locator(".velo-numeros").allTextContents()] })
const baixar = async url => { const r = await ctx.request.post(U + "/api/cardartpicker/download", { data: { selections: [{ slotId: "s", optionId: "x", quantity: 1 }], options: { x: { id: "x", sourceName: "q", cardName: "t", imageUrl: url, meta: {} } } } }); return [r.status(), r.headers()["x-failed-slots"] ?? "nenhuma falha", (await r.body()).length] }
await passo("download", async () => ({ scryfall: await baixar("https://cards.scryfall.io/normal/front/1/1/11e12a84-e7be-4afc-a230-c2e644743fa8.jpg"), drive: await baixar("https://drive.google.com/thumbnail?id=1J9UOxxd0f7bZiTP8YGeucvoAJ0CjezE8&sz=w400"), outro: await baixar("https://avatars.githubusercontent.com/u/9919?v=4") }))
await passo("inicio", async () => {
  const d = await (await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage(); await d.goto(U + "/", { waitUntil: "networkidle" })
  const links = await d.locator('a[href*="proposta"]').count()
  await d.locator("textarea").fill(["Sol Ring", "Anel Solar", "Contramágica", "Raio", "Cultivar"].map(n => "1 " + n).concat("Tokens:", ["Tesouro", "Pista", "Comida", "Soldado", "Zumbi", "Dragão", "Elfo Guerreiro", "Treasure", "Clue", "Goblin", "Spirit", "Saproling"].map(n => "1 " + n)).join("\n"))
  const t = Date.now(); await d.getByRole("button", { name: /summon/ }).click(); await d.waitForFunction(() => !document.body.innerText.toLowerCase().includes("summoning"), null, { timeout: 60000 })
  const r = { links, ms: Date.now() - t, imagens: await d.locator("main img").count(), naoAchadas: await d.getByText("card not found").count() }
  const [z] = await Promise.all([d.waitForEvent("download", { timeout: 60000 }), d.getByRole("button", { name: /prints/ }).click()]); r.zip = await z.suggestedFilename(); return r
})
writeFileSync("out/dados.json", JSON.stringify(out, null, 1)); await b.close()
