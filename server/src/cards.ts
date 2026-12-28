// Card changes. Each card has a version number that goes up by one on every
// change. A client sends the version it last saw; if the card has changed
// since, the update matches no row and the client gets a "conflict" with the
// current card (optimistic concurrency control).
import type { Ack, Card, CreateCardInput, DeleteCardInput, MoveCardInput, UpdateCardInput } from "../../shared/types.js";
import { byPosition, evenPositions, positionBetween } from "../../shared/ordering.js";
import { type CardRow, type Client, type Pool, toCard, withTransaction } from "./db.js";

/** A move can renumber the other cards in the column; they are returned so they can be broadcast. */
export type MoveResult = Ack<Card> & { reordered?: Card[] };

function fail(code: "conflict" | "not_found" | "forbidden" | "invalid", error: string, current?: Card) {
  return { ok: false as const, code, error, ...(current ? { current } : {}) };
}

async function memberOf(db: Pool | Client, boardId: number, userId: number): Promise<boolean> {
  const { rowCount } = await db.query("SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2", [
    boardId,
    userId,
  ]);
  return rowCount === 1;
}

async function findCard(db: Pool | Client, cardId: number): Promise<Card | null> {
  const { rows } = await db.query<CardRow>("SELECT * FROM cards WHERE id = $1", [cardId]);
  return rows[0] ? toCard(rows[0]) : null;
}

/** Why an UPDATE ... WHERE version = $v matched nothing: the card is gone, or it changed. */
async function explainMiss(db: Pool | Client, cardId: number) {
  const current = await findCard(db, cardId);
  return current
    ? fail("conflict", "Someone else changed this card first.", current)
    : fail("not_found", "This card was deleted.");
}

/** Lock a column row so that changes to its card order happen one at a time. */
async function lockColumn(db: Client, columnId: number): Promise<{ id: number; board_id: number } | null> {
  const { rows } = await db.query("SELECT id, board_id FROM board_columns WHERE id = $1 FOR UPDATE", [columnId]);
  return rows[0] ?? null;
}

export async function createCard(pool: Pool, userId: number, input: CreateCardInput): Promise<Ack<Card>> {
  return withTransaction(pool, async (db) => {
    const column = await lockColumn(db, input.columnId);
    if (!column || column.board_id !== input.boardId) return fail("not_found", "That column doesn't exist.");
    if (!(await memberOf(db, input.boardId, userId))) return fail("forbidden", "You are not on this board.");

    const last = await db.query("SELECT max(position) AS p FROM cards WHERE column_id = $1", [input.columnId]);
    const position = positionBetween(last.rows[0].p, null) as number;
    const { rows } = await db.query<CardRow>(
      `INSERT INTO cards (board_id, column_id, title, position, updated_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [input.boardId, input.columnId, input.title, position, userId],
    );
    return { ok: true, data: toCard(rows[0]) };
  });
}

export async function updateCard(pool: Pool, userId: number, input: UpdateCardInput): Promise<Ack<Card>> {
  const card = await findCard(pool, input.cardId);
  if (!card) return fail("not_found", "This card was deleted.");
  if (!(await memberOf(pool, card.boardId, userId))) return fail("forbidden", "You are not on this board.");

  const { rows } = await pool.query<CardRow>(
    `UPDATE cards
        SET title = COALESCE($3, title),
            description = COALESCE($4, description),
            version = version + 1, updated_at = now(), updated_by = $5
      WHERE id = $1 AND version = $2
      RETURNING *`,
    [input.cardId, input.version, input.title ?? null, input.description ?? null, userId],
  );
  return rows[0] ? { ok: true, data: toCard(rows[0]) } : explainMiss(pool, input.cardId);
}

export async function moveCard(pool: Pool, userId: number, input: MoveCardInput): Promise<MoveResult> {
  return withTransaction(pool, async (db) => {
    const card = await findCard(db, input.cardId);
    if (!card) return fail("not_found", "This card was deleted.");
    if (!(await memberOf(db, card.boardId, userId))) return fail("forbidden", "You are not on this board.");
    if (card.version !== input.version) return fail("conflict", "Someone else changed this card first.", card);

    const column = await lockColumn(db, input.columnId);
    if (!column || column.board_id !== card.boardId) return fail("invalid", "That column is not on this board.");

    // The other cards in the target column, in order.
    const { rows } = await db.query<{ id: number; position: number }>(
      "SELECT id, position FROM cards WHERE column_id = $1 AND id <> $2",
      [input.columnId, input.cardId],
    );
    const others = rows.sort(byPosition);

    let index = 0; // where the card goes among `others`
    if (input.afterCardId !== null) {
      const after = others.findIndex((c) => c.id === input.afterCardId);
      if (after === -1) return fail("invalid", "The card to drop after is not in that column.");
      index = after + 1;
    }

    let position = positionBetween(others[index - 1]?.position ?? null, others[index]?.position ?? null);
    const reordered: Card[] = [];
    if (position === null) {
      // No room between the neighbours: renumber the whole column.
      const order = [...others.slice(0, index).map((c) => c.id), input.cardId, ...others.slice(index).map((c) => c.id)];
      const fresh = evenPositions(order.length);
      for (let i = 0; i < order.length; i++) {
        if (order[i] === input.cardId) {
          position = fresh[i];
          continue;
        }
        const res = await db.query<CardRow>("UPDATE cards SET position = $2 WHERE id = $1 RETURNING *", [
          order[i],
          fresh[i],
        ]);
        reordered.push(toCard(res.rows[0]));
      }
    }

    const moved = await db.query<CardRow>(
      `UPDATE cards
          SET column_id = $3, position = $4, version = version + 1, updated_at = now(), updated_by = $5
        WHERE id = $1 AND version = $2
        RETURNING *`,
      [input.cardId, input.version, input.columnId, position, userId],
    );
    if (!moved.rows[0]) throw new ConflictDuringMove(); // rolls back the renumbering too
    return { ok: true as const, data: toCard(moved.rows[0]), reordered };
  }).catch(async (err) => {
    if (err instanceof ConflictDuringMove) return explainMiss(pool, input.cardId);
    throw err;
  });
}

class ConflictDuringMove extends Error {}

export async function deleteCard(pool: Pool, userId: number, input: DeleteCardInput): Promise<Ack<{ cardId: number; boardId: number }>> {
  const card = await findCard(pool, input.cardId);
  if (!card) return fail("not_found", "This card was already deleted.");
  if (!(await memberOf(pool, card.boardId, userId))) return fail("forbidden", "You are not on this board.");
  const { rowCount } = await pool.query("DELETE FROM cards WHERE id = $1 AND version = $2", [
    input.cardId,
    input.version,
  ]);
  return rowCount === 1 ? { ok: true, data: { cardId: card.id, boardId: card.boardId } } : explainMiss(pool, input.cardId);
}
