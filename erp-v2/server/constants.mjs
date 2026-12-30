export const FOUNDER_EMAIL = 'totos.group.egypt@gmail.com';

export const USER_STATUSES = ['نشط', 'موقوف'];

export const ORDER_STATUSES = [
  'قيد المراجعة',
  'متوفر بالمخزن',
  'مطلوب شراء',
  'تم الشراء',
  'تم الاستلام بالمخزن',
  'ملغي',
];

export const OPS_DECISION_STATUSES = [
  'قيد المراجعة',
  'متوفر بالمخزن',
  'مطلوب شراء',
  'ملغي',
];

export const PAYMENT_METHODS = [
  'تحويل بنكي',
  'انستا باي',
  'فودافون كاش',
  'نقدي',
];

export const CUSTODY_STATUSES = [
  'مفتوحة / جارية',
  'تمت التسوية',
];

export const ALLOWED_RECEIPT_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

export const PERMISSION_CATALOG = [
  // الإدارة والموارد
  { key: 'admin', label: 'الإدارة العامة والصلاحيات', group: 'الإدارة والموارد' },
  { key: 'hr', label: 'الموارد البشرية', group: 'الإدارة والموارد' },

  // متجر أمازون
  { key: 'div_amazon_store', label: 'دخول قطاع متجر أمازون', group: 'متجر أمازون' },
  { key: 'ops', label: 'قرارات التشغيل', group: 'متجر أمازون' },
  { key: 'ops_notes', label: 'ملاحظات التشغيل واقتراح المتاجر', group: 'متجر أمازون' },
  { key: 'procurement', label: 'قائمة المشتريات', group: 'متجر أمازون' },
  { key: 'proc_visa', label: 'تقفيل جولات الفيزا والريسيتات', group: 'متجر أمازون' },
  { key: 'proc_custody', label: 'إدارة العهدة النقدية', group: 'متجر أمازون' },
  { key: 'proc_loyalty', label: 'كروت النقاط والولاء', group: 'متجر أمازون' },
  { key: 'proc_scanner', label: 'ماسح الباركود للمشتريات', group: 'متجر أمازون' },
  { key: 'receiving', label: 'الاستلام الصباحي ومطابقة الريسيتات', group: 'متجر أمازون' },

  // المخزن والمتابعة 2027 (fixes legacy SYSTEM_SPEC §10 missing mgmt2027 key)
  { key: 'warehouse', label: 'إدارة المخزن والأرصدة والرفوف', group: 'المخزن والمتابعة' },
  { key: 'wh_returns', label: 'مرتجعات المخزن', group: 'المخزن والمتابعة' },
  { key: 'mgmt2027', label: 'المتابعة (Task Calendar / PickUp / Safe-T)', group: 'المخزن والمتابعة' },

  // أسطول السكوتر
  { key: 'div_scooter', label: 'دخول قطاع الأسطول', group: 'الأسطول' },
  { key: 'scooter_fleet', label: 'إدارة مركبات الأسطول', group: 'الأسطول' },
  { key: 'scooter_fuel', label: 'سجلات البنزين والعداد', group: 'الأسطول' },
  { key: 'scooter_maintenance', label: 'الصيانة وتغيير الزيت', group: 'الأسطول' },
  { key: 'scooter_licenses', label: 'التراخيص والتأمين', group: 'الأسطول' },
  { key: 'scooter_settings', label: 'إعدادات الأسطول', group: 'الأسطول' },

  // العقارات والضيافة (fixes legacy SYSTEM_SPEC §10 missing property/lodge keys)
  { key: 'div_property', label: 'دخول قطاع العقارات', group: 'العقارات والضيافة' },
  { key: 'property_manage', label: 'إدارة الوحدات والعقود والإيجارات', group: 'العقارات والضيافة' },
  { key: 'property_docs', label: 'مستندات العقارات الخاصة', group: 'العقارات والضيافة' },
  { key: 'div_lodge', label: 'دخول قطاع الضيافة', group: 'العقارات والضيافة' },
  { key: 'lodge_manage', label: 'إدارة الوحدات والحجوزات', group: 'العقارات والضيافة' },
  { key: 'lodge_expenses', label: 'مصروفات الضيافة', group: 'العقارات والضيافة' },
];

export const ALL_PERMISSION_KEYS = PERMISSION_CATALOG.map((p) => p.key);

export const DEFAULT_ROLES = [
  {
    code: 'ADMIN',
    name: 'الإدارة العامة',
    division: 'totos_corporate',
    permissions: [...ALL_PERMISSION_KEYS],
    isSystem: true,
  },
  {
    code: 'OPS',
    name: 'فريق التشغيل',
    division: 'totos_amazon_store',
    permissions: [
      'div_amazon_store',
      'ops',
      'ops_notes',
      'warehouse',
      'receiving',
      'wh_returns',
      'mgmt2027',
    ],
    isSystem: true,
  },
  {
    code: 'PURCHASE',
    name: 'فريق المشتريات',
    division: 'totos_amazon_store',
    permissions: [
      'div_amazon_store',
      'procurement',
      'proc_visa',
      'proc_custody',
      'proc_loyalty',
      'proc_scanner',
      'mgmt2027',
    ],
    isSystem: true,
  },
  {
    code: 'HR',
    name: 'الموارد البشرية',
    division: 'totos_corporate',
    permissions: ['hr'],
    isSystem: true,
  },
  {
    code: 'DRIVERS',
    name: 'فريق السائقين',
    division: 'totos_scooter',
    permissions: [
      'div_scooter',
      'scooter_fleet',
      'scooter_fuel',
      'scooter_maintenance',
      'scooter_licenses',
    ],
    isSystem: true,
  },
];

export function sanitizePermissions(list) {
  if (!Array.isArray(list)) return [];
  const valid = new Set(ALL_PERMISSION_KEYS);
  return [...new Set(list.filter((k) => typeof k === 'string' && valid.has(k)))];
}
