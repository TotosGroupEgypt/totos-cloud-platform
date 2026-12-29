# CLOUD_HANDOFF.md — Totos Group Cloud Platform (Phase 2 Code & Rules Complete → Pending Cloud Run Redeploy)

> **Date:** 2026-12-29 UTC  
> **Workspace Path:** `/home/antigravity/TotosGroupEgypt/totos-cloud-platform/`  
> **Legacy Reference Spec (Read-Only):** `SYSTEM_SPEC.md`  
> **CRITICAL SAFETY RULE:** Do **NOT** modify, break, or shut down the live legacy Apps Script / Google Sheets system until the new Cloud platform is verified and cutover is approved.

---

## 1. Live Google Cloud Infrastructure Status
- **GCP Project ID:** `tuned-algebra-n3zd3` (**Standard GCP Project** — transitioned from Starter Tier at `2026-12-28T22:36:07Z` via `Projects.MoveProject`/`UpdateProject`; currently `billingEnabled: false`, **billing link required** before new Cloud Run source upload)
- **Account:** `mohamed.aly.othman@gmail.com`
- **Canonical Region:** `europe-west2`
- **Firestore Enterprise Database:** `totos-group-db` (`europe-west2`, realtime enabled, `--free-tier-limited`)
- **Firebase Web App ID:** `1:343072128866:web:edce4d88eaf91e7665f63b` (`firebase-applet-config.json` in repo root)
- **Firebase Auth:** Google Sign-In enabled; authorized domains: `totos-group-erp.cloud.run`, `totos-group-platform-343072128866.europe-west2.run.app`, `totos-group-platform-y3wkmhkrna-nw.a.run.app`, `localhost`
- **Firestore Security Rules (Phase 2 — LIVE):** `firestore.rules` (25 collections, backend-authoritative via `firebase-admin`, owner-only `get` on `users/{uid}`, default-deny on all other collections including `private_files` and `_system/{docId}`), independently audited (**4/5**, 0 critical / 0 major) and **released live** to `cloud.firestore/totos-group-db`:
  - Active Ruleset: `projects/tuned-algebra-n3zd3/rulesets/99eaf562-5417-47f0-b05f-596a75f196da`
- **Cloud Run Service:** `totos-group-platform` (`europe-west2`, Node.js 22 `--no-build`)
  - **Currently Serving:** Phase 1 revision `totos-group-platform-00001-88w` (`Ready: True`) — **LIVE & unaffected**
  - **Custom URL:** `https://totos-group-erp.cloud.run`
  - **Default URLs:** `https://totos-group-platform-343072128866.europe-west2.run.app`, `https://totos-group-platform-y3wkmhkrna-nw.a.run.app`

### Pending Cloud Run Redeploy (After Billing Is Linked)
1. Link a billing account at: `https://console.cloud.google.com/billing/linkedaccount?project=tuned-algebra-n3zd3&utm_source=antigravity`
2. Verify `gcloud billing projects describe tuned-algebra-n3zd3 --format="value(billingEnabled)" --quiet` returns `True`.
3. Ensure lean production dependencies are installed (`bun install --production` — build-only `firebase` client SDK is in `devDependencies`, keeping `node_modules/` at ~`79M`), then redeploy Phase 2 to the existing service (omit Starter Tier `--max=1 --no-cpu-boost` caps on Standard project unless requested):

```bash
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy totos-group-platform \
  --project=tuned-algebra-n3zd3 \
  --billing-project=tuned-algebra-n3zd3 \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=europe-west2 --allow-unauthenticated \
  --labels=managed-by=antigravity --quiet
```

---

## 2. Phase 2 Modular Codebase Map
- **Server (`server.js` + `src/server/`):**
  - `server.js` — Thin Express bootstrapper with security headers (`nosniff`, `Referrer-Policy`, strict CSP without `'unsafe-inline'` in `script-src`), scoped body limits (`1.5mb` on `/api/files`, `256kb` globally), and JSON error handling.
  - `src/server/context.js` — Shared Firebase Admin (`db`, `authAdmin`), exact constants (`PAYMENT_METHODS`, `ORDER_STATUSES`, `SAFET_STATUSES`, `ALL_PERMS`, `PERM_TO_DIVISION`, `TEAM_DEFAULTS`), single verified bootstrap admin with transactional `_system/bootstrap` sentinel, strict `requireAuth` & `hasPerm`, magic-bytes & MIME validation, rate limiters, transactional `verifyPrivateFileLink`, and ID/date/URL validators.
  - `src/server/routes/core.js` — `/api/health`, `/api/client-config`, `/api/bootstrap`, `/api/files` (PRIVATE vault), `/api/admin/users`, `/api/admin/audit`, and Corporate HR routes.
  - `src/server/routes/amazon.js` — Totos Amazon Store (Orders & Ops, Purchasing team FIFO shopping, Custody & Receipts, Receiving, Warehouse & Barcode, Daily PickUp with Friday `Day Off`, Management 2027 & Safe-T lifecycle).
  - `src/server/routes/scooter.js` — Totos Scooter (Fleet, Fuel with auto distance/liters/tip/km-per-L/cost-per-km + odometer sync, Maintenance & auto oil-interval tracking, Other Expenses, Spare Parts Catalog, Licenses & Insurance `PRIVATE`, Settings).
  - `src/server/routes/property.js` — Totos Property (Units, Tenants & Contracts with overlap check & occupancy sync, Monthly Rent Payments, Private Documents `PRIVATE`).
  - `src/server/routes/lodge.js` — Totos Lodge (Units with housekeeping readiness sync, Bookings CRUD + overlap check + check-in/out sync, Operating Expenses).
- **Client (`src/client/` → `public/app.bundle.js`):**
  - `src/client/app.js` — App bootstrapper, navigation, delegated event handlers (zero inline `onclick=`).
  - `src/client/core/state.js`, `src/client/core/utils.js`, `src/client/core/api.js` — Shared state, XSS-safe escaping (`esc()`), Firebase Auth client, image downscaling, and PRIVATE file upload/viewer.
  - `src/client/modules/core.js`, `amazon.js`, `scooter.js`, `property.js`, `lodge.js` — Isolated UI modules for all 5 divisions.
- **Static Assets & Config:**
  - `public/index.html`, `public/styles.css`, `public/app.bundle.js` (`bun run build`, `551.5kb`).
  - `firebase-blueprint.json` (25 collections), `firestore.rules` (audited `4/5` & live on `totos-group-db`), `firebase-applet-config.json`, `.firebaserc`, `eslint.config.js`, `package.json`, `bun.lock`, `.gitignore`, `.gcloudignore`.
  - Note: `firebase` client SDK is in `devDependencies` (bundled at build time into `public/app.bundle.js`); runtime `dependencies` contain only `express` and `firebase-admin`.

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
   - All receipts, IDs, driver's/vehicle licenses, insurance docs, lease contracts, and HR/Property/Lodge documents MUST remain **`PRIVATE`** (stored in server-only `private_files` and served exclusively via authorized `/api/files/:id`).
   - Never print or commit secret values/tokens.
   - Re-audit `firestore.rules` (score >= 4/5) before releasing any schema changes.

---

## 4. Phase 3 Roadmap (Next Scope After Phase 2 Live Redeploy)
1. **Gmail & Telegram Integrations + Optional Data Migration:**
   - Wire Gmail sync (Orders, PickUp OTP 9AM–2PM, Returns, Safe-T, Deductions) and Telegram Bot webhook to Cloud Run, plus one-time safe migration script from legacy Google Sheets into Firestore `totos-group-db`.
2. **Android App Connection:**
   - Point a new Android APK build (preserving `com.totosgroup.app` & `totos-release.jks`) to `https://totos-group-erp.cloud.run` once web features are verified live.
3. **Minor UI Polish (Observed in Local Unauthenticated Shell QA):**
   - Complete EN translations for unauthenticated shell hero/KPI/badge strings and close mobile drawer on `Escape`/backdrop click.
