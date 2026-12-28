# SYSTEM_SPEC.md — المواصفة الفنية الكاملة لمنصة Totos Group (Clean 2027)

> **تاريخ التوثيق:** 2026-12-28  
> **نطاق الفحص:** فحص قراءة فقط (Read-Only) لكامل المستودع النشط `/home/antigravity/totos-clean-2027/` (Apps Script للخادمين Core Server وMaster Hub، تطبيق الأندرويد وواجهة الويب الهجينة، بوت تليجرام، هياكل Google Sheets، وسكربتات البناء والنشر).  
> **قاعدة الأمان:** لا يحتوي هذا المستند على أي قيم حقيقية لمفاتيح أو توكنات أو كلمات مرور؛ جميع المراجع لأسماء المفاتيح والمتغيرات فقط.

---

## 1. نظرة عامة على النظام

### 1.1 هدف النظام
**Totos Group Platform (Clean 2027)** منصة تشغيلية وإدارية متعددة القطاعات لشركة **Totos Group (مصر)**، تدير:
1. **متجر أمازون مصر (`totos_amazon_store`):** سحب طلبات أمازون من Gmail تلقائياً، قرارات فريق التشغيل (متوفر بالمخزن / مطلوب شراء / ملغي)، تجميع قائمة المشتريات، إدارة العهدة النقدية وكروت النقاط والولاء، الاستلام الصباحي ومطابقة الريسيتات، إدارة المخزن والباركود والرفوف ووصفات الـ ASIN، وبوت تليجرام تفاعلي.
2. **نظام الإدارة الموحّد 2027 (`Management 2027`):** سحب إيميلات الـ PickUp والـ OTP والمرتجعات ومطالبات Safe-T والخصومات (Deductions)، ومسح باركود الشحنات والمرتجعات اليومي، وتقويم المهام، ومتابعة المرتجعات (21 يوماً لـ Refused Delivery).
3. **الموارد البشرية (`totos_corporate` / HR):** ملفات الموظفين، المستندات وتنبيهات الانتهاء، الرواتب والسلف، الحضور والانصراف والإجازات (مع بوابة خدمة ذاتية للموظف)، والعهد العينية.
4. **أسطول السكوتر (`totos_scooter`):** الأسطول، البنزين ومعدل الاستهلاك والعداد، الصيانة وتغيير الزيت، المصروفات الأخرى، كتالوج قطع الغيار، التراخيص والتأمين.
5. **قطاعات إضافية منفّذة في Master Hub:** العقارات (`totos_property`: الوحدات، العقود، الإيجارات، المستندات) والضيافة/اللّودج (`totos_lodge`: الوحدات، الحجوزات، المصروفات).

### 1.2 أنواع المستخدمين والصلاحيات (RBAC)

#### أ) مستخدمو التطبيق والويب (`9_App_Users` في Core Server)
- **الحساب المؤسس الافتراضي:** `totos.group.egypt@gmail.com` (`CONFIG.PRIMARY_SYSTEM_EMAIL`).
- **حالة الحساب:** `نشط` أو `موقوف`.
- **الفرق الافتراضية (`AppAuthEngine.gs:getDefaultCustomTeams_`):**

| كود الفريق | الاسم | القطاع | الصلاحيات الافتراضية |
|---|---|---|---|
| `ADMIN` | الإدارة العامة | `totos_corporate` | جميع الـ 19 صلاحية في `APP_PERM_KEYS` |
| `HR` | الموارد البشرية | `totos_corporate` | `hr` |
| `OPS` | فريق التشغيل | `totos_amazon_store` | `ops`, `warehouse`, `receiving`, `wh_returns`, `ops_notes`, `div_amazon_store` |
| `PURCHASE` | فريق المشتريات | `totos_amazon_store` | `procurement`, `proc_visa`, `proc_custody`, `proc_loyalty`, `proc_scanner`, `div_amazon_store` |
| `DRIVERS` | فريق السائقين | `totos_scooter` | `div_scooter`, `scooter_fuel`, `scooter_maintenance`, `scooter_fleet`, `scooter_licenses` |

- **مفاتيح الصلاحيات المعرّفة في `APP_PERM_KEYS` (`AppAuthEngine.gs:14-34` — 19 مفتاحاً):**
  `admin`, `ops`, `warehouse`, `receiving`, `procurement`, `proc_visa`, `proc_custody`, `proc_loyalty`, `proc_scanner`, `wh_returns`, `ops_notes`, `div_amazon_store`, `div_scooter`, `scooter_fuel`, `scooter_maintenance`, `scooter_fleet`, `scooter_licenses`, `scooter_settings`, `hr`.
  > **ملاحظة حرجة (انظر قسم 10):** المفاتيح `mgmt2027`, `div_property`, `property_*`, `div_lodge`, `lodge_*` يتم فحصها في الـ Routers لكنها غير مضافة إلى `APP_PERM_KEYS`، فيتم حذفها تلقائياً عند حفظ صلاحيات غير الأدمن.

#### ب) أدوار بوت تليجرام (`TelegramRoles.gs`)
يُحدَّد الدور حسب مقارنة `chatId` بـ 3 مفاتيح في `5_Settings_&_Catalog` / `ScriptProperties` (`ADMIN_CHAT_ID`, `OPS_CHAT_ID`, `RUNNER_CHAT_ID`) بالأولوية:
1. **`ADMIN`:** كامل التحكم (قرارات، قائمة مشتريات، شحن وتسوية العهدة، إدارة السوبر ماركت، رفع QR فتح الله، المخزن، فحص Gmail، فحص صحة الشاتات `/health`).
2. **`OPS`:** مراجعة الطلبات (سريع/كامل)، إضافة ملاحظات واقتراح متاجر، فتح رابط الاستلام، المخزن، فحص Gmail.
3. **`RUNNER` (فريق المشتريات):** قائمة المشتريات، تأكيد الشراء الجزئي/الكلي والتراجع، كروت النقاط، تقفيل جولة الفيزا ورفع الريسيتات، عرض رصيد العهدة.
4. **`GUEST`:** يحصل فقط على زر/أمر `/myid` لعرض معرف المحادثة.

---

## 2. كل الوظائف (المدخلات، الخطوات، المخرجات، الملف والدالة)

| الوظيفة | المدخلات | الخطوات الرئيسية | المخرجات | الملف والدالة |
|---|---|---|---|---|
| **تسجيل الدخول والمصادقة** | إيميل+باسورد أو Gmail OTP (6 أرقام) أو Google ID Token | التحقق من `MOBILE_API_TOKEN` → التحقق من المستخدم النشط في `9_App_Users` → فحص كلمة المرور (`v1$600$<salt>`) أو OTP من الكاش أو `tokeninfo` → إصدار `TS_<44hex>` لمدة 30 يوماً | `{ success, sessionToken, user, message }` | `AppAuthEngine.gs`: `loginWithEmailPassword_`, `requestAppEmailOtp_`, `verifyAppEmailOtp_`, `loginWithGoogleAccount_`, `validateAppSession_` |
| **التحميل الموحّد للتطبيق (`getInitialData`)** | `forceRefresh`, `clientVersions`, `skipPickup`, `skipMgmt2027` | قراءة إصدارات الوحدات → إرجاع `notModified` لما لم يتغير، أو قراءة الكاش/الشيتات المسموح بها للمستخدم فقط + الطقس + حالة سحب الإيميل + الإجماليات | `{ versions, user, masterHubUrl, settings, weather, emailSync, notifCursor, lists, modules, dashboardTotals }` | `MobileApi.gs`: `getInitialData_` |
| **سحب طلبات أمازون من Gmail** | `options` (`maxThreads`, `deadlineMs`, `daysBack`, `includeAlreadyLabeled`) | حجز Mutex (`gmail_orders`) → بحث Gmail (`Sold, ship now` / `تم البيع، اشحن الآن` بدون `Processed-Amazon-Order-Clean2027`) → ترتيب أقدم أولاً → استخراج Order ID/ASIN/Qty/ShipBy → منع التكرار (`orderId_asin`) → كتابة الصفوف تحت `ScriptLock` → تضمين صور `CellImage` → وضع الليبل وجدولة استكمال إذا لزم | `{ batchesProcessed, threadsScanned, ordersAppended, duplicatesSkipped, hasMorePending, errors }` | `GmailParser.gs`: `fetchAndProcessAmazonOrders`, `continueAmazonOrdersImport`, `writeCellImagesSafely_` |
| **قرارات التشغيل على الأوردرات** | `rowIndex`, `decision` (`s`/`b`/`c`/`u`), أو `note` / `suggestions` | فحص الحالة الحالية لمنع التضارب → تحديث العمود I في `1_Orders_Intake` (متوفر بالمخزن / مطلوب شراء / ملغي / قيد المراجعة) → تحديث `2_Shopping_List` → إشعار تليجرام وFCM | `{ success, status, message }` | `AppAuthEngine.gs`: `applyOpsDecisionFromApp_`, `createManualOpsPurchaseRequest_`؛ `TelegramOps.gs`: `handleOpsDecisionCallback_`, `saveOpsOrderNoteAndNotify_` |
| **تجميع قائمة المشتريات** | `options` (`fastMode`, `forceRewrite`) | تجميع صفوف `مطلوب شراء` حسب ASIN وحساب `remainingQty = Qty - PurchasedQty` → مقارنة توقيع MD5 (`SHOP_LIST_SIG`) → كتابة `2_Shopping_List` + صور `CellImage` | `{ totalActiveItems, uniqueAsins, totalQuantityNeeded, items }` | `ShoppingEngine.gs`: `aggregateAndSyncShoppingList` |
| **تأكيد الشراء وتقفيل جولة الفيزا** | `asin`, `qty`, `storeKey`, `branch`؛ أو `receipts: [{amount, imageBase64}]` | توزيع الكمية FIFO على صفوف `1_Orders_Intake` وتحديث `PURCHASED_QTY`/الحالة → إصدار `undoToken` → عند تقفيل الجولة: رفع صور الريسيتات لـ Drive وتسجيل صفوف `VISA-RECEIPT` في `3_Purchases_Archive` وخصم العهدة | `{ success, undoToken, balance, message }` | `WebAppController.gs`: `markItemPurchased_`, `undoPurchaseFromWebApp_`, `submitVisaReceiptsRoundFromWebApp_`؛ `TelegramRunner.gs`: `processItemPurchaseInternal_` |
| **إدارة العهدة النقدية** | `amount`, `method`, `notes`, `proofBase64` | إغلاق العهدة المفتوحة الحالية (`تمت التسوية`) وحساب الرصيد المرحّل → فتح عهدة جديدة (`CST-YYYYMMDD-N`) برصيد `previousAvailable + addedAmount` → تسجيل في `6_Custody_TopUps` وإشعار المشتريات | `{ success, custodyId, newCashReceived, newRemainingBalance }` | `CustodyEngine.gs`: `addAmountToActiveCustody_`, `submitCustodyTopUpInternal_`, `settleActiveCustody_` |
| **الاستلام الصباحي ومطابقة الريسيتات** | `decisions` (`OK`/`SHORT`/`WRONG`), `receipts`, `extraItems` | قراءة صفوف `تم الشراء` → تطبيق قرارات الاستلام FIFO → نقل المستلم لـ `تم الاستلام بالمخزن` وإرجاع العجز/الخطأ لـ `مطلوب شراء` → مطابقة إجمالي ريسيتات السوبر ماركت (`7_Ops_Receipts_Audit`) مع `VISA-RECEIPT` → ترحيل الأصناف الإضافية للمخزن | `{ success, stats, reconciliation, message }` | `ReceivingEngine.gs`: `getOpsReceivingDashboardData_`, `submitOpsReceivingAudit_`, `uploadSupermarketReceiptFromOps_`, `transferExtraItemToWarehouse_` |
| **إدارة المخزن والباركود والرفوف** | `sku`, `barcode`, `asin`, `action` (`IN`/`OUT`/`DAMAGE`/`AUDIT`), `packSize`, `count`, `shelf` | قراءة خرائط المخزن المكيشة → التحقق من الباركود (مع تجاهل الأصفار البادئة) → تسجيل حركة في `4_Stock_Movements` → تحديث الرصيد في `1_Master_Products` وتحديث `3_ASIN_Recipes` | `{ success, newBalance, status, product }` | `WarehouseEngine.gs`: `recordStockMovement_`, `createMasterProductWithScan_`, `linkBarcodeToExistingSku_`, `linkAsinToSku_`, `recordWarehouseReturn_` |
| **نظام الإدارة 2027 (Safe-T / Deduction / Returns / Tasks / PickUp)** | إيميلات Gmail أو تعديل/مسح من التطبيق أو تعديل يدوي في الشيت | سحب إيميلات PickUp OTP (9ص–2م)، المرتجعات، مطالبات Safe-T، والخصومات → تحديث الصفوف والمعادلات → مزامنة مهام `↩️ Return Follow Up` (21 يوماً لـ Refused Delivery) و`🛡️ Safe-T Follow Up` → ترتيب التبويبات الخمسة تلقائياً | `{ success, stats, tabData, today }` | `Management2027Engine.gs`: `syncManagement2027Emails_`, `runDailyPickupOtpSyncWindow`, `recordPickupShipmentScan_`, `matchPickupReturnScan_`, `mgmtSyncReturnFollowUpTasks_`, `sortManagement2027Tab_` |
| **دورة حياة إيميل الأوردرات والأرشفة** | `enabled`, `archiveAfterDays`, `trashAfterDays`, `permDeleteAfterDays` | 3 مراحل يومياً 3ص القاهرة: أرشفة → سلة مهملات → حذف نهائي (`Gmail.Users.Threads.remove`) مع حماية الطلبات النشطة والرسائل المميزة بنجمة + أرشفة الصفوف المكتملة لـ `1_Orders_Archive` | `{ success, archived, trashed, deleted, message }` | `GmailLifecycleEngine.gs`: `runGmailLifecycleCleanup_`, `archiveCompletedOrdersIntake_` |
| **الإشعارات وFCM وسجل التدقيق** | `event` (`divisionId`, `moduleId`, `title`, `body`), `cursor` | حفظ الحدث في `TOTOS_NOTIF_EVENTS_V1` → إرسال إشعارات FCM v1 للمستخدمين المصرح لهم (مع `silent_sync` لتحديث الواجهة) → تصفية وكتابة أحداث التدقيق في `Totos_Group_Audit_Log_Clean` | `{ success, sent, events, cursor }` | `NotificationEngine.gs`: `pushNotifEvent_`, `sendFcmBroadcast_`, `getChangesSince_`؛ `AuditLogEngine.gs`: `recordAuditEvent_`, `listAuditLogEventsAdmin_` |
| **الموارد البشرية (Master Hub)** | بيانات موظف، مستند Base64، حضور/إجازة، راتب/سلفة، عهدة عينية | التحقق من الجلسة ضد Core Server → تنفيذ CRUD تحت `LockService` على `Totos_Group_HR_DB_Clean` → حساب الرواتب والخصومات والتأخير والأرصدة وتنبيهات الانتهاء | `{ success, dashboard|portal|entry, message }` | `backends/master-hub/HrEngine.gs` |
| **أسطول السكوتر (Master Hub)** | بيانات سكوتر، تفويل، صيانة، مصروف، قطعة غيار، إعدادات | التحقق من الجلسة → CRUD على `Totos_Scooter_DB_Clean` → حساب المسافة واللترات وتكلفة الكيلو وتحديث عداد السكوتر وموعد الزيت القادم | `{ success, bundle|record, message }` | `backends/master-hub/ScooterEngine.gs` |
| **العقارات والضيافة (Master Hub)** | وحدات، عقود، إيجارات، مستندات، حجوزات، مصروفات | التحقق من الجلسة → CRUD على `Totos_Property_DB_Clean` و`Totos_Lodge_DB_Clean` مع مزامنة حالة تنظيف الوحدات عند تسجيل الخروج | `{ success, bundle|record, message }` | `backends/master-hub/PropertyEngine.gs`, `LodgeEngine.gs` |

---

## 3. قواعد العمل (الحسابات، الشروط، والحالات الخاصة)

1. **العملة والتوقيت:** العملة الجنيه المصري (`ج.م` / EGP)، والمنطقة الزمنية الموحّدة `Africa/Cairo`.
2. **ساعات الهدوء وحصة المشغلات:** بين `02:00` و`08:00` صباحاً بتوقيت القاهرة (`isCairoQuietHours_`) يتم تقليص تكرار سحب الأوردرات وManagement 2027 إلى مرة كل 60 دقيقة للحفاظ على حصة 90 دقيقة/يوم لحساب Gmail المجاني (`TOTOS_TRIG_MS_<YYYYMMDD>`).
3. **قواعد Safe-T (`Management2027Engine.gs`):**
   - الحالات الخمس المعتمدة: `Open`, `Action Required`, `Under Review`, `Granted`, `Denied`.
   - عند فتح مطالبة جديدة: `Date = تاريخ الإيميل + يومين`، ويُحسب `Days Left = INT(Date) - TODAY()` (يستمر تنازلياً بالسالب عند التأخير).
   - عند `Granted` يتحول `Days Left` إلى `✅`، وعند `Denied` إلى `❌`.
   - تعديل تاريخ مطالبة مفتوحة (من التطبيق أو الشيت) يحوّل حالتها تلقائياً إلى `Under Review` ويحدّث مهمة `🛡️ Safe-T Follow Up`.
   - فرز الإيميلات زمنياً يمنع عودة مطالبة مغلقة (`Granted`/`Denied`) لحالة مفتوحة.
4. **دورة `Refused Delivery` (21 يوماً) في `➖ Deduction`:**
   - عند رصد خصم بـ `Refund Reason = Refused Delivery`، تُنشأ تلقائياً مهمة `↩️ Return Follow Up` في `🗓️ Task Calendar` بتاريخ `تاريخ الخصم + 21 يوماً`.
   - إذا وصل المرتجع وتأكد في `↩️ Returns Manger` → تُغلق المهمة `Done` (`✅ تم استلام المرتجع`).
   - إذا مر 21 يوماً دون وصول المرتجع → ترتفع الأولوية `High` ويُكتب في Note: `⚠️ الأوردر مطلوب Safe-T`.
   - عند فتح مطالبة Safe-T لنفس الأوردر → تتحدث الملاحظة بـ `تم فتح مطالبة Safe-T` وتُنشأ مهمة `🛡️ Safe-T Follow Up`.
   - عند إغلاق المطالبة بـ `Granted` أو `Denied` → تُغلق كلتا المهمتين وتُحدَّث الملاحظة بـ `تم فتح مطالبة Safe-T وتم التعويض` أو `تم الرفض` وتُنسخ في عمود Note بشيت `➖ Deduction`.
5. **قواعد الـ PickUp (`🚚 PickUp`):**
   - نافذة سحب OTP يومياً من **09:00 ص إلى 02:00 م** بتوقيت القاهرة فقط وتتوقف فور وصول OTP اليوم.
   - **الجمعة = `Day Off`** (خلفية `#ff0000` ونص `#000000`) ويُمنع تسجيل أي شحنات أو مرتجعات فيها.
   - إغلاق اليوم بـ `Done` (خلفية `#b7b7b7` ونص `#999999`) يشترط أن تكون مرتجعات اليوم المعلقة `0`.
   - صفحة PickUp في التطبيق: مسح بالكاميرا المستمرة فقط (بدون إدخال يدوي)، وعرض إحصائيات اليوم فقط بترتيب: `OTP` ← `#الاوردرات` ← `المرتجعات`.
6. **قواعد الترتيب التلقائي لشيتات 2027 (`sortManagement2027Tab_`):**
   - `🛡️ Safe-T` و`🗓️ Task Calendar`: المفتوحة أولاً تصاعدياً حسب أقرب تاريخ (Days Left)، والمغلقة (`Granted`/`Denied`/`Done`/`Cancelled`) في الأسفل تنازلياً.
   - `↩️ Returns Manger` و`🚚 PickUp`: تنازلياً حسب التاريخ (الأحدث أولاً، وغير المؤكدة أولاً عند التساوي).
   - `➖ Deduction`: غير المستلمة أولاً، والمستلمة (`✅`) في الأسفل.
7. **قواعد العهدة والمشتريات:**
   - المصروف الفعلي يُحسب حصرياً من صفوف `VISA-RECEIPT` في `3_Purchases_Archive`.
   - عند إضافة شحنة عهدة جديدة، تُغلق العهدة المفتوحة الحالية ويُرحّل صافي رصيدها تلقائياً للعهدة الجديدة.
   - طرق الدفع القياسية المعتمدة: `تحويل بنكي`, `انستا باي`, `فودافون كاش`, `نقدي`.
8. **قواعد المخزن:**
   - الرصيد الحي يُحسب بجمع حركات `4_Stock_Movements` (العمود G).
   - المرتجع بحالة `GOOD` يضيف `+qty` للرصيد؛ المرتجع `DAMAGED` يُسجَّل بـ `delta = 0` حتى لا يُحسب كرصيد صالح للبيع.
9. **قواعد الموارد البشرية والسكوتر:**
   - HR: فترة التجربة 3 أشهر تلقائياً، حد التأخير `09:15` القاهرة، رصيد الإجازات الافتراضي `21` سنوي / `6` عارضة، وصافي الراتب `max(0, base + allowances + bonuses - deductions - advanceInstallment - unpaidDays*(base/30))`.
   - Scooter: `distance = odo - prevOdo`، `tip = max(0, paid - meterCost)`، `liters = meterCost / pricePerLiter`، وتحديث عداد آخر زيت تلقائياً عند تسجيل صيانة `زيت محرك`.
10. **تسعير `📦 Products`:** عمولة أمازون `14% = I*0.14`، فرق الشحن `33.85` (`59.85-26`)، إكرامية `5`، صافي الربح `I - (E+F+G+H)`، هامش الربح `N/I`.

---

## 4. Google Sheets (الشيتات والأعمدة والمعادلات والعلاقات)

### المظهر الموحّد لجميع الشيتات (`Setup.gs`, `CleanProvisioner.gs`, `HubConfig.gs`)
- اتجاه الورقة: **LTR** (`setRightToLeft(false)`)، إخفاء خطوط الشبكة، تجميد الصف 1، `WrapStrategy.CLIP` دائماً، بدون حدود خلايا.
- صف العناوين (Row 1): خلفية `#37414b`، نص `#ffffff`، حجم `18pt`، وزن `normal` (غير غامق).
- صفوف البيانات (Row 2+): تبادل `#f8fceb` (زوجي) و`#f3f3f3` (فردي)، حجم `12pt`، نص `#000000`.
- الخطوط: العربي `El Messiri`؛ الإنجليزي والأرقام والتواريخ `Oswald`.

### 4.1 شيت `Totos_Amazon_Store_DB_Clean` (`ACTIVE_SPREADSHEET_ID`)
| الورقة | الأعمدة (الحرف والترتيب) | الأنواع / المعادلات / التحقق | العلاقات |
|---|---|---|---|
| `1_Orders_Intake` | A(1) Order Date, B(2) Order ID, C(3) ASIN, D(4) Product Name, E(5) Qty, F(6) Amazon Link, G(7) Product Photo, H(8) Ship by, I(9) Status, J(10) Ops Notes, K(11) Last Updated, L(12) Purchased Qty | A/H/K نص `@`؛ E/L أرقام؛ G كائن `CellImage`؛ I قائمة منسدلة (`قيد المراجعة`, `متوفر بالمخزن`, `مطلوب شراء`, `تم الشراء`, `تم الاستلام بالمخزن`, `ملغي`) | المفتاح المركب `B+C`؛ `C` يرتبط بـ `2_Shopping_List!B` و`5_Settings_&_Catalog!A` و`3_ASIN_Recipes!A` |
| `1_Orders_Archive` | A(1)..L(12) مثل `1_Orders_Intake` + M(13) تاريخ الأرشفة | تُنشأ ديناميكياً عند الأرشفة | أرشيف `1_Orders_Intake` |
| `2_Shopping_List` | A(1) Image, B(2) ASIN, C(3) Display Name, D(4) Total Qty, E(5) Linked Order IDs, F(6) Store/Branch, G(7) Ops Notes, H(8) Status, I(9) Amazon Link | A `CellImage`؛ D رقم؛ بدون معادلات | عرض مجمّع من `1_Orders_Intake` |
| `3_Purchases_Archive` | A(1) Timestamp, B(2) Custody ID, C(3) ASIN/`VISA-RECEIPT`, D(4) Product Name, E(5) Qty, F(6) Linked Orders/`RND-...`, G(7) Cost EGP, H(8) Receipt URL, I(9) Purchased By | G تنسيق عملة `#,##0.00 "ج.م"` | `B` → `4_Custody_Ledger!A` |
| `4_Custody_Ledger` | A(1) Custody ID, B(2) Date, C(3) Runner Name, D(4) Cash Received, E(5) Total Purchases, F(6) Extra Expenses, G(7) Remaining Balance, H(8) Status, I(9) Notes | **معادلات:** E = `=SUMIFS('3_Purchases_Archive'!$G:$G, '3_Purchases_Archive'!$B:$B, A{r}, '3_Purchases_Archive'!$C:$C, "VISA-RECEIPT")`؛ G = `=D{r}-E{r}-F{r}`؛ H تحقق (`مفتوحة / جارية`, `تمت التسوية`) | `A` مفتاح رئيسي لـ `3_Purchases_Archive!B`, `6_Custody_TopUps!B`, `7_Ops_Receipts_Audit!B`, `8_Ops_Receiving_Log!B` |
| `5_Settings_&_Catalog` | قسم A (صفوف 1–12): A Key, B Value, C Description؛ قسم B (صف 13+): A ASIN, B Short AR Name, C Preferred Store, D Custom Image URL | إعدادات عامة + كتالوج ASIN | `B` في قسم B يرتبط بـ `1_Orders_Intake!C` |
| `6_Custody_TopUps` | A(1) Transfer Date, B(2) Custody ID, C(3) Amount, D(4) Method, E(5) Proof URL, F(6) Added By, G(7) Notes | C عملة؛ D قائمة منسدلة (انظر قسم 10 حول عدم توحيد القيم) | `B` → `4_Custody_Ledger!A` |
| `7_Ops_Receipts_Audit` | A(1) التاريخ, B(2) كود العهدة, C(3) السوبر ماركت, D(4) الفرع, E(5) القيمة, F(6) رابط الصورة, G(7) ملاحظات, H(8) بواسطة, I(9) معرّف الريسيت | E عملة | `B` → `4_Custody_Ledger!A` |
| `8_Ops_Receiving_Log` | A(1) التاريخ, B(2) كود العهدة, C(3) النوع, D(4) ASIN/الكود, E(5) الاسم, F(6) الكمية المسجلة, G(7) المستلم/الإضافي, H(8) السبب, I(9) بواسطة | F/G أرقام | `B` → `4_Custody_Ledger!A` |
| `9_App_Users` | A(1) Email, B(2) Name, C(3) Team/Role, D(4) Status, E(5) Last Login, F(6) Notes, G(7) SHA-256 Password (مخفي), H(8) Phone, I(9) Division, J(10) Profile Updated, K(11) Perms JSON, L(12) Avatar URL, M(13) Birth Date, N(14) Hire Date, O(15) National ID, P(16) ID Photo, Q(17) License No, R(18) License Expiry, S(19) License Photo | D تحقق (`نشط`, `موقوف`) | `A` مفتاح رئيسي للمستخدمين ويرتبط بـ `1_Employees_Master!C` و`1_Audit_Events!H` |

### 4.2 شيت `Totos_Warehouse_DB_Clean` (`WAREHOUSE_SHEET_ID`)
- **`1_Master_Products` (10 أعمدة):** A Master SKU (PK), B الاسم عربي, C الاسم إنجليزي, D الماركة, E الرصيد الحالي, F حد التنبيه, G الرف, H الحالة (تنسيق شرطي نافد/منخفض/متوفر), I آخر تحديث, J Aliases.
- **`2_Barcodes_Map` (7 أعمدة):** A الباركود (PK), B Master SKU (FK), C الاسم, D نوع العبوة, E عدد القطع, F ملاحظات, G تاريخ الإضافة.
- **`3_ASIN_Recipes` (7 أعمدة):** A ASIN (FK), B اسم العرض, C Master SKU (FK), D اسم المنتج, E الكمية/أوردر, F أوردرات قابلة للتنفيذ, G تاريخ الربط.
- **`4_Stock_Movements` (10 أعمدة):** A التاريخ, B نوع الحركة, C الباركود, D Master SKU (FK), E الاسم, F العبوات×الحجم, G التغيير بالقطعة (`+0;-0;0`), H المرجع, I المنفّذ, J ملاحظات.
- **`5_Inventory_Settings` (3 أعمدة):** A المفتاح (`INTEGRATION_MODE`, `OPERATIONS_SHEET_ID`, `WAREHOUSE_WEB_APP_URL`, `DEFAULT_REORDER_LEVEL`), B القيمة, C الوصف.

### 4.3 شيت `Totos_Management_2027_Clean` (`TOTOS_MGMT_2027_SHEET_ID`)
1. **`🗓️ Task Calendar` (11 عموداً):** A Task, B Reference ID, C 🔗, D Date, E Status, **F Days Left** (`=IF(D{r}="","",IF(E{r}="Done","✅",IF(E{r}="Cancelled","❌",INT(D{r})-TODAY())))`), G Assigned To, H Note, I Priority, J Updated At, K Updated By.
2. **`🚚 PickUp` (10 أعمدة):** A Date, B Last Printed Order, C # Orders, D # Handeld, E OTP, F # Retuns, G Status (`Pending`/`Done`/`Day Off`), H Note, I Updated At, J Updated By.
3. **`🛒 Orders` (3 أعمدة):** A Date, B Tracking, C Batch Count.
4. **`↩️ Returns Manger` (13 عموداً):** A Confirm (Checkbox), B Date, C Order ID, D Tracking, E OTP, F Return Status, G Batch Count, H Product(s) Name, I Return Reason, J Confirmed By, K Confirmed At, L Updated At, M Updated By.
5. **`🛡️ Safe-T` (9 أعمدة):** A Order ID, B Status (`Open`/`Action Required`/`Under Review`/`Granted`/`Denied`), C Date, **D Days Left** (`=IF(C{r}="","",IF(B{r}="Granted","✅",IF(B{r}="Denied","❌",IF(B{r}="Closed","✅",INT(C{r})-TODAY()))))`), E Claim ID, F 🔗 (`HYPERLINK`), G Reason, H Updated At, I Updated By.
6. **`➖ Deduction` (18 عموداً):** A Date, **B Days Passed** (`=IF(C{r}="","",MAX(0,INT(TODAY()-A{r})))`), C Order ID, **D 🔗** (`HYPERLINK`), E Total Order Refund, F Product(s) Name, G ASIN, H SKU, I Return Qty, J Item Price Refund, K Shipping Cost Refund, L Total Item Debit, M Refund Reason, **N Return Status** (`INDEX/MATCH` على `↩️ Returns Manger` بـ Order ID), **O Safe-T Status** (يفحص `✅` في N أو `B>=21`), P Note, Q Updated At, R Updated By.
7. **`📦 Products` (20 عموداً):** A ASIN, B SKU, C Product Name, D Category, E Item Cost, **F 14%** (`=IF(I<>"",I*0.14,"")`), **G Shipping Differ.** (`=IF(E<>"",59.85-26,"")`), **H Tips** (`=IF(E<>"",5,"")`), I Selling Price, **J 70%**, **K 50%**, **L 30%**, M VAT, **N net profit** (`=I-(E+F+G+H)`), **O من البيع** (`=N/I`), P QTY, Q status, R UPC, S Updated At, T Updated By.

### 4.4 شيت `Totos_Group_Audit_Log_Clean` (`TOTOS_AUDIT_LOG_SHEET_ID`)
- **`1_Audit_Events` (12 عموداً):** A Event ID, B Timestamp, C Epoch Ms, D Source, E Division, F Action, G Actor Name, H Actor Email, I Role, J Status, K Summary, L Target/Meta.

### 4.5 شيتات Master Hub (4 شيتات — بدون معادلات شيت)
- **`Totos_Group_HR_DB_Clean` (`HUB_HR_DB_ID`):** `1_Employees_Master` (27 عموداً، PK `Emp Code`, FK `App Email`), `2_Employee_Documents` (10), `3_Payroll_&_Advances` (16), `4_Attendance_&_Leaves` (18), `5_Company_Assets` (12).
- **`Totos_Scooter_DB_Clean` (`HUB_SCOOTER_DB_ID`):** `1_Scooters_Fleet` (23 عموداً، PK `كود السكوتر`), `2_Fuel_Logs` (20), `3_Maintenance_Logs` (17), `4_Other_Expenses` (8), `5_Spare_Parts_Catalog` (7), `6_Scooter_Settings` (4).
- **`Totos_Property_DB_Clean` (`HUB_PROPERTY_DB_ID`):** `1_Units_Master` (10), `2_Tenants_Contracts` (13), `3_Rent_Payments` (15), `4_Property_Documents` (11).
- **`Totos_Lodge_DB_Clean` (`HUB_LODGE_DB_ID`):** `1_Lodge_Units` (8), `2_Bookings` (18), `3_Lodge_Expenses` (10).

---

## 5. Apps Script (الملفات، المشغلات، النشر، و`ScriptProperties`)

### 5.1 المشاريع وإعدادات النشر
1. **Core Server (`backends/core-server/`):**
   - `scriptId`: `1FT6MrTzWF_dZMivbwCQhVSIQEr-KL7sJXSrVEGmLEjIBYPur1x_DBbfw`
   - Deployment ID النشط: `AKfycbznCjNty3xeshgFG6yXe-nlPGepMD3e_FrjfyFBHPB86hzGcP8TSEVJKtQB80pcD0DkjQ`
   - 29 ملف `.gs` + `appsscript.json` + `CustodyUploadDialog.html` + `DesktopApp.html` (ناتج بناء تلقائي).
   - **محتوى `backends/core-server/appsscript.json`:**
     ```json
     {
       "timeZone": "Africa/Cairo",
       "dependencies": {
         "enabledAdvancedServices": [
           { "userSymbol": "Gmail", "version": "v1", "serviceId": "gmail" }
         ]
       },
       "exceptionLogging": "STACKDRIVER",
       "runtimeVersion": "V8",
       "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }
     }
     ```
2. **Master Hub (`backends/master-hub/`):**
   - `scriptId`: `1KorgP17LjFuP3lWqaU8YmtMkQiYKgys91l-uv9HgAuMo4JTObhOkiqw9`
   - Deployment ID النشط: `AKfycbybki4NF0caZ1VnbCGipnQE_wT1XdfHK1bX36PPkjg-2lN3n5JheIWIvwhlQvVJz6jj`
   - 7 ملفات `.gs` (`HubRouter`, `HubConfig`, `HubSetup`, `HrEngine`, `ScooterEngine`, `PropertyEngine`, `LodgeEngine`) + `appsscript.json`.
   - **محتوى `backends/master-hub/appsscript.json`:**
     ```json
     {
       "timeZone": "Africa/Cairo",
       "dependencies": {},
       "exceptionLogging": "STACKDRIVER",
       "runtimeVersion": "V8",
       "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }
     }
     ```
3. **قالب القطاعات (`backends/division-template/DivisionAppsScriptTemplate.gs`):** قالب مستقل للقطاعات المستقبلية.

### 5.2 المشغّلات (Triggers) في Core Server (`Triggers.gs`, `BackgroundQueue.gs`)
| الدالة | النوع / التكرار | الغرض |
|---|---|---|
| `fetchAndProcessAmazonOrders` | زمني — كل 10 دقائق | سحب إيميلات طلبات أمازون (يُخفَّض لساعة في 2–8ص) |
| `runScheduledMgmt2027EmailSync` | زمني — كل 30 دقيقة | سحب إيميلات Safe-T والمرتجعات والخصومات (يُخفَّض لساعة في 2–8ص) |
| `runDailyPickupOtpSyncWindow` | زمني — كل 10 دقائق | سحب PickUp OTP بين 9ص–2م القاهرة فقط (يتخطى الجمعة) |
| `runBackgroundQueues` | زمني — كل 10 دقائق | تنفيذ `DEFJOB_*` المؤجلة وتفريغ طابور `AUDQ_*` |
| `sendDailyShoppingList` | يومي — `DAILY_REPORT_HOUR` (افتراضي 9ص) | إرسال تقرير المشتريات اليومي على تليجرام |
| `runScheduledGmailCleanup` | يومي — 3:00 ص القاهرة | أرشفة/تنظيف إيميلات الأوردرات وأرشفة `1_Orders_Intake` |
| `handleSheetEdit` | `onEdit` مثبّت على الشيت الرئيسي | التحديث الفوري عند تغيير حالة أوردر أو شحن عهدة من الشيت |
| `handleExternalSheetEdit` | `onEdit` مثبّت على Warehouse وManagement 2027 | مسح الكاش وتحديث إصدارات البيانات وتفعيل منطق Safe-T عند التعديل اليدوي |
| `continueAmazonOrdersImport` | زمني لمرة واحدة (بعد دقيقة) | يُنشأ ديناميكياً لاستكمال السحب إذا وصل للحد الزمني |

### 5.3 أسماء `ScriptProperties` (الأسماء فقط بدون قيم)
- **Core Server:** `ACTIVE_SPREADSHEET_ID`, `WAREHOUSE_SHEET_ID`, `TOTOS_MGMT_2027_SHEET_ID`, `TOTOS_AUDIT_LOG_SHEET_ID`, `TOTOS_HR_DB_ID`, `TOTOS_SCOOTER_DB_ID`, `WEB_APP_URL`, `MASTER_HUB_URL`, `MOBILE_API_TOKEN`, `MOBILE_API_TOKEN_PREVIOUS`, `TOTOS_API_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `RUNNER_CHAT_ID`, `OPS_CHAT_ID`, `ADMIN_CHAT_ID`, `DAILY_REPORT_HOUR`, `LOW_BALANCE_THRESHOLD`, `FATHALLA_QR_URL`, `FATHALLA_QR_TELEGRAM_FILE_ID`, `RECEIPTS_FOLDER_ID`, `CUSTODY_TRANSFERS_FOLDER_ID`, `USER_AVATARS_FOLDER_ID`, `GOOGLE_OAUTH_CLIENT_ID`, `APP_AUTH_PEPPER`, `APP_SESS_<token>`, `APP_SESS_REV_<email>`, `TOTOS_USERS_VER_V1`, `CUSTOM_TEAMS_JSON`, `TOTOS_MODULE_VERSIONS_V1`, `TOTOS_IDEMP_LEDGER_V1`, `TOTOS_TRIG_VER`, `TOTOS_TRIG_INFO`, `TOTOS_TRIG_MS_<YYYYMMDD>`, `TOTOS_SYNC_orders`, `TOTOS_SYNC_mgmt`, `DEFJOB_*`, `AUDQ_*`, `ASIN_HD_PHOTO_MAP_V1`, `ASIN_AR_NAME_MAP_V1`, `RUNNER_LAST_ROUND_SNAPSHOT`, `RUNNER_ROUND_<chatId>`, `ADMIN_TOPUP_<chatId>`, `TOTOS_LOYALTY_CARDS_V1`, `TOTOS_STORES_DIR_V1`, `TOTOS_ASIN_STORE_MEM_V1`, `TOTOS_ASIN_OPS_SUGG_V1`, `SHOP_LIST_SIG`, `TOTOS_NOTIF_EVENTS_V1`, `TOTOS_FCM_TOKENS_V1`, `FCM_SERVICE_ACCOUNT_JSON`, `TOTOS_GMAIL_LIFECYCLE_CFG_V1`, `TOTOS_GMAIL_LIFECYCLE_STATS_V1`, `TOTOS_GMAIL_LIFECYCLE_LEDGER_V1`, `HAS_CONTINUATION_TRIGGER`, `TOTOS_PHOTOS_CELLIMG_V45`, `TOTOS_PHOTO_DIAG_V45`, `TOTOS_DRIVE_THUMB_IDS_V1`, `TOTOS_THUMB_CACHE_FOLDER_ID`, `TOTOS_M27_SAFET_BACKFILL_V40`, `TOTOS_M27_RET_FOLLOWUP_V41`, `TOTOS_M27_DEEP_SYNC_AT`, `TOTOS_PICKUP_SCANS_<YYYY-MM-DD>`, `PICKUP_OTP_SYNCED_<YYYY-MM-DD>`, `PICKUP_FRIDAY_MARKED_<YYYY-MM-DD>`.
- **Master Hub:** `CORE_AUTH_URL`, `CORE_API_TOKEN`, `MOBILE_API_TOKEN`, `HUB_ROOT_FOLDER_ID`, `HUB_HR_FOLDER_ID`, `HUB_HR_DB_ID`, `TOTOS_HR_DB_ID`, `HUB_HR_DOCS_FOLDER_ID`, `HUB_HR_PAYSLIPS_FOLDER_ID`, `HUB_HR_ASSETS_FOLDER_ID`, `HUB_AMAZON_FOLDER_ID`, `HUB_SCOOTER_FOLDER_ID`, `HUB_SCOOTER_DB_ID`, `TOTOS_SCOOTER_DB_ID`, `HUB_PROPERTY_FOLDER_ID`, `HUB_PROPERTY_DOCS_FOLDER_ID`, `HUB_PROPERTY_DB_ID`, `HUB_LODGE_FOLDER_ID`, `HUB_LODGE_FILES_FOLDER_ID`, `HUB_LODGE_DB_ID`, `HUB_BACKUPS_FOLDER_ID`, `HUB_VER_<divName>`.

---

## 6. تطبيق الأندرويد والواجهة الهجينة

### 6.1 الهوية والمكتبات والأذونات (`frontend-android/`)
- **Package / Application ID:** `com.totosgroup.app` | `compileSdk 35` | `minSdk 24` | `targetSdk 35` | Java 17 / Kotlin `1.9.24` | AGP `8.5.2` | `versionCode 53` (`2.0.15-clean`).
- **المكتبات (`app/build.gradle`):** `androidx.core:core-ktx:1.13.1`, `androidx.work:work-runtime-ktx:2.9.1`, `play-services-auth:21.2.0`, `firebase-bom:33.1.2` + `firebase-messaging-ktx`.
- **الأذونات (`AndroidManifest.xml`):** `INTERNET`, `ACCESS_NETWORK_STATE`, `CAMERA`, `VIBRATE`, `POST_NOTIFICATIONS`, `USE_BIOMETRIC`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`. (`allowBackup="false"`, `usesCleartextTraffic="false"`, `supportsRtl="true"`).

### 6.2 المكونات الأصلية وطريقة الاتصال والتخزين والإشعارات
- **`MainActivity.java`:** يعرض `WebView` يحمّل `https://appassets.totosgroup.local/www/index.html` محلياً من `assets/` مع بروكسي كاش صور على القرص (`/img-proxy?u=...`)، ويكشف 24 دالة عبر جسر `window.TotosNative` (اتصال API، خزنة KeyStore، البصمة، اختيار صور وقص الريسيت، Google Sign-In، إشعارات، سطوع الشاشة).
- **`TotosHttpClient.kt`:** عميل HTTPS موحّد يسمح بالـ POST إلى `https://script.google.com/macros/s/...` فقط، ويتبع التحويلات حتى 5 قفزات نحو `script.google.com` و`script.googleusercontent.com` بحد أقصى `55s`.
- **التخزين المحلي:**
  - **أندرويد:** خزنة `AndroidKeyStore` (`totos_vault_aes256_v1`, `AES/GCM/NoPadding`) محفوظة في `SharedPreferences("totos_secure_vault")` للجلسة والبيانات الحساسة + `localStorage` لكاش الشاشات (`totos_cache_v3_*`), طابور الأوفلاين (`totos_sync_outbox_v3`), وكتالوج المخزن (`totos_wh_catalog_v1`).
  - **الويب (`web-shim.js`):** يحاكي `window.TotosNative` عبر `google.script.run.mobileApiBridge(...)` ويستخدم `localStorage` (`totos_web_vault_v1_*`).
- **الإشعارات:**
  - **`TotosFcmService.kt`:** يستقبل إشعارات FCM المرئية + رسائل `silent_sync` الصامتة لتحديث الواجهة فوراً.
  - **`TotosNotificationHelper.kt`:** 5 قنوات إشعارات (`procurement`, `ops`, `receiving`, `warehouse`, `general`) مع منع التكرار لآخر 250 حدثاً وروابط عميقة (Deep Links).
  - **`TotosSyncWorker.kt`:** مهمة `WorkManager` كل 15 دقيقة تسحب `get_changes_since` في الخلفية.
- **مكونات مساعدة:** `TotosGoogleAuthHelper.kt` (Google Sign-In)، `TotosPhotoProvider.java` (FileProvider محلي)، `TotosReceiptCropper.kt` (قص تلقائي لصور الريسيت باستخدام Otsu)، `TotosDisplayHelper.kt` (السطوع وألوان الأشرطة).

### 6.3 الشاشات والتنقل (`assets/www/index.html` + `router.js` + `drawer.js`)
- **شاشات الدخول والقفل:** `#app-splash`, `#bio-lock-screen`, `#login-screen` (باسورد / OTP / Google / بصمة).
- **22 شاشة داخل `#app-shell`:** `#page-home`, `#page-ops`, `#page-procurement` (4 تبويبات), `#page-receiving` (3 تبويبات), `#page-pickup`, `#page-mgmt2027` (6 تبويبات), `#page-warehouse`, `#page-hr` (5 تبويبات), 5 شاشات لـ Scooter (`fuel`, `maintenance`, `fleet`, `licenses`, `settings`), 3 شاشات لـ Property (`units`, `payments`, `docs`), 3 شاشات لـ Lodge (`bookings`, `units`, `expenses`), `#page-admin`, `#page-settings`, `#page-no-access`.
- **نوافذ عامة:** عارض كروت النقاط (`#point-card-viewer` مع أقصى سطوع)، عارض الصور المكبّرة (`#img-lightbox`)، ماسح الباركود الحي (`#live-scanner-overlay` بـ `BarcodeDetector` + `zxing.min.js`)، والـ Modal الموحد.
- **بناء الويب وإصدار الـ APK:** `scripts/build-clean-web.mjs` يجمع `assets/www/` في `DesktopApp.html`؛ `scripts/release-android-apk.mjs` يبني ويوقّع ويرفع الـ APK لـ Google Drive ويحتفظ بآخر نسختين فقط.

---

## 7. بوت تليجرام

- **آلية العمل:** **Webhook فقط** (لا يوجد Polling). يُسجَّل عبر `Triggers.gs:setTelegramWebhook()` إلى `WEB_APP_URL?tg_secret=<TELEGRAM_WEBHOOK_SECRET>`.
- **نقطة الاستقبال (`TelegramBot.gs:doPost`):** يعيد دائماً `HtmlService.createHtmlOutput('OK')`، يتحقق من `tg_secret` بـ `constantTimeEquals_()` (إذا كان مضبوطاً)، يمنع تكرار `TG_UPD_<update_id>` لمدة 600 ثانية.
- **الأوامر النصية:** `/start`, `/menu`, `/panel`, `/help`, `/list` (لوحة التحكم حسب الدور)، `/myid` و`/id` (معرف الشات)، `/health` (فحص صحة الشاتات — أدمن فقط). في المجموعات يستجيب للأوامر أو `@totos_amazon_store_bot` أو كلمات (`القائمة`, `القائمة الرئيسية`, `لوحة التحكم`, `المشتريات`).
- **الأزرار:** يعتمد 100% على **Inline Keyboards** (لا يوجد `ReplyKeyboardMarkup`) عبر 13 بادئة `callback_data`:
  `menu:`, `sf:` (فلترة المتجر)، `sm:` (ذاكرة المتجر)، `os:` (اقتراحات التشغيل)، `adm_st:` (إدارة المتاجر)، `wh:` (المخزن)، `ops_q:` (مراجعة سريعة)، `ops_n:` (ملاحظات التشغيل)، `ops:` (قرارات الطلب)، `bq:`/`buy:` (تأكيد شراء)، `undo:` (تراجع)، `photo:`/`hidephoto:` (تكبير/إخفاء الصورة).
- **مسارات المحادثات متعددة الخطوات:**
  1. **تقفيل جولة المشتريات (`RUNNER_ROUND_<chatId>`):** `menu:close_round_start` → إرسال صور الريسيتات (والمبلغ في الكابشن أو برسالة نصية تالية) → `menu:close_round_finish`.
  2. **شحن العهدة (`AWAIT_CUSTODY_<chatId>` + `ADMIN_TOPUP_<chatId>`):** اختيار/كتابة المبلغ → اختيار طريقة التحويل → إرسال صورة الإثبات أو تخطيها (مع دعم إرفاق متأخر عبر `menu:topup_attach_proof`).
  3. **رفع QR فتح الله (`AWAIT_FATHALLA_QR_<chatId>`):** `menu:loyalty_set_qr` → إرسال الصورة.
  4. **ملاحظة تشغيل (`AWAIT_OPS_NOTE_<chatId>`):** `ops_n:open:<row>` → اختيار جاهز أو نص حر.
  5. **اقتراح متاجر متعدد (`OPS_SUGG_DRAFT_<chatId>_<ASIN>`):** `os:open` → اختيار متجر وفروع → `os:ok`.
  6. **إضافة متجر/فرع (`AWAIT_ADM_ST_<chatId>`):** `adm_st:add_s` أو `adm_st:add_b` → نص.
  7. **بحث المخزن (`AWAIT_WH_LOOKUP_<chatId>`):** `wh:lookup_prompt` → باركود/ASIN/اسم → أزرار `IN`/`OUT`.

---

## 8. الربط بين الأجزاء (Endpoints وتدفق البيانات)

### 8.1 شكل الطلب والرد الموحد (`ContractUtils.gs`, `core/contracts.js`)
- **الطلب (POST JSON إلى `?api=mobile` في Core، أو POST JSON مباشر لـ Master Hub):**
  ```json
  { "token": "<MOBILE_API_TOKEN>", "sessionToken": "TS_...", "action": "<action_name>", "payload": { "opId": "..." }, "requestId": "..." }
  ```
- **الرد الموحد (`apiVersion: 2026.1`, `schemaVersion: 1.0`):**
  ```json
  { "success": true, "message": "...", "data": {}, "serverMs": 42, "meta": { "apiVersion": "2026.1", "schemaVersion": "1.0", "division": "totos_amazon_store", "requestId": "...", "isolated": true } }
  ```
- **إجمالي الـ Endpoints:**
  - **Core Server (`MobileApi.gs`):** 78+ إجراء (`ping`, 6 مصادقة، 12 عام/ملف شخصي/إشعارات/ملفات، 24 أدمن، 7 تشغيل، 8 مشتريات، 9 استلام، 14 مخزن، 11 نظام 2027 وPickUp).
  - **Master Hub (`HubRouter.gs`):** 5 إجراءات `doGet` إدارية + 53 إجراء `doPost` (3 خدمة ذاتية HR، 10 أدمن HR، 19 Scooter، 9 Property، 7 Lodge، 3 صحة/ping/FCM).

### 8.2 مخطط تدفق البيانات

```mermaid
flowchart LR
  Android["Android APK (WebView + KeyStore + FCM + WorkManager)"] -->|"HTTPS POST (TotosHttpClient)"| Core["Core Server (Apps Script)"]
  Web["Desktop Web App (DesktopApp.html)"] -->|"google.script.run (mobileApiBridge)"| Core
  TG["Telegram Bot Users"] -->|"Webhook POST (?tg_secret)"| Core
  Android -->|"HTTPS POST (apiCallUrl)"| Hub["Master Hub (Apps Script)"]
  Web -->|"fetch POST"| Hub
  Hub -->|"auth_validate_session + audit_ingest_event"| Core
  Core -->|"GmailApp / Gmail v1"| Gmail["Gmail (totos.group.server)"]
  Core -->|"SpreadsheetApp / DriveApp"| CoreDB["Core Sheets (Amazon Store + Warehouse + Mgmt 2027 + Audit) & Drive"]
  Hub -->|"SpreadsheetApp / DriveApp"| HubDB["Hub Sheets (HR + Scooter + Property + Lodge) & Drive"]
  Core -->|"FCM v1 RS256 JWT"| FCM["Firebase Cloud Messaging"]
  FCM -->|"Push / silent_sync"| Android
```

---

## 9. الخدمات الخارجية والحسابات والمفاتيح المطلوبة

| الخدمة | الاستخدام | الحساب / أسماء المفاتيح المطلوبة (الأسماء فقط) |
|---|---|---|
| **Google Workspace (Sheets / Drive / Gmail / Apps Script / LanguageApp)** | استضافة الخادمين وقواعد البيانات والملفات وسحب الإيميلات والـ OTP | `totos.group.server@gmail.com` + `Gmail API v1` (Advanced Service في Core) |
| **Telegram Bot API** | إشعارات التشغيل والمشتريات والعهدة والـ Webhook | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ADMIN_CHAT_ID`, `OPS_CHAT_ID`, `RUNNER_CHAT_ID` |
| **Firebase Cloud Messaging (FCM v1)** | إشعارات الأندرويد الفورية والمزامنة الصامتة | `FCM_SERVICE_ACCOUNT_JSON` (سيرفر) + `google-services.json` (أندرويد) |
| **Google OAuth 2.0 (`tokeninfo`)** | تسجيل الدخول بحساب Google في الأندرويد | `GOOGLE_OAUTH_CLIENT_ID` (سيرفر) + `GOOGLE_WEB_CLIENT_ID` (أندرويد `BuildConfig`) |
| **Amazon Egypt (`amazon.eg` + `images-eu.ssl-images-amazon.com`)** | جلب عناوين وصور المنتجات بالـ ASIN | لا يتطلب مفاتيح (HTTP fetch مع User-Agent) |
| **Open-Meteo API** | طقس مصر/الإسكندرية على الشاشة الرئيسية | لا يتطلب مفاتيح (API عام) |
| **Android Signing & API Gate** | توقيع الـ APK وبوابة الـ API | `TOTOS_API_TOKEN` / `MOBILE_API_TOKEN` / `MOBILE_API_TOKEN_PREVIOUS` / `CORE_API_TOKEN` / `APP_AUTH_PEPPER` / `totos-release.jks` / `keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`) |
| **GitHub** | مستودع الكود (`TotosGroupEgypt/totos-clean-2027`) | حساب `TotosGroupEgypt` |

---

## 10. المشاكل المكتشفة (أخطاء، كود ميت/مكرر، ثغرات أمنية، وتشابكات)

### 10.1 أخطاء فعلية (Bugs)
1. **تعطل `CellImage` في شيت `Totos_Amazon_Store_DB_Clean` (`GmailParser.gs:1289-1417`):** `writeCellImagesSafely_` ينجح في سحب الصور (`blobs=17`) لكن Google Sheets يرمي `Service Spreadsheets failed while accessing document` عند كتابة `CellImage` على `1_Orders_Intake` و`2_Shopping_List` عبر كل المستويات.
2. **تعطل فحص الباركود ومنع التكرار في المشتريات (`AppAuthEngine.gs:1469,1487,1718`):** يقرأ `maps.barcodesByCode` و`maps.recipesBySku` غير الموجودين في ناتج `readWarehouseMaps_()` (`WarehouseEngine.gs:514`)، مما يجعل `proc_verify_barcode` لا يطابق أبداً و`proc_link_product_barcode` يكرر الصفوف.
3. **الفرق المخصصة لا تُقرأ بعد حفظها (`AppAuthEngine.gs:103` vs `Config.gs:531`):** `getCustomTeams_` يقرأ `getSystemConfig_().CUSTOM_TEAMS_JSON` لكن `getSystemConfig_` لا يُدرج هذا المفتاح في قالبه الثابت.
4. **كاش جلسة المستخدم لا يعمل أبداً (`AppAuthEngine.gs:728` vs `439`):** `validateAppSession_` يتحقق من `sess.cachedUser.status === 'نشط'` بينما `buildPublicUserObj_` لا يتضمن حقل `status`، فيقرأ شيت `9_App_Users` كاملاً مع كل طلب!
5. **صلاحيات ناقصة من `APP_PERM_KEYS` (`AppAuthEngine.gs:14-34`):** `mgmt2027` و`div_property`/`property_*` و`div_lodge`/`lodge_*` تُحذف تلقائياً عند حفظ صلاحيات أي مستخدم غير أدمن.
6. **دوال غير موجودة تُستدعى تحت `typeof`:** `getWarehouseIntegrationMode_` (`MobileApi.gs:374` — يرجّع `'STANDALONE'` دائماً للواجهة)، `fetchAmazonProductImage` (`MobileApi.gs:1214`)، و`getAmazonProductImageUrl` (`AppAuthEngine.gs:1194`, `ReceivingEngine.gs:458`, `ShoppingEngine.gs:440`).
7. **تعطل رفع صور كروت النقاط في الواجهة (`components/point-cards.js:280`):** يستدعي دالة غير موجودة `pickNativeOrWebImages` بدلاً من `pickNativeImages`.
8. **أخطاء واجهة صغيرة:** أيقونة `#ico-refresh` غير موجودة في `index.html:850,857` (الصحيح `#ico-refresh-cw`)؛ `drawer.js:494,501` يستدعي `global.toast` بدلاً من `showToast`؛ `router.js:153` يفحص `in_stock` بدلاً من `instock`؛ `refreshCurrentPage` في `app-core.js` لا يحدّث `property_*` أو `lodge_*`.
9. **أخطاء إعدادات وشيتات:**
   - `Setup.gs:928` (`setupUnifiedCoreServer`) يكتب `CONFIG.SPREADSHEET_ID` الفارغ فوق `ACTIVE_SPREADSHEET_ID` (يعطل النظام لو تم تشغيله!).
   - `GmailLifecycleEngine.gs:573` خطأ إملائي `'مطلوب للشراء'` بدلاً من `'مطلوب شراء'`.
   - `Setup.gs:135` يحذف `تم الاستلام بالمخزن` من قائمة التحقق الصارمة لـ `1_Orders_Intake`.
   - `TelegramCustody.gs:61` و`Setup.gs:519` و`CustodyEngine.gs:973` تستخدم طرق دفع قديمة (`InstaPay`, `محفظة كاش`, `كاش يدوي`) بدلاً من القيم الأربع المعتمدة.
   - `TelegramRoles.gs:357` يقارن رابط الـ Webhook (الذي يحتوي `?tg_secret=...`) بـ `WEB_APP_URL` فيعطي تحذير تعارض كاذب دائماً.
   - `WarehouseEngine.gs:263` يحمل معرّف الشيت القديم `LEGACY_SPREADSHEET_ID`.
   - `TelegramOps.gs:771` يقرأ العمود G بـ `getFormula()` بدلاً من `extractImageUrlFromCell_()`.

### 10.2 كود ميت ومكرر وإصدارات قديمة
- **سكربتات قديمة معطلة:** `scripts/build-web-app.mjs` و`scripts/auto-deploy.mjs` يشيران لمسار `totos-android/` وDeployment ID قديم وملفات HTML محذوفة.
- **كود ميت في الواجهة:** `renderAdminRolesMatrix()` (`modules.js:951`) تستهدف `#adm-roles-matrix-wrap` المحذوف.
- **أرقام إصدارات قديمة ثابتة في الكود:** `MainActivity.java:1188` يرجع `"1.3.1"` بدلاً من `BuildConfig.VERSION_NAME`؛ و`index.html`/`web-shim.js`/`api-client.js` بها `1.3.0`/`1.3.8`/`5.5.0`.
- **تكرار روابط النشر وكود التشفير:** رابط Core مكرر في 4 ملفات؛ رابط Hub مكرر في ملفين؛ فك تشفير KeyStore مكرر بين `MainActivity.java` و`TotosSyncWorker.kt`؛ و`modules/hr.js` يتجاوز `apiClient`.

### 10.3 ثغرات وملاحظات أمنية
1. **المستخدمون الموقوفون ما زالوا يستلمون إشعارات FCM (`NotificationEngine.gs:42`):** يفحص `user.active === false` بينما المستخدم يحتوي `status: 'موقوف'`.
2. **مشاركة ملفات حساسة علنياً (`ANYONE_WITH_LINK`):** `HubConfig.gs:371` (`hubSaveBase64ToDrive_`) يشارك مستندات الموظفين والرواتب والعهد ورخص السكوتر برابط عام؛ وكذلك `CustodyEngine.gs` و`ReceivingEngine.gs` و`AppAuthEngine.gs:830`.
3. **فتح صلاحيات تليجرام تلقائياً عند فراغ الإعدادات (`TelegramRoles.gs:58`, `TelegramBot.gs:33`):** إذا كانت الـ 3 Chat IDs فارغة يحصل أي شات على صلاحية `ADMIN`، وإذا كان `TELEGRAM_WEBHOOK_SECRET` فارغاً يُتخطى التحقق.
4. **بروكسي الصور في الأندرويد (`MainActivity.java:245`):** يقبل أي رابط `http/https` مع تحويلات تلقائية دون قائمة نطاقات مسموحة؛ و`apiCall` (`MainActivity.java:1195`) لا يستدعي `isTrustedWebViewOrigin()` بعكس `apiCallUrl`.
5. **تخزين كلمة المرور نصياً على الويب (`web-shim.js:203`):** خيار «تذكر بيانات الدخول» يحفظها كنص عادي في `localStorage` على الويب (على الأندرويد مشفرة في KeyStore).
6. **تطبيق الأندرويد غير مصغّر (`minifyEnabled false` في `app/build.gradle`)** و`MIXED_CONTENT_COMPATIBILITY_MODE` مفعّل في `MainActivity.java:175`.
7. **دوال عامة بدون حماية في Core Server و`===` في `HubRouter.gs:16`:** عدة دوال إعداد/صيانة عامة بدون `assertSheetEditorAccess_()`، وفحص التوكن في `HubRouter.gs:doGet` لا يستخدم مقارنة ثابتة الزمن.

### 10.4 الأجزاء المتشابكة (Tight Coupling)
1. **تطبيق الأندرويد/الويب متشابك مباشرة مع ملفات بوت تليجرام:** `doPost` الرئيسي داخل `TelegramBot.gs`؛ وقرارات التطبيق (`ops_decide`, `ops_add_note`, `mark_purchased`, `undo_purchase`) تستدعي دوال داخل `TelegramOps.gs` و`TelegramRunner.gs`.
2. **معادلات عابرة للتبويبات في Management 2027:** عمود N في `➖ Deduction` يعتمد على `INDEX/MATCH` مباشرة ضد `↩️ Returns Manger`، ودالة الترتيب تعتمد على `getDisplayValues()` لهذه المعادلات.
3. **تبعية Master Hub على Core Server:** كل جلسة جديدة في Hub تتطلب اتصال HTTP بـ Core (`auth_validate_session`)، وأي تغيير في عقد الجلسة يوقف HR وScooter وProperty وLodge.

---

## 11. يحتاج تأكيد (أسئلة للمستخدم قبل إعادة البناء)

لم يتم تخمين أي من النقاط التالية لعدم إمكانية التحقق منها من ملفات الكود وحدها:

1. **مشاريع Apps Script القديمة على `totos.group.server@gmail.com`:** يظهر في الحساب 4 مشاريع (`1FT6MrTzWF_...` Core Clean، `1KorgP17Lj...` Hub Clean، بالإضافة إلى مشروعين قديمين `19WejVKXhY...` و`1KBP5kNFKV...`). هل المشروعان القديمان متوقفان تماماً وبدون Triggers نشطة؟
2. **قيم `ScriptProperties` الحية وحالة التفعيل:** لا يمكن رؤية القيم الحية لـ `ScriptProperties` من الكود. هل `FCM_SERVICE_ACCOUNT_JSON` و`GOOGLE_OAUTH_CLIENT_ID` و`TELEGRAM_WEBHOOK_SECRET` و`CORE_API_TOKEN` مضبوطة حالياً على السيرفرين؟ وهل نطاق Gmail API v1 مفعّل للحذف النهائي؟ *(لتوفير الأسماء المفعّلة بدون قيم: يمكنك فتح Project Settings في Apps Script ومشاركة قائمة الأسماء الموجودة فقط).*
3. **نطاق إعادة البناء (القطاعات النشطة):** هل إعادة البناء ستشمل جميع القطاعات (Amazon Store + Management 2027 + Warehouse + HR + Scooter + Property + Lodge + Telegram Bot) أم نركز على نواة محددة أولاً ثم نضيف الباقي؟
4. **معيار الخصوصية للملفات المرفوعة:** هل تريد جعل جميع الريسيتات ومستندات الموظفين والرخص `PRIVATE` بالكامل (وتُعرض عبر السيرفر فقط)، بينما تبقى صور الأفاتار وكروت الولاء فقط عامة؟
5. **المسئول الافتراضي لمهام Safe-T والمرتجعات:** الاسم `'Mohamed'` مكتوب ثابتاً في `Management2027Engine.gs`. هل نبقيه أم نجعله إعداداً قابلاً للتعديل من لوحة الإدارة؟
6. **طريقة عرض صور المنتجات في Google Sheets:** نظراً لأن `SpreadsheetApp.newCellImage()` يواجه خطأ Google Sheets الداخلي `Service Spreadsheets failed` على هذا الشيت، في النظام الجديد هل تفضل: (أ) عرض الصور في التطبيق والويب فقط وترك الشيت خفيفاً بروابط فقط، أم (ب) استخدام `=IMAGE(...)` برابط Drive أو إعادة إنشاء الشيت من الصفر؟
7. **قاعدة البيانات في إعادة البناء:** هل تريد في النظام الجديد الاستمرار على **Google Sheets + Apps Script** بهيكل أنظف وأبسط، أم الانتقال إلى قاعدة بيانات حقيقية (مثل **Firestore / PostgreSQL + Cloud Run / Node.js**) مع مزامنة اختيارية مع Google Sheets؟

---

## 12. الملفات التي تم فحصها والتي لم يتم فحصها

### 12.1 الملفات التي تم فحصها بالكامل (110 ملفاً)
- **توثيق المشروع:** `PROJECT_STATE.md`, `README.md`, `GEMINI.md`.
- **Core Server (`backends/core-server/` — 32 ملفاً):** `appsscript.json`, `.clasp.json`, `CustodyUploadDialog.html`, `AppAuthEngine.gs`, `AuditLogEngine.gs`, `BackgroundQueue.gs`, `CleanProvisioner.gs`, `Config.gs`, `ContractUtils.gs`, `CustodyEngine.gs`, `GmailLifecycleEngine.gs`, `GmailParser.gs`, `LoyaltyEngine.gs`, `Management2027Engine.gs`, `MobileApi.gs`, `NotificationEngine.gs`, `ReceivingEngine.gs`, `SecurityUtils.gs`, `Setup.gs`, `ShoppingEngine.gs`, `StoresEngine.gs`, `TelegramApi.gs`, `TelegramBot.gs`, `TelegramCustody.gs`, `TelegramLoyalty.gs`, `TelegramOps.gs`, `TelegramRoles.gs`, `TelegramRunner.gs`, `TelegramWarehouse.gs`, `Triggers.gs`, `WarehouseEngine.gs`, `WebAppController.gs`.
- **Master Hub & Template (`backends/master-hub/` و`backends/division-template/` — 10 ملفات):** `appsscript.json`, `.clasp.json`, `HrEngine.gs`, `HubConfig.gs`, `HubRouter.gs`, `HubSetup.gs`, `LodgeEngine.gs`, `PropertyEngine.gs`, `ScooterEngine.gs`, `DivisionAppsScriptTemplate.gs`.
- **Android Native (`frontend-android/` — 14 ملفاً):** `build.gradle`, `settings.gradle`, `gradle.properties`, `app/build.gradle`, `app/src/main/AndroidManifest.xml`, وجميع الـ 9 ملفات Java/Kotlin في `app/src/main/java/com/totosgroup/app/`.
- **الواجهة الهجينة (`assets/www/` — 40 ملفاً):** `index.html`, `fonts.css`, `theme.css`, `components.css`, `adminator.css`, `i18n/i18n.js`, جميع ملفات `core/` (10), `components/` (3), `modules/` (11), وملفات JS في `divisions/` (10).
- **سكربتات البناء والنشر (`scripts/` — 4 ملفات):** `build-clean-web.mjs`, `build-web-app.mjs`, `auto-deploy.mjs`, `release-android-apk.mjs`.

### 12.2 الملفات التي لم يتم فحصها (والسبب)
- **ملفات أسرار ومفاتيح (لم تُقرأ عمداً حفاظاً على الأمان):** `frontend-android/local.properties`, `frontend-android/totos-release.jks`, `frontend-android/app/google-services.json` (وملف `keystore.properties` غير موجود بالمستودع).
- **ملفات ناتجة تلقائياً أو مكتبات مصغّرة أو ثنائيات:** `backends/core-server/DesktopApp.html` (ناتج بناء تلقائي من `assets/www/` التي تم فحصها بالكامل)، `assets/www/zxing.min.js` (مكتبة ZXing مصغّرة)، `assets/www/logo.png`, `assets/www/fonts/totos-font-{1..12}.woff2`, وأيقونات وموارد `res/mipmap-*` و`res/values/{colors,strings,styles}.xml`.
- **ملفات توثيق فرعية غير تنفيذية:** `assets/www/divisions/{CONTRACTS.md, README_ADD_DIVISION.md, totos_lodge/README.md, totos_property/README.md, totos_scooter/README.md}` و`.claspignore` و`.gitignore`.
- **الملفات القديمة خارج المستودع النشط (`/home/antigravity/*.gs` و`*.html`) ومشاريع Apps Script القديمة (`19WejVKXhY...`, `1KBP5kNFKV...`):** لم تُفحص لكونها قديمة وخارج نطاق الكود النشط `totos-clean-2027/`.
