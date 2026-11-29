// Autosaves partly filled onboarding forms as leads (hfg-onboard
// POST /api/onboarding/leads/upsert) so the Hash team can help owners finish.
// Saving is best effort: every failure is swallowed and never blocks the form.
//
// Never sent: OTP, email verification token, ID/registration/GST numbers,
// documents. Those are reported as presence flags only.

import type { DocumentKey, OnboardingDraft } from "./types"
import { attribution } from "./analytics"

const STORAGE_KEY = "hash_onboarding_lead_session_id"

export type LeadStatus = "in_progress" | "submitted"

function backendBase() {
  return (process.env.NEXT_PUBLIC_SELF_ONBOARD_BACKEND_URL || "https://hfg-onboard.onrender.com").replace(/\/$/, "")
}

function newUuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

let memoryId = ""

/** Anonymous random id for this browser's onboarding attempt (also used as GA lead_session_id). */
export function getLeadSessionId() {
  if (typeof window === "undefined") return ""
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY)
    if (existing) return existing
    const id = newUuid()
    window.localStorage.setItem(STORAGE_KEY, id)
    return id
  } catch {
    memoryId = memoryId || newUuid()
    return memoryId
  }
}

/** After a successful submission, a later onboarding (e.g. another branch) starts a new lead. */
export function clearLeadSessionId() {
  memoryId = ""
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

export function hasContact(draft: OnboardingDraft) {
  return Boolean(draft.ownerName.trim() || draft.ownerEmail.trim() || draft.ownerPhone.trim())
}

/** Number of filled fields, for analytics (a count only, no values). */
export function filledFieldCount(draft: OnboardingDraft, documents: Record<DocumentKey, File | null>) {
  const textFields: Array<keyof OnboardingDraft> = [
    "ownerName",
    "ownerEmail",
    "ownerPhone",
    "cafeName",
    "website",
    "addressLine1",
    "city",
    "state",
    "pincode",
    "latitude",
    "longitude",
    "businessRegistrationNumber",
    "ownerProofNumber",
    "taxId",
    "notes"
  ]
  const filledText = textFields.filter((key) => String(draft[key] || "").trim()).length
  const consoles = Object.values(draft.inventory || {}).filter((item) => Number(item?.count || 0) > 0).length
  const docs = Object.values(documents).filter(Boolean).length
  return filledText + (draft.emailVerified ? 1 : 0) + consoles + docs
}

export function buildLeadPayload(args: {
  leadSessionId: string
  draft: OnboardingDraft
  documents: Record<DocumentKey, File | null>
  stepIndex: number
  stepName: string
  maxStepReached: number
  totalSteps: number
  status?: LeadStatus
  vendorId?: number
}) {
  const { draft, documents } = args
  const source = attribution()
  const inventory = Object.fromEntries(
    Object.entries(draft.inventory || {})
      .filter(([, item]) => Number(item?.count || 0) > 0)
      .map(([slug, item]) => [slug, { count: Number(item.count || 0), rate_per_slot: Number(item.ratePerSlot || 0) }])
  )
  return {
    lead_session_id: args.leadSessionId,
    contact_name: draft.ownerName.trim(),
    email: draft.ownerEmail.trim().toLowerCase(),
    phone: draft.ownerPhone.trim(),
    cafe_name: draft.cafeName.trim(),
    city: draft.city.trim(),
    last_step_index: args.stepIndex,
    last_step_name: args.stepName,
    max_step_reached: args.maxStepReached,
    total_steps: args.totalSteps,
    status: args.status || "in_progress",
    vendor_id: args.vendorId,
    utm_source: source.utm_source || source.source,
    utm_medium: source.utm_medium,
    utm_campaign: source.utm_campaign,
    referrer: typeof document !== "undefined" ? document.referrer.slice(0, 500) : "",
    fields: {
      email_verified: draft.emailVerified,
      address_line_1: draft.addressLine1.trim(),
      state: draft.state.trim(),
      pincode: draft.pincode.trim(),
      country: draft.country.trim(),
      latitude: draft.latitude.trim(),
      longitude: draft.longitude.trim(),
      google_place_id: draft.googlePlaceId,
      website: draft.website.trim(),
      inventory,
      open_days: Object.values(draft.schedule || {}).filter((day) => day?.isOpen).length,
      amenities: Object.entries(draft.amenities || {})
        .filter(([, enabled]) => enabled)
        .map(([name]) => name),
      business_registration_type: draft.businessRegistrationType,
      owner_proof_type: draft.ownerProofType,
      has_business_registration_number: Boolean(draft.businessRegistrationNumber.trim()),
      has_owner_proof_number: Boolean(draft.ownerProofNumber.trim()),
      has_tax_id: Boolean(draft.taxId.trim()),
      documents_attached: Object.fromEntries(Object.entries(documents).map(([key, file]) => [key, Boolean(file)])),
      notes: draft.notes.trim().slice(0, 1000)
    }
  }
}

export type LeadPayload = ReturnType<typeof buildLeadPayload>

/**
 * Sends the lead. text/plain avoids a CORS preflight, so the same request also works
 * from sendBeacon while the page is closing. Resolves true on success, never throws.
 */
export async function sendLead(payload: LeadPayload, options: { beacon?: boolean } = {}): Promise<boolean> {
  if (typeof window === "undefined") return false
  const url = `${backendBase()}/api/onboarding/leads/upsert`
  const body = JSON.stringify(payload)
  try {
    if (options.beacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      if (navigator.sendBeacon(url, new Blob([body], { type: "text/plain;charset=UTF-8" }))) return true
    }
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body,
      keepalive: true,
      cache: "no-store",
      credentials: "omit"
    })
    return response.ok
  } catch {
    return false
  }
}
