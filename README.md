# Hash Self Onboarding

Pre-login self-onboarding flow for new gaming cafes.

## Product guide

Onboarding opens by default at the top. Separate navigation sections keep demos, features, and pricing out of the form’s scroll path, while preserving form progress when switching sections. Visitors can watch six optional demos in English or Hindi, review feature descriptions, and compare live subscription plans before onboarding. Filename-verified video pairs are maintained in `lib/product.ts`. Players load only after a visitor selects a demo; Drive links provide a playback fallback. Videos must be viewable by the intended audience in Google Drive.

`GET /api/plans` reads the public `/api/packages/` catalog from `DASHBOARD_SERVICE_URL` (default: `https://hfg-dashboard.onrender.com`). It displays full-period prices, licence limits, add-on rates, and entitlements. Unavailable or test-mode catalogs show a retry message. Plan selection and payment remain in the dashboard.

## Flow

1. Owner enters email and gets OTP.
2. Owner verifies OTP (email validation first).
3. Cafe identity is entered manually, with map click/drag to set lat/lng.
4. Inventory setup includes PC/Xbox/PS5/VR + operating hours.
5. Amenities are selected and all required documents are uploaded.
6. Submit to onboard backend (`/api/onboard`).

On success, the cafe is automatically active. The backend sends the owner login email, generated password, cafe PIN, and dashboard link. After sign-in and cafe PIN entry, owners without a subscription can choose and purchase a plan. The success screen reports mail dispatch failure honestly and prevents resubmitting an already-created cafe.

## Funnel analytics and leads

`lib/analytics.ts` sends GA4 events to the same stream as www.hashforgamers.com (`G-JNCCB2E1RH`, override with `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`) via gtag.js, in production only (or with `NEXT_PUBLIC_ANALYTICS_DEBUG=true`). Events never carry typed values: only step names/indexes, field names, counts, booleans, durations, error types and an anonymous `lead_session_id`.

| Event | Params |
| --- | --- |
| `onboarding_start` | `utm_source`, `utm_medium`, `utm_campaign`, `source`, `referrer_domain`, `lead_session_id` |
| `onboarding_step_view` (+ virtual `page_view` at `/onboarding/<step_name>`) | `step_index`, `step_name` |
| `onboarding_field_complete` (once per field) | `step_index`, `step_name`, `field_name` |
| `onboarding_step_complete` | `step_index`, `step_name`, `time_on_step_sec` |
| `onboarding_validation_error` | `step_index`, `step_name`, `field_name`, `error_type` |
| `onboarding_back` | `from_step`, `from_step_index` |
| `onboarding_submit_attempt` | `step_index`, `step_name`, `fields_filled_count` |
| `onboarding_submit_success` | `lead_session_id`, `email_sent`, `documents_uploaded` |
| `onboarding_submit_error` | `error_type`, `http_status` |
| `onboarding_abandon` (once, on `pagehide` / tab hidden before success) | `last_step_index`, `last_step_name`, `fields_filled_count`, `trigger` |

Step names: `email_otp`, `cafe_identity`, `inventory_and_hours`, `amenities_and_documents`, `submit` (success screen).

`lib/leads.ts` autosaves the form to `POST {NEXT_PUBLIC_SELF_ONBOARD_BACKEND_URL}/api/onboarding/leads/upsert` once a name, email or phone is entered: 1.5 s after typing stops, on every step change, and with `sendBeacon` when the page is hidden. The lead id is a random UUID in `localStorage` (`hash_onboarding_lead_session_id`), also sent with the final `/api/onboard` submission so the backend links the created vendor. OTPs, verification tokens, ID/registration/GST numbers and documents are never sent (presence flags only). Save failures are ignored and never block the form.

## Meta Pixel

`lib/metaPixel.ts` sends `PageView`, `ViewContent`, `StartOnboarding`, `EmailVerified` and `CompleteRegistration` to the HFG Pixel (override with `NEXT_PUBLIC_META_PIXEL_ID`), under the same production/debug switch as GA. Form values are never sent. `CompleteRegistration` uses event ID `onboard-{vendor_id}`, which must match the backend's Conversions API event. `lib/landing.ts` keeps the first landing URL in `sessionStorage`; `/api/onboard` receives it with `meta_fbp` and `meta_fbc`.

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Environment

Copy `.env.example` to `.env.local` and set:

- `SELF_ONBOARD_BACKEND_URL` (e.g. `https://hfg-onboard.onrender.com`)
- `SELF_ONBOARD_SERVICE_KEY` (optional)
- `USER_ONBOARD_BACKEND_URL` (e.g. `https://hfg-user-onboard.onrender.com`)
- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (required for right-side map picker)
- `GOOGLE_MAPS_API_KEY` (optional, only for `/api/google/*` fallback routes)

## Frontend API Routes (in this project)

- `POST /api/self-onboard/send-otp`
- `POST /api/self-onboard/verify-otp`
- `GET /api/google/cafe-search?q=...`
- `GET /api/google/cafe-details?placeId=...`
- `POST /api/self-onboard` (multipart form: payload + document files)
- `POST /api/users/hash-coins` (body: `{ "amount": 500 }`, auth via `Authorization: Bearer <token>` or `token` in body)

## Backend Dependencies

`hfg-onboard` must expose:

- `POST /api/self-onboard/send-email-otp`
- `POST /api/self-onboard/verify-email-otp`
- `POST /api/onboard`

`hfg-user-onboard` must expose:

- `POST /api/users/hash-coins`

Mail dispatch remains backend-managed (`hfg-onboard` Flask-Mail config).
