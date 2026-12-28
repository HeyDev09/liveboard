import type { AddressInfo } from "node:net";
import { io as connectClient, type Socket } from "socket.io-client";
import request from "supertest";
import type { Ack, ClientToServerEvents, ServerToClientEvents, User } from "../../shared/types.js";
import { createLiveBoard, type AppOptions, type LiveBoard } from "../src/app.js";
import { createPool, type Pool } from "../src/db.js";
import { resetSql } from "../src/schema.js";
import { testDatabaseUrl } from "./db-url.js";

export const SECRET = "test-secret-that-is-long-enough";
export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function testPool(): Pool {
  return createPool(testDatabaseUrl());
}

export async function resetDatabase(pool: Pool) {
  await pool.query(resetSql);
}

export interface Running {
  board: LiveBoard;
  url: string;
}

export async function start(pool: Pool, extra: Partial<AppOptions> = {}): Promise<Running> {
  const board = await createLiveBoard({ pool, jwtSecret: SECRET, authAttemptsPerWindow: 1000, ...extra });
  await new Promise<void>((resolve) => board.http.listen(0, "127.0.0.1", resolve));
  const { port } = board.http.address() as AddressInfo;
  return { board, url: `http://127.0.0.1:${port}` };
}

export async function register(url: string, username: string, password = "password123") {
  const res = await request(url).post("/api/auth/register").send({ username, password });
  if (res.status !== 201) throw new Error(`register ${username}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { token: string; user: User };
}

export async function newBoard(url: string, token: string, name = "Sprint") {
  const created = await request(url).post("/api/boards").set("Authorization", `Bearer ${token}`).send({ name });
  const state = await request(url).get(`/api/boards/${created.body.board.id}`).set("Authorization", `Bearer ${token}`);
  return state.body as import("../../shared/types.js").BoardState;
}

export async function share(url: string, ownerToken: string, boardId: number, username: string) {
  return request(url)
    .post(`/api/boards/${boardId}/members`)
    .set("Authorization", `Bearer ${ownerToken}`)
    .send({ username });
}

const openSockets: ClientSocket[] = [];

export function connect(url: string, token?: string): Promise<ClientSocket> {
  const socket: ClientSocket = connectClient(url, {
    auth: token ? { token } : {},
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
  });
  openSockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", (err) => reject(err));
  });
}

export function closeSockets() {
  while (openSockets.length) openSockets.pop()!.disconnect();
}

/** Emit and wait for the acknowledgement. */
export function call<E extends keyof ClientToServerEvents>(
  socket: ClientSocket,
  event: E,
  payload: Parameters<ClientToServerEvents[E]>[0],
): Promise<Parameters<Parameters<ClientToServerEvents[E]>[1] & ((...a: never[]) => void)>[0] & Ack<any>> {
  return new Promise((resolve) => (socket.emit as any)(event, payload, resolve));
}

/** Wait for the next matching server event. */
export function nextEvent<E extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: E,
  match: (data: Parameters<ServerToClientEvents[E]>[0]) => boolean = () => true,
  timeoutMs = 3000,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener as any);
      reject(new Error(`timed out waiting for ${String(event)}`));
    }, timeoutMs);
    const listener = (data: any) => {
      if (!match(data)) return;
      clearTimeout(timer);
      socket.off(event, listener as any);
      resolve(data);
    };
    socket.on(event, listener as any);
  });
}
