const { test, beforeEach } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const ts = require("typescript")

require.extensions[".ts"] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: "commonjs", target: "es2020" } })
      .outputText,
    filename
  )
process.env.NEXT_PUBLIC_ANALYTICS_DEBUG = "true"

const LANDING = "https://onboard.hashforgamers.com/?utm_source=meta&utm_content=ad1&fbclid=XYZ"
let pixel, analytics, calls

beforeEach(() => {
  for (const key of Object.keys(require.cache)) if (key.endsWith(".ts")) delete require.cache[key]
  const store = {}
  calls = []
  global.document = { cookie: "", referrer: "" }
  global.window = {
    location: new URL(LANDING),
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
    fbq: (...args) => calls.push(args)
  }
  pixel = require("../lib/metaPixel.ts")
  analytics = require("../lib/analytics.ts")
})

test("CompleteRegistration fires only on 201 + success, with the backend's event id", () => {
  pixel.trackRegistration(200, { success: true, vendor_id: 7 })
  pixel.trackRegistration(201, { success: false, vendor_id: 7 })
  pixel.trackRegistration(201, { vendor_id: 7 })
  pixel.trackRegistration(201, { success: true })
  pixel.trackRegistration(409, { success: false })
  assert.equal(calls.length, 0)
  pixel.trackRegistration(201, { success: true, vendor_id: 7 })
  assert.deepEqual(calls, [
    ["track", "CompleteRegistration", { content_name: "cafe_self_onboard", status: "active" }, { eventID: "onboard-7" }]
  ])
})

test("attribution uses cookies when present", () => {
  document.cookie = "a=1; _fbp=fb.1.1.2; _fbc=fb.1.1.abc"
  assert.deepEqual(pixel.metaAttribution(), {
    meta_fbp: "fb.1.1.2",
    meta_fbc: "fb.1.1.abc",
    meta_event_source_url: LANDING
  })
})

test("landing URL, fbclid and UTMs survive losing the query string", () => {
  pixel.metaAttribution()
  window.location = new URL("https://onboard.hashforgamers.com/")
  const meta = pixel.metaAttribution()
  assert.equal(meta.meta_fbp, undefined)
  assert.match(meta.meta_fbc, /^fb\.1\.\d{13}\.XYZ$/)
  assert.equal(meta.meta_event_source_url, LANDING)
  assert.equal(analytics.attribution().utm_source, "meta")
})

test("blocked script, blocked storage and SSR never throw", () => {
  window.fbq = () => { throw new Error("blocked") }
  pixel.pageView()
  delete window.fbq
  pixel.trackCustom("StartOnboarding")
  Object.defineProperty(window, "sessionStorage", { get() { throw new Error("denied") } })
  assert.equal(pixel.metaAttribution().meta_event_source_url, LANDING)
  delete global.window
  delete global.document
  pixel.pageView()
  assert.equal(JSON.stringify(pixel.metaAttribution()), "{}")
})
