import type { CardIdentifier, CardOption, Source, SourcePage, SourcePageOptions } from "../types.js"
import { defineSource } from "./index.js"
import { withRetry } from "../retry.js"
import { fetchWithTimeout, USER_AGENT } from "./fetch.js"

type ScryfallCard = {
  id: string
  name: string
  printed_name?: string
  type_line?: string
  printed_type_line?: string
  set?: string
  collector_number?: string
  artist?: string
  lang?: string
  image_uris?: { png?: string; small?: string; normal?: string }
  card_faces?: Array<{
    name: string
    printed_name?: string
    type_line?: string
    printed_type_line?: string
    image_uris?: { png?: string; small?: string }
  }>
}

function mapCard(card: ScryfallCard): CardOption {
  const front =
    card.card_faces?.[0]?.image_uris?.png ??
    card.image_uris?.png ??
    card.image_uris?.normal ??
    ""
  const back = card.card_faces?.[1]?.image_uris?.png
  const thumb = card.image_uris?.small ?? card.card_faces?.[0]?.image_uris?.small
  return {
    id: `scryfall:${card.id}`,
    sourceName: "Scryfall",
    cardName: card.name,
    imageUrl: front,
    ...(thumb ? { thumbnailUrl: thumb } : {}),
    ...(back ? { backImageUrl: back } : {}),
    meta: {
      ...(card.set ? { setCode: card.set.toUpperCase() } : {}),
      ...(card.collector_number ? { collectorNumber: card.collector_number } : {}),
      ...(card.artist ? { artist: card.artist } : {}),
      ...(card.lang ? { language: card.lang } : {}),
    },
  }
}

const UA = USER_AGENT

class ScryfallError extends Error {
  constructor(public status: number, message: string, public retryAfterMs?: number) {
    super(message)
  }
}

// https://scryfall.com/docs/api/rate-limits: searches and collections are limited to 2 per second. Going
// over blocks the app for 30 seconds, and keeping at it can get it banned.
const REQUEST_INTERVAL_MS = 500
const BLOCKED_MS = 30_000
let nextRequestAt = 0
let blockedUntil = 0

/** Runs `fn` in the next free request slot, or fails without a request while Scryfall is blocking us. */
async function scryfallSlot<T>(fn: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const at = Math.max(now, nextRequestAt)
  nextRequestAt = at + REQUEST_INTERVAL_MS
  await new Promise(r => setTimeout(r, at - now))
  if (Date.now() < blockedUntil) throw new ScryfallError(429, "Scryfall 429: waiting for the rate limit to clear")
  try {
    return await fn()
  } catch (e) {
    if (e instanceof ScryfallError && e.status === 429) {
      blockedUntil = Date.now() + Math.max(BLOCKED_MS, e.retryAfterMs ?? 0)
    }
    throw e
  }
}

async function searchOnce(q: string, unique: "prints" | "cards" = "prints"): Promise<ScryfallCard[]> {
  const url = `https://api.scryfall.com/cards/search?unique=${unique}&q=${encodeURIComponent(q)}`
  const res = await fetchWithTimeout(url, {
    headers: { Accept: "application/json", "User-Agent": UA },
  })
  if (!res.ok) {
    if (res.status === 404) return []
    const ra = Number(res.headers.get("Retry-After"))
    const retryAfterMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined
    throw new ScryfallError(res.status, `Scryfall ${res.status}: ${await res.text()}`, retryAfterMs)
  }
  const body = (await res.json()) as { data?: ScryfallCard[] }
  return body.data ?? []
}

const exactName = (id: CardIdentifier) => `!"${id.name.replace(/"/g, "")}"`

async function fetchScryfallOnce(id: CardIdentifier): Promise<CardOption[]> {
  const q = id.type === "token" ? `${exactName(id)} layout:token` : exactName(id)
  const mapped = (await searchOnce(q)).map(mapCard)
  if (id.setHint) {
    const hint = id.setHint.toUpperCase()
    mapped.sort((a, b) => (b.meta.setCode === hint ? 1 : 0) - (a.meta.setCode === hint ? 1 : 0))
  }
  return mapped
}

async function withScryfallRetry<T>(fn: () => Promise<T>): Promise<T> {
  return withRetry(async () => {
    try {
      return await fn()
    } catch (e) {
      // A 429 isn't retried: scryfallSlot holds back every request until it clears.
      if (e instanceof ScryfallError && e.status !== 429 && e.retryAfterMs) {
        await new Promise(r => setTimeout(r, e.retryAfterMs))
      }
      throw e
    }
  }, {
    attempts: 4,
    baseDelayMs: 250,
    shouldRetry: e => {
      if (!(e instanceof ScryfallError)) return true
      return e.status >= 500
    },
  })
}

// Retry wraps the slot acquisition, so every attempt is paced like a new request.
async function fetchScryfall(id: CardIdentifier): Promise<CardOption[]> {
  return withScryfallRetry(() => scryfallSlot(() => fetchScryfallOnce(id)))
}

type CacheEntry = { value: CardOption[]; expiresAt: number }
const FULL_TTL_MS = 60 * 60 * 1000
const FULL_MAX = 200
const fullCache = new Map<string, CacheEntry>()
const fullInflight = new Map<string, Promise<CardOption[]>>()

function evictFull() {
  while (fullCache.size > FULL_MAX) {
    const first = fullCache.keys().next().value
    if (first === undefined) break
    fullCache.delete(first)
  }
}

function cacheKey(id: CardIdentifier): string {
  return `${id.type}:${id.name.toLowerCase()}:${(id.setHint ?? "").toLowerCase()}`
}

async function getFullList(id: CardIdentifier): Promise<CardOption[]> {
  const k = cacheKey(id)
  const hit = fullCache.get(k)
  const now = Date.now()
  if (hit && hit.expiresAt > now) {
    fullCache.delete(k); fullCache.set(k, hit)
    return hit.value
  }
  const existing = fullInflight.get(k)
  if (existing) return existing
  const promise = (async () => {
    try {
      const value = await fetchScryfall(id)
      fullCache.set(k, { value, expiresAt: Date.now() + FULL_TTL_MS })
      evictFull()
      return value
    } finally {
      fullInflight.delete(k)
    }
  })()
  fullInflight.set(k, promise)
  return promise
}

const COLLECTION_CHUNK = 75
/** How long getDefaults waits for one-by-one searches; below the picker's default source timeout. */
const SEARCH_BUDGET_MS = 8_000

type CollectionResponse = { data?: ScryfallCard[]; not_found?: unknown[] }

type CollectionIdentifier = { name: string; set?: string }

async function fetchCollectionOnce(identifiers: CollectionIdentifier[]): Promise<ScryfallCard[]> {
  const res = await fetchWithTimeout("https://api.scryfall.com/cards/collection", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify({ identifiers }),
  })
  if (!res.ok) {
    const ra = Number(res.headers.get("Retry-After"))
    const retryAfterMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined
    throw new ScryfallError(res.status, `Scryfall collection ${res.status}: ${await res.text()}`, retryAfterMs)
  }
  const body = (await res.json()) as CollectionResponse
  return body.data ?? []
}

async function fetchCollection(identifiers: CollectionIdentifier[]): Promise<ScryfallCard[]> {
  return withScryfallRetry(() => scryfallSlot(() => fetchCollectionOnce(identifiers)))
}

function matchesRequestedName(requested: string, card: ScryfallCard): boolean {
  const want = requested.toLowerCase()
  const got = card.name.toLowerCase()
  return got === want || got.split(" // ")[0] === want
}

type NameRequest = { id: CardIdentifier; resolve: (cards: ScryfallCard[]) => void; reject: (e: unknown) => void }

/** Scryfall caps a query at 1000 characters; this leaves room for the filters. */
const NAME_BATCH_CHARS = 900
const nameQueues = new Map<string, NameRequest[]>()

/** Cards whose printed name in `language` is the requested one, asked together with the other names waiting. */
function findByPrintedName(id: CardIdentifier, language: string): Promise<ScryfallCard[]> {
  return new Promise((resolve, reject) => {
    const key = `${id.type}:${language}`
    const waiting = nameQueues.get(key)
    if (waiting) {
      waiting.push({ id, resolve, reject })
      return
    }
    const queue: NameRequest[] = [{ id, resolve, reject }]
    nameQueues.set(key, queue)
    void drainNames(queue, id.type, language).finally(() => nameQueues.delete(key))
  })
}

async function drainNames(queue: NameRequest[], type: CardIdentifier["type"], language: string): Promise<void> {
  while (queue.length > 0) {
    const batch: NameRequest[] = []
    try {
      const cards = await withScryfallRetry(() => scryfallSlot(() => {
        // Filled only when the slot opens, to take in every name that came meanwhile.
        let chars = batch.reduce((n, r) => n + exactName(r.id).length + 4, 0)
        while (queue[0] && (batch.length === 0 || chars + exactName(queue[0].id).length <= NAME_BATCH_CHARS)) {
          chars += exactName(queue[0].id).length + 4
          batch.push(queue.shift()!)
        }
        const names = batch.map(r => exactName(r.id)).join(" or ")
        // game:paper leaves out Arena's rebalanced versions, which share the printed name.
        return searchOnce(`(${names})${type === "token" ? " layout:token" : ""} lang:${language} game:paper`, "cards")
      }))
      for (const r of batch) r.resolve(cards)
    } catch (e) {
      for (const r of batch.length > 0 ? batch : queue.splice(0)) r.reject(e)
    }
  }
}

function foldName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
}

/** The English name `card` goes by when asked for by a printed name, or null if that isn't what it says. */
function englishNameFor(requested: string, card: ScryfallCard): string | null {
  const want = foldName(requested)
  const faces = card.card_faces?.map(f => f.printed_name ?? f.name) ?? []
  if (foldName(card.printed_name ?? faces.join(" // ")) === want) return card.name
  // Either face alone finds the card, which English deck lists name by its front.
  if (faces.some(f => foldName(f) === want)) return card.name.split(" // ")[0]!
  return null
}

const LETTER_VARIANTS: Record<string, string> = {
  a: "aáàâãä", c: "cç", e: "eéèêë", i: "iíìîï", n: "nñ", o: "oóòôõö", u: "uúùûü",
}

/** Type lines matching every word of a folded name, whole and with or without accents. */
function printedTypeQuery(words: string[]): string {
  return words.map(word => {
    const pattern = [...word].map(ch => LETTER_VARIANTS[ch] ? `[${LETTER_VARIANTS[ch]}]` : ch).join("")
    return `t:/\\b${pattern}\\b/`
  }).join(" ")
}

const subtypesOf = (typeLine: string) => typeLine.split(/\s[—–-]\s/)[1]?.split(" ").filter(Boolean) ?? []

/** Share of the cards printed with a type that must agree on its English one. Old prints carry since-changed types. */
const TYPE_AGREEMENT = 0.9

/**
 * The English subtypes behind `words`, given cards printed with them. Most tokens are named by
 * their subtypes ("Elf Warrior", "Treasure"), so this is the token's English name.
 */
function englishSubtypes(words: string[], cards: ScryfallCard[]): string | null {
  const lines = cards
    .flatMap(card => card.card_faces?.some(f => f.printed_type_line) ? card.card_faces : [card])
    .filter(face => {
      const printed = foldName(subtypesOf(face.printed_type_line ?? "").join(" ")).split(" ")
      return words.every(w => printed.includes(w))
    })
    .map(face => subtypesOf(face.type_line ?? ""))
  const agreed = [...new Set(lines.flat())].filter(type =>
    lines.filter(line => line.includes(type)).length >= lines.length * TYPE_AGREEMENT)
  // More types than words: the cards share one that wasn't asked for, so they don't tell which is which.
  if (agreed.length === 0 || agreed.length > words.length) return null
  const line = lines.find(l => agreed.every(type => l.includes(type)))
  return line ? line.filter(type => agreed.includes(type)).join(" ") : null
}

export const scryfall: Source = defineSource({
  name: "Scryfall",
  async getOptions(id: CardIdentifier, opts: SourcePageOptions = {}): Promise<SourcePage> {
    const all = await getFullList(id)
    const offset = Math.max(0, opts.offset ?? 0)
    const limit = Math.max(1, opts.limit ?? all.length)
    const slice = all.slice(offset, offset + limit)
    return { options: slice, total: all.length, hasMore: offset + slice.length < all.length }
  },
  async getDefaults(ids: CardIdentifier[]): Promise<Map<string, CardOption>> {
    const hits = new Map<string, CardOption>()
    const batchable = ids.filter(id => id.type === "card")
    const searched = ids.filter(id => id.type !== "card")

    const chunks: CardIdentifier[][] = []
    for (let i = 0; i < batchable.length; i += COLLECTION_CHUNK) {
      chunks.push(batchable.slice(i, i + COLLECTION_CHUNK))
    }
    const chunkResults = await Promise.all(
      chunks.map(chunk => fetchCollection(chunk.map(c =>
        c.setHint ? { name: c.name, set: c.setHint.toLowerCase() } : { name: c.name }
      )).catch(() => []))
    )
    chunks.forEach((chunk, i) => {
      const data = chunkResults[i] ?? []
      for (const id of chunk) {
        const hint = id.setHint?.toUpperCase()
        const card = hint
          ? data.find(c => matchesRequestedName(id.name, c) && c.set?.toUpperCase() === hint)
          : data.find(c => matchesRequestedName(id.name, c))
        if (card) hits.set(`${id.type}:${id.name.toLowerCase()}`, mapCard(card))
        // A set-specific identifier can miss (wrong/old set code); fall back to full search,
        // which sorts the hinted set first when it exists.
        else if (hint) searched.push(id)
      }
    })

    const searches = Promise.all(searched.map(async id => {
      const all = await getFullList(id).catch(() => [])
      const first = all[0]
      if (first) hits.set(`${id.type}:${id.name.toLowerCase()}`, first)
    }))
    // Searches wait their turn; a long list of them must not cost the hits already here.
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([searches, new Promise(r => { timer = setTimeout(r, SEARCH_BUDGET_MS) })])
    clearTimeout(timer)

    return new Map(hits)
  },
  async resolveName(id: CardIdentifier, language: string): Promise<string | null> {
    const cards = await findByPrintedName(id, language)
    const names = new Set(cards.map(c => englishNameFor(id.name, c)).filter(n => n !== null))
    if (names.size === 0 && id.type === "token") {
      // Scryfall has next to no tokens in other languages, but cards printed with the same types do have them.
      const words = foldName(id.name).split(" ").filter(Boolean)
      if (words.length === 0) return null
      // Newest first: type translations have been stable since about 2008, not before.
      const q = `${printedTypeQuery(words)} order:released lang:${language} game:paper`
      return englishSubtypes(words, await withScryfallRetry(() => scryfallSlot(() => searchOnce(q))))
    }
    // Two cards can share a translated name; guessing would print the wrong one.
    return names.size === 1 ? [...names][0]! : null
  },
})
