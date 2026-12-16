import { open, stat, type FileHandle } from "node:fs/promises"
import { resolve } from "node:path"
import { createMpcFillIndex } from "cardartpicker/sources"
import type { MpcFillIndexEntry } from "cardartpicker/sources"
import type { CardIdentifier, Source, SourcePage, SourcePageOptions } from "cardartpicker"
import { readEntries, scanIndex, type ScannedIndex } from "./mpc-index-file"

const FILE_ENV = process.env.MPC_FILL_INDEX_FILE
const FILE_PATH = FILE_ENV
  ? resolve(FILE_ENV)
  : resolve(process.cwd(), "../../scripts/mpcfill-index.json")

const CHECK_THROTTLE_MS = 5_000
/** How long the handle of a replaced index stays open for lookups that already started on it. */
const CLOSE_REPLACED_AFTER_MS = 60_000

/**
 * The index as loaded: an open handle on the file and the byte ranges of each name's entries
 * (see `mpc-index-file.ts`). The entries themselves are read from the file per lookup, so the
 * memory held does not grow with the size of the index.
 */
type Loaded = { fh: FileHandle; index: ScannedIndex }

let current: Loaded | null = null
let mtime = 0
let lastCheck = 0
let inflight: Promise<void> | null = null

async function refresh(): Promise<void> {
  const now = Date.now()
  if (now - lastCheck < CHECK_THROTTLE_MS) return
  if (inflight) return inflight
  inflight = (async () => {
    let fh: FileHandle | null = null
    try {
      const s = await stat(FILE_PATH)
      lastCheck = Date.now()
      if (current && s.mtimeMs === mtime) return
      fh = await open(FILE_PATH, "r")
      const opened = await fh.stat()
      const index = await scanIndex(fh)
      const previous = current
      current = { fh, index }
      fh = null
      mtime = opened.mtimeMs
      if (previous) setTimeout(() => { void previous.fh.close().catch(() => {}) }, CLOSE_REPLACED_AFTER_MS).unref()
      console.log(`[mpc] loaded ${FILE_PATH} (mtime ${new Date(mtime).toISOString()}, ${index.card.size} card names, ${index.token.size} token names)`)
    } catch (e) {
      lastCheck = Date.now()
      if (!current) console.warn(`[mpc] index unavailable: ${(e as Error).message}`)
    } finally {
      inflight = null
      await fh?.close().catch(() => {})
    }
  })()
  return inflight
}

export const dynamicMpcSource: Source = {
  name: "MPC Fill",
  async getOptions(id: CardIdentifier, opts?: SourcePageOptions): Promise<SourcePage> {
    await refresh()
    const loaded = current
    if (!loaded) throw Object.assign(new Error("mpc index not loaded"), { code: "not-loaded" })
    const bucket = id.type === "token" ? "token" : "card"
    const name = id.name.toLowerCase()
    const ranges = loaded.index[bucket].get(name)
    const entries = ranges ? await readEntries<MpcFillIndexEntry>(loaded.fh, ranges) : []
    // The package's own source, over an index of this one name: same options, paging and totals
    // as with the whole index loaded.
    const single = createMpcFillIndex({
      index: {
        v: loaded.index.v,
        ...(loaded.index.sources ? { sources: loaded.index.sources } : {}),
        [bucket]: entries.length ? { [name]: entries } : {},
      },
    })
    return single.getOptions(id, opts)
  },
}

export const indexFilePath = FILE_PATH
