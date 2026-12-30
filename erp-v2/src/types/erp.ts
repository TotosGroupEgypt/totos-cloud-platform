export type OrderStatus =
  | 'قيد المراجعة'
  | 'متوفر بالمخزن'
  | 'مطلوب شراء'
  | 'تم الشراء'
  | 'تم الاستلام بالمخزن'
  | 'ملغي';

export type TaskStatus = 'Open' | 'In Progress' | 'Done' | 'Cancelled';
export type TaskPriority = 'High' | 'Medium' | 'Low';
export type SheetSyncState = 'synced' | 'pending' | 'rejected';

export type UserRole = 'ADMIN' | 'OPS' | 'PURCHASE';
export type UiSimState = 'ready' | 'loading' | 'empty' | 'error';

export type ActiveRoute =
  | 'dashboard'
  | 'amazon-orders'
  | 'mobile-ops'
  | 'amazon-purchasing'
  | 'amazon-custody'
  | 'task-calendar'
  | 'admin-users'
  | 'admin-roles'
  | 'admin-audit';

export interface AmazonOrder {
  id: string;
  orderId: string;
  orderDate: string;
  asin: string;
  nameAr: string;
  nameEn: string;
  qty: number;
  purchasedQty: number;
  shipBy: string;
  status: OrderStatus;
  opsNotes: string;
  suggestedStore: string;
  warehouseStock: number;
  unitPriceEgp: number;
  imageColor: string;
  imageLabel: string;
  lastUpdated: string;
  version?: number;
  decidedBy?: string;
  decidedByName?: string;
  decidedAt?: string;
}

export interface ReviewQueueItem {
  id: string;
  messageId: string;
  subject: string;
  receivedAt: string;
  orderId: string;
  reason: string;
  reasonAr: string;
  missingFields: string[];
  extractedCount: number;
  status: 'يحتاج مراجعة' | 'تمت المراجعة';
  createdAt: string;
  reviewedBy: string;
  reviewedAt: string;
}

export interface TaskItem {
  id: string;
  sheetRecordId: string;
  title: string;
  type: 'return_followup' | 'safet_followup' | 'general';
  referenceId: string;
  dueDate: string;
  status: TaskStatus;
  assignedTo: string;
  priority: TaskPriority;
  note: string;
  updatedAt: string;
  updatedBy: string;
  sheetSync: SheetSyncState;
  sheetRejectionReason?: string;
}

export interface ActivityEvent {
  id: string;
  time: string;
  actor: string;
  role: string;
  division: string;
  summary: string;
  tone: 'success' | 'warning' | 'info' | 'danger';
}

export interface DepartmentItem {
  key: string;
  nameAr: string;
  subtitle: string;
  phase: string;
  activeInPhase0: boolean;
  targetRoute?: ActiveRoute;
  badgeCount?: number;
  accent: string;
}

// Phase 1: Users, Permissions, Settings & Immutable Audit Log
export interface PermissionDef {
  key: string;
  label: string;
  group: string;
}

export interface ErpUser {
  id: string;
  email: string;
  name: string;
  teamCode: string;
  teamName: string;
  division: string;
  status: 'نشط' | 'موقوف';
  phone: string;
  notes: string;
  customPermissions: string[] | null;
  effectivePermissions: string[];
  lastLogin: string;
  updatedAt: string;
}

export interface ErpRole {
  code: string;
  name: string;
  division: string;
  permissions: string[];
  isSystem: boolean;
  memberCount?: number;
}

export interface SystemSettings {
  defaultTaskAssignee: string;
  sheetsSyncEnabled: boolean;
  syncTargetSheets: string[];
  updatedAt: string;
  updatedBy: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  epochMs: number;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  division: string;
  action: string;
  status: string;
  summary: string;
  targetId: string;
  changes: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  } | null;
}

// Phase 2 Part 2A: Purchasing & Custody
export type PaymentMethod = 'تحويل بنكي' | 'انستا باي' | 'فودافون كاش' | 'نقدي';

export interface ShoppingListLinkedOrder {
  docId: string;
  orderId: string;
  qty: number;
  purchasedQty: number;
  remainingQty: number;
  shipBy: string;
  orderDate: string;
  version: number;
}

export interface ShoppingListItem {
  asin: string;
  nameAr: string;
  nameEn: string;
  amazonLink: string;
  imageColor: string;
  imageLabel: string;
  unitPriceEgp: number;
  suggestedStore: string;
  earliestShipBy: string;
  totalQty: number;
  purchasedQty: number;
  remainingQty: number;
  opsNotes: string;
  linkedOrderIds: string[];
  linkedOrders: ShoppingListLinkedOrder[];
}

export interface ShoppingListResponse {
  totalActiveOrders: number;
  uniqueAsins: number;
  totalRemainingQty: number;
  items: ShoppingListItem[];
}

export interface PurchaseArchiveEntry {
  id: string;
  type: 'ITEM_PURCHASE' | 'VISA-RECEIPT' | 'EXTRA_EXPENSE';
  timestamp: string;
  epochMs: number;
  custodyId: string;
  asin: string;
  productName: string;
  qty: number;
  linkedOrderIds: string[];
  roundId?: string;
  costEgp: number;
  storeName: string;
  branch: string;
  notes: string;
  receiptFileId: string;
  purchasedBy: string;
  purchasedByName: string;
  undone: boolean;
  undoneBy?: string;
  undoneByName?: string;
  undoneAt?: string;
}

export interface CustodyRecord {
  id: string;
  date: string;
  runnerName: string;
  carriedOverBalance: number;
  addedAmount: number;
  cashReceived: number;
  totalPurchases: number;
  extraExpenses: number;
  remainingBalance: number;
  status: 'مفتوحة / جارية' | 'تمت التسوية';
  notes: string;
  previousCustodyId?: string;
  closedReason?: string;
  createdAt: string;
  updatedAt: string;
  settledAt: string;
  settledBy: string;
}

export interface CustodyTopUpRecord {
  id: string;
  transferDate: string;
  custodyId: string;
  previousCustodyId: string;
  carriedOverBalance: number;
  amount: number;
  newCashReceived: number;
  method: PaymentMethod;
  proofFileId: string;
  addedBy: string;
  addedByName: string;
  notes: string;
}

export interface CustodyOverview {
  activeCustody: CustodyRecord | null;
  ledger: CustodyRecord[];
  topups: CustodyTopUpRecord[];
  purchasesArchive: PurchaseArchiveEntry[];
  paymentMethods: PaymentMethod[];
}
