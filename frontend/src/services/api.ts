/** Typed API client with HTTP-only cookie credentials and automatic CSRF double-submit header. */

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = getCookie('csrf_token');
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError(
      'Unable to reach the authentication server. Please ensure the backend service is running.',
      0,
    );
  }

  const rawText = await res.text();
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const detail = data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join(' ')
          : res.status >= 500
            ? 'Server error or backend unavailable. Please check the FastAPI server logs.'
            : 'Request failed. Please try again.';
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  mobile_number: string;
  role: 'user' | 'admin';
  is_active: boolean;
  email_verified: boolean;
  created_at: string;
}

export interface LoginResponse {
  message: string;
  requires_qr: boolean;
  transaction_id: string;
  masked_email: string;
  user_name: string;
  role: string;
}

export interface QRGenerateResponse {
  challenge_id: string;
  qr_image_base64: string;
  expires_at: string;
  expires_in_seconds: number;
  status: string;
}

export interface QRStatusResponse {
  challenge_id: string;
  status: string;
  expires_at: string;
  remaining_seconds: number;
  otp_required: boolean;
  masked_email?: string;
  otp_expires_at?: string;
  otp_remaining_seconds?: number;
  resend_cooldown_seconds?: number;
}

export interface QRConfirmResponse {
  message: string;
  status: string;
  masked_email: string;
  otp_expires_in_seconds: number;
}

export interface UserProfileResponse extends AuthUser {
  last_successful_login?: string;
  total_login_attempts: number;
  successful_logins: number;
  failed_login_attempts: number;
  active_sessions_count: number;
}

export interface LoginHistoryItem {
  id: string;
  event_type: string;
  status: string;
  failure_reason?: string;
  ip_address?: string;
  user_agent?: string;
  created_at: string;
}

export interface DeviceSessionItem {
  id: string;
  ip_address?: string;
  user_agent?: string;
  created_at: string;
  expires_at: string;
  revoked_at?: string;
  is_current: boolean;
  is_active: boolean;
}

export interface AdminDashboardStats {
  total_registered_users: number;
  active_users: number;
  successful_logins: number;
  failed_login_attempts: number;
  expired_qr_challenges: number;
  active_sessions: number;
  recent_security_alerts: number;
}

export interface AdminUserItem {
  id: string;
  full_name: string;
  email: string;
  mobile_number: string;
  role: string;
  is_active: boolean;
  email_verified: boolean;
  created_at: string;
  last_login_at?: string;
  failed_attempts: number;
}

export interface AdminAuthLogItem {
  id: string;
  user_id?: string;
  user_email?: string;
  event_type: string;
  status: string;
  failure_reason?: string;
  ip_address?: string;
  user_agent?: string;
  created_at: string;
}

export interface AdminQRChallengeItem {
  id: string;
  user_id: string;
  user_email: string;
  challenge_ref_prefix: string;
  status: string;
  created_at: string;
  expires_at: string;
  consumed_at?: string;
}

export interface AdminOTPRecordItem {
  id: string;
  user_id: string;
  user_email: string;
  challenge_id: string;
  attempts: number;
  is_verified: boolean;
  expires_at: string;
  created_at: string;
  last_sent_at: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export const authApi = {
  register: (body: {
    full_name: string;
    email: string;
    mobile_number: string;
    password: string;
    confirm_password: string;
  }) => request<{ message: string; user_id: string; email: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
  }),

  login: (body: { email: string; password: string; portal?: 'user' | 'admin' }) =>
    request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  generateQr: () => request<QRGenerateResponse>('/api/auth/qr/generate', { method: 'POST' }),

  confirmQr: (challenge_token: string) =>
    request<QRConfirmResponse>('/api/auth/qr/confirm', {
      method: 'POST',
      body: JSON.stringify({ challenge_token }),
    }),

  qrStatus: (challenge_id: string) => request<QRStatusResponse>(`/api/auth/qr/status/${challenge_id}`),

  verifyOtp: (body: { challenge_id: string; otp_code: string }) =>
    request<{ message: string; authenticated: boolean; user: AuthUser }>('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  resendOtp: (challenge_id: string) =>
    request<{
      message: string;
      masked_email: string;
      otp_expires_at: string;
      otp_remaining_seconds: number;
      resend_cooldown_seconds: number;
    }>('/api/auth/otp/resend', {
      method: 'POST',
      body: JSON.stringify({ challenge_id }),
    }),

  me: () => request<AuthUser>('/api/auth/me'),

  logout: () => request<{ message: string }>('/api/auth/logout', { method: 'POST' }),

  forgotPassword: (body: { email: string; portal?: 'user' | 'admin' }) =>
    request<{
      message: string;
      reset_id: string;
      masked_email: string;
      otp_expires_in_seconds: number;
      resend_cooldown_seconds: number;
    }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  resendForgotPasswordOtp: (reset_id: string) =>
    request<{
      message: string;
      reset_id: string;
      masked_email: string;
      otp_expires_in_seconds: number;
      resend_cooldown_seconds: number;
    }>('/api/auth/forgot-password/resend', {
      method: 'POST',
      body: JSON.stringify({ reset_id }),
    }),

  verifyForgotPasswordOtp: (body: { reset_id: string; otp_code: string }) =>
    request<{ message: string; verified: boolean; reset_token: string }>('/api/auth/forgot-password/verify-otp', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  resetForgotPassword: (body: {
    reset_id: string;
    reset_token: string;
    new_password: string;
    confirm_password: string;
  }) =>
    request<{ message: string }>('/api/auth/forgot-password/reset', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

export const userApi = {
  profile: () => request<UserProfileResponse>('/api/user/profile'),
  updateProfile: (body: { full_name: string; mobile_number: string }) =>
    request<UserProfileResponse>('/api/user/profile', { method: 'PUT', body: JSON.stringify(body) }),
  changePassword: (body: { current_password: string; new_password: string; confirm_password: string }) =>
    request<{ message: string }>('/api/user/password', { method: 'PUT', body: JSON.stringify(body) }),
  loginHistory: (params: { page?: number; page_size?: number; status_filter?: string }) => {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.page_size) q.set('page_size', String(params.page_size));
    if (params.status_filter) q.set('status_filter', params.status_filter);
    return request<PaginatedResponse<LoginHistoryItem>>(`/api/user/login-history?${q.toString()}`);
  },
  devices: () => request<{ sessions: DeviceSessionItem[] }>('/api/user/devices'),
  revokeDevice: (sessionId: string) =>
    request<{ message: string }>(`/api/user/devices/${sessionId}`, { method: 'DELETE' }),
};

export const adminApi = {
  dashboard: () => request<AdminDashboardStats>('/api/admin/dashboard'),
  users: (params: { page?: number; page_size?: number; search?: string; status_filter?: string }) => {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.page_size) q.set('page_size', String(params.page_size));
    if (params.search) q.set('search', params.search);
    if (params.status_filter) q.set('status_filter', params.status_filter);
    return request<PaginatedResponse<AdminUserItem>>(`/api/admin/users?${q.toString()}`);
  },
  toggleUserStatus: (userId: string, is_active: boolean) =>
    request<AdminUserItem>(`/api/admin/users/${userId}/status`, {
      method: 'PUT',
      body: JSON.stringify({ is_active }),
    }),
  logs: (params: { page?: number; page_size?: number; search?: string; status_filter?: string; event_type?: string }) => {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.page_size) q.set('page_size', String(params.page_size));
    if (params.search) q.set('search', params.search);
    if (params.status_filter) q.set('status_filter', params.status_filter);
    if (params.event_type) q.set('event_type', params.event_type);
    return request<PaginatedResponse<AdminAuthLogItem>>(`/api/admin/logs?${q.toString()}`);
  },
  qrChallenges: (params: { page?: number; page_size?: number; search?: string; status_filter?: string }) => {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.page_size) q.set('page_size', String(params.page_size));
    if (params.search) q.set('search', params.search);
    if (params.status_filter) q.set('status_filter', params.status_filter);
    return request<PaginatedResponse<AdminQRChallengeItem>>(`/api/admin/qr-challenges?${q.toString()}`);
  },
  otpRecords: (params: { page?: number; page_size?: number; search?: string; is_verified?: string }) => {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.page_size) q.set('page_size', String(params.page_size));
    if (params.search) q.set('search', params.search);
    if (params.is_verified === 'true' || params.is_verified === 'false') q.set('is_verified', params.is_verified);
    return request<PaginatedResponse<AdminOTPRecordItem>>(`/api/admin/otp-records?${q.toString()}`);
  },
  securityMonitoring: () =>
    request<{
      stats: AdminDashboardStats;
      suspicious_ips: { ip_address: string; failure_count: number }[];
      recent_failures: AdminAuthLogItem[];
    }>('/api/admin/security-monitoring'),
};
