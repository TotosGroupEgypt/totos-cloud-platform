# CLOUD_HANDOFF.md — Totos Group Cloud Platform (Phase 1 Live → Phase 2 Kickoff)

> **Date:** 2026-12-28 UTC  
> **Workspace Path:** `/home/antigravity/totos-cloud-platform/`  
> **Legacy Reference Spec (Read-Only):** `/home/antigravity/totos-clean-2027/SYSTEM_SPEC.md`  
> **CRITICAL SAFETY RULE:** Do **NOT** modify, break, or shut down the live legacy Apps Script system in `/home/antigravity/totos-clean-2027/` until the new Cloud platform is verified and cutover is approved.

---

## 1. Live Google Cloud Infrastructure (Phase 1 — LIVE)
- **GCP Project ID:** `tuned-algebra-n3zd3` (Starter Tier, no billing required)
- **Account:** `mohamed.aly.othman@gmail.com`
- **Canonical Region:** `europe-west2`
- **Firestore Enterprise Database:** `totos-group-db` (`europe-west2`, realtime enabled, `--free-tier-limited`)
- **Firebase Web App ID:** `1:343072128866:web:edce4d88eaf91e7665f63b` (`firebase-applet-config.json` in repo root)
- **Firebase Auth:** Google Sign-In enabled; authorized domains: `totos-group-erp.cloud.run`, `totos-group-platform-343072128866.europe-west2.run.app`, `totos-group-platform-y3wkmhkrna-nw.a.run.app`, `localhost`
- **Firestore Security Rules:** `firestore.rules` audited independently (**5/5**) and released to `cloud.firestore/totos-group-db` (backend-authoritative via `firebase-admin`, owner-only `get` on `users/{uid}`, default-deny on all other collections including `private_files`).
- **Cloud Run Service:** `totos-group-platform` (`europe-west2`, Node.js 22 `--no-build`, `--max=1 --no-cpu-boost`)
  - **Custom URL:** `https://totos-group-erp.cloud.run`
  - **Default URL:** `https://totos-group-platform-343072128866.europe-west2.run.app`

---

## 2. Phase 1 Codebase Map (`/home/antigravity/totos-cloud-platform/`)
- `server.js` — Express + Firebase Admin (`verifyIdToken` + RBAC + Audit Log + Private File Vault `/api/files` + Corporate HR + Amazon Store Ops/Shopping/Custody/Receiving/Warehouse/PickUp/Management 2027)
- `src/client/app.js` — Firebase Web SDK client (bundled via `bun run build` → `public/app.bundle.js`)
- `public/index.html` & `public/styles.css` — Adminator-Orange RTL/LTR Light/Dark responsive UI (`El Messiri` + `Oswald`, 0 tech-stack callouts)
- `firebase-blueprint.json`, `firestore.rules`, `firebase-applet-config.json`, `.firebaserc`, `eslint.config.js`, `package.json`, `.gitignore`, `.gcloudignore`

---

## 3. Non-Negotiable Domain & Engineering Rules
1. **Language & UI:** Reply in concise Arabic; Adminator-Orange primary (`#f97316`), `El Messiri` (AR) & `Oswald` (EN/numbers), RTL/LTR + Light/Dark, 0 horizontal overflow on mobile (`375px`) & desktop (`1440px`), zero tech-stack callouts in UI.
2. **Terminology & Enums:**
   - Purchasing staff in Arabic: **«مسئول المشتريات» / «فريق المشتريات»** (never «مندوب»).
   - Payment methods (exact 4): `تحويل بنكي`, `انستا باي`, `فودافون كاش`, `نقدي`.
   - Safe-T statuses (exact 5): `Open`, `Action Required`, `Under Review`, `Granted`, `Denied` (+2d follow-up date, negative `Days Left`, `✅`/`❌` when closed, auto `Under Review` on date edit, open-first ASC sort).
   - Deduction `Refused Delivery` → 21-day `↩️ Return Follow Up` lifecycle synced with Returns & Safe-T.
   - PickUp: Friday `Day Off`, today-only counts, centered large OTP → `#الاوردرات` → `المرتجعات`.
3. **Privacy & Security:**
   - All receipts, IDs, driver's licenses, and HR/Property documents MUST remain **`PRIVATE`** (stored in server-only `private_files` and served exclusively via authorized `/api/files/:id`).
   - Never print or commit secret values/tokens.
   - Re-audit `firestore.rules` (score >= 4/5) before releasing any schema changes.

---

## 4. Phase 2 Roadmap (Next Conversation Scope)
1. **Add 3 Isolated Divisions on the Same Cloud Stack (`totos-group-db` + `server.js` + `src/client/app.js`):**
   - **`Totos Scooter`:** Fleet (`SCT-001`), Fuel logs (auto distance/liters/tip/cost-per-km/km-per-liter + odometer sync), Maintenance logs (auto oil interval tracking), Other Expenses, Spare Parts Catalog, Settings (fuel prices, stations, categories), Private license/insurance/receipt uploads.
   - **`Totos Property`:** Units Master, Tenants & Contracts, Monthly Rent Payments (4 exact payment methods), Private Property Documents.
   - **`Totos Lodge`:** Units (with check-in/out housekeeping readiness sync), Bookings CRUD, Operating Expenses.
   - Modularize `server.js` into clean route modules (`routes/core.js`, `routes/amazon.js`, `routes/scooter.js`, `routes/property.js`, `routes/lodge.js`) and `src/client/` into clean UI modules.
2. **Gmail & Telegram Integrations + Optional Data Migration:**
   - Wire Gmail sync (Orders, PickUp OTP 9AM–2PM, Returns, Safe-T, Deductions) and Telegram Bot webhook to Cloud Run, plus one-time safe migration script from legacy Google Sheets into Firestore `totos-group-db`.
3. **Android App Connection:**
   - Point a new Android APK build (preserving `com.totosgroup.app` & `totos-release.jks`) to `https://totos-group-erp.cloud.run` once web features are verified.
