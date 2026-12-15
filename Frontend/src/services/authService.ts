import apiClient from './apiClient';
import { replaceAuthToken } from '../utils/authStorage';
import {
  AuthResponse,
  LoginPayload,
  RegisterPayload,
  User,
  ForgotPasswordPayload,
  ResetPasswordPayload,
  UpdateProfilePayload,
  ChangePasswordPayload,
} from '../types/auth';

// AUDIT NOTE (fixed): apiClient has no instance-level timeout (axios
// defaults to 0 — wait forever), so a slow/stuck backend (e.g. an Azure
// cold start, or a genuinely hung connection) previously left this request
// pending indefinitely. AuthModal.tsx's handleSubmit already had a correct
// try/catch/finally — setSubmitting(false) was never actually skipped —
// but `finally` can only run once the awaited promise SETTLES, and a
// request with no timeout may never do that, which is what read to a user
// as the login button stuck on "შედის..." forever. A scoped 10s timeout
// here (not a global apiClient default, which would also cut off
// legitimately-slower calls elsewhere — AI generation, uploads — that
// don't have their own override) guarantees this promise always settles,
// so the existing finally block always fires within 10s.
const AUTH_REQUEST_TIMEOUT_MS = 10_000;

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  const response = await apiClient.post<AuthResponse>('/auth/login', payload, { timeout: AUTH_REQUEST_TIMEOUT_MS });
  return response.data;
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  const response = await apiClient.post<AuthResponse>('/auth/register', payload);
  return response.data;
}

export interface DeleteAccountPayload {
  password?: string;
  confirmText?: string;
}

export interface DeleteAccountResponse {
  message: string;
  deletionRequestedAt: string;
  permanentDeletionAt: string;
}

export async function deleteAccount(payload: DeleteAccountPayload): Promise<DeleteAccountResponse> {
  const response = await apiClient.post<DeleteAccountResponse>('/auth/delete-account', payload);
  return response.data;
}

export async function loginWithGoogle(idToken: string, role?: 'Student' | 'Client'): Promise<AuthResponse> {
  // role only matters for brand-new accounts (see Backend's routes/auth/
  // POST /google) — ignored if this Google identity already has an account.
  // Same no-timeout risk/fix as login() above.
  const response = await apiClient.post<AuthResponse>('/auth/google', { idToken, role }, { timeout: AUTH_REQUEST_TIMEOUT_MS });
  return response.data;
}

export async function verifyEmail(token: string): Promise<{ message: string; user: User }> {
  const response = await apiClient.post('/auth/verify-email', { token });
  return response.data;
}

// GitHub/Facebook sign-in: swaps the one-time code from the redirect URL for the session token (security audit F9).
export async function exchangeOauthCode(code: string, verifier: string): Promise<{ token: string }> {
  const response = await apiClient.post('/auth/oauth/exchange', { code, verifier });
  return response.data;
}

export async function resendVerificationEmail(): Promise<{ message: string }> {
  const response = await apiClient.post('/auth/resend-verification');
  return response.data;
}

export async function forgotPassword(payload: ForgotPasswordPayload): Promise<{ message: string }> {
  const response = await apiClient.post('/auth/forgot-password', payload);
  return response.data;
}

export async function resetPassword(payload: ResetPasswordPayload): Promise<{ message: string }> {
  const response = await apiClient.post('/auth/reset-password', payload);
  return response.data;
}

export async function getMe(options?: { silent401?: boolean }): Promise<User> {
  const response = await apiClient.get<{ user: User }>('/auth/me', { silent401: options?.silent401 });
  return response.data.user;
}

export async function acceptTerms(): Promise<User> {
  const response = await apiClient.post<{ user: User }>('/auth/accept-terms');
  return response.data.user;
}

export async function updateProfile(payload: UpdateProfilePayload): Promise<User> {
  const response = await apiClient.put<{ user: User }>('/auth/me', payload);
  return response.data.user;
}

export async function changePassword(payload: ChangePasswordPayload): Promise<{ message: string; token?: string }> {
  const response = await apiClient.put('/auth/me/password', payload);
  // A password change signs out every other session (Backend
  // services/account/sessionRevocation.ts) and hands THIS one a fresh token —
  // keep it (same storage as useAuth's login), or the next request would 401.
  const token = response.data?.token;
  if (typeof token === 'string') {
    replaceAuthToken(token);
  }
  return response.data;
}

export async function uploadAvatar(file: File): Promise<User> {
  const formData = new FormData();
  formData.append('avatar', file);
  const response = await apiClient.post<{ user: User }>('/auth/me/avatar', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data.user;
}

export async function uploadCv(file: File): Promise<User> {
  const formData = new FormData();
  formData.append('cv', file);
  const response = await apiClient.post<{ user: User }>('/auth/me/cv', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data.user;
}

export async function uploadVerificationDoc(file: File): Promise<User> {
  const formData = new FormData();
  formData.append('document', file);
  const response = await apiClient.post<{ user: User }>('/auth/me/verification-doc', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data.user;
}

// INDIVIDUAL-level counterpart to uploadVerificationDoc above (BUSINESS) —
// an ID card/passport scan, always lands PENDING for manual admin review
// (see Backend's routes/auth/, no auto-approve heuristic exists for a
// personal ID the way businessKycService.ts has one for a registry extract).
// personalNumber (11-digit Georgian ID) is submitted in the same request as
// the document itself — see the anti-fraud KYC comment on Backend's
// routes/auth's /me/individual-verification-doc for why.
export async function uploadIndividualVerificationDoc(file: File, personalNumber: string): Promise<User> {
  const formData = new FormData();
  formData.append('document', file);
  formData.append('personalNumber', personalNumber);
  const response = await apiClient.post<{ user: User }>('/auth/me/individual-verification-doc', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data.user;
}

// A stored verificationDocUrl is no longer necessarily an openable link on
// its own (a new upload is a private cdcblob:// marker, not a real URL) —
// call this to get a short-lived link right before opening it, rather than
// using user.verificationDocUrl directly as an <a href>. Works the same for
// a legacy Bunny row too (the backend just passes that URL through
// unchanged), so this is always the correct way to view your own document.
export async function resolveMyVerificationDoc(): Promise<string> {
  const response = await apiClient.get<{ data: { url: string } }>('/auth/me/verification-doc');
  return response.data.data.url;
}
