export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

export const PAYMENT_METHODS = ['تحويل بنكي', 'انستا باي', 'فودافون كاش', 'نقدي'];

export const STATE = {
  user: null,
  fbUser: null,
  bootstrap: null,
  division: 'totos_corporate',
  page: 'home',
  lang: localStorage.getItem('tg_lang') || 'ar',
  theme: localStorage.getItem('tg_theme') || 'light',
  mgmtTab: 'safet',
  hrTab: 'employees',
  auditDivision: '',
  returnSearch: '',
  cache: {},
};

export const NAV_ITEMS = {
  totos_corporate: [
    { id: 'home', labelAr: '🏠 الرئيسية والملخص', labelEn: '🏠 Executive Home' },
    { id: 'hr', labelAr: '👥 الموارد البشرية (HR)', labelEn: '👥 Corporate HR' },
    { id: 'admin', labelAr: '🛡️ الإدارة والصلاحيات والتدقيق', labelEn: '🛡️ Admin, RBAC & Audit' },
  ],
  totos_amazon_store: [
    { id: 'ops', labelAr: '📥 طلبات أمازون والتشغيل', labelEn: '📥 Amazon Orders & Ops' },
    { id: 'shopping', labelAr: '🛒 قائمة فريق المشتريات', labelEn: '🛒 Procurement List' },
    { id: 'custody', labelAr: '💵 العهدة والريسيتات', labelEn: '💵 Custody & Receipts' },
    { id: 'receiving', labelAr: '📦 الاستلام الصباحي', labelEn: '📦 Morning Receiving' },
    { id: 'warehouse', labelAr: '🏭 المخزن والباركود', labelEn: '🏭 Warehouse & Barcodes' },
    { id: 'pickup', labelAr: '🚚 PickUp اليومي', labelEn: '🚚 Daily PickUp' },
    { id: 'mgmt2027', labelAr: '📊 نظام الإدارة 2027', labelEn: '📊 Management 2027' },
  ],
  totos_scooter: [
    { id: 'scooter_fleet', labelAr: '🛵 الأسطول وحالة الزيت', labelEn: '🛵 Fleet & Oil Status' },
    { id: 'scooter_fuel', labelAr: '⛽ سجل البنزين والاستهلاك', labelEn: '⛽ Fuel & Consumption' },
    { id: 'scooter_maintenance', labelAr: '🔧 الصيانة وتغيير الزيت', labelEn: '🔧 Maintenance & Oil' },
    { id: 'scooter_expenses', labelAr: '💸 المصروفات الأخرى', labelEn: '💸 Other Expenses' },
    { id: 'scooter_parts', labelAr: '⚙️ كتالوج قطع الغيار', labelEn: '⚙️ Spare Parts Catalog' },
    { id: 'scooter_licenses', labelAr: '🪪 التراخيص والتأمين', labelEn: '🪪 Licenses & Insurance' },
    { id: 'scooter_settings', labelAr: '⚙️ إعدادات الأسطول', labelEn: '⚙️ Fleet Settings' },
  ],
  totos_property: [
    { id: 'property_units', labelAr: '🏢 الوحدات العقارية', labelEn: '🏢 Property Units' },
    { id: 'property_contracts', labelAr: '📝 العقود والمستأجرون', labelEn: '📝 Tenants & Contracts' },
    { id: 'property_rents', labelAr: '💰 تحصيل الإيجارات', labelEn: '💰 Rent Payments' },
    { id: 'property_docs', labelAr: '🔒 المستندات الخاصة', labelEn: '🔒 Private Documents' },
  ],
  totos_lodge: [
    { id: 'lodge_units', labelAr: '🏡 الوحدات والجاهزية', labelEn: '🏡 Units & Readiness' },
    { id: 'lodge_bookings', labelAr: '📅 الحجوزات والإقامة', labelEn: '📅 Bookings & Stays' },
    { id: 'lodge_expenses', labelAr: '🧾 مصروفات التشغيل', labelEn: '🧾 Operating Expenses' },
  ],
};
