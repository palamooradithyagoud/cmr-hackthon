export type UserRole = "user" | "business";

export interface AuthUser {
  id: string;
  username: string;
  role: UserRole;
  full_name?: string | null;
  phone_verified?: boolean;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

const STORAGE_KEY = "looplocal_session";

export function getSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.token || !parsed?.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(token: string, user: AuthUser): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }));
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}

export function getUserDisplayName(user: AuthUser | null): string {
  if (!user) return "";
  const full = user.full_name?.trim();
  return full || user.username;
}

export function getUserInitials(user: AuthUser | null): string {
  if (!user) return "";
  const full = user.full_name?.trim();
  if (full) {
    const parts = full.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return full.slice(0, 2).toUpperCase();
  }
  const lettersOnly = user.username.replace(/[^A-Za-z]/g, "");
  if (lettersOnly.length >= 2) {
    return lettersOnly.slice(0, 2).toUpperCase();
  }
  return "";
}
