// Meta Pixel events. Every call is a no-op on the server, outside production
// (same switch as GA) or when the script is blocked.
//
// Privacy rule: never pass form values. Hashed personal data goes to Meta only
// from the backend (Conversions API).

import { ANALYTICS_ENABLED } from "./analytics"
import { landingParams, landingUrl } from "./landing"
import type { SelfOnboardResponse } from "./types"

export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID || "4103343993300652"

type Params = Record<string, string | number | boolean>

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void
  }
}

function send(...args: unknown[]) {
  if (typeof window === "undefined" || !ANALYTICS_ENABLED) return
  try {
    window.fbq?.(...args)
  } catch {
    // Tracking must never break the form.
  }
}

export function pageView() {
  send("track", "PageView")
}

export function track(name: string, params: Params = {}, options: { eventID?: string } = {}) {
  send("track", name, params, options)
}

export function trackCustom(name: string, params: Params = {}) {
  send("trackCustom", name, params)
}

/** eventID must equal the backend's Conversions API event_id, or Meta counts the sign-up twice. */
export function trackRegistration(httpStatus: number, data: SelfOnboardResponse) {
  if (httpStatus !== 201 || data.success !== true || !data.vendor_id) return
  track(
    "CompleteRegistration",
    { content_name: "cafe_self_onboard", status: "active" },
    { eventID: `onboard-${data.vendor_id}` }
  )
}

function cookie(name: string) {
  if (typeof document === "undefined") return undefined
  try {
    const entry = document.cookie.split("; ").find((item) => item.startsWith(`${name}=`))
    return entry?.slice(name.length + 1) || undefined
  } catch {
    return undefined
  }
}

export function getFbp() {
  return cookie("_fbp")
}

export function getFbc() {
  const stored = cookie("_fbc")
  if (stored) return stored
  const fbclid = landingParams().get("fbclid")
  return fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined
}

/** Extra keys for the /onboard `json` field only. Absent values are dropped by JSON.stringify. */
export function metaAttribution() {
  return {
    meta_fbp: getFbp(),
    meta_fbc: getFbc(),
    meta_event_source_url: landingUrl() || undefined
  }
}
