// Board state on the client. Changes are shown at once ("optimistic") and
// then confirmed or undone when the server answers. Events from other users
// are applied only if they are newer than what we have (higher version).
import type { BoardState, Card, Column, User } from "../../../shared/types";
import { byPosition, positionBetween } from "../../../shared/ordering";

export interface BoardView {
  board: BoardState["board"] | null;
  columns: Column[];
  cards: Record<number, Card>;
  members: User[];
  online: User[];
  pending: Record<number, true>; // cards waiting for the server
}

export const emptyBoard: BoardView = { board: null, columns: [], cards: {}, members: [], online: [], pending: {} };

export type BoardAction =
  | { type: "loaded"; state: BoardState }
  | { type: "remote"; card: Card }
  | { type: "set"; card: Card }
  | { type: "removed"; cardId: number }
  | { type: "reordered"; cards: Card[] }
  | { type: "confirmCreate"; tempId: number; card: Card }
  | { type: "pending"; cardId: number; on: boolean }
  | { type: "online"; users: User[] }
  | { type: "memberAdded"; user: User };

export function boardReducer(state: BoardView, action: BoardAction): BoardView {
  switch (action.type) {
    case "loaded": {
      const cards: Record<number, Card> = {};
      for (const c of action.state.cards) cards[c.id] = c;
      return { ...state, board: action.state.board, columns: action.state.columns, members: action.state.members, cards, pending: {} };
    }
    case "remote": {
      const current = state.cards[action.card.id];
      if (current && current.version >= action.card.version) return state; // old news
      return { ...state, cards: { ...state.cards, [action.card.id]: action.card } };
    }
    case "set":
      return { ...state, cards: { ...state.cards, [action.card.id]: action.card } };
    case "removed": {
      if (!state.cards[action.cardId]) return state;
      const cards = { ...state.cards };
      delete cards[action.cardId];
      return { ...state, cards };
    }
    case "reordered": {
      // Renumbering only changes positions, not versions.
      const cards = { ...state.cards };
      for (const c of action.cards) {
        const current = cards[c.id];
        if (current && current.columnId === c.columnId) cards[c.id] = { ...current, position: c.position };
      }
      return { ...state, cards };
    }
    case "confirmCreate": {
      const cards = { ...state.cards };
      delete cards[action.tempId];
      cards[action.card.id] = action.card;
      return { ...state, cards };
    }
    case "pending": {
      const pending = { ...state.pending };
      if (action.on) pending[action.cardId] = true;
      else delete pending[action.cardId];
      return { ...state, pending };
    }
    case "online":
      return { ...state, online: action.users };
    case "memberAdded":
      if (state.members.some((m) => m.id === action.user.id)) return state;
      return { ...state, members: [...state.members, action.user].sort((a, b) => a.username.localeCompare(b.username)) };
  }
}

export function cardsInColumn(state: BoardView, columnId: number): Card[] {
  return Object.values(state.cards)
    .filter((c) => c.columnId === columnId)
    .sort(byPosition);
}

/** The card as it should look right after a drop, before the server answers. */
export function locallyMoved(state: BoardView, card: Card, columnId: number, afterCardId: number | null): Card {
  const others = cardsInColumn(state, columnId).filter((c) => c.id !== card.id);
  const index = afterCardId === null ? 0 : others.findIndex((c) => c.id === afterCardId) + 1;
  const before = others[index - 1]?.position ?? null;
  const after = others[index]?.position ?? null;
  // If there is no room the server renumbers the column; until then, anything in between will do.
  const position = positionBetween(before, after) ?? (before as number) + ((after as number) - (before as number)) / 2;
  return { ...card, columnId, position };
}

/** Which card a drop at `index` (in the list without the dragged card) lands after. */
export function afterCardFor(columnCards: Card[], draggedId: number, index: number): number | null {
  const others = columnCards.filter((c) => c.id !== draggedId);
  return others[index - 1]?.id ?? null;
}

/** True when dropping would leave the card exactly where it is. */
export function isSameSpot(columnCards: Card[], card: Card, columnId: number, afterCardId: number | null): boolean {
  if (card.columnId !== columnId) return false;
  const index = columnCards.findIndex((c) => c.id === card.id);
  const previous = columnCards[index - 1]?.id ?? null;
  return previous === afterCardId;
}
