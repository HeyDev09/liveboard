import { useRef, useState, type FormEvent } from "react";
import type { Card, Column } from "../../../shared/types";
import { afterCardFor } from "../lib/boardReducer";

interface Props {
  column: Column;
  cards: Card[];
  pending: Record<number, true>;
  dragId: number | null;
  onDragStart: (cardId: number) => void;
  onDragEnd: () => void;
  onDrop: (cardId: number, afterCardId: number | null) => void;
  onAdd: (title: string) => void;
  onOpen: (cardId: number) => void;
}

export function ColumnView({ column, cards, pending, dragId, onDragStart, onDragEnd, onDrop, onAdd, onOpen }: Props) {
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  /** Where the pointer is, counted in cards other than the one being dragged. */
  function indexAt(clientY: number, draggedId: number): number {
    const elements = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-card-id]") ?? [])].filter(
      (el) => Number(el.dataset.cardId) !== draggedId,
    );
    let index = 0;
    for (const el of elements) {
      const box = el.getBoundingClientRect();
      if (clientY > box.top + box.height / 2) index++;
      else break;
    }
    return index;
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    onAdd(text);
    setTitle("");
  }

  const others = cards.filter((c) => c.id !== dragId);
  const indicator = <div className="drop-indicator" key="drop" />;

  return (
    <section className="column" aria-label={column.title}>
      <h2>
        {column.title} <span className="count">{cards.length}</span>
      </h2>
      <div
        ref={listRef}
        className={`card-list ${dropIndex !== null ? "drag-over" : ""}`}
        data-testid={`column-${column.title}`}
        onDragOver={(e) => {
          if (dragId === null) return;
          e.preventDefault(); // allows dropping here
          e.dataTransfer.dropEffect = "move";
          setDropIndex(indexAt(e.clientY, dragId));
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropIndex(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const id = dragId ?? Number(e.dataTransfer.getData("text/plain"));
          setDropIndex(null);
          if (id) onDrop(id, afterCardFor(cards, id, indexAt(e.clientY, id)));
        }}
      >
        {cards.map((card) => {
          const showIndicatorHere = dropIndex !== null && card.id !== dragId && others.indexOf(card) === dropIndex;
          const busy = Boolean(pending[card.id]) || card.id < 0;
          return [
            showIndicatorHere ? indicator : null,
            <article
              key={card.id}
              data-card-id={card.id}
              className={`card ${card.id === dragId ? "dragging" : ""} ${busy ? "saving" : ""}`}
              draggable={!busy}
              tabIndex={0}
              role="button"
              aria-label={`Open card ${card.title}`}
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", String(card.id));
                e.dataTransfer.effectAllowed = "move";
                onDragStart(card.id);
              }}
              onDragEnd={() => {
                setDropIndex(null);
                onDragEnd();
              }}
              onClick={() => card.id > 0 && onOpen(card.id)}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && card.id > 0) {
                  e.preventDefault();
                  onOpen(card.id);
                }
              }}
            >
              <span className="card-title">{card.title}</span>
              {card.description && <span className="card-has-notes" title="Has notes" aria-label="Has notes" />}
            </article>,
          ];
        })}
        {dropIndex !== null && dropIndex === others.length && indicator}
        {cards.length === 0 && <p className="empty">Drop cards here</p>}
      </div>
      <form className="add-card" onSubmit={add}>
        <input placeholder="Add a card" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-label={`Add a card to ${column.title}`} />
      </form>
    </section>
  );
}
