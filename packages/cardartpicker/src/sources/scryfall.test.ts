import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { setupServer } from "msw/node"
import { http, HttpResponse } from "msw"
import { scryfall } from "./scryfall.js"
import solRing from "../../test/fixtures/scryfall-sol-ring.json" with { type: "json" }
import arlinn from "../../test/fixtures/scryfall-arlinn-dfc.json" with { type: "json" }

const collectionCalls: Array<{ identifiers: Array<{ name: string }> }> = []

const server = setupServer(
  http.get("https://api.scryfall.com/cards/search", ({ request }) => {
    const url = new URL(request.url)
    const q = url.searchParams.get("q") ?? ""
    if (q.includes("Sol Ring")) return HttpResponse.json(solRing)
    if (q.includes("Arlinn")) return HttpResponse.json(arlinn)
    return HttpResponse.json({ data: [] })
  }),
  http.post("https://api.scryfall.com/cards/collection", async ({ request }) => {
    const body = (await request.json()) as { identifiers: Array<{ name: string }> }
    collectionCalls.push(body)
    const data = body.identifiers
      .filter(i => !i.name.toLowerCase().startsWith("missing"))
      .map((i, idx) => ({
        id: `coll-${i.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${idx}`,
        name: i.name,
        set: "c21",
        collector_number: String(idx),
        image_uris: { png: `https://cards.scryfall.io/png/${idx}.png`, small: `https://cards.scryfall.io/small/${idx}.png` },
      }))
    const not_found = body.identifiers.filter(i => i.name.toLowerCase().startsWith("missing"))
    return HttpResponse.json({ data, not_found })
  })
)

beforeAll(() => server.listen({ onUnhandledRequest: "error" }))
afterEach(() => {
  server.resetHandlers()
  collectionCalls.length = 0
})
afterAll(() => server.close())

describe("scryfall source", () => {
  it("returns multiple prints as CardOptions", async () => {
    const { options, total, hasMore } = await scryfall.getOptions({ name: "Sol Ring sr-1", type: "card" })
    expect(options).toHaveLength(2)
    expect(total).toBe(2)
    expect(hasMore).toBe(false)
    expect(options[0]).toMatchObject({
      sourceName: "Scryfall",
      cardName: "Sol Ring",
      imageUrl: "https://cards.scryfall.io/png/front/a/b/abc-123.png",
      meta: { setCode: "C21", collectorNumber: "472", artist: "Mark Tedin" },
    })
    expect(options[0]!.id).toBe("scryfall:abc-123")
  })

  it("maps DFC faces into back image", async () => {
    const { options } = await scryfall.getOptions({ name: "Arlinn, the Pack's Hope // Arlinn, the Moon's Fury", type: "card" })
    expect(options).toHaveLength(1)
    expect(options[0]!.imageUrl).toBe("https://cards.scryfall.io/png/front/a/r/arl-001-a.png")
    expect(options[0]!.backImageUrl).toBe("https://cards.scryfall.io/png/back/a/r/arl-001-b.png")
  })

  it("returns [] when Scryfall has no matches", async () => {
    const { options, total, hasMore } = await scryfall.getOptions({ name: "Nonexistent", type: "card" })
    expect(options).toEqual([])
    expect(total).toBe(0)
    expect(hasMore).toBe(false)
  })

  it("boosts print matching setHint to the front of the list", async () => {
    const { options } = await scryfall.getOptions({ name: "Sol Ring lea-test", setHint: "LEA", type: "card" })
    expect(options[0]!.meta.setCode).toBe("LEA")
  })

  it("adds layout:token filter for token queries", async () => {
    let capturedQuery: string | null = null
    server.use(http.get("https://api.scryfall.com/cards/search", ({ request }) => {
      capturedQuery = new URL(request.url).searchParams.get("q")
      return HttpResponse.json({ data: [] })
    }))
    await scryfall.getOptions({ name: "Treasure", type: "token" })
    expect(capturedQuery).toContain("layout:token")
  })

  it("paginates results via offset/limit", async () => {
    const first = await scryfall.getOptions({ name: "Sol Ring page-test", type: "card" }, { offset: 0, limit: 1 })
    expect(first.options).toHaveLength(1)
    expect(first.total).toBe(2)
    expect(first.hasMore).toBe(true)
    const second = await scryfall.getOptions({ name: "Sol Ring page-test", type: "card" }, { offset: 1, limit: 1 })
    expect(second.options).toHaveLength(1)
    expect(second.hasMore).toBe(false)
  })
})

describe("scryfall getDefaults", () => {
  it("resolves plain cards via /cards/collection and marks misses absent", async () => {
    const hits = await scryfall.getDefaults!([
      { name: "Sol Ring gd-1", type: "card" },
      { name: "Missing Card gd-1", type: "card" },
    ])
    expect(collectionCalls).toHaveLength(1)
    expect(hits.get("card:sol ring gd-1")?.sourceName).toBe("Scryfall")
    expect(hits.has("card:missing card gd-1")).toBe(false)
  })

  it("chunks batches of more than 75 identifiers", async () => {
    const ids = Array.from({ length: 76 }, (_, i) => ({ name: `Bulk Card gd-${i}`, type: "card" as const }))
    const hits = await scryfall.getDefaults!(ids)
    expect(collectionCalls).toHaveLength(2)
    expect(collectionCalls[0]!.identifiers).toHaveLength(75)
    expect(collectionCalls[1]!.identifiers).toHaveLength(1)
    expect(hits.size).toBe(76)
  })

  it("routes tokens through the search path, not collection", async () => {
    let searchHit = false
    server.use(http.get("https://api.scryfall.com/cards/search", () => {
      searchHit = true
      return HttpResponse.json(solRing)
    }))
    const hits = await scryfall.getDefaults!([{ name: "Treasure gd-1", type: "token" }])
    expect(collectionCalls).toHaveLength(0)
    expect(searchHit).toBe(true)
    expect(hits.get("token:treasure gd-1")).toBeDefined()
  })

  it("matches DFC responses whose full name extends the requested front face", async () => {
    server.use(http.post("https://api.scryfall.com/cards/collection", () =>
      HttpResponse.json({
        data: [{
          id: "dfc-1",
          name: "Arlinn, the Pack's Hope gd // Arlinn, the Moon's Fury gd",
          image_uris: { png: "https://cards.scryfall.io/png/dfc.png" },
        }],
        not_found: [],
      })))
    const hits = await scryfall.getDefaults!([{ name: "Arlinn, the Pack's Hope gd", type: "card" }])
    expect(hits.get("card:arlinn, the pack's hope gd")).toBeDefined()
  })

  it("isolates a failing chunk so the other chunk's hits still resolve", async () => {
    server.use(http.post("https://api.scryfall.com/cards/collection", async ({ request }) => {
      const body = (await request.json()) as { identifiers: Array<{ name: string }> }
      collectionCalls.push(body)
      if (body.identifiers.some(i => i.name.startsWith("gd-fail"))) {
        return new HttpResponse(null, { status: 404 })
      }
      const data = body.identifiers.map((i, idx) => ({
        id: `coll-${i.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${idx}`,
        name: i.name,
        set: "c21",
        collector_number: String(idx),
        image_uris: { png: `https://cards.scryfall.io/png/${idx}.png`, small: `https://cards.scryfall.io/small/${idx}.png` },
      }))
      return HttpResponse.json({ data, not_found: [] })
    }))

    const okIds = Array.from({ length: 75 }, (_, i) => ({ name: `gd-ok-${i}`, type: "card" as const }))
    const failIds = [{ name: "gd-fail-0", type: "card" as const }]
    const ids = [...okIds, ...failIds]

    const hits = await scryfall.getDefaults!(ids)

    expect(collectionCalls).toHaveLength(2)
    for (const id of okIds) {
      expect(hits.has(`card:${id.name.toLowerCase()}`)).toBe(true)
    }
    for (const id of failIds) {
      expect(hits.has(`card:${id.name.toLowerCase()}`)).toBe(false)
    }
  })
})

describe("scryfall resolveName", () => {
  const respond = (data: unknown[]) => {
    const queries: string[] = []
    server.use(http.get("https://api.scryfall.com/cards/search", ({ request }) => {
      queries.push(new URL(request.url).searchParams.get("q") ?? "")
      return data.length ? HttpResponse.json({ data }) : new HttpResponse(null, { status: 404 })
    }))
    return queries
  }
  const fireIce = {
    id: "apc-128", name: "Fire // Ice",
    card_faces: [{ name: "Fire", printed_name: "Fogo" }, { name: "Ice", printed_name: "Gelo" }],
  }

  it("maps a printed name to the English one, ignoring accents and case", async () => {
    const queries = respond([
      { id: "1", name: "Counterspell", printed_name: "Contramágica" },
      { id: "2", name: "Counterspell", printed_name: "Contramágica" },
    ])
    expect(await scryfall.resolveName!({ name: "contramagica", type: "card" }, "pt")).toBe("Counterspell")
    expect(queries).toEqual([`(!"contramagica") lang:pt game:paper`])
  })

  it("asks for names requested together in one query", async () => {
    const queries = respond([
      { id: "1", name: "Counterspell", printed_name: "Contramágica" },
      { id: "2", name: "Sol Ring", printed_name: "Anel Solar" },
    ])
    const names = await Promise.all(["Anel Solar", "Nada", "Contramágica"].map(name =>
      scryfall.resolveName!({ name, type: "card" }, "pt")))
    expect(names).toEqual(["Sol Ring", null, "Counterspell"])
    expect(queries).toEqual([`(!"Anel Solar" or !"Nada" or !"Contramágica") lang:pt game:paper`])
  })

  it("splits a long list of names into queries Scryfall accepts", async () => {
    const queries = respond([])
    await Promise.all(Array.from({ length: 60 }, (_, i) =>
      scryfall.resolveName!({ name: `Uma Carta de Nome Longo ${i}`, type: "card" }, "pt")))
    expect(queries.length).toBeLessThanOrEqual(3)
    for (const q of queries) expect(q.length).toBeLessThanOrEqual(1000)
  })

  it("maps one face to the front name and both faces to the full name", async () => {
    respond([fireIce])
    expect(await scryfall.resolveName!({ name: "Fogo", type: "card" }, "pt")).toBe("Fire")
    expect(await scryfall.resolveName!({ name: "Gelo", type: "card" }, "pt")).toBe("Fire")
    expect(await scryfall.resolveName!({ name: "Fogo // Gelo", type: "card" }, "pt")).toBe("Fire // Ice")
  })

  it("returns null for unknown and ambiguous names", async () => {
    respond([])
    expect(await scryfall.resolveName!({ name: "Nada", type: "card" }, "pt")).toBeNull()
    respond([
      { id: "1", name: "Card One", printed_name: "Mesmo Nome" },
      { id: "2", name: "Card Two", printed_name: "Mesmo Nome" },
    ])
    expect(await scryfall.resolveName!({ name: "Mesmo Nome", type: "card" }, "pt")).toBeNull()
  })

  /** No token has the name; cards printed with its types answer the second search. */
  const respondWithTypes = (typeLines: Array<[english: string, printed?: string]>) => {
    const queries: string[] = []
    server.use(http.get("https://api.scryfall.com/cards/search", ({ request }) => {
      const q = new URL(request.url).searchParams.get("q") ?? ""
      queries.push(q)
      if (q.includes("layout:token")) return new HttpResponse(null, { status: 404 })
      return HttpResponse.json({
        data: typeLines.map(([type_line, printed_type_line], i) => ({ id: `${i}`, name: `Card ${i}`, type_line, printed_type_line })),
      })
    }))
    return queries
  }

  it("names a token after the types of cards printed with them", async () => {
    const queries = respondWithTypes([
      ["Artifact — Treasure", "Artefato — Tesouro"],
      ["Artifact Creature — Treasure Dog", "Criatura Artefato — Tesouro Cão"],
      ["Legendary Artifact — Powerstone"],
    ])
    expect(await scryfall.resolveName!({ name: "Tesouro", type: "token" }, "pt")).toBe("Treasure")
    expect(queries).toHaveLength(2)
    expect(queries[0]).toContain(`(!"Tesouro") layout:token`)
  })

  it("matches token types without accents and in any order", async () => {
    const queries = respondWithTypes([
      ["Creature — Elf Warrior", "Criatura — Elfo Guerreiro"],
      ["Legendary Creature — Elf Warrior", "Criatura Lendária — Elfo Guerreiro"],
    ])
    expect(await scryfall.resolveName!({ name: "Guerreiro Elfo", type: "token" }, "pt")).toBe("Elf Warrior")
    respondWithTypes([["Creature — Dragon", "Criatura — Dragão"]])
    expect(await scryfall.resolveName!({ name: "dragao", type: "token" }, "pt")).toBe("Dragon")
    expect(queries[1]).toContain("t:/\\b[eéèêë]lf[oóòôõö]\\b/")
  })

  it("tolerates a rare outdated type but not a real disagreement", async () => {
    const soldiers = Array.from({ length: 10 }, (): [string, string] => ["Creature — Soldier", "Criatura — Soldado"])
    respondWithTypes([...soldiers, ["Creature — Snake Warrior", "Criatura — Soldado"]])
    expect(await scryfall.resolveName!({ name: "Soldado", type: "token" }, "pt")).toBe("Soldier")
    respondWithTypes([["Creature — Snake", "Criatura — Serpente"], ["Creature — Serpent", "Criatura — Serpente"]])
    expect(await scryfall.resolveName!({ name: "Serpente", type: "token" }, "pt")).toBeNull()
    respondWithTypes([["Creature — Eldrazi Drone", "Criatura — Eldrazi Zangão"]])
    expect(await scryfall.resolveName!({ name: "Zangão", type: "token" }, "pt")).toBeNull()
  })
})

// Last in the file: it leaves the source waiting out the block.
describe("scryfall rate limit", () => {
  it("spaces requests and stops sending them after a 429", async () => {
    const times: number[] = []
    let status = 200
    server.use(http.get("https://api.scryfall.com/cards/search", () => {
      times.push(Date.now())
      return status === 200 ? HttpResponse.json(solRing) : new HttpResponse(null, { status })
    }))
    const load = (name: string) => scryfall.getOptions({ name, type: "card" })
    await Promise.all([load("Pace 1"), load("Pace 2"), load("Pace 3")])
    expect(times).toHaveLength(3)
    expect(times[2]! - times[0]!).toBeGreaterThan(900)

    status = 429
    await expect(load("Blocked 1")).rejects.toThrow("429")
    await expect(load("Blocked 2")).rejects.toThrow("429")
    await expect(scryfall.resolveName!({ name: "Bloqueada", type: "card" }, "pt")).rejects.toThrow("429")
    expect(times).toHaveLength(4)
  })
})
