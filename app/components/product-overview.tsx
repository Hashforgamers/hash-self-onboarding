"use client"

import { useEffect, useState } from "react"
import { DEMOS, FEATURES, type PublicPlan } from "@/lib/product"

const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value)
const cycles = { monthly: "month", quarterly: "3 months", yearly: "year" } as const

export type OverviewSection = "demos" | "features" | "plans"

export default function ProductOverview({ section, onStart }: { section: OverviewSection; onStart: () => void }) {
  const [language, setLanguage] = useState<"en" | "hi">("en")
  const [selected, setSelected] = useState<number | null>(null)
  const [plans, setPlans] = useState<PublicPlan[]>([])
  const [cycle, setCycle] = useState<keyof typeof cycles>("monthly")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (section !== "plans") return
    const controller = new AbortController()
    setLoading(true)
    setError("")
    fetch("/api/plans", { signal: controller.signal }).then(async response => {
      const data = await response.json()
      if (!response.ok) throw new Error(data.message)
      setPlans(data.plans)
    }).catch(e => {
      if (!controller.signal.aborted) setError(e.message || "Unable to load plans. Please try again.")
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [attempt, section])
  const demo = selected === null ? null : DEMOS[selected]

  return <div className="product-overview">
    {section === "demos" && <section className="overview-section" id="demos" aria-labelledby="demo-heading">
      <div className="section-heading"><div><p className="eyebrow">SEE HASH IN ACTION</p><h2 id="demo-heading">A guided look, at your pace</h2><p>Choose any of the six topics. Watch in English or Hindi before you begin.</p><p><a className="text-link" href="https://demo.hashforgamers.com" target="_blank" rel="noopener">Rather click around yourself? Try the live demo ↗</a></p></div>
        <div className="language-switch" role="group" aria-label="Demo language">
          <button type="button" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>English</button>
          <button type="button" lang="hi" aria-pressed={language === "hi"} onClick={() => setLanguage("hi")}>हिन्दी</button>
        </div>
      </div>
      <div className="demo-layout">
        <div className="demo-player">
          {demo ? <><iframe key={demo[language]} src={`https://drive.google.com/file/d/${demo[language]}/preview`} title={`${demo.title} — ${language === "en" ? "English" : "Hindi"}`} allow="fullscreen" allowFullScreen /><div className="player-caption"><strong>{demo.title} · {language === "en" ? "English" : "Hindi"}</strong><button className="text-link" type="button" onClick={() => setSelected(null)}>Close video</button><a className="text-link" href={`https://drive.google.com/file/d/${demo[language]}/view`} target="_blank" rel="noopener noreferrer">Open in Google Drive ↗</a><small>If playback is unavailable, open the video in Google Drive.</small></div></> : <div className="player-placeholder"><span className="play-mark" aria-hidden="true">▶</span><h3>Your first look at Hash</h3><p>Six practical walkthroughs.<br />Two languages. No required viewing.</p><button className="btn primary" type="button" onClick={() => setSelected(0)}>Watch dashboard overview</button></div>}
        </div>
        <div className="demo-list" aria-label="Demo topics">{DEMOS.map((item, index) => <button key={item.en} className="demo-topic" type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}><span className="demo-number">0{index + 1}</span><span><strong>{item.title}</strong><small>{item.description}</small></span><span aria-hidden="true">▶</span></button>)}</div>
      </div>
    </section>}

    {section === "features" && <section className="overview-section" id="features" aria-labelledby="features-heading">
      <p className="eyebrow">BUILT FOR DAILY OPERATIONS</p><h2 id="features-heading">Know what you can manage</h2><p className="section-description">Explore Hash’s tools below. Subscription features vary by plan; check the inclusions in the pricing section.</p>
      <div className="feature-grid">{FEATURES.map((feature, i) => <article className="feature-card" key={feature.key}><span className="feature-index">0{i + 1}</span><h3>{feature.title}</h3><p>{feature.description}</p></article>)}</div>
    </section>}

    {section === "plans" && <section className="overview-section" id="plans" aria-labelledby="plans-heading">
      <div className="section-heading"><div><p className="eyebrow">CLEAR PRICING</p><h2 id="plans-heading">Choose the right fit for your cafe</h2><p>Compare current plans. Select and activate your subscription in the dashboard after onboarding.</p></div><label className="billing-selector">Billing period<select className="select" value={cycle} onChange={e => setCycle(e.target.value as keyof typeof cycles)}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select></label></div>
      {loading ? <p role="status">Loading current plans…</p> : error ? <div className="banner error" role="alert">{error} <button type="button" className="btn ghost" onClick={() => setAttempt(n => n + 1)}>Retry pricing</button></div> : plans.length === 0 ? <p role="status">No plans are currently listed. You can continue onboarding and check availability in your dashboard.</p> : <div className="plan-grid">{plans.map(plan => <article className="plan-card" key={plan.code}><p className="eyebrow">SUBSCRIPTION</p><h3>{plan.name}</h3><p className="plan-price">{money(plan[cycle])}<span> / {cycles[cycle]}</span></p><p className="plan-capacity">{plan.entitlements.includes("kiosk") ? `${plan.pcLimit} PC / kiosk licences included` : "PC kiosk access is not included"}</p><h4>Included features</h4><ul className="plan-inclusions"><li>Bookings & sessions</li>{plan.entitlements.map(key => <li key={key}>{FEATURES.find(f => f.key === key)?.title || key.replace(/_/g, " ")}</li>)}{plan.features.map((feature, i) => <li key={`detail-${i}`}>{feature}</li>)}</ul>{FEATURES.some(f => f.key !== "bookings" && !plan.entitlements.includes(f.key)) && <p className="plan-exclusions"><strong>Not included: </strong>{FEATURES.filter(f => f.key !== "bookings" && !plan.entitlements.includes(f.key)).map(f => f.title).join(", ")}.</p>}<p className="plan-extra">{plan.extraPcMonthly > 0 && plan.entitlements.includes("kiosk") ? `Additional PCs: ${money(plan.extraPcMonthly)} per PC / month, billed for your selected period.` : "Additional PC licences are not offered with this plan."}</p><button type="button" onClick={onStart} className="btn primary">Start onboarding</button></article>)}</div>}
      <div className="pricing-notes"><h3>Before you choose</h3><ul><li>Prices are in INR. Quarterly and yearly prices are totals for the full billing period.</li><li>PC licences cover software access; hardware is not included.</li><li>Review the final amount, applicable taxes, and subscription terms in the dashboard before payment.</li><li>Subscriptions do not auto-renew. Eligible upgrades and additional PCs are prorated to your renewal date.</li></ul></div>
    </section>}
    <div className="overview-return"><button type="button" className="btn primary" onClick={onStart}>Continue to onboarding →</button><p className="helper">Exploring is optional. Your onboarding progress is kept when you switch sections.</p></div>
  </div>
}
