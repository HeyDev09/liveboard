import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "../../../shared/types";

export type BoardSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function openSocket(token: string): BoardSocket {
  return io({ auth: { token }, transports: ["websocket", "polling"] });
}

/** Events the server answers (all but board:leave). */
type Requests = Exclude<keyof ClientToServerEvents, "board:leave">;
type Payload<E extends Requests> = Parameters<ClientToServerEvents[E]>[0];
type AckOf<E extends Requests> = Parameters<NonNullable<Parameters<ClientToServerEvents[E]>[1]>>[0];

const NO_ANSWER = { ok: false, code: "server_error", error: "No answer from the server. Check your connection." } as const;

/** Emit an event and wait for the server's answer, or give up after timeoutMs. */
export function request<E extends Requests>(
  socket: BoardSocket,
  event: E,
  payload: Payload<E>,
  timeoutMs = 8000,
): Promise<AckOf<E>> {
  return new Promise((resolve) => {
    // With timeout(), Socket.IO calls back with (error, answer); its typings don't model that for typed events.
    const emitter = socket.timeout(timeoutMs) as unknown as {
      emit(event: E, payload: Payload<E>, cb: (err: Error | null, res: AckOf<E>) => void): void;
    };
    emitter.emit(event, payload, (err, res) => resolve(err ? (NO_ANSWER as AckOf<E>) : res));
  });
}
