import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { setupServer } from "msw/node"
import { http, HttpResponse } from "msw"
import JSZip from "jszip"
import { buildZip, createDownloadHandler } from "./download.js"
import { createPicker } from "../createPicker.js"
import type { CardOption } from "../types.js"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const server = setupServer(
  http.get("https://images.test/:file", () => HttpResponse.arrayBuffer(PNG.buffer))
)
beforeAll(() => server.listen())
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const opt = (id: string, overrides: Partial<CardOption> = {}): CardOption => ({
  id: `a:${id}`, sourceName: "A",
  cardName: id === "dfc" ? "Arlinn // Moon" : "Sol Ring",
  imageUrl: `https://images.test/${id}.png`, meta: {}, ...overrides,
})

describe("buildZip", () => {
  it("packages one image per unique selection", async () => {
    const selections = [{ slotId: "mainboard-0", optionId: "a:x", quantity: 1 }]
    const resolver = async () => opt("x")
    const blob = await buildZip(selections, resolver)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const names = Object.keys(zip.files)
    expect(names).toHaveLength(1)
    expect(names[0]).toMatch(/sol-ring.*\.png$/)
  })

  it("appends -copyN suffix for quantities > 1", async () => {
    const selections = [{ slotId: "mainboard-0", optionId: "a:x", quantity: 3 }]
    const resolver = async () => opt("x")
    const blob = await buildZip(selections, resolver)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files)).toHaveLength(3)
  })

  it("emits two files per DFC option", async () => {
    const selections = [{ slotId: "mainboard-0", optionId: "a:dfc", quantity: 1 }]
    const resolver = async () => opt("dfc", { backImageUrl: "https://images.test/dfc-back.png" })
    const blob = await buildZip(selections, resolver)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const names = Object.keys(zip.files).sort()
    expect(names).toHaveLength(2)
    expect(names[0]).toMatch(/ 1\.png$/)
    expect(names[1]).toMatch(/ 2\.png$/)
  })

  it("keeps one file per selection when several selections share a card name", async () => {
    // The client sends one quantity-1 selection per copy (e.g. "4 Sol Ring" → 4 slots).
    const selections = Array.from({ length: 4 }, (_, i) => ({ slotId: `mainboard-0-${i}`, optionId: `a:x${i % 2}`, quantity: 1 }))
    const resolver = async (id: string) => opt(id.slice(2))
    const blob = await buildZip(selections, resolver)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual([
      "sol-ring-copy1.png", "sol-ring-copy2.png", "sol-ring-copy3.png", "sol-ring-copy4.png",
    ])
  })

  it("numbers copies across selections mixing quantities and DFCs", async () => {
    const selections = [
      { slotId: "mainboard-0", optionId: "a:dfc", quantity: 2 },
      { slotId: "mainboard-1", optionId: "a:dfc", quantity: 1 },
    ]
    const resolver = async () => opt("dfc", { backImageUrl: "https://images.test/dfc-back.png" })
    const blob = await buildZip(selections, resolver)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files)).toHaveLength(6)
  })

  it("sends a non-generic User-Agent (Scryfall's image CDN 400s Node's default)", async () => {
    server.use(http.get("https://images.test/ua.png", ({ request }) =>
      request.headers.get("user-agent")?.startsWith("cardartpicker/")
        ? HttpResponse.arrayBuffer(PNG.buffer)
        : HttpResponse.json({ rule: "generic_user_agent" }, { status: 400 })))
    const selections = [{ slotId: "mainboard-0", optionId: "a:ua", quantity: 1 }]
    const blob = await buildZip(selections, async () => opt("ua"), { attempts: 1 })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files)).toHaveLength(1)
  })

  it("treats an HTML response as a failure instead of saving it as an image", async () => {
    server.use(http.get("https://images.test/html.png", () => HttpResponse.html("<html>quota</html>")))
    const selections = [{ slotId: "mainboard-0", optionId: "a:html", quantity: 1 }]
    const blob = await buildZip(selections, async () => opt("html"), { attempts: 1 })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files)).toHaveLength(0)
    expect((blob as Blob & { failures: unknown[] }).failures).toHaveLength(1)
  })

  it("skips images that fail to fetch but keeps building", async () => {
    server.use(http.get("https://images.test/bad.png", () => HttpResponse.text("nope", { status: 500 })))
    const selections = [
      { slotId: "mainboard-0", optionId: "a:x", quantity: 1 },
      { slotId: "mainboard-1", optionId: "a:bad", quantity: 1 },
    ]
    const resolver = async (id: string) => id === "a:x" ? opt("x") : opt("bad")
    const blob = await buildZip(selections, resolver, { attempts: 1 })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files)).toHaveLength(1)
  })
})

describe("download route", () => {
  const picker = createPicker({ sources: [] })
  const download = async (imageUrl: string, extraHosts?: RegExp[], extra: Partial<CardOption> = {}) => {
    const res = await createDownloadHandler(picker, extraHosts ? { extraHosts } : {})(new Request("https://app.test/api/cardartpicker/download", {
      method: "POST",
      body: JSON.stringify({ selections: [{ slotId: "s", optionId: "a:x", quantity: 1 }], options: { "a:x": opt("x", { imageUrl, ...extra }) } }),
    }))
    const zip = await JSZip.loadAsync(await res.arrayBuffer())
    return { files: Object.keys(zip.files).length, failed: res.headers.get("X-Failed-Slots") }
  }
  let reached: string[] = []
  const track = ({ request }: { request: Request }) => { reached.push(request.url); return HttpResponse.arrayBuffer(PNG.buffer) }

  it("fetches images from the built-in sources and uploaded ones", async () => {
    server.use(http.get("https://cards.scryfall.io/png/x.png", track))
    expect(await download("https://cards.scryfall.io/png/x.png")).toEqual({ files: 1, failed: null })
    expect(await download(`data:image/png;base64,${Buffer.from(PNG).toString("base64")}`)).toEqual({ files: 1, failed: null })
  })

  it("does not request any other address", async () => {
    reached = []
    server.use(http.all("*", track))
    const refused = [
      "http://127.0.0.1:3000/x.png", "http://service.internal/x.png", "https://169.254.169.254/x", "https://images.test/x.png",
      "http://cards.scryfall.io/x.png", "https://cards.scryfall.io:8443/x.png", "https://cards.scryfall.io.evil.test/x.png",
      "https://cards.scryfall.io@evil.test/x.png", "https://app.test/img?u=http%3A%2F%2F127.0.0.1%2Fx", "file:///etc/hosts", "data:text/html,x", "/x.png",
    ]
    for (const url of refused) expect(await download(url), url).toEqual({ files: 0, failed: "s" })
    expect(await download("https://cards.scryfall.io/x.png", undefined, { backImageUrl: "http://127.0.0.1/x.png" })).toEqual({ files: 0, failed: "s" })
    expect(reached).toEqual(["https://cards.scryfall.io/x.png"])
  })

  it("follows redirects only between allowed hosts", async () => {
    reached = []
    server.use(
      http.get("https://drive.google.com/ok", () => new HttpResponse(null, { status: 302, headers: { Location: "https://lh3.googleusercontent.com/d/ok" } })),
      http.get("https://drive.google.com/out", () => new HttpResponse(null, { status: 302, headers: { Location: "http://127.0.0.1/x.png" } })),
      http.get("https://lh3.googleusercontent.com/d/ok", track),
      http.get("http://127.0.0.1/x.png", track),
    )
    expect(await download("https://drive.google.com/ok")).toEqual({ files: 1, failed: null })
    expect(await download("https://drive.google.com/out")).toEqual({ files: 0, failed: "s" })
    expect(reached).toEqual(["https://lh3.googleusercontent.com/d/ok"])
  })

  it("accepts the hosts of the consumer's own sources", async () => {
    expect(await download("https://images.test/x.png", [/^images\.test$/])).toEqual({ files: 1, failed: null })
  })
})
