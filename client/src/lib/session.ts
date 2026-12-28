import type { User } from "../../../shared/types";

export interface Session {
  token: string;
  user: User;
}

const KEY = "liveboard.session";

// localStorage can throw (private mode, blocked storage), so it is optional here.
export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null): void {
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    // The user just stays logged in for this tab only.
  }
}
