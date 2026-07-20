export interface ApiUser {
  id: number;
  username: string;
  fullName: string;
  roleId: number;
  roleName: string;
  permissions: string[];
}

interface ApiEnvelope<T> { success: true; data: T }
interface ApiErrorEnvelope { success: false; error: { code: string; message: string; details?: unknown } }

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message); }
}

const TOKEN_KEY = 'pos-v2-token';
export const session = {
  get token() { return localStorage.getItem(TOKEN_KEY) || ''; },
  set token(value: string) { value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY); },
};

export async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (session.token) headers.set('Authorization', `Bearer ${session.token}`);
  if (options.body && !(options.body instanceof ArrayBuffer) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${url}`, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) throw new ApiError('Máy chủ trả dữ liệu không hợp lệ', response.status, 'INVALID_RESPONSE');
  const payload = await response.json() as ApiEnvelope<T> | ApiErrorEnvelope;
  if (!response.ok || !payload.success) {
    const error = payload as ApiErrorEnvelope;
    if (response.status === 401) session.token = '';
    throw new ApiError(error.error?.message || 'Yêu cầu thất bại', response.status, error.error?.code || 'REQUEST_FAILED');
  }
  return payload.data;
}

export const get = <T>(url: string) => api<T>(url);
export const post = <T>(url: string, body?: unknown) => api<T>(url, { method: 'POST', body: body == null ? undefined : JSON.stringify(body) });
export const put = <T>(url: string, body: unknown) => api<T>(url, { method: 'PUT', body: JSON.stringify(body) });
export const del = <T>(url: string) => api<T>(url, { method: 'DELETE' });

export async function downloadBackup() {
  const response = await fetch('/api/system/backup', { headers: { Authorization: `Bearer ${session.token}` } });
  if (!response.ok) throw new ApiError('Không thể tạo sao lưu', response.status, 'BACKUP_FAILED');
  const blob = await response.blob();
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `pos-backup-${new Date().toISOString().slice(0, 10)}.sqlite`;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

export async function restoreBackup(file: File) {
  const response = await fetch('/api/system/restore', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/octet-stream' },
    body: await file.arrayBuffer(),
  });
  const payload = await response.json() as ApiEnvelope<unknown> | ApiErrorEnvelope;
  if (!response.ok || !payload.success) throw new ApiError((payload as ApiErrorEnvelope).error?.message || 'Khôi phục thất bại', response.status, 'RESTORE_FAILED');
  session.token = '';
}

export const formatMoney = (value: unknown) => `${new Intl.NumberFormat('vi-VN').format(Number(value || 0))} ₫`;
export const formatDate = (value: unknown) => value ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(String(value))) : '—';
