import { useCallback, useMemo, useRef, useState } from "react";

interface Toast {
  id: number;
  text: string;
}

export function useToasts() {
  const [items, setItems] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (text: string) => {
      const id = nextId.current++;
      setItems((list) => [...list.slice(-2), { id, text }]); // at most 3 on screen
      setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );
  return useMemo(() => ({ items, show, dismiss }), [items, show, dismiss]);
}

export function Toasts({ items, onDismiss }: { items: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <button key={t.id} className="toast" onClick={() => onDismiss(t.id)}>
          {t.text}
        </button>
      ))}
    </div>
  );
}
