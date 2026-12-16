import { createHandlers } from "cardartpicker/server"
import { picker } from "@/lib/picker"

// The image proxy keeps fetched images in memory; its default budget (200 MB) stays resident
// once filled. Browsers already cache every image for a day (Cache-Control), so a small
// server-side cache only saves the odd repeat fetch.
export const { GET, POST } = createHandlers(picker, { imageProxy: { maxBytes: 32 * 1024 * 1024 } })
