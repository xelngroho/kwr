// Access token lives only in memory. The refresh token is an httpOnly cookie that the browser sends
// automatically, so reloading the page silently restores the session.
let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/api/v1/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
    .then(async (r) => {
      if (!r.ok) return false;
      accessToken = (await r.json()).accessToken as string;
      return true;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function parseError(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => null);
  const details = data?.error?.details;
  let message: string = data?.error?.message ?? 'Terjadi kesalahan. Coba lagi.';
  // Show the first field-level validation message when the server provides one.
  if (details && typeof details === 'object') {
    const first = Object.values(details as Record<string, string[]>).flat()[0];
    if (typeof first === 'string') message = first;
  }
  return new ApiError(res.status, data?.error?.code ?? 'ERROR', message, details);
}

async function authPost(path: string, body: unknown): Promise<void> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await parseError(res);
  accessToken = (await res.json()).accessToken as string;
}

export interface MfaChallenge { mfaToken: string; methods: ('totp' | 'email')[]; emailSent: boolean; emailHint?: string }

/** Returns a challenge when two-step verification is on (finish with completeMfa), otherwise signs in and returns null. */
export async function login(email: string, password: string): Promise<MfaChallenge | null> {
  const res = await fetch('/api/v1/auth/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw await parseError(res);
  const data = await res.json();
  if (data.mfaRequired) return data as MfaChallenge;
  accessToken = data.accessToken as string;
  return null;
}

/** Sends (or re-sends) the login code to the administrator's email. */
export async function sendLoginEmail(mfaToken: string): Promise<{ emailHint: string }> {
  const res = await fetch('/api/v1/auth/admin/login/mfa/send-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mfaToken }),
  });
  if (!res.ok) throw await parseError(res);
  return res.json();
}

/** Second step: a 6-digit code (authenticator or email) or a one-time recovery code. */
export const completeMfa = (mfaToken: string, code: string) => authPost('/api/v1/auth/admin/login/mfa', { mfaToken, code });
export interface RegisterInput { activationCode: string; email: string; name: string; schoolName: string; password: string }

/** Step 1. Returns { pendingId, emailHint } when an emailed code is required, or null when the account was created and signed in. */
export async function registerStart(input: RegisterInput): Promise<{ pendingId: string; emailHint: string } | null> {
  const res = await fetch('/api/v1/auth/admin/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!res.ok) throw await parseError(res);
  const data = await res.json();
  if (data.verification) return { pendingId: data.pendingId as string, emailHint: data.emailHint as string };
  accessToken = data.accessToken as string;
  return null;
}

/** Step 2: the 6-digit code from the email creates the account and signs in. */
export const registerVerify = (pendingId: string, code: string) => authPost('/api/v1/auth/admin/register/verify', { pendingId, code });

export async function registerResend(pendingId: string): Promise<{ emailHint: string }> {
  const res = await fetch('/api/v1/auth/admin/register/resend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pendingId }) });
  if (!res.ok) throw await parseError(res);
  return res.json();
}

export async function logout(): Promise<void> {
  await fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
  accessToken = null;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}, retry = true): Promise<T> {
  if (!accessToken && !(await refreshSession())) throw new ApiError(401, 'UNAUTHORIZED', 'Sesi berakhir. Masuk lagi.');
  const res = await fetch(`/api/v1/admin${path}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 401 && retry) {
    accessToken = null;
    if (await refreshSession()) return api<T>(path, init, false);
  }
  if (res.status === 204) return undefined as T;
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}
