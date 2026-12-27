import { NextResponse } from "next/server"
import type { PublicPlan } from "@/lib/product"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const base = (process.env.DASHBOARD_SERVICE_URL || "https://hfg-dashboard.onrender.com").replace(/\/$/, "")
    const response = await fetch(`${base}/api/packages/`, { cache: "no-store", signal: AbortSignal.timeout(10000) })
    if (!response.ok) throw new Error("Catalog unavailable")
    const data = await response.json()
    if (!Array.isArray(data.packages) || data.dev_mode) throw new Error("Public pricing unavailable")
    const amount = (value: unknown) => {
      if (value === null || value === undefined || value === "") throw new Error("Missing price")
      const number = Number(value)
      if (!Number.isFinite(number) || number < 0) throw new Error("Invalid price")
      return number
    }
    const plans: PublicPlan[] = data.packages.map((plan: Record<string, any>) => {
      const f = plan.features || {}
      const monthly = amount(f.price_inr ?? plan.original_price ?? plan.price)
      if (!plan.code || !plan.name || !Array.isArray(f.entitlements)) throw new Error("Invalid plan")
      return {
        code: String(plan.code), name: String(plan.name), pcLimit: amount(plan.pc_limit), monthly,
        quarterly: monthly === 0 ? 0 : amount(f.quarterly_price_inr ?? monthly * 3),
        yearly: monthly === 0 ? 0 : amount(f.yearly_price_inr ?? monthly * 12),
        extraPcMonthly: amount(f.extra_pc_monthly ?? 0),
        features: (Array.isArray(f.plan_features) ? f.plan_features : []).filter((item: unknown) => typeof item === "string"),
        entitlements: f.entitlements.filter((item: unknown) => typeof item === "string"),
        tagline: typeof f.tagline === "string" ? f.tagline : "",
        popular: f.popular === true, sharedStations: f.shared_stations === true,
        whatsappMessages: amount(f.whatsapp_messages ?? 0)
      }
    })
    return NextResponse.json({ plans })
  } catch {
    return NextResponse.json({ message: "Plans are temporarily unavailable. Please retry or review pricing in your dashboard after onboarding." }, { status: 503 })
  }
}
