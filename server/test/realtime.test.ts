import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BoardState, Card } from "../../shared/types.js";
import { byPosition } from "../../shared/ordering.js";
import {
  call, closeSockets, connect, newBoard, nextEvent, register, resetDatabase, share, start, testPool, type ClientSocket, type Running,
} from "./helpers.js";

const pool = testPool();
let app: Running;

beforeAll(async () => {
  app = await start(pool);
});
afterAll(async () => {
  await app.board.close();
  await pool.end();
});
beforeEach(() => resetDatabase(pool));
afterEach(() => closeSockets());

/** Riya owns a board shared with Aman; both are connected and have joined it. */
async function twoUsers() {
  const riya = await register(app.url, "riya");
  const aman = await register(app.url, "aman");
  const state = await newBoard(app.url, riya.token);
  await share(app.url, riya.token, state.board.id, "aman");
  const a = await connect(app.url, riya.token);
  const b = await connect(app.url, aman.token);
  expect((await call(a, "board:join", state.board.id)).ok).toBe(true);
  expect((await call(b, "board:join", state.board.id)).ok).toBe(true);
  const [todo, doing, done] = state.columns;
  return { riya, aman, state, a, b, todo, doing, done };
}

async function addCard(s: ClientSocket, state: BoardState, columnId: number, title: string): Promise<Card> {
  const res = await call(s, "card:create", { boardId: state.board.id, columnId, title });
  if (!res.ok) throw new Error(res.error);
  return res.data as Card;
}

async function columnOrder(columnId: number): Promise<string[]> {
  const { rows } = await pool.query("SELECT id, title, position FROM cards WHERE column_id = $1", [columnId]);
  return rows.sort(byPosition).map((r) => r.title);
}

describe("connecting", () => {
  it("refuses a connection without a valid token", async () => {
    await expect(connect(app.url)).rejects.toThrow("unauthorized");
    await expect(connect(app.url, "not-a-token")).rejects.toThrow("unauthorized");
  });

  it("refuses to join a board you are not on", async () => {
    const riya = await register(app.url, "riya");
    const neha = await register(app.url, "neha");
    const state = await newBoard(app.url, riya.token);
    const s = await connect(app.url, neha.token);
    const res = await call(s, "board:join", state.board.id);
    expect(res).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("shows who is on the board, and updates when someone leaves", async () => {
    const riya = await register(app.url, "riya");
    const aman = await register(app.url, "aman");
    const state = await newBoard(app.url, riya.token);
    await share(app.url, riya.token, state.board.id, "aman");
    const a = await connect(app.url, riya.token);
    const b = await connect(app.url, aman.token);
    await call(a, "board:join", state.board.id);
    const both = nextEvent(a, "presence", (p) => p.users.length === 2);
    await call(b, "board:join", state.board.id);
    expect((await both).users.map((u) => u.username)).toEqual(["aman", "riya"]);
    const afterLeave = nextEvent(a, "presence", (p) => p.users.length === 1);
    b.disconnect();
    expect((await afterLeave).users.map((u) => u.username)).toEqual(["riya"]);
  });

  it("counts a user with two tabs open once", async () => {
    const riya = await register(app.url, "riya");
    const state = await newBoard(app.url, riya.token);
    const tab1 = await connect(app.url, riya.token);
    const tab2 = await connect(app.url, riya.token);
    await call(tab1, "board:join", state.board.id);
    const seen = nextEvent(tab1, "presence");
    await call(tab2, "board:join", state.board.id);
    expect((await seen).users).toHaveLength(1);
  });
});

describe("cards in real time", () => {
  it("sends a new card to everyone on the board", async () => {
    const { a, b, state, todo } = await twoUsers();
    const seen = nextEvent(b, "card:created");
    const card = await addCard(a, state, todo.id, "Book the auditorium");
    expect(card).toMatchObject({ title: "Book the auditorium", columnId: todo.id, version: 1 });
    expect(await seen).toEqual(card);
  });

  it("adds new cards at the bottom of the column", async () => {
    const { a, state, todo } = await twoUsers();
    for (const t of ["one", "two", "three"]) await addCard(a, state, todo.id, t);
    expect(await columnOrder(todo.id)).toEqual(["one", "two", "three"]);
  });

  it("updates a card and raises its version", async () => {
    const { a, b, state, todo } = await twoUsers();
    const card = await addCard(a, state, todo.id, "Posters");
    const seen = nextEvent(b, "card:updated");
    const res = await call(b, "card:update", { cardId: card.id, version: 1, description: "A3 size, 50 copies" });
    expect(res.ok && res.data).toMatchObject({ version: 2, description: "A3 size, 50 copies", title: "Posters" });
    expect((await seen).version).toBe(2);
  });

  it("rejects an update based on an old version and returns the current card", async () => {
    const { a, b, state, todo } = await twoUsers();
    const card = await addCard(a, state, todo.id, "Posters");
    await call(a, "card:update", { cardId: card.id, version: 1, title: "Posters (final)" });
    const stale = await call(b, "card:update", { cardId: card.id, version: 1, title: "Banners" });
    expect(stale).toMatchObject({ ok: false, code: "conflict" });
    expect(!stale.ok && stale.current).toMatchObject({ title: "Posters (final)", version: 2 });
  });

  it("lets exactly one of two simultaneous edits win", async () => {
    const { a, b, state, todo } = await twoUsers();
    const card = await addCard(a, state, todo.id, "Posters");
    const results = await Promise.all([
      call(a, "card:update", { cardId: card.id, version: 1, title: "From Riya" }),
      call(b, "card:update", { cardId: card.id, version: 1, title: "From Aman" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "conflict")).toHaveLength(1);
  });

  it("moves a card to another column, after a given card", async () => {
    const { a, b, state, todo, doing } = await twoUsers();
    const x = await addCard(a, state, todo.id, "X");
    await addCard(a, state, doing.id, "first");
    const second = await addCard(a, state, doing.id, "second");
    await addCard(a, state, doing.id, "third");
    const seen = nextEvent(b, "card:updated");
    const res = await call(a, "card:move", { cardId: x.id, version: 1, columnId: doing.id, afterCardId: second.id });
    expect(res.ok && res.data).toMatchObject({ columnId: doing.id, version: 2 });
    expect((await seen).columnId).toBe(doing.id);
    expect(await columnOrder(doing.id)).toEqual(["first", "second", "X", "third"]);
    expect(await columnOrder(todo.id)).toEqual([]);
  });

  it("moves a card to the top of a column", async () => {
    const { a, state, todo } = await twoUsers();
    await addCard(a, state, todo.id, "one");
    await addCard(a, state, todo.id, "two");
    const three = await addCard(a, state, todo.id, "three");
    await call(a, "card:move", { cardId: three.id, version: 1, columnId: todo.id, afterCardId: null });
    expect(await columnOrder(todo.id)).toEqual(["three", "one", "two"]);
  });

  it("refuses moves with an old version, a bad target card, or a column from another board", async () => {
    const { a, riya, state, todo, doing } = await twoUsers();
    const card = await addCard(a, state, todo.id, "X");
    const other = await addCard(a, state, todo.id, "Y");
    const elsewhere = await newBoard(app.url, riya.token, "Another board");
    expect(await call(a, "card:move", { cardId: card.id, version: 5, columnId: doing.id, afterCardId: null })).toMatchObject({ ok: false, code: "conflict" });
    expect(await call(a, "card:move", { cardId: card.id, version: 1, columnId: doing.id, afterCardId: other.id })).toMatchObject({ ok: false, code: "invalid" });
    expect(await call(a, "card:move", { cardId: card.id, version: 1, columnId: elsewhere.columns[0].id, afterCardId: null })).toMatchObject({ ok: false, code: "invalid" });
  });

  it("renumbers a column when there is no room left between two cards", async () => {
    const { a, b, state, todo, doing } = await twoUsers();
    const top = await addCard(a, state, todo.id, "top");
    await addCard(a, state, todo.id, "bottom");
    // Keep dropping new cards right under "top"; each move halves the gap.
    let renumbered: Card[] | null = null;
    b.on("cards:reordered", (cards) => {
      renumbered = cards;
    });
    const expected = ["top"];
    for (let i = 0; i < 40; i++) {
      const c = await addCard(a, state, doing.id, `c${i}`);
      const res = await call(a, "card:move", { cardId: c.id, version: 1, columnId: todo.id, afterCardId: top.id });
      expect(res.ok).toBe(true);
      expected.splice(1, 0, `c${i}`);
    }
    expected.push("bottom");
    expect(await columnOrder(todo.id)).toEqual(expected);
    await new Promise((r) => setTimeout(r, 100));
    expect(renumbered).not.toBeNull();
    const { rows } = await pool.query("SELECT count(DISTINCT position) AS n, count(*) AS total FROM cards WHERE column_id = $1", [todo.id]);
    expect(rows[0].n).toBe(rows[0].total);
  });

  it("keeps a clean order when 20 cards are dropped into the same spot at once", async () => {
    const { a, b, state, todo, doing } = await twoUsers();
    const anchor = await addCard(a, state, todo.id, "anchor");
    await addCard(a, state, todo.id, "end");
    const cards: Card[] = [];
    for (let i = 0; i < 20; i++) cards.push(await addCard(a, state, doing.id, `m${i}`));
    const results = await Promise.all(
      cards.map((c, i) => call(i % 2 ? a : b, "card:move", { cardId: c.id, version: 1, columnId: todo.id, afterCardId: anchor.id })),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    const order = await columnOrder(todo.id);
    expect(order[0]).toBe("anchor");
    expect(order.at(-1)).toBe("end");
    expect(new Set(order).size).toBe(22);
    const { rows } = await pool.query("SELECT count(DISTINCT position) AS n FROM cards WHERE column_id = $1", [todo.id]);
    expect(Number(rows[0].n)).toBe(22);
  });

  it("deletes a card for everyone, and only once", async () => {
    const { a, b, state, todo } = await twoUsers();
    const card = await addCard(a, state, todo.id, "Old idea");
    const seen = nextEvent(b, "card:deleted");
    expect((await call(b, "card:delete", { cardId: card.id, version: 1 })).ok).toBe(true);
    expect(await seen).toEqual({ cardId: card.id, boardId: state.board.id });
    expect(await call(a, "card:delete", { cardId: card.id, version: 1 })).toMatchObject({ ok: false, code: "not_found" });
  });

  it("rejects bad input without changing anything", async () => {
    const { a, state, todo } = await twoUsers();
    const bad = [
      ["card:create", { boardId: state.board.id, columnId: todo.id, title: "   " }],
      ["card:create", { boardId: "1", columnId: todo.id, title: "x" }],
      ["card:update", { cardId: 1, version: 1 }],
      ["card:move", { cardId: 1, version: 1, columnId: todo.id }],
      ["card:delete", null],
    ] as const;
    for (const [event, payload] of bad) {
      expect(await call(a, event as any, payload as any)).toMatchObject({ ok: false, code: "invalid" });
    }
    expect((await pool.query("SELECT count(*) FROM cards")).rows[0].count).toBe("0");
  });

  it("does not let a non-member change cards, even with a valid card id", async () => {
    const { a, state, todo } = await twoUsers();
    const card = await addCard(a, state, todo.id, "Private");
    const neha = await register(app.url, "neha");
    const n = await connect(app.url, neha.token);
    expect(await call(n, "card:update", { cardId: card.id, version: 1, title: "hacked" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await call(n, "card:delete", { cardId: card.id, version: 1 })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await call(n, "card:create", { boardId: state.board.id, columnId: todo.id, title: "x" })).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("tells the board when a member is added", async () => {
    const { a, riya, state } = await twoUsers();
    await register(app.url, "neha");
    const seen = nextEvent(a, "member:added");
    await share(app.url, riya.token, state.board.id, "neha");
    expect((await seen).user.username).toBe("neha");
  });
});
