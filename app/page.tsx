"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import ProductOverview, { type OverviewSection } from "@/app/components/product-overview"
import type { ConsoleCatalogType, DayKey, DocumentKey, OnboardingDraft, SelfOnboardResponse } from "@/lib/types"
import {
  DEFAULT_CONSOLE_TYPES,
  DAY_KEYS,
  DEFAULT_AMENITIES,
  DOCUMENT_KEYS,
  normalizePhone,
  toPayload,
  validateStep
} from "@/lib/validation"
import { toBackendPayload } from "@/lib/submission"
import MapLocationPicker, { type LocationPayload } from "@/app/components/map-location-picker"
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

const STEPS = [
  "Email OTP",
  "Cafe Identity",
  "Inventory & Hours",
  "Amenities & Documents",
  "Submit"
]

const DAY_LABELS: Record<DayKey, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday"
}

const DOCUMENT_LABELS: Record<DocumentKey, string> = {
  business_registration: "Business Registration",
  owner_identification_proof: "Owner ID Proof",
  tax_identification_number: "GST / Tax ID",
  bank_acc_details: "Bank Account Proof"
}

const BUSINESS_REGISTRATION_OPTIONS = [
  "GST Certificate",
  "Udyam / MSME Registration",
  "Shop & Establishment License",
  "Trade License",
  "Company Incorporation / LLP Certificate",
  "Partnership Deed",
  "Other"
]

const OWNER_PROOF_OPTIONS = ["Aadhaar", "PAN", "Voter ID", "Passport", "Driving License", "Other"]

const DOCUMENT_HINTS: Record<DocumentKey, string> = {
  business_registration:
    "Upload registration document matching the selected type. Ensure number is clearly visible on first page.",
  owner_identification_proof:
    "Upload owner KYC proof (Aadhaar/PAN/Voter/Passport). Front side must be clear and readable.",
  tax_identification_number:
    "Upload GST certificate or tax registration page. If not available, upload a declaration letter.",
  bank_acc_details:
    "Upload only first page/cancelled cheque with account holder name, account number, IFSC, and bank name."
}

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
  businessRegistrationType: "GST Certificate",
  businessRegistrationNumber: "",
  ownerProofType: "Aadhaar",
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
  amenities: Object.fromEntries(DEFAULT_AMENITIES.map((name) => [name, true])),
  notes: ""
}

const initialDocuments: Record<DocumentKey, File | null> = {
  business_registration: null,
  owner_identification_proof: null,
  tax_identification_number: null,
  bank_acc_details: null
}

function prettifyAmenity(name: string) {
  return name
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

export default function Page() {
  const [section, setSection] = useState<"onboarding" | OverviewSection>("onboarding")
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<OnboardingDraft>(initialDraft)
  const [documents, setDocuments] = useState<Record<DocumentKey, File | null>>(initialDocuments)
  const [error, setError] = useState<string | null>(null)
  const [existingDashboardUrl, setExistingDashboardUrl] = useState<string>("")
  const [otpState, setOtpState] = useState<"idle" | "sending" | "sent" | "verifying" | "verified">("idle")
  const [otpMessage, setOtpMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<SelfOnboardResponse | null>(null)
  const [consoleTypes, setConsoleTypes] = useState<ConsoleCatalogType[]>([])
  const mapApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
  const [maxStep, setMaxStep] = useState(0)

  // Funnel analytics + lead autosave. Refs let page-hide handlers see the latest form.
  const latest = useRef({ draft, documents, step, maxStep })
  const stepEnteredAt = useRef(Date.now())
  const completedFields = useRef(new Set<string>())
  const leadSessionId = useRef("")
  const submittedRef = useRef(false)
  const lastSentLead = useRef("")
  const formViewed = useRef(false)

  useEffect(() => {
    latest.current = { draft, documents, step, maxStep }
  }, [draft, documents, step, maxStep])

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
        documents: current.documents,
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
  }, [draft, documents, saveLead])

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
        fields_filled_count: filledFieldCount(current.draft, current.documents),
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
    if (!name || name.startsWith("schedule") || name === "amenities") return
    if (target instanceof HTMLInputElement && ["file", "checkbox"].includes(target.type)) return
    const value = String(target.value || "").trim()
    if (!value) return
    if (target instanceof HTMLInputElement && target.type === "number" && !(Number(value) > 0)) return
    markFieldComplete(name)
  }

  function handleFieldChange(event: React.FormEvent<HTMLElement>) {
    const target = event.target as HTMLInputElement | HTMLSelectElement
    const name = target.name
    if (!name) return
    if (target instanceof HTMLSelectElement || name.startsWith("schedule") || name === "amenities") {
      markFieldComplete(name)
    } else if (target instanceof HTMLInputElement && target.type === "file" && target.files?.length) {
      markFieldComplete(name)
    }
  }

  const displayConsoleTypes = useMemo(() => {
    if (consoleTypes.length > 0) return consoleTypes
    return DEFAULT_CONSOLE_TYPES.map((slug) => ({
      slug,
      display_name: slug.replace(/_/g, " "),
      family: "other",
      input_mode: slug === "pc" ? "keyboard_mouse" : slug === "vr_headset" ? "motion" : "controller",
      supports_multiplayer: slug === "pc" || slug === "playstation" || slug === "xbox",
      default_capacity: 1,
      controller_policy: slug === "pc" || slug === "vr_headset" ? "none" : "optional",
      is_active: true
    }))
  }, [consoleTypes])

  const openConsoleTotal = useMemo(() => {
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
      if (key === "ownerEmail") {
        next.emailVerified = false
        next.emailVerificationToken = ""
        setOtpState("idle")
      }
      return next
    })
  }

  function updateSchedule(day: DayKey, changes: Partial<OnboardingDraft["schedule"][DayKey]>) {
    setDraft((prev) => ({
      ...prev,
      schedule: {
        ...prev.schedule,
        [day]: {
          ...prev.schedule[day],
          ...changes
        }
      }
    }))
  }

  function updateInventory(type: string, key: "count" | "ratePerSlot", value: string) {
    const parsed = Number(value)
    setDraft((prev) => ({
      ...prev,
      inventory: {
        ...prev.inventory,
        [type]: {
          ...prev.inventory[type],
          [key]: Number.isNaN(parsed) ? 0 : Math.max(0, parsed)
        }
      }
    }))
  }

  function setDocument(key: DocumentKey, file: File | null) {
    setDocuments((prev) => ({ ...prev, [key]: file }))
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
    if (!draft.ownerEmail.trim()) {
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
        setOtpState("idle")
        reportRequestError("owner_email", data.dashboard_url ? "cafe_exists" : `otp_send_${httpErrorType(response.status)}`)
        return
      }
      setOtpMessage(data.message || "OTP sent to your email.")
      setOtpState("sent")
      if (data.success) trackCustom("StartOnboarding")
    } catch {
      reportRequestError("owner_email", "otp_send_network")
      setError("Network error while sending OTP.")
      setOtpState("idle")
    }
  }

  async function verifyOtp() {
    setError(null)
    setExistingDashboardUrl("")
    if (!draft.otpCode.trim()) {
      setError("Enter OTP to verify email.")
      reportValidationError("Enter OTP to verify email.")
      return
    }

    setOtpState("verifying")
    try {
      const response = await fetch("/api/self-onboard/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: draft.ownerEmail, otp: draft.otpCode })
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

      setDraft((prev) => ({
        ...prev,
        emailVerified: true,
        emailVerificationToken: data.verification_token || ""
      }))
      setOtpState("verified")
      setOtpMessage("Email verified successfully.")
    } catch {
      reportRequestError("otp", "otp_verify_network")
      setError("Network error while verifying OTP.")
      setOtpState("sent")
    }
  }

  const handleMapLocationChange = useCallback((location: LocationPayload) => {
    setDraft((prev) => ({
      ...prev,
      cafeName: (location.name || "").trim() || prev.cafeName,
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
  }, [markFieldComplete])

  function trackStepComplete(stepIndex: number) {
    track("onboarding_step_complete", {
      step_index: stepIndex,
      step_name: stepSlug(STEPS[stepIndex]),
      time_on_step_sec: Math.round((Date.now() - stepEnteredAt.current) / 1000)
    })
  }

  function goNext() {
    const validationError = validateStep(draft, step, documents)
    if (validationError) {
      setError(validationError)
      reportValidationError(validationError)
      return
    }
    setError(null)
    trackStepComplete(step)
    const next = Math.min(step + 1, STEPS.length - 1)
    setMaxStep((prev) => Math.max(prev, next))
    setStep(next)
  }

  function goBack() {
    setError(null)
    track("onboarding_back", { from_step: stepSlug(STEPS[step]), from_step_index: step })
    setStep((prev) => Math.max(prev - 1, 0))
  }

  async function submitOnboarding() {
    const validationError = validateStep(draft, 3, documents)
    if (validationError) {
      setError(validationError)
      reportValidationError(validationError, 3)
      return
    }

    setError(null)
    setExistingDashboardUrl("")
    setSubmitting(true)
    track("onboarding_submit_attempt", {
      step_index: 3,
      step_name: stepSlug(STEPS[3]),
      fields_filled_count: filledFieldCount(draft, documents)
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

      for (const key of DOCUMENT_KEYS) {
        const file = documents[key]
        if (file) {
          form.append(key, file)
        }
      }

      const response = await fetch(`${(process.env.NEXT_PUBLIC_SELF_ONBOARD_BACKEND_URL || "https://hfg-onboard.onrender.com").replace(/\/$/, "")}/api/onboard`, {
        method: "POST",
        body: form
      })

      const data = (await response.json().catch(() => ({ message: response.status === 413 ? "Documents are too large. Each document must be 8 MB or smaller." : "The server could not complete onboarding. Please retry." }))) as SelfOnboardResponse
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
      trackStepComplete(3)
      track("onboarding_submit_success", {
        lead_session_id: leadSessionId.current || undefined,
        email_sent: data.email_sent !== false,
        documents_uploaded: Number(data.documents_uploaded || 0)
      })
      submittedRef.current = true
      saveLead({ status: "submitted", vendorId: data.vendor_id, stepIndex: 4 })
      clearLeadSessionId()
      setResult(data)
      setMaxStep(4)
      setStep(4)
    } catch {
      track("onboarding_submit_error", { error_type: "network" })
      setError("Network error while submitting onboarding.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="shell">
      <header className="header">
        <div className="logo-row">
          <Image
            src="/hash-logo.png"
            alt="Hash For Gamers Logo"
            className="logo"
            width={52}
            height={52}
            priority
          />
          <div>
            <h1 className="title">Hash Cafe Onboarding</h1>
            <p className="subtitle">Explore Hash and bring your gaming cafe online.</p>
          </div>
        </div>
      </header>

      <nav className="section-navigation" aria-label="Onboarding and product information">
        {([
          ["onboarding", "Onboarding"],
          ["demos", "Watch demos"],
          ["features", "Features"],
          ["plans", "Pricing plans"]
        ] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}>
            {label}
          </button>
        ))}
      </nav>

      {section !== "onboarding" && <ProductOverview section={section} onStart={() => setSection("onboarding")} />}
      {section === "onboarding" && <p className="onboarding-guide">Ready to get started? Complete your cafe details below. You can explore demos, features, and pricing using the sections above.</p>}

      <section hidden={section !== "onboarding"} className="grid" id="onboarding" aria-label="Cafe onboarding" tabIndex={-1}>
        <aside className="card step-list">
          {STEPS.map((name, index) => (
            <div
              key={name}
              className={`step-item ${index === step ? "active" : ""} ${index < step ? "done" : ""}`}
            >
              {index + 1}. {name}
            </div>
          ))}
        </aside>

        <article className="card form-card" onBlur={handleFieldBlur} onChangeCapture={handleFieldChange}>
          <div className="onboard-logo-banner">
            <Image
              src="/hash-logo.png"
              alt="Hash For Gamers Logo"
              width={40}
              height={40}
              className="logo logo-sm"
              priority
            />
            <div>
              <strong>Hash For Gamers</strong>
              <small>Self Onboarding</small>
            </div>
          </div>

          {error && (
            <div className="banner error">
              <div>{error}</div>
              {existingDashboardUrl && (
                <a
                  className="banner-link"
                  href={existingDashboardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Cafe already exists? Open Dashboard
                </a>
              )}
            </div>
          )}
          {otpMessage && step === 0 && <div className="banner ok">{otpMessage}</div>}

          {step === 0 && (
            <>
              <div className="row two">
                <label>
                  <span className="label">Owner Name</span>
                  <input
                    className="input"
                    name="owner_name" value={draft.ownerName}
                    onChange={(e) => updateField("ownerName", e.target.value)}
                    placeholder="Full name"
                  />
                </label>
                <label>
                  <span className="label">Owner Phone</span>
                  <input
                    className="input"
                    name="owner_phone" value={draft.ownerPhone}
                    onChange={(e) => updateField("ownerPhone", normalizePhone(e.target.value))}
                    placeholder="10 digit phone number"
                    inputMode="numeric"
                    maxLength={10}
                  />
                </label>
              </div>

              <div className="row two">
                <label>
                  <span className="label">Owner Email</span>
                  <input
                    className="input"
                    name="owner_email" value={draft.ownerEmail}
                    onChange={(e) => updateField("ownerEmail", e.target.value)}
                    placeholder="owner@cafename.com"
                  />
                </label>
                <label>
                  <span className="label">OTP</span>
                  <input
                    className="input"
                    name="otp" value={draft.otpCode}
                    onChange={(e) => updateField("otpCode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="6 digit OTP"
                    inputMode="numeric"
                    maxLength={6}
                  />
                </label>
              </div>

              <div className="otp-actions">
                <button className="btn ghost" type="button" onClick={sendOtp} disabled={otpState === "sending"}>
                  {otpState === "sending" ? "Sending OTP..." : "Send OTP"}
                </button>
                <button
                  className="btn primary"
                  type="button"
                  onClick={verifyOtp}
                  disabled={otpState === "verifying" || otpState === "sending"}
                >
                  {otpState === "verifying" ? "Verifying..." : "Verify OTP"}
                </button>
                {draft.emailVerified && <span className="verified-chip">Email Verified</span>}
              </div>
              <p className="helper consent-note">
                We may contact you by phone, WhatsApp or email to help you complete your setup.
              </p>
            </>
          )}

          {step === 1 && (
            <>
              <div className="identity-layout">
                <div>
                  <div className="row two">
                    <label>
                      <span className="label">Cafe Name</span>
                      <input
                        className="input"
                        name="cafe_name" value={draft.cafeName}
                        onChange={(e) => updateField("cafeName", e.target.value)}
                        placeholder="Cafe business name"
                      />
                    </label>
                    <label>
                      <span className="label">Website (optional)</span>
                      <input
                        className="input"
                        name="website" value={draft.website}
                        onChange={(e) => updateField("website", e.target.value)}
                        placeholder="https://yourcafe.com"
                      />
                    </label>
                  </div>

                  <div className="row">
                    <label>
                      <span className="label">Address</span>
                      <input
                        className="input"
                        name="address" value={draft.addressLine1}
                        onChange={(e) => updateField("addressLine1", e.target.value)}
                        placeholder="Street and area"
                      />
                    </label>
                  </div>

                  <div className="row two">
                    <label>
                      <span className="label">City</span>
                      <input className="input" name="city" value={draft.city} onChange={(e) => updateField("city", e.target.value)} />
                    </label>
                    <label>
                      <span className="label">State</span>
                      <input className="input" name="state" value={draft.state} onChange={(e) => updateField("state", e.target.value)} />
                    </label>
                  </div>

                  <div className="row three">
                    <label>
                      <span className="label">Pincode</span>
                      <input
                        className="input"
                        name="pincode" value={draft.pincode}
                        onChange={(e) => updateField("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="6 digits"
                        inputMode="numeric"
                        maxLength={6}
                      />
                    </label>
                    <label>
                      <span className="label">Latitude</span>
                      <input
                        className="input"
                        name="latitude" value={draft.latitude}
                        onChange={(e) => updateField("latitude", e.target.value)}
                        placeholder="18.5204"
                      />
                    </label>
                    <label>
                      <span className="label">Longitude</span>
                      <input
                        className="input"
                        name="longitude" value={draft.longitude}
                        onChange={(e) => updateField("longitude", e.target.value)}
                        placeholder="73.8567"
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <MapLocationPicker
                    apiKey={mapApiKey}
                    initialLat={draft.latitude ? Number(draft.latitude) : undefined}
                    initialLng={draft.longitude ? Number(draft.longitude) : undefined}
                    onChange={handleMapLocationChange}
                  />
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="section-title">Console Inventory</p>
              <div className="table-shell">
                <table>
                  <thead>
                    <tr>
                      <th>Console</th>
                      <th>Quantity</th>
                      <th>Rate / Slot (optional)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayConsoleTypes.map((type) => (
                      <tr key={type.slug}>
                        <td>{(type.display_name || type.slug).replace(/_/g, " ")}</td>
                        <td>
                          <input
                            className="input"
                            type="number"
                            min={0}
                            name={`inventory_${type.slug}_count`} value={draft.inventory[type.slug]?.count || 0}
                            onChange={(e) => updateInventory(type.slug, "count", e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            className="input"
                            type="number"
                            min={0}
                            name={`inventory_${type.slug}_rate`} value={draft.inventory[type.slug]?.ratePerSlot || 0}
                            onChange={(e) => updateInventory(type.slug, "ratePerSlot", e.target.value)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="helper">Total selected consoles: {openConsoleTotal}</p>

              <p className="section-title">Operating Hours</p>
              <div className="table-shell">
                <table>
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Open</th>
                      <th>24h</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Slot (min)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {DAY_KEYS.map((day) => (
                      <tr key={day}>
                        <td>{DAY_LABELS[day]}</td>
                        <td>
                          <input
                            type="checkbox"
                            name="schedule" checked={draft.schedule[day].isOpen}
                            onChange={(e) => updateSchedule(day, { isOpen: e.target.checked })}
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            name="schedule" checked={draft.schedule[day].is24Hours}
                            onChange={(e) =>
                              updateSchedule(day, {
                                is24Hours: e.target.checked,
                                open: e.target.checked ? "00:00" : draft.schedule[day].open,
                                close: e.target.checked ? "00:00" : draft.schedule[day].close
                              })
                            }
                            disabled={!draft.schedule[day].isOpen}
                          />
                        </td>
                        <td>
                          <input
                            className="input"
                            type="time"
                            name="schedule" value={draft.schedule[day].open}
                            onChange={(e) => updateSchedule(day, { open: e.target.value })}
                            disabled={!draft.schedule[day].isOpen || draft.schedule[day].is24Hours}
                          />
                        </td>
                        <td>
                          <input
                            className="input"
                            type="time"
                            name="schedule" value={draft.schedule[day].close}
                            onChange={(e) => updateSchedule(day, { close: e.target.value })}
                            disabled={!draft.schedule[day].isOpen || draft.schedule[day].is24Hours}
                          />
                        </td>
                        <td>
                          <input
                            className="input"
                            type="number"
                            min={15}
                            step={15}
                            name="schedule" value={draft.schedule[day].slotDuration}
                            onChange={(e) =>
                              updateSchedule(day, {
                                slotDuration: Math.max(15, Number(e.target.value || 30))
                              })
                            }
                            disabled={!draft.schedule[day].isOpen}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="row two">
                <label>
                  <span className="label">Business Registration Document Type</span>
                  <select
                    className="select"
                    name="business_registration_type" value={draft.businessRegistrationType}
                    onChange={(e) => updateField("businessRegistrationType", e.target.value)}
                  >
                    {BUSINESS_REGISTRATION_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                  <span className="helper">
                    Accepted: GST, Udyam/MSME, Shop & Establishment, Trade License, Incorporation, Partnership Deed.
                  </span>
                </label>
                <label>
                  <span className="label">Business Registration Number</span>
                  <input
                    className="input"
                    name="business_registration_number" value={draft.businessRegistrationNumber}
                    onChange={(e) => updateField("businessRegistrationNumber", e.target.value)}
                    placeholder={`Enter ${draft.businessRegistrationType} number`}
                  />
                </label>
              </div>

              <div className="row two">
                <label>
                  <span className="label">Owner Identity Proof Type</span>
                  <select
                    className="select"
                    name="owner_proof_type" value={draft.ownerProofType}
                    onChange={(e) => updateField("ownerProofType", e.target.value)}
                  >
                    {OWNER_PROOF_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                  <span className="helper">Choose one: Aadhaar, PAN, Voter ID, Passport, etc.</span>
                </label>
                <label>
                  <span className="label">Owner Identity Proof Number</span>
                  <input
                    className="input"
                    name="owner_proof_number" value={draft.ownerProofNumber}
                    onChange={(e) => updateField("ownerProofNumber", e.target.value)}
                    placeholder={`Enter ${draft.ownerProofType} number`}
                  />
                </label>
              </div>

              <div className="row two">
                <label>
                  <span className="label">GST / Tax ID (optional)</span>
                  <input
                    className="input"
                    name="tax_id" value={draft.taxId}
                    onChange={(e) => updateField("taxId", e.target.value)}
                    placeholder="GST / Tax ID"
                  />
                </label>
              </div>

              <p className="section-title">Amenities</p>
              <div className="checkbox-grid">
                {DEFAULT_AMENITIES.map((amenity) => (
                  <label className="check-item" key={amenity}>
                    <input
                      type="checkbox"
                      name="amenities" checked={Boolean(draft.amenities[amenity])}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          amenities: { ...prev.amenities, [amenity]: e.target.checked }
                        }))
                      }
                    />
                    <span>{prettifyAmenity(amenity)}</span>
                  </label>
                ))}
              </div>

              <p className="section-title">Document Uploads</p>
              <div className="row two">
                {DOCUMENT_KEYS.map((key) => (
                  <label key={key}>
                    <span className="label">{DOCUMENT_LABELS[key]}</span>
                    <span className="helper">{DOCUMENT_HINTS[key]}</span>
                    <input
                      className="input"
                      type="file"
                      name={`document_${key}`}
                      accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                      onChange={(e) => setDocument(key, e.target.files?.[0] || null)}
                    />
                    {documents[key] && <span className="helper">Selected: {documents[key]?.name}</span>}
                  </label>
                ))}
              </div>

              <div className="row">
                <label>
                  <span className="label">Notes (optional)</span>
                  <textarea
                    className="textarea"
                    name="notes" value={draft.notes}
                    onChange={(e) => updateField("notes", e.target.value)}
                    placeholder="Any additional info for onboarding team"
                  />
                </label>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div className="banner ok">
                {result?.message || "Onboarding completed."}
                {result?.vendor_id ? ` Vendor ID: ${result.vendor_id}` : ""}
              </div>
              <p className="summary-text">
                {result?.email_sent === false
                  ? "Keep your vendor ID for support. Your cafe is already created; please do not submit again."
                  : "Use the email, password, and cafe PIN in your welcome email to sign in. Choose your subscription and complete payment to unlock the dashboard."}
              </p>
              {result?.dashboard_url && (
                <a className="btn primary" href={result.dashboard_url}>Sign in to dashboard</a>
              )}
            </>
          )}

          <div className="actions">
            <button className="btn ghost" type="button" onClick={goBack} disabled={step === 0 || step === 4 || submitting}>
              Back
            </button>

            {step < 3 && (
              <button className="btn primary" type="button" onClick={goNext}>
                Continue
              </button>
            )}

            {step === 3 && (
              <button className="btn primary" type="button" onClick={submitOnboarding} disabled={submitting}>
                {submitting ? "Submitting..." : "Complete Onboarding"}
              </button>
            )}
          </div>
        </article>
      </section>
    </main>
  )
}
