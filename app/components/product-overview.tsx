"use client"

import { useEffect, useState } from "react"
import { CYCLES, DEMOS, FEATURES, planPrice, recommendPlan, type Cycle, type PublicPlan } from "@/lib/product"

const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value)

export type OverviewSection = "demos" | "features" | "plans"

export default function ProductOverview({ section, onStart }: { section: OverviewSection; onStart: () => void }) {
  const [language, setLanguage] = useState<"en" | "hi">("en")
  const [selected, setSelected] = useState<number | null>(null)
  const [plans, setPlans] = useState<PublicPlan[]>([])
  const [cycle, setCycle] = useState<Cycle>("yearly")
  const [stations, setStations] = useState(10)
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
  const pick = recommendPlan(plans, stations, cycle)
  const shared = plans.some(plan => plan.sharedStations)
  const topSaving = Math.max(0, ...plans.map(plan => planPrice(plan, "yearly").savedPercent))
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
      <div className="section-heading"><div><p className="eyebrow">CLEAR PRICING</p><h2 id="plans-heading">Pick your plan in 30 seconds</h2><p>{shared ? "One price for the dashboard, PC kiosk and PS TV lock. " : ""}You choose and pay in the dashboard after onboarding.</p></div>
        <div className="cycle-switch" role="group" aria-label="Billing period">{(Object.keys(CYCLES) as Cycle[]).map(key => <button key={key} type="button" aria-pressed={cycle === key} onClick={() => setCycle(key)}>{CYCLES[key].label}{key === "yearly" && topSaving > 0 && <span> Save up to {topSaving}%</span>}</button>)}</div>
      </div>
      {loading ? <p role="status">Loading current plans…</p> : error ? <div className="banner error" role="alert">{error} <button type="button" className="btn ghost" onClick={() => setAttempt(n => n + 1)}>Retry pricing</button></div> : plans.length === 0 ? <p role="status">No plans are currently listed. You can continue onboarding and check availability in your dashboard.</p> : <>
        {plans.length > 1 && pick && <div className="plan-finder">
          <strong>{shared ? "How many PCs and consoles do you run?" : "How many PCs do you run?"}</strong>
          <span className="plan-stepper"><button type="button" aria-label="Fewer" disabled={stations <= 1} onClick={() => setStations(n => Math.max(1, n - 1))}>−</button><output>{stations}</output><button type="button" aria-label="More" onClick={() => setStations(n => Math.min(10000, n + 1))}>+</button></span>
          <span aria-live="polite">Best price: <strong>{pick.plan.name}{pick.extra ? ` + ${pick.extra} extra` : ""}</strong> at <strong>{money(pick.perMonth)}/mo</strong></span>
        </div>}
        <div className="plan-grid">{plans.map((plan, index) => {
          const price = planPrice(plan, cycle)
          const best = plans.length > 1 && pick?.plan.code === plan.code
          return <article className="plan-card" key={plan.code} aria-label={plan.name}>
            <div className={`plan-hero tone-${Math.min(index, 2)}`}>
              <h3>{plan.name}{best ? <span className="plan-tag">Best for {stations}</span> : plan.popular ? <span className="plan-tag">Most popular</span> : null}</h3>
              <p className="plan-tagline">{plan.tagline}</p>
              <p className="plan-price">{price.saved > 0 && <s aria-label={`Monthly billing price ${money(price.listPerMonth)}`}>{money(price.listPerMonth)}</s>} {price.total ? money(price.perMonth) : "Free"}{price.total > 0 && <span>/mo, {CYCLES[cycle].billed}</span>}</p>
              <button type="button" onClick={onStart} className="plan-cta">Start with {plan.name}{price.saved > 0 && <span>−{price.savedPercent}% | Save {money(price.saved)}</span>}</button>
              <p className="plan-total">{price.total > 0 && cycle !== "monthly" ? `${money(price.total)} every ${CYCLES[cycle].per}` : price.total > 0 ? "Cancel any time" : ""}</p>
            </div>
            {plan.entitlements.includes("kiosk") ? <div className="plan-capacity"><strong>{plan.pcLimit} {plan.sharedStations ? "stations" : "PCs"}</strong> {plan.sharedStations ? "in any mix" : "included"}<ul><li>Gaming PCs <small>with kiosk lock</small></li>{plan.sharedStations && <li>PlayStation and other consoles <small>with TV lock</small></li>}</ul></div> : <p className="plan-capacity">PC kiosk access is not included</p>}
            <ul className="plan-inclusions">{plan.whatsappMessages > 0 && <li><strong>{plan.whatsappMessages.toLocaleString("en-IN")} WhatsApp messages</strong> every month</li>}{(plan.features.length ? plan.features : plan.entitlements.map(key => FEATURES.find(f => f.key === key)?.title || key.replace(/_/g, " "))).map((feature, i) => <li key={i}>{feature}</li>)}</ul>
            {plan.extraPcMonthly > 0 && plan.entitlements.includes("kiosk") && <p className="plan-extra">Need more? Extra {plan.sharedStations ? "stations" : "PCs"} are {money(plan.extraPcMonthly)}/mo each.</p>}
          </article>
        })}</div>
      </>}
      <div className="pricing-notes"><h3>Before you choose</h3><ul><li>Prices are in INR. 3-month and yearly prices are paid in full at the start of the period.</li>{shared && <li>A station is one gaming PC or one console TV linked to Hash.</li>}{plans.some(plan => plan.whatsappMessages > 0) && <li>WhatsApp messages send booking updates, bills and offers to your gamers. You can buy more in the dashboard if you run out.</li>}<li>Plans cover software. PCs, consoles and TVs are not included.</li><li>Upgrade any time and pay only the difference until your renewal date.</li><li>Turn on autopay to renew automatically, or pay once and renew yourself. You see the final amount before you pay.</li></ul></div>
    </section>}
    <div className="overview-return"><button type="button" className="btn primary" onClick={onStart}>Continue to onboarding →</button><p className="helper">Exploring is optional. Your onboarding progress is kept when you switch sections.</p></div>
  </div>
}
