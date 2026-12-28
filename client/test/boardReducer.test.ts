import { describe, expect, it } from "vitest";
import type { BoardState, Card } from "../../shared/types";
import { afterCardFor, boardReducer, cardsInColumn, emptyBoard, isSameSpot, locallyMoved, type BoardView } from "../src/lib/boardReducer";

function card(id: number, columnId: number, position: number, version = 1, title = `card ${id}`): Card {
  return { id, boardId: 1, columnId, title, description: "", position, version, updatedAt: "2026-01-01T00:00:00.000Z", updatedBy: 1 };
}

function loaded(cards: Card[]): BoardView {
  const state: BoardState = {
    board: { id: 1, name: "Test", ownerId: 1 },
    columns: [
      { id: 10, boardId: 1, title: "To do", position: 1024 },
      { id: 20, boardId: 1, title: "Done", position: 2048 },
    ],
    cards,
    members: [{ id: 1, username: "riya" }],
  };
  return boardReducer(emptyBoard, { type: "loaded", state });
}

describe("boardReducer", () => {
  it("lists a column's cards in position order", () => {
    const s = loaded([card(1, 10, 3000), card(2, 10, 1000), card(3, 20, 500), card(4, 10, 2000)]);
    expect(cardsInColumn(s, 10).map((c) => c.id)).toEqual([2, 4, 1]);
  });

  it("applies a change from someone else only if it is newer", () => {
    let s = loaded([card(1, 10, 1000, 3, "current")]);
    s = boardReducer(s, { type: "remote", card: card(1, 10, 1000, 2, "older") });
    expect(s.cards[1].title).toBe("current");
    s = boardReducer(s, { type: "remote", card: card(1, 10, 1000, 3, "same version") });
    expect(s.cards[1].title).toBe("current");
    s = boardReducer(s, { type: "remote", card: card(1, 10, 1000, 4, "newer") });
    expect(s.cards[1].title).toBe("newer");
  });

  it("replaces a temporary card without leaving a duplicate, even if the broadcast came first", () => {
    let s = loaded([]);
    s = boardReducer(s, { type: "set", card: card(-1, 10, 1024, 0, "draft") });
    s = boardReducer(s, { type: "remote", card: card(7, 10, 1024, 1, "draft") }); // broadcast arrives first
    s = boardReducer(s, { type: "confirmCreate", tempId: -1, card: card(7, 10, 1024, 1, "draft") });
    expect(Object.keys(s.cards)).toEqual(["7"]);
  });

  it("takes new positions from a renumbering without touching versions", () => {
    let s = loaded([card(1, 10, 1000, 5), card(2, 10, 1000.0000001, 2)]);
    s = boardReducer(s, { type: "reordered", cards: [card(1, 10, 1024, 5), card(2, 10, 2048, 2)] });
    expect(s.cards[1]).toMatchObject({ position: 1024, version: 5 });
    expect(s.cards[2]).toMatchObject({ position: 2048, version: 2 });
  });

  it("removes deleted cards and ignores unknown ones", () => {
    let s = loaded([card(1, 10, 1000)]);
    s = boardReducer(s, { type: "removed", cardId: 1 });
    expect(s.cards).toEqual({});
    expect(boardReducer(s, { type: "removed", cardId: 99 })).toBe(s);
  });

  it("tracks cards waiting for the server", () => {
    let s = loaded([card(1, 10, 1000)]);
    s = boardReducer(s, { type: "pending", cardId: 1, on: true });
    expect(s.pending[1]).toBe(true);
    s = boardReducer(s, { type: "pending", cardId: 1, on: false });
    expect(s.pending[1]).toBeUndefined();
  });

  it("adds a new member once, in name order", () => {
    let s = loaded([]);
    s = boardReducer(s, { type: "memberAdded", user: { id: 2, username: "aman" } });
    s = boardReducer(s, { type: "memberAdded", user: { id: 2, username: "aman" } });
    expect(s.members.map((m) => m.username)).toEqual(["aman", "riya"]);
  });
});

describe("drag and drop helpers", () => {
  const s = loaded([card(1, 10, 1024), card(2, 10, 2048), card(3, 10, 3072), card(4, 20, 1024)]);
  const todo = cardsInColumn(s, 10);

  it("places a moved card between its new neighbours", () => {
    expect(locallyMoved(s, s.cards[4], 10, 1).position).toBe(1536);
    expect(locallyMoved(s, s.cards[4], 10, null).position).toBe(0);
    expect(locallyMoved(s, s.cards[4], 10, 3).position).toBe(4096);
    expect(locallyMoved(s, s.cards[1], 20, 4)).toMatchObject({ columnId: 20, position: 2048 });
  });

  it("finds the card a drop lands after, ignoring the dragged card", () => {
    expect(afterCardFor(todo, 2, 0)).toBeNull();
    expect(afterCardFor(todo, 2, 1)).toBe(1);
    expect(afterCardFor(todo, 2, 2)).toBe(3);
    expect(afterCardFor(todo, 99, 3)).toBe(3);
  });

  it("knows when a drop would not move the card", () => {
    expect(isSameSpot(todo, s.cards[2], 10, 1)).toBe(true);
    expect(isSameSpot(todo, s.cards[1], 10, null)).toBe(true);
    expect(isSameSpot(todo, s.cards[2], 10, null)).toBe(false);
    expect(isSameSpot(todo, s.cards[2], 20, 1)).toBe(false);
  });
});
