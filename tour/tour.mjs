import { chromium, devices } from "playwright"
import { statSync, writeFileSync, readFileSync } from "node:fs"
const U = "http://127.0.0.1:3000", out = { s429: {}, falhas: [] }
const LISTA = `Sol Ring
Arcane Signet
Command Tower
Swords to Plowshares
Path to Exile
Cyclonic Rift
Rhystic Study
Smothering Tithe
Counterspell
Lightning Bolt
Brainstorm
Ponder
Preordain
Dark Ritual
Demonic Tutor
Vampiric Tutor
Cultivate
Kodama's Reach
Birds of Paradise
Llanowar Elves
Eternal Witness
Beast Within
Chaos Warp
Blasphemous Act
Wrath of God
Damnation
Toxic Deluge
Farewell
Heroic Intervention
Teferi's Protection
Fierce Guardianship
Deflecting Swat
Deadly Rollick
Dockside Extortionist
Thassa's Oracle
Smuggler's Copter
Lightning Greaves
Swiftfoot Boots
Skullclamp
Sensei's Divining Top
Fellwar Stone
Mind Stone
Thought Vessel
Reliquary Tower
Bojuka Bog
Steam Vents
Breeding Pool
Watery Grave
Hallowed Fountain
Blood Crypt
Overgrown Tomb
Stomping Ground
Temple Garden
Godless Shrine
Sacred Foundry
Polluted Delta
Flooded Strand
Windswept Heath
Bloodstained Mire
Wooded Foothills`
const b = await chromium.launch(); const ctx = await b.newContext({ ...devices["iPhone 13"], acceptDownloads: true }); const p = await ctx.newPage()
p.on("response", r => { if (r.status() >= 400) { const k = r.status() + " " + new URL(r.url()).host; out.s429[k] = (out.s429[k] ?? 0) + 1 } })
await p.goto(U + "/proposta/montador"); await p.evaluate(() => localStorage.setItem("cap:proposta:fonte", "MPC Fill")); await p.reload({ waitUntil: "networkidle" })
await p.locator("textarea").fill(LISTA); let t = Date.now(); await p.getByRole("button", { name: "Montar lista" }).click()
await p.waitForFunction(() => document.querySelectorAll(".mont-foto").length >= 60 && !document.body.innerText.includes("procurando"), null, { timeout: 60000 }).catch(() => {})
out.primeirasMs = Date.now() - t
await p.waitForFunction(() => [...document.querySelectorAll(".mont-origem")].every(e => e.textContent.startsWith("MPC Fill")), null, { timeout: 60000 }).catch(() => {})
out.fonteMs = Date.now() - t; out.origens = await p.locator(".mont-origem").evaluateAll(e => { const m = {}; for (const x of e) { const k = x.textContent.split(",")[0]; m[k] = (m[k] ?? 0) + 1 } return m })
for (let y = 0; y < 14000; y += 700) { await p.evaluate(v => scrollTo(0, v), y); await p.waitForTimeout(150) } await p.waitForTimeout(3000)
out.semImagem = await p.locator(".pp-carta-aviso").count(); out.s429montador = { ...out.s429 }
await p.getByRole("link", { name: /Imprimir \d+/ }).click(); await p.waitForSelector(".impr-folha")
t = Date.now()
try { const [d] = await Promise.all([p.waitForEvent("download", { timeout: 150000 }), p.getByRole("button", { name: "Baixar PDF" }).click()]); await d.saveAs("/tmp/g.pdf"); out.pdf = { ms: Date.now() - t, MB: +(statSync("/tmp/g.pdf").size / 1048576).toFixed(1) } } catch (e) { out.pdf = [String(e).slice(0, 200), await p.locator(".pp-aviso").allTextContents()] }
out.mem = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${process.env.PID}/status`, "utf8"))[1]
writeFileSync("out/dados.json", JSON.stringify(out, null, 1)); await b.close()
