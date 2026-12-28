// Types shared by the server and the client. Type-only, so nothing is
// imported at runtime.

export interface User {
  id: number;
  username: string;
}

export interface Board {
  id: number;
  name: string;
  ownerId: number;
}

export interface Column {
  id: number;
  boardId: number;
  title: string;
  position: number;
}

export interface Card {
  id: number;
  boardId: number;
  columnId: number;
  title: string;
  description: string;
  position: number;
  version: number;
  updatedAt: string;
  updatedBy: number | null;
}

export interface BoardState {
  board: Board;
  columns: Column[];
  cards: Card[];
  members: User[];
}

export type ErrorCode = "conflict" | "not_found" | "forbidden" | "invalid" | "server_error";

export type Ack<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; error: string; current?: Card };

export interface CreateCardInput {
  boardId: number;
  columnId: number;
  title: string;
}

export interface UpdateCardInput {
  cardId: number;
  version: number;
  title?: string;
  description?: string;
}

// Put the card in columnId, right after afterCardId (null = at the top).
export interface MoveCardInput {
  cardId: number;
  version: number;
  columnId: number;
  afterCardId: number | null;
}

export interface DeleteCardInput {
  cardId: number;
  version: number;
}

export interface ClientToServerEvents {
  "board:join": (boardId: number, ack: (res: Ack<BoardState>) => void) => void;
  "board:leave": (boardId: number) => void;
  "card:create": (input: CreateCardInput, ack: (res: Ack<Card>) => void) => void;
  "card:update": (input: UpdateCardInput, ack: (res: Ack<Card>) => void) => void;
  "card:move": (input: MoveCardInput, ack: (res: Ack<Card>) => void) => void;
  "card:delete": (input: DeleteCardInput, ack: (res: Ack<{ cardId: number }>) => void) => void;
}

export interface ServerToClientEvents {
  "card:created": (card: Card) => void;
  "card:updated": (card: Card) => void;
  "cards:reordered": (cards: Card[]) => void;
  "card:deleted": (payload: { cardId: number; boardId: number }) => void;
  "member:added": (payload: { boardId: number; user: User }) => void;
  presence: (payload: { boardId: number; users: User[] }) => void;
}
