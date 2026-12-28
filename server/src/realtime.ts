// Socket.IO: every board is a room. A change is saved first, then sent to
// everyone in the room. With Redis configured, rooms span all server
// instances, so users connected to different instances still see each other.
import type { Server, Socket } from "socket.io";
import type { z } from "zod";
import type { Ack, ClientToServerEvents, ServerToClientEvents, User } from "../../shared/types.js";
import { readToken } from "./auth.js";
import { getBoardState, isMember } from "./boards.js";
import { createCard, deleteCard, moveCard, updateCard } from "./cards.js";
import type { Pool } from "./db.js";
import { boardIdSchema, createCardSchema, deleteCardSchema, firstIssue, moveCardSchema, updateCardSchema } from "./validation.js";

export type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { user: User }>;
type ClientSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { user: User }>;

export const boardRoom = (boardId: number) => `board:${boardId}`;

function boardIdOf(room: string): number | null {
  return room.startsWith("board:") ? Number(room.slice(6)) : null;
}

export function attachRealtime(io: IO, pool: Pool, secret: string): { stop(): void } {
  let stopping = false;

  /** Everyone currently connected to a board, once each (a user may have several tabs open). */
  async function broadcastPresence(boardId: number): Promise<void> {
    if (stopping) return;
    try {
      const sockets = await io.in(boardRoom(boardId)).fetchSockets();
      const users = new Map<number, User>();
      for (const s of sockets) users.set(s.data.user.id, s.data.user);
      io.to(boardRoom(boardId)).emit("presence", {
        boardId,
        users: [...users.values()].sort((a, b) => a.username.localeCompare(b.username)),
      });
    } catch (err) {
      if (!stopping) console.error("presence update failed:", err);
    }
  }

  // Every connection must carry a valid login token.
  io.use((socket, next) => {
    const user = readToken(socket.handshake.auth?.token, secret);
    if (!user) return next(new Error("unauthorized"));
    socket.data.user = user;
    next();
  });

  io.on("connection", (socket: ClientSocket) => {
    const user = socket.data.user;

    // Validates the input, runs the action, answers through the ack, and
    // never lets an exception escape into Socket.IO.
    function handle<S extends z.ZodType, R>(
      schema: S,
      action: (input: z.infer<S>) => Promise<Ack<R>>,
      onSuccess: (data: R, full: Ack<R>) => void,
    ) {
      return async (raw: unknown, ack: unknown) => {
        if (typeof ack !== "function") return;
        const parsed = schema.safeParse(raw);
        if (!parsed.success) return ack({ ok: false, code: "invalid", error: firstIssue(parsed.error) });
        try {
          const result = await action(parsed.data);
          if (result.ok) onSuccess(result.data, result);
          ack(result);
        } catch (err) {
          console.error("socket handler failed:", err);
          ack({ ok: false, code: "server_error", error: "Something went wrong. Please try again." });
        }
      };
    }

    socket.on("board:join", async (raw, ack) => {
      if (typeof ack !== "function") return;
      const parsed = boardIdSchema.safeParse(raw);
      if (!parsed.success || !(await isMember(pool, parsed.data, user.id))) {
        return ack({ ok: false, code: "forbidden", error: "You are not on this board." });
      }
      const boardId = parsed.data;
      // One board at a time per connection.
      for (const room of socket.rooms) {
        const other = boardIdOf(room);
        if (other !== null && other !== boardId) {
          await socket.leave(room);
          void broadcastPresence(other);
        }
      }
      await socket.join(boardRoom(boardId));
      const state = await getBoardState(pool, boardId);
      if (!state) return ack({ ok: false, code: "not_found", error: "Board not found." });
      ack({ ok: true, data: state });
      await broadcastPresence(boardId);
    });

    socket.on("board:leave", async (boardId) => {
      if (typeof boardId !== "number") return;
      await socket.leave(boardRoom(boardId));
      await broadcastPresence(boardId);
    });

    socket.on(
      "card:create",
      handle(createCardSchema, (input) => createCard(pool, user.id, input), (card) => {
        io.to(boardRoom(card.boardId)).emit("card:created", card);
      }),
    );

    socket.on(
      "card:update",
      handle(updateCardSchema, (input) => updateCard(pool, user.id, input), (card) => {
        io.to(boardRoom(card.boardId)).emit("card:updated", card);
      }),
    );

    socket.on(
      "card:move",
      handle(moveCardSchema, (input) => moveCard(pool, user.id, input), (card, full) => {
        const room = io.to(boardRoom(card.boardId));
        const reordered = (full as { reordered?: typeof card[] }).reordered ?? [];
        if (reordered.length > 0) room.emit("cards:reordered", reordered);
        room.emit("card:updated", card);
      }),
    );

    socket.on(
      "card:delete",
      handle(deleteCardSchema, (input) => deleteCard(pool, user.id, input), (data) => {
        io.to(boardRoom(data.boardId)).emit("card:deleted", data);
      }),
    );

    // Rooms are already empty in "disconnect", so remember them here.
    socket.on("disconnecting", () => {
      const boards = [...socket.rooms].map(boardIdOf).filter((id): id is number => id !== null);
      socket.once("disconnect", () => boards.forEach((id) => void broadcastPresence(id)));
    });
  });

  return {
    stop() {
      stopping = true;
    },
  };
}
