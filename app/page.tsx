"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import ProductOverview, { type OverviewSection } from "@/app/components/product-overview"
import type { ConsoleCatalogType, OnboardingDraft, SelfOnboardResponse } from "@/lib/types"
import {
  DEFAULT_CONSOLE_TYPES,
  DEFAULT_AMENITIES,
  SLOT_DURATIONS,
  normalizePhone,
  toPayload,
  validateStep
} from "@/lib/validation"
import { toBackendPayload } from "@/lib/submission"
import MapLocationPicker, { type LocationPayload, type MapStatus } from "@/app/components/map-location-picker"
import { attribution, initAnalytics, stepSlug, track } from "@/lib/analytics"
import { metaAttribution, track as trackPixel, trackCustom, trackRegistration } from "@/lib/metaPixel"
import { classifyValidationError, httpErrorType } from "@/lib/funnel"
import {
  buildLeadPayload,
  clearLeadSessionId,
  filledFieldCount,
  getLeadSessionId,
  hasContact,
  sendLead,
  type LeadStatus
} from "@/lib/leads"

// Three steps, then the success screen. Step names feed GA (step_name) and the
// super admin leads funnel (hfg-onboard services/lead_pipeline.py FORM_STEPS).
const STEPS = ["Verify email", "Find your cafe", "Consoles & hours", "Done"]
const FORM_STEP_COUNT = 3
const SUBMIT_STEP = 2
const DONE_STEP = 3

const STEP_COPY = [
  { title: "Let's start with you", subtitle: "We'll email a 6-digit code to confirm it's you.", time: "30 sec" },
  { title: "Find your cafe", subtitle: "Search Google or use your location. We'll fill in the address for you.", time: "30 sec" },
  { title: "Set up your floor", subtitle: "Tell us what gamers can book and when. You can fine-tune everything later.", time: "1 min" }
]

const LATER_ITEMS = ["Business documents and owner ID", "GST and bank details for payouts", "Photos, website and day-wise hours"]

const CONSOLE_ICONS: Record<string, string> = { pc: "PC", playstation: "PS", xbox: "XB", vr_headset: "VR" }

const OTP_RESEND_SECONDS = 30

const initialDraft: OnboardingDraft = {
  ownerName: "",
  ownerEmail: "",
  ownerPhone: "",
  otpCode: "",
  emailVerified: false,
  emailVerificationToken: "",
  cafeName: "",
  googlePlaceId: "",
  addressLine1: "",
  city: "",
  state: "",
  pincode: "",
  country: "India",
  latitude: "",
  longitude: "",
  website: "",
  businessRegistrationType: "",
  businessRegistrationNumber: "",
  ownerProofType: "",
  ownerProofNumber: "",
  taxId: "",
  inventory: Object.fromEntries(
    DEFAULT_CONSOLE_TYPES.map((slug) => [slug, { count: 0, ratePerSlot: 0 }])
  ) as OnboardingDraft["inventory"],
  inventoryConfig: Object.fromEntries(
    DEFAULT_CONSOLE_TYPES.map((slug) => [
      slug,
      {
        capacity: 1,
        supportsMultiplayer: slug === "pc" || slug === "playstation" || slug === "xbox",
        inputMode: slug === "pc" ? "keyboard_mouse" : slug === "vr_headset" ? "motion" : "controller",
        controllerPolicy: slug === "pc" || slug === "vr_headset" ? "none" : "optional",
        baseRatePerSlot: 0,
        playAreaSqft: slug === "vr_headset" ? 64 : 0
      }
    ])
  ) as OnboardingDraft["inventoryConfig"],
  schedule: {
    mon: { isOpen: true, is24Hours: true, open: "00:00", close: "00:00", slotDuration: 30 },
    tue: { isOpen: true, is24Hours: true, open: "00:00", close: "00:00", slotDuration: 30 },
    wed: { isOpen: true, is24Hours: true, open: "00:00", close: "00:00", slotDuration: 30 },
    thu: { isOpen: true, is24Hours: true, open: "00:00", close: "00:00", slotDuration: 30 },
    fri: { isOpen: true, is24Hours: true, open: "00:00", close: "00:00", slotDuration: 30 },
    sat: { isOpen: true, is24Hours: true, open: "00:00", close: "00:00", slotDuration: 30 },
    sun: { isOpen: true, is24Hours: true, open: "00:00", close: "00:00", slotDuration: 30 }
  },
  hoursMode: "24h",
  openTime: "10:00",
  closeTime: "23:00",
  slotDuration: 30,
  amenities: Object.fromEntries(DEFAULT_AMENITIES.map((name) => [name, false])),
  notes: ""
}

function prettifyAmenity(name: string) {
  if (name === "24/7") return "Open 24/7"
  return name.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())
}

function consoleLabel(type: ConsoleCatalogType) {
  return (type.display_name || type.slug).replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="icon-check">
      <path d="M8.2 13.6 4.6 10l-1.4 1.4 5 5 9-9-1.4-1.4z" fill="currentColor" />
    </svg>
  )
}


const DEMO_URL = "https://demo.hashforgamers.com"
export default function Page() {
  const [section, setSection] = useState<"onboarding" | OverviewSection>("onboarding")
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<OnboardingDraft>(initialDraft)
  const [error, setError] = useState<string | null>(null)
  const [existingDashboardUrl, setExistingDashboardUrl] = useState<string>("")
  const [otpState, setOtpState] = useState<"idle" | "sending" | "sent" | "verifying" | "verified">("idle")
  const [otpMessage, setOtpMessage] = useState("")
  const [resendIn, setResendIn] = useState(0)
  // True once a code was emailed for the current address (keeps the code box visible while resending).
  const [codeSent, setCodeSent] = useState(false)
  const [showAllConsoles, setShowAllConsoles] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<SelfOnboardResponse | null>(null)
  const [consoleTypes, setConsoleTypes] = useState<ConsoleCatalogType[]>([])
  const [mapStatus, setMapStatus] = useState<MapStatus>("idle")
  const [editAddress, setEditAddress] = useState(false)
  const mapApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
  const [maxStep, setMaxStep] = useState(0)
  const otpInputRef = useRef<HTMLInputElement | null>(null)

  // Funnel analytics + lead autosave. Refs let page-hide handlers see the latest form.
  const latest = useRef({ draft, step, maxStep })
  const stepEnteredAt = useRef(Date.now())
  const startedAt = useRef(Date.now())
  const completedFields = useRef(new Set<string>())
  const leadSessionId = useRef("")
  const submittedRef = useRef(false)
  const lastSentLead = useRef("")
  const formViewed = useRef(false)

  useEffect(() => {
    latest.current = { draft, step, maxStep }
  }, [draft, step, maxStep])

  useEffect(() => {
    if (resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [resendIn])

  const saveLead = useCallback(
    (options: { beacon?: boolean; status?: LeadStatus; vendorId?: number; stepIndex?: number } = {}) => {
      const current = latest.current
      if (submittedRef.current && !options.status) return
      if (!hasContact(current.draft)) return
      leadSessionId.current = leadSessionId.current || getLeadSessionId()
      if (!leadSessionId.current) return
      const stepIndex = options.stepIndex ?? current.step
      const payload = buildLeadPayload({
        leadSessionId: leadSessionId.current,
        draft: current.draft,
        stepIndex,
        stepName: stepSlug(STEPS[stepIndex] || ""),
        maxStepReached: Math.max(current.maxStep, stepIndex),
        totalSteps: STEPS.length,
        status: options.status,
        vendorId: options.vendorId
      })
      const key = JSON.stringify(payload)
      if (key === lastSentLead.current) return
      lastSentLead.current = key
      void sendLead(payload, { beacon: options.beacon }).then((ok) => {
        // Retry on the next change if this save failed; never surface the failure.
        if (!ok && lastSentLead.current === key) lastSentLead.current = ""
      })
    },
    []
  )

  const markFieldComplete = useCallback((fieldName: string) => {
    if (!fieldName || completedFields.current.has(fieldName)) return
    completedFields.current.add(fieldName)
    const currentStep = latest.current.step
    track("onboarding_field_complete", {
      step_name: stepSlug(STEPS[currentStep]),
      step_index: currentStep,
      field_name: fieldName
    })
  }, [])

  function reportValidationError(message: string, stepIndex = step) {
    track("onboarding_validation_error", {
      step_name: stepSlug(STEPS[stepIndex]),
      step_index: stepIndex,
      ...classifyValidationError(message)
    })
  }

  function reportRequestError(fieldName: string, errorType: string) {
    track("onboarding_validation_error", {
      step_name: stepSlug(STEPS[step]),
      step_index: step,
      field_name: fieldName,
      error_type: errorType
    })
  }

  useEffect(() => {
    initAnalytics()
    leadSessionId.current = getLeadSessionId()
    startedAt.current = Date.now()
    track("onboarding_start", { ...attribution(), lead_session_id: leadSessionId.current || undefined })
    // The form is the default section, so it is visible on mount. Strict mode runs effects twice.
    if (!formViewed.current) {
      formViewed.current = true
      trackPixel("ViewContent", { content_name: "cafe_self_onboard" })
    }
  }, [])

  useEffect(() => {
    const stepName = stepSlug(STEPS[step])
    stepEnteredAt.current = Date.now()
    track("onboarding_step_view", { step_index: step, step_name: stepName })
    // Virtual page view so standard GA4 funnel/path reports show each step.
    track("page_view", {
      page_path: `/onboarding/${stepName}`,
      page_location: `${window.location.origin}/onboarding/${stepName}${window.location.search}`,
      page_title: `Onboarding - ${STEPS[step]}`
    })
    saveLead()
  }, [step, saveLead])

  useEffect(() => {
    if (submittedRef.current) return
    const timer = window.setTimeout(() => saveLead(), 1500)
    return () => window.clearTimeout(timer)
  }, [draft, saveLead])

  useEffect(() => {
    let abandonSent = false
    const onLeave = (trigger: "pagehide" | "hidden") => {
      if (submittedRef.current) return
      saveLead({ beacon: true })
      if (abandonSent) return
      abandonSent = true
      const current = latest.current
      track("onboarding_abandon", {
        last_step_name: stepSlug(STEPS[current.step]),
        last_step_index: current.step,
        fields_filled_count: filledFieldCount(current.draft),
        time_on_form_sec: Math.round((Date.now() - startedAt.current) / 1000),
        trigger
      })
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") onLeave("hidden")
    }
    const onPageHide = () => onLeave("pagehide")
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", onPageHide)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", onPageHide)
    }
  }, [saveLead])

  function handleFieldBlur(event: React.FocusEvent<HTMLElement>) {
    const target = event.target as HTMLInputElement | HTMLTextAreaElement
    const name = target.name
    if (!name || name === "amenities" || name === "otp") return
    if (target instanceof HTMLInputElement && ["file", "checkbox", "radio"].includes(target.type)) return
    const value = String(target.value || "").trim()
    if (!value) return
    if (target instanceof HTMLInputElement && target.type === "number" && !(Number(value) > 0)) return
    markFieldComplete(name)
  }

  const displayConsoleTypes = useMemo(() => {
    if (consoleTypes.length > 0) return consoleTypes
    return DEFAULT_CONSOLE_TYPES.map((slug) => ({
      slug,
      display_name: slug === "vr_headset" ? "VR headset" : slug === "pc" ? "Gaming PC" : slug.replace(/_/g, " "),
      family: "other",
      input_mode: slug === "pc" ? "keyboard_mouse" : slug === "vr_headset" ? "motion" : "controller",
      supports_multiplayer: slug === "pc" || slug === "playstation" || slug === "xbox",
      default_capacity: 1,
      controller_policy: slug === "pc" || slug === "vr_headset" ? "none" : "optional",
      is_active: true
    }))
  }, [consoleTypes])

  // Show the common types first; the rest of the catalog (rooms, rigs, arcade...) is one tap away.
  const visibleConsoleTypes = useMemo(() => {
    if (showAllConsoles) return displayConsoleTypes
    const common = new Set<string>(DEFAULT_CONSOLE_TYPES)
    return displayConsoleTypes.filter(
      (type) => common.has(type.slug) || Number(draft.inventory[type.slug]?.count || 0) > 0
    )
  }, [displayConsoleTypes, showAllConsoles, draft.inventory])
  const hiddenConsoleCount = displayConsoleTypes.length - visibleConsoleTypes.length

  const totalConsoles = useMemo(() => {
    return Object.values(draft.inventory || {}).reduce((sum, item) => sum + Number(item?.count || 0), 0)
  }, [draft.inventory])

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const response = await fetch("/api/console-types", { cache: "no-store" })
        if (!response.ok) return
        const data = (await response.json()) as { console_types?: ConsoleCatalogType[] }
        const items = (data.console_types || []).filter((item) => item?.slug && item.is_active !== false)
        if (!mounted || items.length === 0) return
        setConsoleTypes(items)
        setDraft((prev) => {
          const nextInventory: OnboardingDraft["inventory"] = { ...prev.inventory }
          const nextInventoryConfig: OnboardingDraft["inventoryConfig"] = { ...prev.inventoryConfig }
          for (const item of items) {
            if (!nextInventory[item.slug]) {
              nextInventory[item.slug] = { count: 0, ratePerSlot: 0 }
            }
            if (!nextInventoryConfig[item.slug]) {
              nextInventoryConfig[item.slug] = {
                capacity: Math.max(1, Number(item.default_capacity || 1)),
                supportsMultiplayer: Boolean(item.supports_multiplayer),
                inputMode: String(item.input_mode || "controller"),
                controllerPolicy: String(item.controller_policy || "none"),
                baseRatePerSlot: 0,
                playAreaSqft: item.family === "vr" || item.slug.includes("vr") ? 64 : 0
              }
            }
          }
          return { ...prev, inventory: nextInventory, inventoryConfig: nextInventoryConfig }
        })
      } catch {
        // Keep fallback console list if API fails.
      }
    })()
    return () => {
      mounted = false
    }
  }, [])

  function updateField<K extends keyof OnboardingDraft>(key: K, value: OnboardingDraft[K]) {
    setDraft((prev) => {
      const next = { ...prev, [key]: value }
      if (key === "ownerEmail" && value !== prev.ownerEmail) {
        next.emailVerified = false
        next.emailVerificationToken = ""
        next.otpCode = ""
        setOtpState("idle")
        setOtpMessage("")
        setCodeSent(false)
      }
      return next
    })
  }

  function updateInventory(type: string, key: "count" | "ratePerSlot", value: number) {
    setDraft((prev) => ({
      ...prev,
      inventory: {
        ...prev.inventory,
        [type]: {
          ...prev.inventory[type],
          [key]: Number.isFinite(value) ? Math.max(0, Math.min(key === "count" ? 200 : 100000, value)) : 0
        }
      }
    }))
  }

  async function sendOtp() {
    setError(null)
    setExistingDashboardUrl("")
    if (draft.ownerName.trim().length < 2) {
      setError("Enter owner name before requesting OTP.")
      reportValidationError("Enter owner name before requesting OTP.")
      return
    }
    if (!/^[6-9][0-9]{9}$/.test(normalizePhone(draft.ownerPhone))) {
      setError("Enter a valid 10-digit owner phone number before requesting OTP.")
      reportValidationError("Enter a valid 10-digit owner phone number before requesting OTP.")
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.ownerEmail.trim())) {
      setError("Enter owner email to receive OTP.")
      reportValidationError("Enter owner email to receive OTP.")
      return
    }
    setOtpState("sending")
    setOtpMessage("")

    try {
      const response = await fetch("/api/self-onboard/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: draft.ownerEmail,
          cafe_name: draft.cafeName,
          owner_phone: draft.ownerPhone
        })
      })
      const data = (await response.json()) as {
        success?: boolean
        message?: string
        dashboard_url?: string
      }
      if (!response.ok) {
        setError(data.message || "Unable to send OTP.")
        setExistingDashboardUrl(data.dashboard_url || "")
        setOtpState(codeSent ? "sent" : "idle")
        reportRequestError("owner_email", data.dashboard_url ? "cafe_exists" : `otp_send_${httpErrorType(response.status)}`)
        return
      }
      track("onboarding_otp_sent", { step_index: 0, step_name: stepSlug(STEPS[0]), resend: codeSent })
      setOtpMessage(`Code sent to ${draft.ownerEmail.trim()}`)
      setOtpState("sent")
      setCodeSent(true)
      if (data.success) trackCustom("StartOnboarding")
      setResendIn(OTP_RESEND_SECONDS)
      window.setTimeout(() => otpInputRef.current?.focus(), 50)
    } catch {
      reportRequestError("owner_email", "otp_send_network")
      setError("Network error while sending OTP.")
      setOtpState(codeSent ? "sent" : "idle")
    }
  }

  async function verifyOtp(code = draft.otpCode) {
    setError(null)
    setExistingDashboardUrl("")
    if (code.trim().length !== 6) {
      setError("Enter OTP to verify email.")
      reportValidationError("Enter OTP to verify email.")
      return
    }

    setOtpState("verifying")
    try {
      const response = await fetch("/api/self-onboard/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: draft.ownerEmail, otp: code })
      })
      const data = (await response.json()) as {
        success?: boolean
        message?: string
        verification_token?: string
        dashboard_url?: string
      }

      if (!response.ok || !data.verification_token) {
        setError(data.message || "OTP verification failed.")
        setExistingDashboardUrl(data.dashboard_url || "")
        setOtpState("sent")
        reportRequestError("otp", data.dashboard_url ? "cafe_exists" : `otp_verify_${httpErrorType(response.status)}`)
        return
      }
      markFieldComplete("otp")
      if (data.success) trackCustom("EmailVerified")
      track("onboarding_otp_verified", { step_index: 0, step_name: stepSlug(STEPS[0]) })

      const verified = { ...draft, otpCode: code, emailVerified: true, emailVerificationToken: data.verification_token || "" }
      setDraft(verified)
      setOtpState("verified")
      setOtpMessage("Email verified")
      // Verified: move straight on, no extra click.
      window.setTimeout(() => advanceFrom(0, verified), 450)
    } catch {
      reportRequestError("otp", "otp_verify_network")
      setError("Network error while verifying OTP.")
      setOtpState("sent")
    }
  }

  function onOtpInput(value: string) {
    const code = value.replace(/\D/g, "").slice(0, 6)
    updateField("otpCode", code)
    if (code.length === 6 && otpState === "sent") void verifyOtp(code)
  }

  const handleMapLocationChange = useCallback((location: LocationPayload) => {
    setDraft((prev) => ({
      ...prev,
      cafeName: location.source === "search" ? (location.name || "").trim() || prev.cafeName : prev.cafeName,
      addressLine1: (location.address || "").trim(),
      city: (location.city || "").trim(),
      state: (location.state || "").trim(),
      pincode: (location.pincode || "").replace(/\D/g, "").slice(0, 6),
      country: (location.country || "").trim() || "India",
      googlePlaceId: location.placeId || prev.googlePlaceId,
      latitude: String(location.lat),
      longitude: String(location.lng)
    }))
    markFieldComplete("map_location")
    track("onboarding_location_set", { step_index: 1, step_name: stepSlug(STEPS[1]), method: location.source || "map" })
  }, [markFieldComplete])

  function trackStepComplete(stepIndex: number) {
    track("onboarding_step_complete", {
      step_index: stepIndex,
      step_name: stepSlug(STEPS[stepIndex]),
      time_on_step_sec: Math.round((Date.now() - stepEnteredAt.current) / 1000)
    })
  }

  function advanceFrom(fromStep: number, current: OnboardingDraft) {
    const validationError = validateStep(current, fromStep)
    if (validationError) {
      setError(validationError)
      reportValidationError(validationError, fromStep)
      return
    }
    setError(null)
    trackStepComplete(fromStep)
    const next = Math.min(fromStep + 1, SUBMIT_STEP)
    setMaxStep((prev) => Math.max(prev, next))
    setStep(next)
  }

  function primaryAction() {
    if (step === 0) {
      if (!draft.emailVerified) {
        if (otpState === "sent" || otpState === "verifying") return void verifyOtp()
        return void sendOtp()
      }
      return advanceFrom(0, draft)
    }
    if (step === SUBMIT_STEP) return void submitOnboarding()
    advanceFrom(step, draft)
  }

  function goBack() {
    setError(null)
    track("onboarding_back", { from_step: stepSlug(STEPS[step]), from_step_index: step })
    setStep((prev) => Math.max(prev - 1, 0))
  }

  async function submitOnboarding() {
    for (let index = 0; index <= SUBMIT_STEP; index += 1) {
      const validationError = validateStep(draft, index)
      if (validationError) {
        setError(validationError)
        reportValidationError(validationError, index)
        if (index < step) setStep(index)
        return
      }
    }

    setError(null)
    setExistingDashboardUrl("")
    setSubmitting(true)
    track("onboarding_submit_attempt", {
      step_index: SUBMIT_STEP,
      step_name: stepSlug(STEPS[SUBMIT_STEP]),
      fields_filled_count: filledFieldCount(draft)
    })
    saveLead()

    try {
      const payload = toPayload(draft)
      const form = new FormData()
      // lead_session_id lets the backend link the lead to the created vendor.
      form.append(
        "json",
        JSON.stringify({
          ...toBackendPayload(payload),
          lead_session_id: leadSessionId.current || undefined,
          ...metaAttribution()
        })
      )

      const response = await fetch(`${(process.env.NEXT_PUBLIC_SELF_ONBOARD_BACKEND_URL || "https://hfg-onboard.onrender.com").replace(/\/$/, "")}/api/onboard`, {
        method: "POST",
        body: form
      })

      const data = (await response.json().catch(() => ({ message: "The server could not complete onboarding. Please retry." }))) as SelfOnboardResponse
      if (!response.ok) {
        const reference = response.headers.get("X-Request-Id")
        setError(`${data.message || "Onboarding failed."}${reference ? ` Reference: ${reference}` : ""}`)
        setExistingDashboardUrl(data.dashboard_url || "")
        setSubmitting(false)
        track("onboarding_submit_error", {
          error_type: data.dashboard_url ? "cafe_exists" : httpErrorType(response.status),
          http_status: response.status
        })
        return
      }

      trackRegistration(response.status, data)
      trackStepComplete(SUBMIT_STEP)
      track("onboarding_submit_success", {
        lead_session_id: leadSessionId.current || undefined,
        email_sent: data.email_sent !== false,
        documents_uploaded: Number(data.documents_uploaded || 0),
        time_to_submit_sec: Math.round((Date.now() - startedAt.current) / 1000),
        consoles_total: totalConsoles,
        hours_mode: draft.hoursMode
      })
      submittedRef.current = true
      saveLead({ status: "submitted", vendorId: data.vendor_id, stepIndex: DONE_STEP })
      clearLeadSessionId()
      setResult(data)
      setMaxStep(DONE_STEP)
      setStep(DONE_STEP)
    } catch {
      track("onboarding_submit_error", { error_type: "network" })
      setError("Network error while submitting onboarding.")
    } finally {
      setSubmitting(false)
    }
  }

  const locationSet = Boolean(draft.latitude && draft.longitude)
  const showAddressFields = mapStatus === "error" || editAddress || (locationSet && (!draft.pincode || !draft.city))
  const busy = submitting || otpState === "sending" || otpState === "verifying"
  const primaryLabel =
    step === 0
      ? draft.emailVerified
        ? "Continue"
        : otpState === "sending"
          ? "Sending code..."
          : otpState === "verifying"
            ? "Verifying..."
            : otpState === "sent"
              ? "Verify code"
              : "Send code"
      : step === SUBMIT_STEP
        ? submitting
          ? "Creating your cafe..."
          : "Create my cafe"
        : "Continue"

  return (
    <main className="ob">
      <header className="ob-topbar">
        <div className="ob-brand">
          <Image src="/hash-logo.png" alt="Hash For Gamers" className="ob-logo" width={36} height={36} priority />
          <span>
            <strong>Hash</strong> for cafes
          </span>
        </div>
        <nav className="ob-nav" aria-label="Onboarding and product information">
          {([
            ["onboarding", "Get started"],
            ["demos", "Demos"],
            ["features", "Features"],
            ["plans", "Pricing"]
          ] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}>
              {label}
            </button>
          ))}
        </nav>
        <a className="ob-demo-pill" href={DEMO_URL} target="_blank" rel="noopener">
          Live demo <span aria-hidden="true">↗</span>
        </a>
      </header>

      {section !== "onboarding" && (
        <div className="ob-overview">
          <ProductOverview section={section} onStart={() => setSection("onboarding")} />
        </div>
      )}

      <section hidden={section !== "onboarding"} className="ob-layout" id="onboarding" aria-label="Cafe onboarding">
        <aside className="ob-aside">
          <div className="ob-aside-inner">
            <p className="ob-eyebrow">Cafe onboarding</p>
            <h1 className="ob-headline">
              Your cafe live on Hash in <span>2 minutes</span>
            </h1>
            <p className="ob-lede">Three quick steps. No documents needed to start.</p>
            <a className="ob-demo-cta" href={DEMO_URL} target="_blank" rel="noopener">
              <span>
                <strong>Not ready yet? Try the live demo</strong>
                <small>Click around a real cafe dashboard. No signup.</small>
              </span>
              <span aria-hidden="true">↗</span>
            </a>

            <ol className="ob-steps">
              {STEP_COPY.map((item, index) => {
                const state = step === DONE_STEP || index < step ? "done" : index === step ? "active" : "todo"
                return (
                  <li key={item.title} className={`ob-step ${state}`}>
                    <span className="ob-step-dot">{state === "done" ? <CheckIcon /> : index + 1}</span>
                    <span className="ob-step-text">
                      <strong>{STEPS[index]}</strong>
                      <small>{item.time}</small>
                    </span>
                  </li>
                )
              })}
            </ol>

            <div className="ob-later">
              <p>Add later from your dashboard</p>
              <ul>
                {LATER_ITEMS.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </aside>

        <article className="ob-card" onBlur={handleFieldBlur}>
          {step < DONE_STEP && (
            <div className="ob-progress" aria-hidden="true">
              <div className="ob-progress-meta">
                <span>
                  Step {step + 1} of {FORM_STEP_COUNT}
                </span>
                <span>About {STEP_COPY[step].time}</span>
              </div>
              <div className="ob-progress-track">
                <div className="ob-progress-fill" style={{ width: `${((step + 1) / FORM_STEP_COUNT) * 100}%` }} />
              </div>
            </div>
          )}

          {step < DONE_STEP && (
            <header className="ob-card-head">
              <h2>{STEP_COPY[step].title}</h2>
              <p>{STEP_COPY[step].subtitle}</p>
              {step === 0 && (
                <p className="ob-demo-line">
                  Want to look around first?{" "}
                  <a href={DEMO_URL} target="_blank" rel="noopener">
                    Try the live demo ↗
                  </a>
                </p>
              )}
            </header>
          )}

          {error && (
            <div className="ob-alert error" role="alert">
              <span>{error}</span>
              {existingDashboardUrl && (
                <a href={existingDashboardUrl} target="_blank" rel="noopener noreferrer">
                  Already on Hash? Open your dashboard →
                </a>
              )}
            </div>
          )}

          <form
            className="ob-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (!submitting) primaryAction()
            }}
          >
            {step === 0 && (
              <div className="ob-fields">
                <label className="ob-field">
                  <span>Your name</span>
                  <input
                    className="input"
                    name="owner_name"
                    value={draft.ownerName}
                    onChange={(e) => updateField("ownerName", e.target.value)}
                    placeholder="Full name"
                    autoComplete="name"
                    autoFocus
                  />
                </label>
                <label className="ob-field">
                  <span>Mobile number</span>
                  <div className="input-affix">
                    <span className="affix">+91</span>
                    <input
                      className="input"
                      name="owner_phone"
                      value={draft.ownerPhone}
                      onChange={(e) => updateField("ownerPhone", normalizePhone(e.target.value))}
                      placeholder="10-digit mobile"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      maxLength={10}
                    />
                  </div>
                </label>
                <label className="ob-field full">
                  <span>Email</span>
                  <div className="input-action">
                    <input
                      className="input"
                      type="email"
                      name="owner_email"
                      value={draft.ownerEmail}
                      onChange={(e) => updateField("ownerEmail", e.target.value)}
                      placeholder="you@yourcafe.com"
                      autoComplete="email"
                      readOnly={draft.emailVerified}
                    />
                    {draft.emailVerified ? (
                      <span className="verified-pill">
                        <CheckIcon /> Verified
                      </span>
                    ) : codeSent ? (
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => {
                          setCodeSent(false)
                          setOtpState("idle")
                          setOtpMessage("")
                          updateField("otpCode", "")
                        }}
                      >
                        Change
                      </button>
                    ) : null}
                  </div>
                  <small className="hint">Your login details and cafe PIN will be sent here.</small>
                </label>

                {codeSent && !draft.emailVerified && (
                  <div className="ob-otp full">
                    <label className="ob-field">
                      <span>{otpMessage || "Enter the 6-digit code"}</span>
                      <input
                        ref={otpInputRef}
                        className="input otp-input"
                        name="otp"
                        value={draft.otpCode}
                        onChange={(e) => onOtpInput(e.target.value)}
                        placeholder="••••••"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        aria-label="6-digit verification code"
                        readOnly={otpState === "verifying"}
                      />
                    </label>
                    {otpState === "verifying" && (
                      <p className="inline-status" role="status">
                        <span className="spinner dark" aria-hidden="true" /> Checking your code...
                      </p>
                    )}
                    <p className="hint">
                      Didn&apos;t get it? Check spam, or{" "}
                      {resendIn > 0 ? (
                        <span>resend in {resendIn}s</span>
                      ) : otpState === "sending" ? (
                        <span className="inline-status">
                          <span className="spinner dark" aria-hidden="true" /> sending...
                        </span>
                      ) : (
                        <button type="button" className="link-button" onClick={() => void sendOtp()}>
                          resend the code
                        </button>
                      )}
                    </p>
                  </div>
                )}
                <p className="hint full consent-note">
                  We may contact you by phone, WhatsApp or email to help you finish setting up.
                </p>
              </div>
            )}

            {step === 1 && (
              <div className="ob-location">
                <MapLocationPicker
                  apiKey={mapApiKey}
                  initialLat={draft.latitude ? Number(draft.latitude) : undefined}
                  initialLng={draft.longitude ? Number(draft.longitude) : undefined}
                  onChange={handleMapLocationChange}
                  onStatusChange={setMapStatus}
                />

                <div className="ob-fields">
                  <label className="ob-field full">
                    <span>Cafe name</span>
                    <input
                      className="input"
                      name="cafe_name"
                      value={draft.cafeName}
                      onChange={(e) => updateField("cafeName", e.target.value)}
                      placeholder="As gamers know it"
                      maxLength={120}
                    />
                  </label>

                  {locationSet && !showAddressFields && (
                    <div className="address-card full">
                      <div>
                        <strong>{draft.addressLine1 || "Pinned location"}</strong>
                        <span>{[draft.city, draft.state, draft.pincode].filter(Boolean).join(", ")}</span>
                      </div>
                      <button type="button" className="link-button" onClick={() => setEditAddress(true)}>
                        Edit
                      </button>
                    </div>
                  )}

                  {showAddressFields && (
                    <>
                      <label className="ob-field full">
                        <span>Address</span>
                        <input
                          className="input"
                          name="address"
                          value={draft.addressLine1}
                          onChange={(e) => updateField("addressLine1", e.target.value)}
                          placeholder="Shop number, street and area"
                          autoComplete="street-address"
                        />
                      </label>
                      <label className="ob-field">
                        <span>City</span>
                        <input className="input" name="city" value={draft.city} onChange={(e) => updateField("city", e.target.value)} autoComplete="address-level2" />
                      </label>
                      <label className="ob-field">
                        <span>State</span>
                        <input className="input" name="state" value={draft.state} onChange={(e) => updateField("state", e.target.value)} autoComplete="address-level1" />
                      </label>
                      <label className="ob-field">
                        <span>Pincode</span>
                        <input
                          className="input"
                          name="pincode"
                          value={draft.pincode}
                          onChange={(e) => updateField("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                          placeholder="6 digits"
                          inputMode="numeric"
                          autoComplete="postal-code"
                          maxLength={6}
                        />
                      </label>
                      {mapStatus === "error" && (
                        <>
                          <label className="ob-field">
                            <span>Latitude</span>
                            <input className="input" name="latitude" value={draft.latitude} onChange={(e) => updateField("latitude", e.target.value)} placeholder="18.5204" inputMode="decimal" />
                          </label>
                          <label className="ob-field">
                            <span>Longitude</span>
                            <input className="input" name="longitude" value={draft.longitude} onChange={(e) => updateField("longitude", e.target.value)} placeholder="73.8567" inputMode="decimal" />
                          </label>
                          <p className="hint full">Open your cafe in Google Maps, long-press the pin and copy the two numbers shown.</p>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="ob-floor">
                <div className="ob-section-label">
                  <span>What can gamers book?</span>
                  <small>{totalConsoles > 0 ? `${totalConsoles} total` : "Add at least one"}</small>
                </div>
                <p className="hint">Prices are optional. You can set or change them anytime in Console Pricing on your dashboard.</p>
                <div className="console-list">
                  {visibleConsoleTypes.map((type) => {
                    const item = draft.inventory[type.slug] || { count: 0, ratePerSlot: 0 }
                    const active = Number(item.count) > 0
                    return (
                      <div key={type.slug} className={`console-row ${active ? "active" : ""}`}>
                        <span className="console-badge" aria-hidden="true">
                          {CONSOLE_ICONS[type.slug] || consoleLabel(type).slice(0, 2).toUpperCase()}
                        </span>
                        <span className="console-name">{consoleLabel(type)}</span>
                        {active && (
                          <label className="console-rate">
                            <span className="affix">₹</span>
                            <input
                              className="input"
                              type="number"
                              min={1}
                              name={`inventory_${type.slug}_rate`}
                              value={item.ratePerSlot || ""}
                              onChange={(e) => updateInventory(type.slug, "ratePerSlot", Number(e.target.value))}
                              placeholder="Optional"
                              aria-label={`${consoleLabel(type)} price per ${draft.slotDuration} minutes`}
                            />
                            <span className="per">/{draft.slotDuration}m</span>
                          </label>
                        )}
                        <div className="stepper" role="group" aria-label={`${consoleLabel(type)} count`}>
                          <button
                            type="button"
                            onClick={() => updateInventory(type.slug, "count", Number(item.count) - 1)}
                            disabled={!active}
                            aria-label={`Remove one ${consoleLabel(type)}`}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            name={`inventory_${type.slug}_count`}
                            value={item.count}
                            onChange={(e) => updateInventory(type.slug, "count", Math.floor(Number(e.target.value)))}
                            aria-label={`${consoleLabel(type)} count`}
                          />
                          <button
                            type="button"
                            onClick={() => updateInventory(type.slug, "count", Number(item.count) + 1)}
                            aria-label={`Add one ${consoleLabel(type)}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {hiddenConsoleCount > 0 && (
                  <button type="button" className="more-types" onClick={() => setShowAllConsoles((value) => !value)} aria-expanded={showAllConsoles}>
                    {showAllConsoles ? "Show fewer" : `More types (${hiddenConsoleCount})`}
                  </button>
                )}

                <div className="ob-split">
                  <div>
                    <div className="ob-section-label">
                      <span>Opening hours</span>
                    </div>
                    <div className="segmented" role="radiogroup" aria-label="Opening hours">
                      <button type="button" role="radio" aria-checked={draft.hoursMode === "24h"} onClick={() => updateField("hoursMode", "24h")}>
                        Open 24 hours
                      </button>
                      <button type="button" role="radio" aria-checked={draft.hoursMode === "daily"} onClick={() => updateField("hoursMode", "daily")}>
                        Set hours
                      </button>
                    </div>
                    {draft.hoursMode === "daily" && (
                      <div className="time-range">
                        <label>
                          <span>Opens</span>
                          <input className="input" type="time" name="open_time" value={draft.openTime} onChange={(e) => updateField("openTime", e.target.value)} />
                        </label>
                        <span className="time-sep">to</span>
                        <label>
                          <span>Closes</span>
                          <input className="input" type="time" name="close_time" value={draft.closeTime} onChange={(e) => updateField("closeTime", e.target.value)} />
                        </label>
                      </div>
                    )}
                    <small className="hint">Same every day. Set different hours per day later in the dashboard.</small>
                  </div>
                  <div>
                    <div className="ob-section-label">
                      <span>Booking slot</span>
                    </div>
                    <div className="segmented" role="radiogroup" aria-label="Booking slot length">
                      {SLOT_DURATIONS.map((minutes) => (
                        <button
                          key={minutes}
                          type="button"
                          role="radio"
                          aria-checked={draft.slotDuration === minutes}
                          onClick={() => updateField("slotDuration", minutes)}
                        >
                          {minutes} min
                        </button>
                      ))}
                    </div>
                    <small className="hint">Any prices you add above are per slot.</small>
                  </div>
                </div>

                <div className="ob-section-label">
                  <span>Amenities</span>
                  <small>Optional</small>
                </div>
                <div className="chip-grid">
                  {DEFAULT_AMENITIES.map((amenity) => (
                    <label key={amenity} className={`chip ${draft.amenities[amenity] ? "on" : ""}`}>
                      <input
                        type="checkbox"
                        name="amenities"
                        checked={Boolean(draft.amenities[amenity])}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, amenities: { ...prev.amenities, [amenity]: e.target.checked } }))
                          markFieldComplete("amenities")
                        }}
                      />
                      {draft.amenities[amenity] && <CheckIcon />}
                      {prettifyAmenity(amenity)}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {step === DONE_STEP && (
              <div className="ob-done">
                <div className="done-mark">
                  <CheckIcon />
                </div>
                <h2>{result?.email_sent === false ? "Your cafe is created" : `${draft.cafeName.trim() || "Your cafe"} is live on Hash`}</h2>
                <p className="done-lede">
                  {result?.email_sent === false
                    ? `We couldn't send the login email. Use Forgot Password on the dashboard, or contact support with vendor ID ${result?.vendor_id ?? ""}. Please don't submit again.`
                    : `We've emailed your login, password and cafe PIN to ${draft.ownerEmail.trim()}.`}
                </p>
                <ol className="next-steps">
                  <li>
                    <span>1</span>
                    <div>
                      <strong>Sign in to your dashboard</strong>
                      <small>Use the email, password and cafe PIN from your welcome email.</small>
                    </div>
                  </li>
                  <li>
                    <span>2</span>
                    <div>
                      <strong>Pick a plan</strong>
                      <small>Choose a subscription to unlock bookings and the dashboard.</small>
                    </div>
                  </li>
                  <li>
                    <span>3</span>
                    <div>
                      <strong>Complete your profile</strong>
                      <small>Upload documents and add bank and GST details whenever you&apos;re ready. A checklist on your dashboard shows what&apos;s left.</small>
                    </div>
                  </li>
                </ol>
                {result?.dashboard_url && (
                  <a className="btn primary block" href={result.dashboard_url}>
                    Sign in to dashboard
                  </a>
                )}
                {result?.vendor_id ? <p className="hint center">Vendor ID {result.vendor_id}</p> : null}
              </div>
            )}

            {step < DONE_STEP && (
              <div className="ob-actions">
                {step > 0 ? (
                  <button className="btn ghost" type="button" onClick={goBack} disabled={submitting}>
                    Back
                  </button>
                ) : (
                  <span />
                )}
                <button
                  className={`btn primary${busy ? " is-busy" : ""}`}
                  type="submit"
                  disabled={busy}
                  aria-busy={busy}
                >
                  {busy && <span className="spinner" aria-hidden="true" />}
                  <span aria-live="polite">{primaryLabel}</span>
                  {!busy && <span aria-hidden="true">→</span>}
                </button>
              </div>
            )}
          </form>
        </article>
      </section>
    </main>
  )
}
