// GA4 funnel events for the onboarding form.
//
// Sends to the same GA4 web stream as www.hashforgamers.com (Firebase web app
// "Hash-website", project hash-ee6fc, measurement ID G-JNCCB2E1RH) through gtag.js,
// so the main site and onboarding share one property. Every call is a no-op on the
// server, outside production (unless NEXT_PUBLIC_ANALYTICS_DEBUG=true) or when gtag
// is blocked.
//
// Privacy rule: never pass personal data (names, emails, phones, addresses, cafe
// names, ID/GST/bank numbers or any typed value). Params carry only step names,
// indexes, field names, counts, booleans, durations and error types.

import { landingParams } from "./landing"

/** Sent with every event so GA reports can split the old 5-step form from the 3-step one. */
export const FORM_VERSION = "short_v2"

export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || "G-JNCCB2E1RH"

export const ANALYTICS_ENABLED =
  process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_ANALYTICS_DEBUG === "true"

type Params = Record<string, string | number | boolean | undefined>

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
  }
}

let started = false

export function initAnalytics() {
  if (started || typeof window === "undefined" || !ANALYTICS_ENABLED) return
  started = true
  try {
    window.dataLayer = window.dataLayer || []
    window.gtag =
      window.gtag ||
      function gtag() {
        // gtag.js reads the Arguments object, not an array.
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer!.push(arguments)
      }
    window.gtag("js", new Date())
    // Page views are sent per step (virtual page_view), so the automatic one is off.
    window.gtag("config", GA_MEASUREMENT_ID, {
      send_page_view: false,
      debug_mode: process.env.NEXT_PUBLIC_ANALYTICS_DEBUG === "true" || undefined
    })
    const script = document.createElement("script")
    script.async = true
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`
    document.head.appendChild(script)
  } catch {
    // Analytics must never break the form.
  }
}

export function track(name: string, params: Params = {}) {
  if (typeof window === "undefined" || !ANALYTICS_ENABLED) return
  try {
    const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined))
    // transport_type beacon keeps events sent while the page is closing.
    window.gtag?.("event", name, { ...clean, form_version: FORM_VERSION, transport_type: "beacon" })
  } catch {
    // Analytics must never break the form.
  }
}

export function stepSlug(stepName: string) {
  return stepName
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
}

/** UTM params and referrer domain only (never the full referrer URL). */
export function attribution() {
  if (typeof window === "undefined") return {}
  const current = new URLSearchParams(window.location.search)
  const hasSource = ["utm_source", "utm_medium", "utm_campaign", "source", "ref"].some((key) => current.has(key))
  const params = hasSource ? current : landingParams()
  let referrerDomain = ""
  try {
    referrerDomain = document.referrer ? new URL(document.referrer).hostname : ""
  } catch {
    referrerDomain = ""
  }
  return {
    utm_source: params.get("utm_source")?.slice(0, 100) || undefined,
    utm_medium: params.get("utm_medium")?.slice(0, 100) || undefined,
    utm_campaign: params.get("utm_campaign")?.slice(0, 100) || undefined,
    source: params.get("source")?.slice(0, 100) || params.get("ref")?.slice(0, 100) || undefined,
    referrer_domain: referrerDomain || undefined
  }
}
