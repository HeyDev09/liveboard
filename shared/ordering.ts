// Cards are ordered by a floating-point position. A moved card gets the
// midpoint between its new neighbours, so only that one card changes.
// After many moves into the same spot the gap gets too small to split,
// and the column is renumbered.

export const POSITION_GAP = 1024;
const MIN_GAP = 1e-6;

/** Position between two neighbours (null = no neighbour on that side), or null if there is no room left. */
export function positionBetween(before: number | null, after: number | null): number | null {
  if (before === null && after === null) return POSITION_GAP;
  if (before === null) return (after as number) - POSITION_GAP;
  if (after === null) return before + POSITION_GAP;
  if (after - before < MIN_GAP) return null;
  return (before + after) / 2;
}

/** Fresh, evenly spaced positions for `count` cards. */
export function evenPositions(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (i + 1) * POSITION_GAP);
}

/** Sort key used everywhere: position first, id to break ties. */
export function byPosition(a: { position: number; id: number }, b: { position: number; id: number }): number {
  return a.position - b.position || a.id - b.id;
}
