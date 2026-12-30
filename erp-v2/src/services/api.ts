import {
  AmazonOrder,
  AuditLogEntry,
  ErpRole,
  ErpUser,
  OrderStatus,
  PermissionDef,
  ReviewQueueItem,
  SystemSettings,
} from '../types/erp';
import { getApiBaseUrl, getCurrentIdToken } from './firebaseClient';

export class ApiError extends Error {
  status: number;
  conflict: boolean;
  data?: unknown;

  constructor(message: string, status: number, conflict = false, data?: unknown) {
    super(message);
    this.status = status;
    this.conflict = conflict;
    this.data = data;
  }
}

async function request<T>(
  path: string,
  opts: { method?: string; body?: unknown } = {}
): Promise<T> {
  const token = await getCurrentIdToken();
  const base = getApiBaseUrl();
  const res = await fetch(`${base}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });

  const payload = await res.json().catch(() => ({
    success: false,
    message: 'تعذّر قراءة رد الخادم',
  }));

  if (!res.ok || !payload.success) {
    throw new ApiError(
      payload.message || `خطأ في الطلب (${res.status})`,
      res.status,
      Boolean(payload.conflict),
      payload.data
    );
  }
  return payload.data as T;
}

export const erpApi = {
  getMe: () =>
    request<{
      user: ErpUser;
      settings: SystemSettings;
      permissionCatalog: PermissionDef[];
    }>('/api/me'),

  listUsers: () => request<{ users: ErpUser[] }>('/api/admin/users'),

  createUser: (body: {
    email: string;
    name: string;
    teamCode: string;
    status: 'نشط' | 'موقوف';
    phone?: string;
    notes?: string;
    password?: string;
    customPermissions?: string[] | null;
  }) => request<{ user: ErpUser }>('/api/admin/users', { method: 'POST', body }),

  updateUser: (
    id: string,
    body: {
      name?: string;
      teamCode?: string;
      status?: 'نشط' | 'موقوف';
      phone?: string;
      notes?: string;
      customPermissions?: string[] | null;
    }
  ) =>
    request<{ user: ErpUser }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
    }),

  listRoles: () =>
    request<{ roles: ErpRole[]; permissionCatalog: PermissionDef[] }>('/api/admin/roles'),

  updateRole: (code: string, body: { name?: string; permissions: string[] }) =>
    request<{ role: ErpRole }>(`/api/admin/roles/${encodeURIComponent(code)}`, {
      method: 'PUT',
      body,
    }),

  updateSettings: (body: { defaultTaskAssignee?: string; sheetsSyncEnabled?: boolean }) =>
    request<{ settings: SystemSettings }>('/api/admin/settings', {
      method: 'PATCH',
      body,
    }),

  listAudit: (filters: { q?: string; status?: string; division?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.status && filters.status !== 'ALL') params.set('status', filters.status);
    if (filters.division && filters.division !== 'ALL') params.set('division', filters.division);
    const qs = params.toString();
    return request<{ logs: AuditLogEntry[]; total: number }>(
      `/api/admin/audit${qs ? `?${qs}` : ''}`
    );
  },

  // Phase 2 Part 1: Amazon Orders & Ops Decisions
  listOrders: () => request<{ orders: AmazonOrder[]; total: number }>('/api/amazon/orders'),

  ingestSampleOrders: () =>
    request<{
      emailsScanned: number;
      needsReviewCount: number;
      itemsExtracted: number;
      created: number;
      duplicatesSkipped: number;
      orders: AmazonOrder[];
      reviewQueue: ReviewQueueItem[];
    }>('/api/amazon/orders/ingest-samples', { method: 'POST', body: {} }),

  listReviewQueue: () =>
    request<{ items: ReviewQueueItem[]; total: number }>('/api/amazon/orders/review-queue'),

  resolveReviewQueueItem: (id: string) =>
    request<{ item: ReviewQueueItem }>(
      `/api/amazon/orders/review-queue/${encodeURIComponent(id)}/resolve`,
      { method: 'POST', body: {} }
    ),

  decideOrder: (
    id: string,
    body: {
      decision: OrderStatus;
      expectedVersion: number;
      opsNotes?: string;
      suggestedStore?: string;
      opId: string;
    }
  ) =>
    request<{ order: AmazonOrder; duplicate: boolean }>(
      `/api/amazon/orders/${encodeURIComponent(id)}/decision`,
      { method: 'POST', body }
    ),

  undoOrderDecision: (
    id: string,
    body: {
      targetStatus: OrderStatus;
      expectedVersion: number;
      opId: string;
      reason?: string;
    }
  ) =>
    request<{ order: AmazonOrder; duplicate: boolean }>(
      `/api/amazon/orders/${encodeURIComponent(id)}/undo`,
      { method: 'POST', body }
    ),

  bulkDecideOrders: (body: {
    decision: OrderStatus;
    items: Array<{ id: string; expectedVersion: number; opId: string }>;
  }) =>
    request<{
      updated: AmazonOrder[];
      conflicts: Array<{ id: string; message: string; currentOrder?: AmazonOrder | null }>;
    }>('/api/amazon/orders/bulk-decision', { method: 'POST', body }),

  // Phase 2 Part 2A: Purchasing & Custody
  getShoppingList: () => request<import('../types/erp').ShoppingListResponse>('/api/purchasing/shopping-list'),

  listPurchasesArchive: (params?: { type?: string; custodyId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.type) qs.set('type', params.type);
    if (params?.custodyId) qs.set('custodyId', params.custodyId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ items: import('../types/erp').PurchaseArchiveEntry[]; total: number }>(
      `/api/purchasing/archive${suffix}`
    );
  },

  confirmPurchase: (body: {
    asin: string;
    qty: number;
    storeName?: string;
    branch?: string;
    notes?: string;
    opId: string;
  }) =>
    request<{
      purchase: import('../types/erp').PurchaseArchiveEntry;
      updatedOrders: AmazonOrder[];
      duplicate: boolean;
    }>('/api/purchasing/buy', { method: 'POST', body }),

  undoPurchase: (body: { purchaseId: string; opId: string }) =>
    request<{ purchase: import('../types/erp').PurchaseArchiveEntry; duplicate: boolean }>(
      '/api/purchasing/undo',
      { method: 'POST', body }
    ),

  submitVisaRound: (body: {
    opId: string;
    receipts: Array<{
      amount: number;
      storeName?: string;
      branch?: string;
      notes?: string;
      imageBase64?: string;
      mimeType?: string;
      fileName?: string;
    }>;
  }) =>
    request<{
      roundId: string;
      roundTotal: number;
      custody: import('../types/erp').CustodyRecord;
      entries: import('../types/erp').PurchaseArchiveEntry[];
      duplicate: boolean;
    }>('/api/purchasing/visa-round', { method: 'POST', body }),

  getCustodyOverview: () => request<import('../types/erp').CustodyOverview>('/api/custody/overview'),

  topUpCustody: (body: {
    amount: number;
    method: import('../types/erp').PaymentMethod;
    runnerName?: string;
    notes?: string;
    proofBase64?: string;
    proofMimeType?: string;
    proofFileName?: string;
    opId: string;
  }) =>
    request<{
      custody: import('../types/erp').CustodyRecord;
      topup: import('../types/erp').CustodyTopUpRecord;
      previousCustodyId: string;
      previousAvailable: number;
      duplicate: boolean;
    }>('/api/custody/topup', { method: 'POST', body }),

  addCustodyExtraExpense: (body: {
    amount: number;
    reason: string;
    receiptBase64?: string;
    receiptMimeType?: string;
    receiptFileName?: string;
    opId: string;
  }) =>
    request<{
      custody: import('../types/erp').CustodyRecord;
      entry: import('../types/erp').PurchaseArchiveEntry;
      duplicate: boolean;
    }>('/api/custody/extra-expense', { method: 'POST', body }),

  settleCustody: (body: { notes?: string; opId: string }) =>
    request<{ custody: import('../types/erp').CustodyRecord; duplicate: boolean }>(
      '/api/custody/settle',
      { method: 'POST', body }
    ),

  fetchPrivateFileBlobUrl: async (fileId: string): Promise<{ url: string; mimeType: string }> => {
    const token = await getCurrentIdToken();
    const base = getApiBaseUrl();
    const res = await fetch(`${base}/api/files/${encodeURIComponent(fileId)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error('تعذّر تحميل الملف الخاص — تأكد من الصلاحيات');
    }
    const blob = await res.blob();
    return {
      url: URL.createObjectURL(blob),
      mimeType: res.headers.get('Content-Type') || blob.type || 'application/octet-stream',
    };
  },
};
