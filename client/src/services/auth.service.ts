import type { AuthResponse, LoginRequest, ProfileResponse, SignupRequest } from '../types';
import { apiRequest } from './api';

/**
 * Bearer token persistence in localStorage.
 *
 * Security tradeoff note:
 * Storing JWTs in localStorage keeps the API stateless across origins without
 * CSRF tokens, but it is readable by any script executing on the same origin
 * (XSS risk). Mitigation: React auto-escaping, Helmet headers, short-lived
 * JWTs, and never storing passwords or secrets client-side. A future phase may
 * migrate to HttpOnly Secure SameSite cookies with CSRF protection.
 */
const TOKEN_STORAGE_KEY = 'krikbuzz_auth_token';

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage failures (e.g., restricted browser context).
  }
}

export function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function signupApi(payload: SignupRequest): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginApi(payload: LoginRequest): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchCurrentUserApi(token: string): Promise<ProfileResponse> {
  return apiRequest<ProfileResponse>('/auth/me', {
    method: 'GET',
    token,
  });
}
