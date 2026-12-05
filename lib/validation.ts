import type { DayKey, DaySchedule, DocumentKey, OnboardingDraft, SelfOnboardPayload } from "@/lib/types"

export const DAY_KEYS: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
export const DEFAULT_CONSOLE_TYPES = ["pc", "playstation", "xbox", "vr_headset"] as const
export const DOCUMENT_KEYS: DocumentKey[] = [
  "business_registration",
  "owner_identification_proof",
  "tax_identification_number",
  "bank_acc_details"
]
export const DEFAULT_AMENITIES = [
  "24/7",
  "Parking",
  "seating_area",
  "sound_system",
  "washroom",
  "air_conditioner",
  "food"
]
export const SLOT_DURATIONS = [30, 60] as const

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function normalizePhone(phone: string) {
  return (phone || "").replace(/\D/g, "").slice(0, 10)
}

function validPhone(phone: string) {
  const normalized = normalizePhone(phone)
  return /^[6-9][0-9]{9}$/.test(normalized)
}

function validOwnerName(name: string) {
  return /^[A-Za-z][A-Za-z\s.'-]{1,79}$/.test(name)
}

function parseHourMinute(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function validLatLng(lat: string, lng: string) {
  const latNum = Number(lat)
  const lngNum = Number(lng)
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return false
  return latNum >= -90 && latNum <= 90 && lngNum >= -180 && lngNum <= 180
}

/** Builds the per-day schedule the backend expects from the simple hours choice. */
export function buildSchedule(draft: Pick<OnboardingDraft, "hoursMode" | "openTime" | "closeTime" | "slotDuration">) {
  const is24Hours = draft.hoursMode === "24h"
  const day: DaySchedule = {
    isOpen: true,
    is24Hours,
    open: is24Hours ? "00:00" : draft.openTime,
    close: is24Hours ? "00:00" : draft.closeTime,
    slotDuration: Number(draft.slotDuration) || 30
  }
  return Object.fromEntries(DAY_KEYS.map((key) => [key, { ...day }])) as Record<DayKey, DaySchedule>
}

export function toPayload(draft: OnboardingDraft): SelfOnboardPayload {
  const inventorySummary = Object.fromEntries(
    Object.entries(draft.inventory || {}).map(([slug, details]) => [
      slug,
      {
        count: Math.max(0, Number(details?.count || 0)),
        rate_per_slot: Math.max(0, Number(details?.ratePerSlot || 0))
      }
    ])
  ) as SelfOnboardPayload["inventory_summary"]

  return {
    owner_name: draft.ownerName.trim(),
    owner_email: draft.ownerEmail.trim().toLowerCase(),
    owner_phone: draft.ownerPhone.trim(),
    email_verification_token: draft.emailVerificationToken,
    cafe_name: draft.cafeName.trim(),
    google_place_id: draft.googlePlaceId || undefined,
    address_line_1: draft.addressLine1.trim(),
    city: draft.city.trim(),
    state: draft.state.trim(),
    pincode: draft.pincode.trim(),
    country: draft.country.trim() || "India",
    latitude: draft.latitude ? Number(draft.latitude) : undefined,
    longitude: draft.longitude ? Number(draft.longitude) : undefined,
    website: draft.website.trim() || undefined,
    business_registration_type: draft.businessRegistrationType.trim() || undefined,
    business_registration_number: draft.businessRegistrationNumber.trim() || undefined,
    owner_proof_type: draft.ownerProofType.trim() || undefined,
    owner_proof_number: draft.ownerProofNumber.trim() || undefined,
    tax_id: draft.taxId.trim() || undefined,
    inventory_summary: inventorySummary,
    inventory_config: Object.fromEntries(
      Object.entries(draft.inventoryConfig || {}).map(([slug, cfg]) => [
        slug,
        {
          capacity: Math.max(1, Number(cfg?.capacity || 1)),
          supports_multiplayer: Boolean(cfg?.supportsMultiplayer),
          input_mode: String(cfg?.inputMode || "controller"),
          controller_policy: String(cfg?.controllerPolicy || "none"),
          base_rate_per_slot: Math.max(0, Number(draft.inventory?.[slug]?.ratePerSlot || cfg?.baseRatePerSlot || 0)),
          play_area_sqft: cfg?.playAreaSqft ? Math.max(0, Number(cfg.playAreaSqft)) : undefined
        }
      ])
    ),
    schedule: buildSchedule(draft),
    amenities: draft.amenities,
    notes: draft.notes.trim() || undefined
  }
}

/** Steps: 0 verify email, 1 find your cafe, 2 consoles & hours (then submit). */
export function validateStep(draft: OnboardingDraft, step: number): string | null {
  if (step === 0) {
    if (draft.ownerName.trim().length < 2) return "Owner name must be at least 2 characters."
    if (!validOwnerName(draft.ownerName.trim())) {
      return "Owner name should contain only letters, spaces, dot, apostrophe, or hyphen."
    }
    if (!validPhone(draft.ownerPhone.trim())) return "Phone number must be 10 digits (starting from 6-9)."
    if (!validEmail(draft.ownerEmail.trim())) return "Valid owner email is required."
    if (!draft.emailVerified) return "Please verify owner email with OTP before continuing."
  }

  if (step === 1) {
    if (!draft.latitude.trim() || !draft.longitude.trim()) {
      return "Latitude and longitude are required. Search for your cafe or drop the pin on the map."
    }
    if (!validLatLng(draft.latitude.trim(), draft.longitude.trim())) {
      return "Latitude/longitude is invalid."
    }
    if (draft.cafeName.trim().length < 3) return "Cafe name must be at least 3 characters."
    if (draft.cafeName.trim().length > 120) return "Cafe name is too long."
    if (!draft.addressLine1.trim()) return "Address is required."
    if (draft.addressLine1.trim().length < 5) return "Address must be at least 5 characters."
    if (!draft.city.trim() || !draft.state.trim()) return "City and state are required."
    if (draft.city.trim().length < 2 || draft.state.trim().length < 2) {
      return "City/state must be at least 2 characters."
    }
    if (!/^[0-9]{6}$/.test(draft.pincode.trim())) return "Pincode must be 6 digits."
  }

  if (step === 2) {
    const inventoryEntries = Object.entries(draft.inventory || {})
    const totalConsoles = inventoryEntries.reduce((sum, [, details]) => sum + Number(details?.count || 0), 0)
    if (totalConsoles <= 0) return "At least one console quantity is required."
    if (totalConsoles > 500) return "Total console quantity looks too high. Please verify."

    for (const [, details] of inventoryEntries) {
      const count = Number(details?.count || 0)
      const rate = Number(details?.ratePerSlot || 0)
      if (!Number.isInteger(count) || count < 0) return "Console quantity must be a whole number."
      if (count > 200) return "Console quantity per type cannot exceed 200."
      if (!Number.isFinite(rate) || rate < 0) return "Rate per slot must be non-negative."
      if (rate > 100000) return "Rate per slot is too high. Please verify."
      if (count > 0 && rate <= 0) return "Rate per slot is required for every console you added."
    }

    if (!SLOT_DURATIONS.includes(Number(draft.slotDuration) as (typeof SLOT_DURATIONS)[number])) {
      return "Slot duration must be 30 or 60 minutes."
    }
    if (draft.hoursMode === "daily") {
      const openMins = parseHourMinute(draft.openTime)
      const closeMins = parseHourMinute(draft.closeTime)
      if (openMins === null || closeMins === null) {
        return "Enter valid opening and closing time in HH:MM format."
      }
      if (openMins === closeMins) {
        return "Open and close time cannot be same unless 24 hours is enabled."
      }
    }
  }

  return null
}
