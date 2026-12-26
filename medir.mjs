import { chromium, devices } from "playwright"
import { mkdirSync, writeFileSync } from "node:fs"
mkdirSync("out", { recursive: true })
const b = await chromium.launch(); const p = await (await b.newContext(devices["iPhone 13"])).newPage()
await p.goto("https://mtg.forjadeguerra.com.br/proposta/montador", { waitUntil: "networkidle" }); await p.getByRole("button", { name: "Exemplo" }).click(); await p.waitForSelector(".mont-foto"); await p.waitForTimeout(3000)
await p.getByRole("link", { name: "Imprimir", exact: true }).last().click(); await p.waitForSelector(".impr-folha"); await p.waitForTimeout(1500)
await p.screenshot({ path: "out/imprimir.png", fullPage: true }); writeFileSync("out/dados.json", JSON.stringify(await p.locator(".impr-ajustes .pp-botao").evaluateAll(e => e.map(x => [x.textContent, x.offsetHeight, x.scrollWidth - x.clientWidth])))); await b.close()
