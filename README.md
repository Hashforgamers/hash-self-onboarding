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
