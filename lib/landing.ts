// First landing URL of this tab (UTM params and fbclid included), kept in
// sessionStorage so it survives the form steps and any redirect in the tab.

const STORAGE_KEY = "hash_onboarding_landing_url"

let memoryUrl = ""

/** Returns the first landing URL, recording the current URL if none is stored yet. */
export function landingUrl() {
  if (typeof window === "undefined") return ""
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY)
    if (stored) return stored
    memoryUrl = memoryUrl || window.location.href
    window.sessionStorage.setItem(STORAGE_KEY, memoryUrl)
  } catch {
    memoryUrl = memoryUrl || window.location.href
  }
  return memoryUrl
}

export function landingParams() {
  const url = landingUrl()
  try {
    return new URL(url).searchParams
  } catch {
    return new URLSearchParams()
  }
}
