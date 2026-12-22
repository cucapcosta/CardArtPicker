import pLimit from "p-limit"
import type {
  CacheAdapter, CardIdentifier, CardOption, CardType, Logger, ParsedList,
  Picker, PickerConfig, Selection, Source, SourcePageOptions, SourceResult,
} from "./types.js"
import { parseDeckList } from "./parser/decklist.js"
import { createMemoryCache } from "./cache.js"

const defaultLogger: Logger = (level, event, ctx) => {
  const prefix = "[cardartpicker]"
  if (level === "error") console.error(prefix, event, ctx)
  else if (level === "warn") console.warn(prefix, event, ctx)
  else console.log(prefix, event, ctx)
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "timeout" })), ms)
    p.then(v => { clearTimeout(t); resolve(v) }, e => { clearTimeout(t); reject(e) })
  })
}

export function createPicker(config: PickerConfig): Picker {
  const resolved = {
    cacheTTL: config.cacheTTL ?? 3600,
    sourceTimeoutMs: config.sourceTimeoutMs ?? 10_000,
    parserStrict: config.parserStrict ?? false,
    optionsPageSize: config.optionsPageSize ?? 100,
    ...config,
  }
  const logger = config.logger ?? defaultLogger
  const cache: CacheAdapter = config.cacheBackend ?? createMemoryCache<unknown>({ defaultTtlSeconds: resolved.cacheTTL })

  const NEGATIVE_TTL_SECONDS = 30

  async function runSource(src: Source, id: CardIdentifier, pageOpts: SourcePageOptions): Promise<SourceResult> {
    try {
      const page = await withTimeout(src.getOptions(id, pageOpts), resolved.sourceTimeoutMs)
      return { ok: true, source: src.name, options: page.options, total: page.total, hasMore: page.hasMore }
    } catch (e) {
      const err = e as { code?: string; message?: string }
      const code = err.code ?? "error"
      const message = err.message ?? String(e)
      logger("warn", "source.failure", { source: src.name, code, message })
      return { ok: false, source: src.name, error: { code, message } }
    }
  }

  const fullKey = (src: string, id: CardIdentifier) => `search:${src}:${id.type}:${id.name.toLowerCase()}`
  const pageKey = (src: string, id: CardIdentifier, offset: number, limit: number) =>
    `${fullKey(src, id)}:${offset}:${limit}`

  const inflight = new Map<string, Promise<SourceResult>>()

  async function getSourcePage(src: Source, id: CardIdentifier, offset: number, limit: number): Promise<SourceResult> {
    const key = pageKey(src.name, id, offset, limit)
    // Successfully cached pages are served before the full-key lookup so a later
    // failure (negative-cached at the full key) can't blank pages that already loaded.
    const cached = await cache.get<SourceResult>(key)
    if (cached) return cached
    const full = await cache.get<SourceResult>(fullKey(src.name, id))
    if (full) {
      if (!full.ok) return full
      const slice = full.options.slice(offset, offset + limit)
      return { ok: true, source: src.name, options: slice, total: full.total, hasMore: offset + slice.length < full.total }
    }
    const existing = inflight.get(key)
    if (existing) return existing
    const promise = (async () => {
      try {
        const result = await runSource(src, id, { offset, limit })
        if (!result.ok) await cache.set(fullKey(src.name, id), result, NEGATIVE_TTL_SECONDS)
        else if (offset === 0 && !result.hasMore) await cache.set(fullKey(src.name, id), result, resolved.cacheTTL)
        else await cache.set(key, result, resolved.cacheTTL)
        return result
      } finally {
        inflight.delete(key)
      }
    })()
    inflight.set(key, promise)
    return promise
  }

  type NameLookup = { ok: true; name: string | null } | { ok: false; source: string; error: { code: string; message: string } }

  const nameLanguages = config.nameLanguages ?? []
  const resolveLimit = pLimit(3)

  /** English name for a card typed in one of `nameLanguages`; name null when no source recognises it. */
  async function lookupName(id: CardIdentifier): Promise<NameLookup> {
    const key = `name:${nameLanguages.join(",")}:${id.type}:${id.name.toLowerCase()}`
    const cached = await cache.get<NameLookup>(key)
    if (cached) return cached
    let failure: NameLookup | null = null
    for (const language of nameLanguages) {
      for (const src of config.sources) {
        const resolveName = src.resolveName?.bind(src)
        if (!resolveName) continue
        try {
          const name = await resolveLimit(() => withTimeout(resolveName(id, language), resolved.sourceTimeoutMs))
          if (name === null || name.toLowerCase() === id.name.toLowerCase()) continue
          const found: NameLookup = { ok: true, name }
          await cache.set(key, found, resolved.cacheTTL)
          return found
        } catch (e) {
          const err = e as { code?: string; message?: string }
          const error = { code: err.code ?? "error", message: err.message ?? String(e) }
          logger("warn", "source.resolveName.failure", { source: src.name, ...error })
          failure ??= { ok: false, source: src.name, error }
        }
      }
    }
    const outcome: NameLookup = failure ?? { ok: true, name: null }
    await cache.set(key, outcome, NEGATIVE_TTL_SECONDS)
    return outcome
  }

  async function searchCard(id: CardIdentifier, opts: SourcePageOptions = {}): Promise<SourceResult[]> {
    const offset = Math.max(0, opts.offset ?? 0)
    const limit = Math.max(1, opts.limit ?? resolved.optionsPageSize)
    const search = (target: CardIdentifier) =>
      Promise.all(config.sources.map(s => getSourcePage(s, target, offset, limit)))
    const results = await search(id)
    if (nameLanguages.length === 0 || results.some(r => r.ok && r.total > 0)) return results
    const lookup = await lookupName(id)
    if (lookup.ok) return lookup.name === null ? results : search({ ...id, name: lookup.name })
    // Report the failed lookup, so an empty answer isn't cached downstream as "no such card".
    return results.map(r => r.source === lookup.source ? lookup : r)
  }

  const defaultKey = (id: CardIdentifier) => `${id.type}:${id.name.toLowerCase()}`
  // Result keys stay hint-free (client contract); only the cache entry is hint-scoped
  // so a set-hinted default doesn't get served for hint-less requests of the same name.
  const defaultCacheKey = (id: CardIdentifier) => `default:${defaultKey(id)}:${(id.setHint ?? "").toLowerCase()}`

  async function findDefaultPrints(
    ids: CardIdentifier[],
    translate: boolean,
  ): Promise<Record<string, CardOption | null>> {
    const result: Record<string, CardOption | null> = {}
    const pending = new Map<string, CardIdentifier>()
    for (const id of ids) {
      const k = defaultKey(id)
      if (k in result || pending.has(k)) continue
      const cached = await cache.get<CardOption | null>(defaultCacheKey(id))
      if (cached !== undefined) result[k] = cached
      else pending.set(k, id)
    }
    for (const src of config.sources) {
      if (pending.size === 0) break
      const batch = [...pending.values()]
      let hits: Map<string, CardOption>
      if (src.getDefaults) {
        try {
          const batchTimeout = resolved.sourceTimeoutMs * Math.max(1, Math.ceil(batch.length / 75))
          hits = await withTimeout(src.getDefaults(batch), batchTimeout)
        } catch (e) {
          const err = e as { message?: string }
          logger("warn", "source.defaults.failure", { source: src.name, message: err.message ?? String(e) })
          hits = new Map()
        }
      } else {
        hits = new Map()
        const limit = pLimit(6)
        await Promise.all(batch.map(id => limit(async () => {
          const r = await getSourcePage(src, id, 0, 1)
          const first = r.ok ? r.options[0] : undefined
          if (first) hits.set(defaultKey(id), first)
        })))
      }
      for (const [k, hit] of hits) {
        const id = pending.get(k)
        if (!id) continue
        result[k] = hit
        pending.delete(k)
        await cache.set(defaultCacheKey(id), hit, resolved.cacheTTL)
      }
    }
    if (translate && pending.size > 0) {
      const english = new Map<string, CardIdentifier>()
      await Promise.all([...pending].map(async ([k, id]) => {
        const lookup = await lookupName(id)
        if (lookup.ok && lookup.name !== null) english.set(k, { ...id, name: lookup.name })
      }))
      const prints = await findDefaultPrints([...english.values()], false)
      for (const [k, target] of english) {
        const hit = prints[defaultKey(target)]
        const id = pending.get(k)
        if (!hit || !id) continue
        result[k] = hit
        pending.delete(k)
        await cache.set(defaultCacheKey(id), hit, resolved.cacheTTL)
      }
    }
    for (const [k, id] of pending) {
      result[k] = null
      await cache.set(defaultCacheKey(id), null, NEGATIVE_TTL_SECONDS)
    }
    return result
  }

  async function getDefaultPrints(ids: CardIdentifier[]): Promise<Record<string, CardOption | null>> {
    return findDefaultPrints(ids, nameLanguages.length > 0)
  }

  async function getDefaultPrint(name: string, type: CardType = "card"): Promise<CardOption | null> {
    const map = await getDefaultPrints([{ name, type }])
    return map[`${type}:${name.toLowerCase()}`] ?? null
  }

  function parseList(text: string): ParsedList {
    return parseDeckList(text, { strict: resolved.parserStrict })
  }

  async function buildZip(_selections: Selection[]): Promise<Blob> {
    throw new Error("buildZip not available in this runtime — import from 'cardartpicker/server'")
  }

  async function clearCache(): Promise<void> {
    inflight.clear()
    if (cache.clear) await cache.clear()
  }

  return { config: resolved, searchCard, getDefaultPrint, getDefaultPrints, parseList, buildZip, clearCache }
}
