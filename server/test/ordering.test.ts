import { describe, expect, it } from "vitest";
import { byPosition, evenPositions, positionBetween, POSITION_GAP } from "../../shared/ordering.js";

describe("positionBetween", () => {
  it("starts an empty column at one gap", () => {
    expect(positionBetween(null, null)).toBe(POSITION_GAP);
  });
  it("goes one gap before the first card or after the last", () => {
    expect(positionBetween(null, 1024)).toBe(0);
    expect(positionBetween(2048, null)).toBe(3072);
  });
  it("takes the midpoint between two cards", () => {
    expect(positionBetween(1024, 2048)).toBe(1536);
  });
  it("gives up when the gap is too small, so the column gets renumbered", () => {
    expect(positionBetween(1, 1 + 1e-7)).toBeNull();
  });
  it("runs out of room after about 30 splits of the same gap", () => {
    let low = 1024;
    const high = 2048;
    let splits = 0;
    for (let p = positionBetween(low, high); p !== null; p = positionBetween(low, high)) {
      low = p;
      splits++;
    }
    expect(splits).toBeGreaterThan(25);
    expect(splits).toBeLessThan(35);
  });
});

describe("evenPositions and byPosition", () => {
  it("spaces positions one gap apart", () => {
    expect(evenPositions(3)).toEqual([1024, 2048, 3072]);
  });
  it("sorts by position, then by id when positions are equal", () => {
    const cards = [
      { id: 3, position: 5 },
      { id: 1, position: 5 },
      { id: 2, position: 1 },
    ];
    expect(cards.sort(byPosition).map((c) => c.id)).toEqual([2, 1, 3]);
  });
});
