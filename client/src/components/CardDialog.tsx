import { useEffect, useRef, useState } from "react";
import type { Card, Column, User } from "../../../shared/types";

interface Props {
  card: Card;
  columns: Column[];
  members: User[];
  saving: boolean;
  /** baseVersion = the version the user started editing from. */
  onSave: (changes: { title?: string; description?: string }, baseVersion: number) => void;
  onMove: (columnId: number) => void;
  onDelete: () => void;
  onClose: () => void;
}

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function CardDialog({ card, columns, members, saving, onSave, onMove, onDelete, onClose }: Props) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const [baseVersion, setBaseVersion] = useState(card.version);
  const seen = useRef(card);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => titleRef.current?.focus(), []);

  // The card changed while the dialog was open (someone else, or our own save).
  useEffect(() => {
    const before = seen.current;
    seen.current = card;
    if (card.version === before.version) return;
    const untouched = title === before.title && description === before.description;
    if (untouched || saving) {
      setTitle(card.title);
      setDescription(card.description);
      setBaseVersion(card.version);
    } else if (card.title !== before.title || card.description !== before.description) {
      setChangedElsewhere(true);
    }
    // Only react to new versions of the card, not to typing.
  }, [card]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const dirty = title.trim() !== card.title || description !== card.description;
  const editor = members.find((m) => m.id === card.updatedBy)?.username;

  function save() {
    const changes: { title?: string; description?: string } = {};
    if (title.trim() !== card.title) changes.title = title.trim();
    if (description !== card.description) changes.description = description;
    if (Object.keys(changes).length > 0) onSave(changes, baseVersion);
    if (baseVersion !== card.version) {
      // The server will reject this save; show the latest version instead of the stale draft.
      setTitle(card.title);
      setDescription(card.description);
      setBaseVersion(card.version);
    }
    setChangedElsewhere(false);
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Edit card">
        {changedElsewhere && (
          <p className="warning">Someone else just changed this card. If you save now, your save will be rejected and you'll see their version.</p>
        )}
        <label>
          Title
          <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </label>
        <label>
          Notes
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={6} maxLength={5000} />
        </label>
        <label>
          Column
          <select value={card.columnId} onChange={(e) => onMove(Number(e.target.value))} disabled={saving}>
            {columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          Changed {timeAgo(card.updatedAt)}
          {editor ? ` by ${editor}` : ""} - version {card.version}
        </p>
        <div className="dialog-actions">
          <button className="danger ghost" onClick={onDelete} disabled={saving}>
            Delete
          </button>
          <span className="spacer" />
          <button className="ghost" onClick={onClose}>
            Close
          </button>
          <button className="primary" onClick={save} disabled={!dirty || !title.trim() || saving}>
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
