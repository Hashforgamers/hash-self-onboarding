export const FEATURES = [
  { key: "bookings", title: "Bookings & sessions", description: "Create bookings and manage gaming sessions from your cafe dashboard." },
  { key: "kiosk", title: "PC kiosk & PS TV lock", description: "Lock and unlock gaming PCs and console TVs with the paid session time." },
  { key: "pricing", title: "Console pricing", description: "Set gaming rates and manage pricing for your consoles." },
  { key: "analytics", title: "Reports & analytics", description: "Review cafe performance and transaction reports." },
  { key: "cafe_wallet", title: "Cafe wallet", description: "Manage customer wallet balances for use at your cafe." },
  { key: "food", title: "Food & extra services", description: "Manage additional services alongside gaming bookings." },
  { key: "staff", title: "Staff access", description: "Give your team access with permissions suited to their responsibilities." },
  { key: "passes", title: "Gaming passes", description: "Manage gaming passes for returning customers." },
  { key: "tournaments", title: "Tournaments", description: "Organize and manage gaming tournaments." },
  { key: "insights", title: "Owner analytics & growth coach", description: "See busy hours, regulars and what to do next to grow the cafe." },
  { key: "marketing", title: "Instagram & Meta ads", description: "Post, reply to messages and boost posts from your dashboard." },
  { key: "whatsapp", title: "WhatsApp messages", description: "Send booking updates, bills and offers to gamers on WhatsApp." }
] as const

// Language and topic verified against the supplied Google Drive filenames.
export const DEMOS = [
  { title: "Dashboard overview", description: "Get familiar with your cafe workspace.", en: "1eoSfX1YaWs3DErHeU72t3eqtf0ifOGUf", hi: "1MusCZf6u5sejVTfx5cHzumHRdoPVeBW8" },
  { title: "Making a booking", description: "Follow the booking workflow step by step.", en: "17jkld-Rrn9I65wXYTcfX0bee_OqRXMNZ", hi: "1nD1ayBnjUnrDoP-i1KfRQTqPDlVVZHLq" },
  { title: "Consoles & kiosk", description: "Explore console management and the PC kiosk.", en: "1S69bLI9O7B5L0x-ZYnNZywAtMFj4A4CZ", hi: "1oYgkHIU1-EF1-NGcmK3j0sbwvM71nwiB" },
  { title: "Setting prices", description: "See how to configure your gaming rates.", en: "1LMnZkTjOY08zukBPS7BN9OUCtY5dtHqM", hi: "1JiFVbAW1hLsdaaf0F8eFQ0x5V18SjZHe" },
  { title: "Transactions", description: "Learn where to review payment activity.", en: "1Tk5o-ZTLG0I4sKe9b-SpAe7kOH3VbYib", hi: "1hJe0g3kqW5WZtzOmU-qsPg8AwmPQ7mDx" },
  { title: "Staff access", description: "See how to manage access for your team.", en: "1sd7Oa0YR3GxqPrigeLuOnwds8osNXia5", hi: "1TPqXk6AmZFvSWZ-EG6fg0HYdCg5cEJNC" }
]

export type PublicPlan = {
  code: string; name: string; pcLimit: number; monthly: number; quarterly: number; yearly: number;
  extraPcMonthly: number; features: string[]; entitlements: string[]
  tagline: string; popular: boolean; sharedStations: boolean; whatsappMessages: number
}

export type Cycle = "monthly" | "quarterly" | "yearly"
export const CYCLES: Record<Cycle, { label: string; months: number; per: string; billed: string }> = {
  monthly: { label: "Monthly", months: 1, per: "month", billed: "billed monthly" },
  quarterly: { label: "3 months", months: 3, per: "3 months", billed: "billed every 3 months" },
  yearly: { label: "Yearly", months: 12, per: "year", billed: "billed yearly" }
}

export function planPrice(plan: PublicPlan, cycle: Cycle, extra = 0) {
  const { months } = CYCLES[cycle]
  const add = plan.extraPcMonthly * extra * months
  const total = plan[cycle] + add
  const atMonthly = plan.monthly * months + add
  const saved = Math.max(0, atMonthly - total)
  return { total, perMonth: total / months, listPerMonth: atMonthly / months, saved, savedPercent: atMonthly > 0 ? Math.round((saved / atMonthly) * 100) : 0 }
}

/** Cheapest plan that covers this many stations, adding extra stations where the plan sells them. */
export function recommendPlan(plans: PublicPlan[], stations: number, cycle: Cycle) {
  let best: { plan: PublicPlan; extra: number; total: number; perMonth: number } | null = null
  for (const plan of plans) {
    const extra = Math.max(0, stations - plan.pcLimit)
    if (extra && !plan.extraPcMonthly) continue
    const { total, perMonth } = planPrice(plan, cycle, extra)
    // On a tie the bigger plan wins: same money, more included.
    if (!best || total < best.total || (total === best.total && plan.pcLimit > best.plan.pcLimit)) best = { plan, extra, total, perMonth }
  }
  return best
}
