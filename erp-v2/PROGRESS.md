# PROGRESS.md — متابعة تقدم بناء Totos Group ERP (v2)

> **آخر تحديث:** 2026-12-29  
> **الحالة الحالية:** **المرحلة 1 مكتملة بالكامل محلياً مع Firebase Emulator (Auth + Firestore) وCapacitor Debug APK** — بانتظار تجربتك وموافقتك قبل الانتقال إلى المرحلة 2.  
> **قاعدة السلامة:** لم يتم تعديل أي ملف في النظام القديم أو بياناته، ولم يتم ربط مشروع إنتاجي أو تفعيل أي خدمة مدفوعة أو نشر أي شيء.

---

## 1. أين تُحفظ البيانات وكيف يتم التحقق من المستخدم؟
- **التخزين (Persistence):** تُحفظ جميع بيانات المرحلة 1 (`users`, `roles`, `settings/system`, `audit_logs`) فعلياً داخل **Firebase Firestore Emulator** محلياً (مشروع محلي `demo-totos-erp` بدون سحابة)، وتُصدَّر وتُستورَد تلقائياً في المجلد المحلي `erp-v2/.emulator-data/` (`--import` / `--export-on-exit`) حتى تبقى البيانات بعد إعادة التشغيل بالكامل.
- **التحقق من المستخدم (Auth):** لا توجد أي ترويسات دخول تجريبية (`X-Dev-User-Email` محذوفة بالكامل). كل طلب إلى `/api/*` يُرسل رمز **Firebase Auth ID Token** حقيقي (`Authorization: Bearer <idToken>`) يتحقق منه الخادم عبر `firebase-admin/auth` ضد **Firebase Auth Emulator**، ثم يفحص حالة المستخدم الحية (`نشط` / `موقوف`) وصلاحياته في Firestore.
- **استحالة تشغيل الدخول التجريبي في الإنتاج:**
  - **على الخادم (`server/firebase.mjs`):** إذا كان `NODE_ENV=production` يرفض الخادم التشغيل فوراً (`FATAL Error`) عند وجود أي متغير Emulator أو مشروع يبدأ بـ `demo-`.
  - **على الواجهة (`src/services/firebaseClient.ts` و`src/pages/LoginPage.tsx`):** أزرار التعبئة السريعة للمحاكي مشروطة بـ `import.meta.env.VITE_ALLOW_EMULATOR === 'true'` (غير معرّف في `npm run build` الإنتاجي)، فيقوم Vite بحذفها نهائياً من حزمة الإنتاج (`PRODUCTION_CLIENT_BUNDLE_CLEAN=OK`).

---

## 2. ما تم إنجازه في المرحلة 1
- **Firebase Local Emulator Suite:** [firebase.json](./firebase.json) (Auth `127.0.0.1:9099`، Firestore `127.0.0.1:8080`، UI `127.0.0.1:4000`).
- **قواعد أمان Firestore:** [firestore.rules](./firestore.rules) — حظر تام (`allow read, write: if false;`) لأي وصول مباشر من العميل (سواء غير مسجل أو مسجل) على كل المجموعات (`users`, `roles`, `settings`, `audit_logs`, `orders`, `tasks`, والقاعدة الشاملة `/{document=**}`)، والوصول يتم حصرياً عبر الخادم بـ `firebase-admin`.
- **الخادم والمستودع الحقيقي:** [server/firebase.mjs](./server/firebase.mjs)، [server/store/firestoreRepo.mjs](./server/store/firestoreRepo.mjs)، و[server/index.mjs](./server/index.mjs) مع بذر بيانات متزن (`ensureSeeded`) لا يمسح البيانات المستوردة عند إعادة التشغيل.
- **شاشة دخول حقيقية (`LoginPage.tsx`):** تسجيل دخول حقيقي بالبريد وكلمة المرور (وزر Google للإنتاج) مع خيار إعداد عنوان الخادم المحلي لتطبيق الأندرويد التجريبي.
- **شاشات المرحلة 1 المتصلة بالخادم:** `المستخدمون` (`UsersPage.tsx`)، `الصلاحيات` (`PermissionsPage.tsx` — 26 صلاحية + المسؤول الافتراضي للمهام)، `سجل العمليات` (`AuditLogPage.tsx`).
- **تطبيق أندرويد تجريبي بـ Capacitor:** تم توليد مشروع `erp-v2/android/` وبناء `erp-v2/android/app/build/outputs/apk/debug/app-debug.apk` (`4.2 MB`).

---

## 3. ما تم اختباره وما لم يتم اختباره
### تم اختباره بنجاح:
- **حارس الإنتاج على الخادم:** تمرير `NODE_ENV=production` مع متغير Emulator رفض التشغيل فوراً (`PRODUCTION_SERVER_GUARD=OK`).
- **خلو حزمة الإنتاج من الدخول التجريبي:** `npm run build` + فحص `dist/assets/` أثبت عدم وجود أي بيانات أو أزرار تجريبية (`PRODUCTION_CLIENT_BUNDLE_CLEAN=OK`).
- **اختبارات المرحلة 1 على Firebase Emulator (`server/test-phase1.mjs`):** رفض غير المسجلين وترويسات مزورة (`401`)، منع الحساب الموقوف (`403`)، منع غير الإداري (`403`)، إنشاء وتعديل مستخدم بـ 26 صلاحية، حماية الحساب المؤسس (`400`)، تحديث الإعدادات، وتسجيل كل الأحداث في `audit_logs` بـ Firestore Emulator.
- **اختبارات قواعد أمان Firestore (`server/test-rules.mjs` — 48 اختباراً):** حظر تام (`PERMISSION_DENIED`) لقراءة وقائمة وكتابة وحذف كل المجموعات من العميل غير المسجل والمسجل (حتى المؤسس).
- **اختبار بقاء البيانات بعد إعادة التشغيل:** تصدير البيانات إلى `.emulator-data` ← إيقاف الـ Emulator ← إعادة تشغيله بـ `--import=./.emulator-data` ← التحقق من بقاء المستخدم `persist.check@totosgroup.eg` وسجله في `audit_logs` (`EMULATOR RESTART PERSISTENCE VERIFIED ✅`).
- **بناء Capacitor Debug APK:** نجح `./gradlew assembleDebug` وأنتج `app-debug.apk` (`4.2 MB`).

### لم يتم اختباره بعد:
- تثبيت وتشغيل `app-debug.apk` على هاتف أندرويد حقيقي (لعدم وجود جهاز أندرويد متصل بالبيئة).
- الربط مع مشروع Google Cloud / Firebase الإنتاجي الحقيقي (مؤجل لحين موافقتك).

---

## 4. خطوات التجربة بنفسك

### أ) تشغيل الـ Emulator والخادم محلياً (نافذتا طرفية):
```bash
# الطرفية 1 — تشغيل Auth + Firestore Emulator مع حفظ البيانات تلقائياً
cd erp-v2
npm run emulators
```
```bash
# الطرفية 2 — بناء وضع المحاكي وتشغيل الخادم (الواجهة + /api على منفذ 4173)
cd erp-v2
npm run build:emulator
PORT=4173 node server/index.mjs
```
ثم افتح المتصفح على `http://127.0.0.1:4173` (ولمراقبة قاعدة البيانات والمستخدمين افتح Emulator UI على `http://127.0.0.1:4000`).
- حسابات الاختبار المحلية (كلمة المرور الموحدة في المحاكي فقط: `Totos@2026!`):
  - الإدارة (المؤسس): `totos.group.egypt@gmail.com`
  - التشغيل: `ops@totosgroup.eg`
  - المشتريات: `purchase@totosgroup.eg`
  - موقوف (للتأكد من المنع): `former.staff@totosgroup.eg`

### ب) تشغيل جميع الاختبارات الآلية:
```bash
cd erp-v2
npx -y firebase-tools@14 emulators:exec --project demo-totos-erp --only auth,firestore --export-on-exit=./.emulator-data "node server/test-phase1.mjs && node server/test-rules.mjs"
npx -y firebase-tools@14 emulators:exec --project demo-totos-erp --only auth,firestore --import=./.emulator-data "node server/test-phase1.mjs --verify-persist"
```

### ج) تثبيت APK التجريبي وربطه بالخادم المحلي:
- مسار الملف: `erp-v2/android/app/build/outputs/apk/debug/app-debug.apk`
- **الطريقة 1 (عبر كابل USB — الأسهل):**
  ```bash
  adb install -r erp-v2/android/app/build/outputs/apk/debug/app-debug.apk
  adb reverse tcp:4173 tcp:4173
  adb reverse tcp:9099 tcp:9099
  ```
  ثم افتح التطبيق، وافتح **«إعداد عنوان الخادم المحلي»** في شاشة الدخول واكتب:
  - `API`: `http://127.0.0.1:4173`
  - `Auth`: `http://127.0.0.1:9099`
- **الطريقة 2 (عبر شبكة Wi-Fi المحلية):**
  شغّل الـ Auth Emulator على `0.0.0.0` (بدلاً من `127.0.0.1` في `firebase.json`) واستخدم عنوان جهازك مثل `http://192.168.1.X:4173` و`http://192.168.1.X:9099`.

---

## 5. ما تبقى (بانتظار موافقتك)
- **المرحلة 2:** قطاع أمازون الكامل (الطلبات، التشغيل، المشتريات، العهدة، الاستلام، وبوت تليجرام + بوت اختبار منفصل).
- **المرحلة 3:** المخزن ونظام الإدارة 2027 + مزامنة Google Sheets الثنائية وApps Script المصغّر.
- **المرحلة 4:** الموارد البشرية (HR)، السكوتر، العقارات، اللودج.
