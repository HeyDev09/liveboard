import type { User } from "../../../shared/types";

const COLORS = ["#2563eb", "#db2777", "#059669", "#d97706", "#7c3aed", "#0891b2", "#dc2626", "#4d7c0f"];

/** Same user, same colour, on every screen. */
function colorFor(username: string): string {
  let hash = 0;
  for (const ch of username) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

export function Presence({ online, me }: { online: User[]; me: number }) {
  if (online.length === 0) return null;
  return (
    <div className="presence" data-testid="presence" aria-label={`${online.length} online`}>
      {online.map((u) => (
        <span key={u.id} className={`avatar ${u.id === me ? "me" : ""}`} style={{ background: colorFor(u.username) }} title={u.id === me ? `${u.username} (you)` : u.username}>
          {u.username.slice(0, 2).toUpperCase()}
        </span>
      ))}
    </div>
  );
}
