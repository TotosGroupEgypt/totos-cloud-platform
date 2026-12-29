import {
  AuditLogEntry,
  ErpRole,
  ErpUser,
  PermissionDef,
  SystemSettings,
} from '../types/erp';
import { getApiBaseUrl, getCurrentIdToken } from './firebaseClient';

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
    throw new Error(payload.message || `خطأ في الطلب (${res.status})`);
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
};
