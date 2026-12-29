export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

export const PAYMENT_METHODS = ['تحويل بنكي', 'انستا باي', 'فودافون كاش', 'نقدي'];

export const DIVISIONS = [
  { id: 'totos_corporate', nameAr: 'الشركة الأم', nameEn: 'Corporate HQ', icon: 'building' },
  { id: 'totos_amazon_store', nameAr: 'متجر أمازون', nameEn: 'Amazon Store', icon: 'box' },
  { id: 'totos_scooter', nameAr: 'السكوتر', nameEn: 'Scooter Fleet', icon: 'bike' },
  { id: 'totos_property', nameAr: 'العقارات', nameEn: 'Property', icon: 'building' },
  { id: 'totos_lodge', nameAr: 'الضيافة', nameEn: 'Lodge', icon: 'bed' },
];

export const STATE = {
  user: null,
  fbUser: null,
  bootstrap: null,
  division: 'totos_corporate',
  page: 'home',
  lang: localStorage.getItem('tg_lang') || 'ar',
  theme: localStorage.getItem('tg_theme') || 'dark',
  sidebarCollapsed: localStorage.getItem('tg_sb_col') === '1',
  opsFilter: 'قيد المراجعة',
  opsSearch: '',
  mgmtTab: 'safet',
  hrTab: 'employees',
  auditDivision: '',
  returnSearch: '',
  cache: {},
};

export const NAV_ITEMS = {
  totos_corporate: [
    { id: 'home', icon: 'home', labelAr: 'الرئيسية والملخص', labelEn: 'Executive Home', shortAr: 'الرئيسية', shortEn: 'Home' },
    { id: 'hr', icon: 'users', labelAr: 'الموارد البشرية (HR)', labelEn: 'Corporate HR', shortAr: 'الموارد', shortEn: 'HR' },
    { id: 'admin', icon: 'shield', labelAr: 'الإدارة والصلاحيات والتدقيق', labelEn: 'Admin, RBAC & Audit', shortAr: 'الإدارة', shortEn: 'Admin' },
  ],
  totos_amazon_store: [
    { id: 'ops', icon: 'inbox', labelAr: 'طلبات أمازون والتشغيل', labelEn: 'Amazon Orders & Ops', shortAr: 'الطلبات', shortEn: 'Orders', badgeKey: 'pendingOrders' },
    { id: 'shopping', icon: 'cart', labelAr: 'قائمة فريق المشتريات', labelEn: 'Procurement List', shortAr: 'المشتريات', shortEn: 'Buy', badgeKey: 'purchaseNeeded' },
    { id: 'custody', icon: 'wallet', labelAr: 'العهدة والريسيتات', labelEn: 'Custody & Receipts', shortAr: 'العهدة', shortEn: 'Custody' },
    { id: 'receiving', icon: 'checkBox', labelAr: 'الاستلام الصباحي', labelEn: 'Morning Receiving', shortAr: 'الاستلام', shortEn: 'Receive', badgeKey: 'awaitingReceiving' },
    { id: 'warehouse', icon: 'warehouse', labelAr: 'المخزن والباركود', labelEn: 'Warehouse & Barcodes', shortAr: 'المخزن', shortEn: 'Stock' },
    { id: 'pickup', icon: 'truck', labelAr: 'PickUp اليومي', labelEn: 'Daily PickUp', shortAr: 'PickUp', shortEn: 'PickUp' },
    { id: 'mgmt2027', icon: 'chart', labelAr: 'نظام الإدارة 2027', labelEn: 'Management 2027', shortAr: '2027', shortEn: '2027' },
  ],
  totos_scooter: [
    { id: 'scooter_fleet', icon: 'bike', labelAr: 'الأسطول وحالة الزيت', labelEn: 'Fleet & Oil Status', shortAr: 'الأسطول', shortEn: 'Fleet' },
    { id: 'scooter_fuel', icon: 'fuel', labelAr: 'سجل البنزين والاستهلاك', labelEn: 'Fuel & Consumption', shortAr: 'البنزين', shortEn: 'Fuel' },
    { id: 'scooter_maintenance', icon: 'wrench', labelAr: 'الصيانة وتغيير الزيت', labelEn: 'Maintenance & Oil', shortAr: 'الصيانة', shortEn: 'Maint' },
    { id: 'scooter_expenses', icon: 'receipt', labelAr: 'المصروفات الأخرى', labelEn: 'Other Expenses', shortAr: 'المصروفات', shortEn: 'Exp' },
    { id: 'scooter_parts', icon: 'cog', labelAr: 'كتالوج قطع الغيار', labelEn: 'Spare Parts Catalog', shortAr: 'القطع', shortEn: 'Parts' },
    { id: 'scooter_licenses', icon: 'idCard', labelAr: 'التراخيص والتأمين', labelEn: 'Licenses & Insurance', shortAr: 'التراخيص', shortEn: 'Docs' },
    { id: 'scooter_settings', icon: 'cog', labelAr: 'إعدادات الأسطول', labelEn: 'Fleet Settings', shortAr: 'الإعدادات', shortEn: 'Settings' },
  ],
  totos_property: [
    { id: 'property_units', icon: 'building', labelAr: 'الوحدات العقارية', labelEn: 'Property Units', shortAr: 'الوحدات', shortEn: 'Units' },
    { id: 'property_contracts', icon: 'fileText', labelAr: 'العقود والمستأجرون', labelEn: 'Tenants & Contracts', shortAr: 'العقود', shortEn: 'Contracts' },
    { id: 'property_rents', icon: 'wallet', labelAr: 'تحصيل الإيجارات', labelEn: 'Rent Payments', shortAr: 'الإيجارات', shortEn: 'Rents' },
    { id: 'property_docs', icon: 'lock', labelAr: 'المستندات الخاصة', labelEn: 'Private Documents', shortAr: 'المستندات', shortEn: 'Docs' },
  ],
  totos_lodge: [
    { id: 'lodge_units', icon: 'bed', labelAr: 'الوحدات والجاهزية', labelEn: 'Units & Readiness', shortAr: 'الوحدات', shortEn: 'Units' },
    { id: 'lodge_bookings', icon: 'calendar', labelAr: 'الحجوزات والإقامة', labelEn: 'Bookings & Stays', shortAr: 'الحجوزات', shortEn: 'Bookings' },
    { id: 'lodge_expenses', icon: 'receipt', labelAr: 'مصروفات التشغيل', labelEn: 'Operating Expenses', shortAr: 'المصروفات', shortEn: 'Expenses' },
  ],
};
