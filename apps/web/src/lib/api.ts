export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";
const AUTH_KEY = "streamsphere.auth";

export type AuthState = {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; name: string; role: string };
};

export function getAuth(): AuthState | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(AUTH_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthState;
  } catch {
    window.localStorage.removeItem(AUTH_KEY);
    return null;
  }
}

export function saveAuth(auth: AuthState | null) {
  if (typeof window === "undefined") return;
  if (auth) window.localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
  else window.localStorage.removeItem(AUTH_KEY);
}

export async function api<T>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
  const auth = authenticated ? getAuth() : null;
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set("content-type", "application/json");
  if (auth?.accessToken) headers.set("authorization", `Bearer ${auth.accessToken}`);
  const response = await fetch(`${API_URL}${path}`, { ...init, headers, cache: "no-store" });
  if (response.status === 401 && auth?.refreshToken && !path.startsWith("/auth/")) {
    const refreshed = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: auth.refreshToken }),
    });
    if (refreshed.ok) {
      const { data } = await refreshed.json() as { data: { accessToken: string; refreshToken: string } };
      saveAuth({ ...auth, ...data });
      headers.set("authorization", `Bearer ${data.accessToken}`);
      return apiRequest<T>(path, { ...init, headers });
    }
    saveAuth(null);
  }
  return parseResponse<T>(response);
}

async function apiRequest<T>(path: string, init: RequestInit) {
  return parseResponse<T>(await fetch(`${API_URL}${path}`, { ...init, cache: "no-store" }));
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error?.message ?? "The request could not be completed.");
  return body as T;
}

export type Title = {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  year: number;
  durationSec: number;
  rating: string;
  posterUrl: string;
  backdropUrl: string;
  tags: string[];
};
