// Two server instances sharing Redis: users on different instances must
// still see each other's changes and presence.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { call, closeSockets, connect, newBoard, nextEvent, register, resetDatabase, share, start, testPool, type Running } from "./helpers.js";

const redisUrl = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6379";
const pool = testPool();
let one: Running;
let two: Running;
let redisAvailable = true;

beforeAll(async () => {
  try {
    one = await start(pool, { redisUrl });
    two = await start(pool, { redisUrl });
  } catch {
    redisAvailable = false; // no Redis on this machine: skip
  }
});
afterAll(async () => {
  closeSockets();
  await one?.board.close();
  await two?.board.close();
  await pool.end();
});
beforeEach(() => resetDatabase(pool));

describe("two instances with Redis", () => {
  it("sends changes and presence across instances", async (ctx) => {
    if (!redisAvailable) ctx.skip();
    const riya = await register(one.url, "riya");
    const aman = await register(one.url, "aman");
    const state = await newBoard(one.url, riya.token);
    await share(one.url, riya.token, state.board.id, "aman");

    const a = await connect(one.url, riya.token); // instance one
    const b = await connect(two.url, aman.token); // instance two
    await call(a, "board:join", state.board.id);
    const presence = nextEvent(a, "presence", (p) => p.users.length === 2);
    await call(b, "board:join", state.board.id);
    expect((await presence).users.map((u) => u.username)).toEqual(["aman", "riya"]);

    const seen = nextEvent(b, "card:created");
    const res = await call(a, "card:create", { boardId: state.board.id, columnId: state.columns[0].id, title: "Across servers" });
    expect(res.ok).toBe(true);
    expect((await seen).title).toBe("Across servers");
  });
});
