# CLOUD_HANDOFF.md — Totos Group Cloud Platform (Phase 3 — LIVE)

> **Date:** 2026-12-29 UTC  
> **Workspace Path:** `/home/antigravity/TotosGroupEgypt/totos-cloud-platform/`  
> **Legacy Reference Spec (Read-Only):** `SYSTEM_SPEC.md`  
> **CRITICAL SAFETY RULE:** Do **NOT** modify, break, or shut down the live legacy Apps Script / Google Sheets system or live Telegram bot until full cutover is explicitly approved by the user.

---

## 1. Live Google Cloud Infrastructure Status
- **GCP Project ID:** `tuned-algebra-n3zd3` (**Standard GCP Project / BYOP Mode**, `billingEnabled: true`)
- **Account:** `mohamed.aly.othman@gmail.com`
- **Canonical Region:** `europe-west2`
- **Firestore Enterprise Database:** `totos-group-db` (`europe-west2`, realtime enabled, `--free-tier-limited`)
- **Firebase Web App ID:** `1:343072128866:web:edce4d88eaf91e7665f63b` (`firebase-applet-config.json` in repo root)
- **Firebase Android App ID:** `1:343072128866:android:ae66162b47053a5765f63b` (`com.totosgroup.app`, `android-app/app/google-services.json`, SHA-256 `3f4af1882eef9a02c381c9047519ce43db5cae2a92c1738e3d44f3e305f607e9`)
- **Firebase Auth:** Google Sign-In enabled; authorized domains: `totos-group-erp.cloud.run`, `totos-group-platform-343072128866.europe-west2.run.app`, `totos-group-platform-y3wkmhkrna-nw.a.run.app`, `localhost`
- **Firestore Security Rules (Phase 3 — LIVE):** `firestore.rules` (27 collections + catch-all deny, backend-authoritative via `firebase-admin`, owner-only `get` on `users/{uid}` with verified Google Sign-In, default-deny on all other collections including `private_files`, `integration_settings`, `integration_events`, and `_system/{docId}`), independently audited in **Round 6 (`5/5` standalone rules, `4/5` overall system, 0 critical / 0 major / 0 moderate)** and **released live** to `cloud.firestore/totos-group-db`:
  - Active Ruleset: `projects/tuned-algebra-n3zd3/rulesets/2e69a38b-2359-4c35-a34a-3ae295cba439`
  - Updated: `2026-12-29T09:33:55.151143Z`
- **Cloud Run Service:** `totos-group-platform` (`europe-west2`, Node.js 22 `--no-build`)
  - **Currently Serving (LIVE):** Revision `totos-group-platform-00007-jfh` (`Ready: True`, 100% traffic)
  - **Custom URL:** `https://totos-group-erp.cloud.run` (`/api/health`, `/api/amazon/image/:asin`, `/logo.png`, `/manifest.webmanifest`, `/.well-known/assetlinks.json` all HTTP 200; Black & Orange Materio/NextAdmin UI, unified `#nav-tree` accordion sidebar, `#status-bar` executive footer, global table filter/sort/pagination engine, and card-based Amazon Orders with zoomable photos)
  - **Default URLs:** `https://totos-group-platform-y3wkmhkrna-nw.a.run.app`, `https://totos-group-platform-343072128866.europe-west2.run.app`
- **Secret Manager Secrets Mounted (values never stored in git or plaintext env vars):**
  - `totos-integration-sync-secret` → `INTEGRATION_SYNC_SECRET` (`/api/integrations/gmail/ingest`)
  - `totos-migration-secret` → `MIGRATION_SECRET` (dedicated exclusively for `/api/integrations/migrate`)
  - `totos-telegram-webhook-secret` → `TELEGRAM_WEBHOOK_SECRET` (`/api/integrations/telegram/webhook`)
  - `totos-telegram-bot-token` → `TELEGRAM_BOT_TOKEN` (currently `STANDBY_NOT_CONFIGURED` — Safe Parallel Mode)
- **Cloud Scheduler Jobs (`europe-west2`, `Africa/Cairo`, OIDC auth — ALL `PAUSED` in Safe Parallel Mode):**
  - `totos-gmail-orders-sync` (`*/10 * * * *`, `{"job":"orders"}`) — **`PAUSED`**
  - `totos-gmail-mgmt2027-sync` (`*/30 * * * *`, `{"job":"mgmt2027"}`) — **`PAUSED`**
  - `totos-gmail-pickup-otp-sync` (`*/10 9-14 * * 0-4,6`, `{"job":"pickup_otp"}`) — **`PAUSED`**

### Redeploy Command Reference
With lean production deps installed (`bun install --production`, `node_modules/` ~`79M`, build-only `firebase` client SDK in `devDependencies`):

```bash
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy totos-group-platform \
  --project=tuned-algebra-n3zd3 \
  --billing-project=tuned-algebra-n3zd3 \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=europe-west2 --allow-unauthenticated \
  --set-secrets=INTEGRATION_SYNC_SECRET=totos-integration-sync-secret:latest,MIGRATION_SECRET=totos-migration-secret:latest,TELEGRAM_WEBHOOK_SECRET=totos-telegram-webhook-secret:latest,TELEGRAM_BOT_TOKEN=totos-telegram-bot-token:latest \
  --set-env-vars=SCHEDULER_SA_EMAIL=343072128866-compute@developer.gserviceaccount.com,SCHEDULER_EXPECTED_AUDIENCE=https://totos-group-erp.cloud.run \
  --labels=managed-by=antigravity --quiet
```

---

## 2. Live Legacy Data Migration Summary (Read-Only Source — 0 Writes to Google Sheets)
Executed via `node scripts/migrate-from-sheets.mjs --apply` against `https://totos-group-erp.cloud.run/api/integrations/migrate` (**183 records total**, 0 errors, all `*FileId` Drive links stripped recursively):

| Collection | Migrated Records |
| --- | ---: |
| `amazon_orders` | 27 |
| `amazon_custody` | 1 |
| `amazon_warehouse` | 2 |
| `amazon_mgmt2027` | 138 |
| `scooter_fleet` | 1 |
| `scooter_fuel` | 2 |
| `scooter_maintenance` | 4 |
| `scooter_parts` | 7 |
| `scooter_settings` | 1 |
| **Total** | **183** |

*(HR, Property, and Lodge legacy sheets currently contain 0 rows; their migration mappers are ready.)*

---

## 3. Codebase Map (Phase 3)
- **Server (`server.js` + `src/server/`):**
  - `server.js` — Express bootstrapper with `trust proxy`, HSTS on Cloud Run, strict CSP, deferred elevated body parsers after auth (`/api/files` 1.5MB, `/api/integrations/migrate` 1MB), and JSON error handling.
  - `src/server/context.js` — Firebase Admin (`db`, `authAdmin`), exact constants (`PAYMENT_METHODS`, `ORDER_STATUSES`, `SAFET_STATUSES`, `ALL_PERMS`, `PERM_TO_DIVISION`, `TEAM_DEFAULTS`), live Firestore `status` enforcement, bounded rate limiters, magic-bytes & MIME validation, transactional `verifyPrivateFileLink`, and ID/date/URL validators.
  - `src/server/routes/core.js`, `amazon.js`, `scooter.js`, `property.js`, `lodge.js` — Core/Admin/HR + all 4 isolated business divisions (exporting `ALLOWED_FUEL_KEYS` and `VALID_SCOOTER_STATUSES` from `scooter.js`).
  - `src/server/routes/integrations.js` — Admin status/config (atomic batch write, fail-closed UI), manual/sample Gmail sync, OIDC-only Cloud Scheduler endpoint, secret-gated ingest, Telegram webhook/test, and dedicated-secret migration endpoint with full allowlist & enum checks.
  - `src/server/services/gmailParser.js` — Single-pass quote-safe RFC 8601 auth clause parser (`parseRfc8601AuthClauses`), topmost `mx.google.com` check, unique `From` enforcement, aligned DMARC/DKIM/SPF, 2FA OTP exclusion, clause-bounded Safe-T negation, Cairo timezone normalization, atomic `create()` dedup with rollback on sync failure, and `-in:drafts -in:sent` OAuth queries.
  - `src/server/services/telegramBot.js` — Fail-closed SHA-256 `constantTimeEquals` webhook secret verification, kill-switch on both messages and `callback_query`, individual `from.id` RBAC + strict `group`/`supergroup` `allowedGroupId`, DM-only routing for sensitive PickUp OTP and custody balances, transactional `ops:` transitions, and safe standby mode.
- **Client (`src/client/` → `public/app.bundle.js`, `602.4kb`):**
  - `public/index.html`, `public/styles.css`, `public/logo.png`, `public/favicon.png`, `public/icon-192.png`, `public/icon-512.png`, `public/manifest.webmanifest`, `public/.well-known/assetlinks.json` (LIVE with verified SHA-256 fingerprint `3F:4A:F1:88:2E:EF:9A:02:C3:81:C9:04:75:19:CE:43:DB:5C:AE:2A:92:C1:73:8E:3D:44:F3:E3:05:F6:07:E9`), `src/client/app.js`, `src/client/core/{icons,state,utils,api,tableEngine}.js`, `src/client/modules/{core,amazon,scooter,property,lodge}.js`.
  - `firebase` client SDK lives in `devDependencies` (bundled at build time); runtime `dependencies` contain only `express` and `firebase-admin`.
- **Scripts & 100% Native Android App:**
  - `scripts/migrate-from-sheets.mjs` — Read-only Sheets migration using `gsheets readonly read-all` with 429 retry backoff and `pathToFileURL` entrypoint guard.
  - `android-app/` — **100% Native Kotlin + Material 3 Dark (Black & Orange) Android App** (`com.totosgroup.app`, `versionCode 56`, `versionName "4.0.0-native"`, `compileSdk 35`, `minSdk 24`, `targetSdk 35`, ZERO WebView/TWA): `LoginActivity.kt` (Firebase Auth `OAuthProvider` Google Sign-In), `MainActivity.kt` (RTL Material 3 Drawer, TopAppBar, search/filter chips, SwipeRefreshLayout, native Status Bar strip, BottomNavigationView across all 5 divisions), `ApiClient.kt` (OkHttp + Firebase ID Token REST client), `NativeAdapters.kt` (Coil product images, tap-to-zoom lightbox dialog, inline decision buttons, 3-dot `PopupMenu`).
  - Verified Signed Release APK: `android-app/app/build/outputs/apk/release/app-release.apk` (`2.9M`, R8 minified & resource-shrunk, gitignored, uploaded privately to Google Drive ID `1uX9S2NbVmSkU5jii2BB7aoTL7ut97G_X` as `TotosGroup-v4.0.0-native-b56-release.apk`; temporary `.jks` copies securely deleted).
  - Release signing script: `scripts/build-android-release.sh` (auto-populates `public/.well-known/assetlinks.json` with SHA-256 fingerprint using `$TOTOS_KEYSTORE_PASSWORD`, `$TOTOS_KEY_ALIAS`, `$TOTOS_KEY_PASSWORD`).

---

## 4. Re-Signing Future Android Release APKs
Download/supply `totos-release.jks` temporarily (never commit it!), run `bash ./scripts/build-android-release.sh /path/to/totos-release.jks`, delete the temporary `.jks` copies immediately after `apksigner verify` passes, and redeploy Cloud Run if the certificate fingerprint changes.

---

## 5. Non-Negotiable Domain & Engineering Rules
1. **Language & UI:** Reply in concise Arabic; Adminator-Orange `#f97316`, `El Messiri` (AR) & `Oswald` (EN/numbers), RTL/LTR + Light/Dark, 0 horizontal overflow (`375px` & `1440px`), zero tech-stack callouts in UI.
2. **Terminology & Enums:** Purchasing staff: **«مسئول المشتريات» / «فريق المشتريات»** (never «مندوب»). Exact 4 payment methods: `تحويل بنكي`, `انستا باي`, `فودافون كاش`, `نقدي`.
3. **Privacy & Safe Parallel Cutover:** All receipts/IDs/licenses/contracts/docs MUST remain **`PRIVATE`** (`private_files` via `/api/files/:id`). Never print/commit secrets or keystores. Do NOT unpause Cloud Scheduler jobs or swap the live Telegram webhook until Gmail OAuth secrets, new Telegram bot token, and user cutover approval are in place.
4. **Remaining Minor Follow-Ups (Non-Blocking):**
   - Complete EN translations for unauthenticated login-gate hero/KPI badges.
   - Optional future hardening from Round 6 auditor (all Minor, 0 Critical/Major/Moderate): reject duplicate/unparseable `header.d=`/`header.i=` tokens, `hasOwnProperty` + raw ID length cap in migration endpoint, `pricePerLiter` `(0, 500]` override bound in `scooter.js`, transactional sequential counters, and `leaveType` allowlist.
