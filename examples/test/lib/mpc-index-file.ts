import { open, type FileHandle } from "node:fs/promises"

/**
 * Reads the MPC Fill index file (`{ v, sources, card: { name: [...] }, token: { name: [...] } }`)
 * without parsing it whole.
 *
 * Parsing the whole file keeps every entry of every card as a JS object for the life of the
 * process: several times the size of the file, which is the bulk of this app's memory. Instead,
 * one pass over the bytes records where each name's array starts and ends in the file, and a
 * lookup reads and parses only that name's slice. What stays in memory is one small range per
 * name.
 *
 * The file handle stays open while the index is in use: a new index replaces the file by rename,
 * and the open handle keeps reading the old one, so the ranges always match the bytes they point to.
 */

export type ByteRange = { start: number; end: number }

export type ScannedIndex = {
  v: string
  sources?: Record<string, { name?: string; verbose?: string }>
  /** Lower-cased name → ranges of its arrays, in file order (names differing only in case share one key). */
  card: Map<string, ByteRange[]>
  token: Map<string, ByteRange[]>
}

const CHUNK = 1 << 16

const QUOTE = 0x22
const BACKSLASH = 0x5c
const OPEN_OBJECT = 0x7b
const CLOSE_OBJECT = 0x7d
const OPEN_ARRAY = 0x5b
const CLOSE_ARRAY = 0x5d
const COLON = 0x3a
const COMMA = 0x2c

export class IndexFormatError extends Error {}

function decodeKey(bytes: number[]): string {
  return JSON.parse(`"${Buffer.from(bytes).toString("utf8")}"`) as string
}

async function readRange(fh: FileHandle, range: ByteRange): Promise<string> {
  const length = range.end - range.start
  const buf = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const { bytesRead } = await fh.read(buf, done, length - done, range.start + done)
    if (bytesRead === 0) throw new IndexFormatError("index file is shorter than its ranges")
    done += bytesRead
  }
  return buf.toString("utf8")
}

/**
 * One pass over the file: the ranges of the arrays under `card` and `token`, and the small
 * top-level values `v` and `sources`. Throws `IndexFormatError` when the structure is broken
 * (unbalanced brackets, unterminated string) or when there is neither a `card` nor a `token` object.
 */
export async function scanIndex(fh: FileHandle): Promise<ScannedIndex> {
  const card = new Map<string, ByteRange[]>()
  const token = new Map<string, ByteRange[]>()

  // Containers open around the current byte, and for each object whether a key or a value comes next.
  const stack: number[] = []
  const expectsKey: boolean[] = []
  let inString = false
  let escaped = false
  let keyBytes: number[] | null = null

  let rootKey: string | null = null
  let rootValueStart = -1
  let bucket: Map<string, ByteRange[]> | null = null
  let bucketKey: string | null = null
  let arrayStart = -1
  let sawBucket = false

  let vRange: ByteRange | null = null
  let sourcesRange: ByteRange | null = null

  const buf = Buffer.alloc(CHUNK)
  let base = 0
  for (;;) {
    const { bytesRead } = await fh.read(buf, 0, CHUNK, base)
    if (bytesRead === 0) break
    for (let i = 0; i < bytesRead; i++) {
      const b = buf[i]!
      const offset = base + i
      if (inString) {
        if (escaped) { escaped = false; keyBytes?.push(b); continue }
        if (b === BACKSLASH) { escaped = true; keyBytes?.push(b); continue }
        if (b !== QUOTE) { keyBytes?.push(b); continue }
        inString = false
        if (keyBytes) {
          const key = decodeKey(keyBytes)
          keyBytes = null
          if (stack.length === 1) rootKey = key
          else bucketKey = key.toLowerCase()
        } else if (stack.length === 1 && rootValueStart >= 0) {
          // A string value at the top level.
          if (rootKey === "v") vRange = { start: rootValueStart, end: offset + 1 }
          rootValueStart = -1
        }
        continue
      }
      const top = stack.length - 1
      switch (b) {
        case QUOTE:
          inString = true
          if (top >= 0 && stack[top] === OPEN_OBJECT && expectsKey[top] && (top === 0 || (top === 1 && bucket))) keyBytes = []
          else if (top === 0 && !expectsKey[0]) rootValueStart = offset
          break
        case OPEN_OBJECT:
        case OPEN_ARRAY:
          if (top === 0 && !expectsKey[0]) {
            rootValueStart = offset
            if (b === OPEN_OBJECT && rootKey === "card") { bucket = card; sawBucket = true }
            else if (b === OPEN_OBJECT && rootKey === "token") { bucket = token; sawBucket = true }
          } else if (top === 1 && bucket && b === OPEN_ARRAY) {
            arrayStart = offset
          }
          stack.push(b)
          expectsKey.push(b === OPEN_OBJECT)
          break
        case CLOSE_OBJECT:
        case CLOSE_ARRAY: {
          const opened = stack.pop()
          expectsKey.pop()
          if (opened !== (b === CLOSE_OBJECT ? OPEN_OBJECT : OPEN_ARRAY)) throw new IndexFormatError("unbalanced brackets in index file")
          if (stack.length === 2 && bucket && b === CLOSE_ARRAY && arrayStart >= 0 && bucketKey !== null) {
            const range = { start: arrayStart, end: offset + 1 }
            const ranges = bucket.get(bucketKey)
            if (ranges) ranges.push(range)
            else bucket.set(bucketKey, [range])
            arrayStart = -1
          } else if (stack.length === 1) {
            if (rootKey === "sources" && b === CLOSE_OBJECT) sourcesRange = { start: rootValueStart, end: offset + 1 }
            bucket = null
            rootValueStart = -1
          }
          break
        }
        case COLON:
          if (top >= 0 && stack[top] === OPEN_OBJECT) expectsKey[top] = false
          break
        case COMMA:
          if (top >= 0 && stack[top] === OPEN_OBJECT) expectsKey[top] = true
          break
      }
    }
    base += bytesRead
  }

  if (inString || stack.length > 0) throw new IndexFormatError("index file is truncated")
  if (!sawBucket) throw new IndexFormatError("JSON missing card/token buckets")

  const v = vRange ? (JSON.parse(await readRange(fh, vRange)) as string) : ""
  const sources = sourcesRange
    ? (JSON.parse(await readRange(fh, sourcesRange)) as ScannedIndex["sources"])
    : undefined
  return { v, ...(sources ? { sources } : {}), card, token }
}

/** The entries of one name, read from the file: the arrays of its ranges, concatenated in file order. */
export async function readEntries<T>(fh: FileHandle, ranges: readonly ByteRange[]): Promise<T[]> {
  const out: T[] = []
  for (const range of ranges) {
    const list = JSON.parse(await readRange(fh, range)) as unknown
    if (!Array.isArray(list)) throw new IndexFormatError("index entry is not an array")
    for (const e of list) out.push(e as T)
  }
  return out
}

/**
 * Checks a whole index file without holding it in memory: the structure, and that every name's
 * array parses. Throws `IndexFormatError` (or a `SyntaxError` from a broken array) when it does not.
 */
export async function validateIndexFile(path: string): Promise<{ names: number }> {
  const fh = await open(path, "r")
  try {
    const index = await scanIndex(fh)
    for (const bucket of [index.card, index.token]) {
      for (const ranges of bucket.values()) await readEntries(fh, ranges)
    }
    return { names: index.card.size + index.token.size }
  } finally {
    await fh.close()
  }
}
