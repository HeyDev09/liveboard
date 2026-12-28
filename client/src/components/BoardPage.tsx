import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";
import type { Ack, Card } from "../../../shared/types";
import { POSITION_GAP } from "../../../shared/ordering";
import { api } from "../lib/api";
import { boardReducer, cardsInColumn, emptyBoard, isSameSpot, locallyMoved } from "../lib/boardReducer";
import type { Session } from "../lib/session";
import { request, type BoardSocket } from "../lib/socket";
import { CardDialog } from "./CardDialog";
import { ColumnView } from "./ColumnView";
import { Presence } from "./Presence";

interface Props {
  boardId: number;
  session: Session;
  socket: BoardSocket;
  onLogOut: () => void;
  toast: (text: string) => void;
}

const CONFLICT_MESSAGE = "Someone else changed this card first, so your change was undone. You're now seeing their version.";

export function BoardPage({ boardId, session, socket, onLogOut, toast }: Props) {
  const [state, dispatch] = useReducer(boardReducer, emptyBoard);
  const [connected, setConnected] = useState(socket.connected);
  const [loadError, setLoadError] = useState("");
  const [openCardId, setOpenCardId] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [invitee, setInvitee] = useState("");
  const stateRef = useRef(state);
  stateRef.current = state;
  const nextTempId = useRef(1);

  useEffect(() => {
    // (Re)joining loads the whole board, so nothing is missed while offline.
    const join = async () => {
      const res = await request(socket, "board:join", boardId);
      if (res.ok) {
        dispatch({ type: "loaded", state: res.data });
        setLoadError("");
      } else setLoadError(res.error);
    };
    const onConnect = () => {
      setConnected(true);
      void join();
    };
    const onDisconnect = () => setConnected(false);
    const mine = (id: number) => id === boardId;
    const onCreated = (card: Card) => mine(card.boardId) && dispatch({ type: "remote", card });
    const onUpdated = (card: Card) => mine(card.boardId) && dispatch({ type: "remote", card });
    const onReordered = (cards: Card[]) => dispatch({ type: "reordered", cards: cards.filter((c) => mine(c.boardId)) });
    const onDeleted = (p: { cardId: number; boardId: number }) => mine(p.boardId) && dispatch({ type: "removed", cardId: p.cardId });
    const onPresence = (p: { boardId: number; users: Session["user"][] }) => mine(p.boardId) && dispatch({ type: "online", users: p.users });
    const onMember = (p: { boardId: number; user: Session["user"] }) => mine(p.boardId) && dispatch({ type: "memberAdded", user: p.user });

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("card:created", onCreated);
    socket.on("card:updated", onUpdated);
    socket.on("cards:reordered", onReordered);
    socket.on("card:deleted", onDeleted);
    socket.on("presence", onPresence);
    socket.on("member:added", onMember);
    if (socket.connected) void join();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("card:created", onCreated);
      socket.off("card:updated", onUpdated);
      socket.off("cards:reordered", onReordered);
      socket.off("card:deleted", onDeleted);
      socket.off("presence", onPresence);
      socket.off("member:added", onMember);
      if (socket.connected) socket.emit("board:leave", boardId);
    };
  }, [socket, boardId]);

  // Close the dialog if its card disappears (deleted by someone else).
  useEffect(() => {
    if (openCardId !== null && !state.cards[openCardId] && state.board) setOpenCardId(null);
  }, [openCardId, state.cards, state.board]);

  /** Show `optimistic` right away (null = removed), send the change, then keep or undo it. */
  async function change(card: Card, optimistic: Card | null, send: () => Promise<Ack<unknown>>) {
    if (card.id < 0 || stateRef.current.pending[card.id]) {
      toast("Still saving the last change to this card...");
      return;
    }
    dispatch({ type: "pending", cardId: card.id, on: true });
    dispatch(optimistic ? { type: "set", card: optimistic } : { type: "removed", cardId: card.id });
    const res = await send();
    dispatch({ type: "pending", cardId: card.id, on: false });
    if (res.ok) {
      const data = res.data as Partial<Card>;
      if (typeof data.version === "number") dispatch({ type: "remote", card: data as Card });
    } else if (res.code === "conflict" && res.current) {
      // Force it: our optimistic copy may carry the same version number as the server's card.
      const local = stateRef.current.cards[card.id];
      if (!local || local.version <= res.current.version) dispatch({ type: "set", card: res.current });
      toast(CONFLICT_MESSAGE);
    } else if (res.code === "not_found") {
      dispatch({ type: "removed", cardId: card.id });
      toast("This card was deleted by someone else.");
    } else {
      dispatch({ type: "set", card }); // put it back as it was
      toast(res.error);
    }
  }

  async function addCard(columnId: number, title: string) {
    const tempId = -nextTempId.current++;
    const last = cardsInColumn(stateRef.current, columnId).at(-1);
    dispatch({
      type: "set",
      card: {
        id: tempId,
        boardId,
        columnId,
        title,
        description: "",
        position: (last?.position ?? 0) + POSITION_GAP,
        version: 0,
        updatedAt: new Date().toISOString(),
        updatedBy: session.user.id,
      },
    });
    dispatch({ type: "pending", cardId: tempId, on: true });
    const res = await request(socket, "card:create", { boardId, columnId, title });
    dispatch({ type: "pending", cardId: tempId, on: false });
    if (res.ok) dispatch({ type: "confirmCreate", tempId, card: res.data });
    else {
      dispatch({ type: "removed", cardId: tempId });
      toast(res.error);
    }
  }

  function moveCard(cardId: number, columnId: number, afterCardId: number | null) {
    const s = stateRef.current;
    const card = s.cards[cardId];
    if (!card || isSameSpot(cardsInColumn(s, card.columnId), card, columnId, afterCardId)) return;
    void change(card, locallyMoved(s, card, columnId, afterCardId), () =>
      request(socket, "card:move", { cardId, version: card.version, columnId, afterCardId }),
    );
  }

  function moveToColumn(card: Card, columnId: number) {
    const last = cardsInColumn(stateRef.current, columnId).filter((c) => c.id !== card.id).at(-1);
    moveCard(card.id, columnId, last?.id ?? null);
  }

  function saveCard(card: Card, changes: { title?: string; description?: string }, baseVersion: number) {
    void change(card, { ...card, ...changes }, () => request(socket, "card:update", { cardId: card.id, version: baseVersion, ...changes }));
  }

  function deleteCard(card: Card) {
    setOpenCardId(null);
    void change(card, null, () => request(socket, "card:delete", { cardId: card.id, version: card.version }));
  }

  async function invite(e: FormEvent) {
    e.preventDefault();
    try {
      const { user } = await api<{ user: Session["user"] }>(`/boards/${boardId}/members`, {
        token: session.token,
        body: { username: invitee },
      });
      toast(`${user.username} can now open this board.`);
      setInvitee("");
    } catch (err) {
      toast((err as Error).message);
    }
  }

  if (loadError) {
    return (
      <div className="page">
        <main className="boards">
          <p className="error">{loadError}</p>
          <a href="#/">Back to your boards</a>
        </main>
      </div>
    );
  }

  const isOwner = state.board?.ownerId === session.user.id;
  const openCard = openCardId !== null ? state.cards[openCardId] : undefined;

  return (
    <div className="page board-page">
      <header className="topbar">
        <a href="#/" className="logo">
          LiveBoard
        </a>
        <h1 className="board-name">{state.board?.name ?? "Loading..."}</h1>
        <span className="spacer" />
        <Presence online={state.online} me={session.user.id} />
        <span className={`status ${connected ? "live" : "offline"}`} data-testid="connection">
          {connected ? "Live" : "Reconnecting..."}
        </span>
        <button className="ghost" onClick={onLogOut}>
          Log out
        </button>
      </header>

      {isOwner && (
        <form className="invite" onSubmit={invite}>
          <span className="muted">
            Members: {state.members.map((m) => m.username).join(", ")}
          </span>
          <input placeholder="Add by username" value={invitee} onChange={(e) => setInvitee(e.target.value)} required />
          <button className="ghost">Add</button>
        </form>
      )}

      <main className="columns">
        {state.columns.map((column) => (
          <ColumnView
            key={column.id}
            column={column}
            cards={cardsInColumn(state, column.id)}
            pending={state.pending}
            dragId={dragId}
            onDragStart={setDragId}
            onDragEnd={() => setDragId(null)}
            onDrop={(cardId, afterCardId) => moveCard(cardId, column.id, afterCardId)}
            onAdd={(title) => addCard(column.id, title)}
            onOpen={setOpenCardId}
          />
        ))}
      </main>

      {openCard && (
        <CardDialog
          card={openCard}
          columns={state.columns}
          members={state.members}
          saving={Boolean(state.pending[openCard.id])}
          onSave={(changes, baseVersion) => saveCard(openCard, changes, baseVersion)}
          onMove={(columnId) => moveToColumn(openCard, columnId)}
          onDelete={() => deleteCard(openCard)}
          onClose={() => setOpenCardId(null)}
        />
      )}
    </div>
  );
}
