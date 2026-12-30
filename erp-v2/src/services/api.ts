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
};
