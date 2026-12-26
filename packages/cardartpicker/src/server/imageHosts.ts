/** Hosts the built-in sources serve images from. */
export const SOURCE_IMAGE_HOSTS: RegExp[] = [
  /^lh\d+\.googleusercontent\.com$/,
  /^drive\.google\.com$/,
  /^drive\.usercontent\.google\.com$/,
  /^cards\.scryfall\.io$/,
  /^c\d+\.scryfall\.com$/,
  /^api\.scryfall\.com$/,
  /^img\.scryfall\.com$/,
]

export class ImageUrlError extends Error {}

const MAX_REDIRECTS = 5
const UPLOADED_IMAGE = /^data:image\/(png|jpeg|webp);base64,/

function allowedUrl(raw: string, base: URL | undefined, hosts: RegExp[]): URL {
  let url: URL
  try { url = new URL(raw, base) } catch { throw new ImageUrlError("invalid image url") }
  if (url.protocol !== "https:" || url.port !== "" || !hosts.some(re => re.test(url.hostname))) {
    throw new ImageUrlError("image host not allowed")
  }
  return url
}

/**
 * fetch for image URLs that came in a request: only `hosts` over https, redirects included, plus the
 * data: URLs the upload route returns.
 */
export async function fetchFromHosts(raw: string, hosts: RegExp[], init: RequestInit = {}): Promise<Response> {
  if (UPLOADED_IMAGE.test(raw)) return fetch(raw, init)
  let url = allowedUrl(raw, undefined, hosts)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(url, { ...init, redirect: "manual" })
    const location = res.headers.get("location")
    if (res.status < 300 || res.status >= 400 || !location) return res
    url = allowedUrl(location, url, hosts)
  }
  throw new ImageUrlError("too many redirects")
}
