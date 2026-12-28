import type { Board, BoardState, User } from "../../shared/types.js";
import { evenPositions } from "../../shared/ordering.js";
import { type Pool, toBoard, toCard, toColumn, toUser, withTransaction } from "./db.js";

const DEFAULT_COLUMNS = ["To do", "In progress", "Done"];

export async function isMember(pool: Pool, boardId: number, userId: number): Promise<boolean> {
  const { rowCount } = await pool.query("SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2", [
    boardId,
    userId,
  ]);
  return rowCount === 1;
}

export async function listBoards(pool: Pool, userId: number): Promise<Board[]> {
  const { rows } = await pool.query(
    `SELECT b.* FROM boards b
     JOIN board_members m ON m.board_id = b.id
     WHERE m.user_id = $1
     ORDER BY b.id`,
    [userId],
  );
  return rows.map(toBoard);
}

/** New board with the three default columns; the creator becomes owner and member. */
export async function createBoard(pool: Pool, ownerId: number, name: string): Promise<Board> {
  return withTransaction(pool, async (db) => {
    const { rows } = await db.query("INSERT INTO boards (name, owner_id) VALUES ($1, $2) RETURNING *", [
      name,
      ownerId,
    ]);
    const board = toBoard(rows[0]);
    await db.query("INSERT INTO board_members (board_id, user_id) VALUES ($1, $2)", [board.id, ownerId]);
    const positions = evenPositions(DEFAULT_COLUMNS.length);
    for (let i = 0; i < DEFAULT_COLUMNS.length; i++) {
      await db.query("INSERT INTO board_columns (board_id, title, position) VALUES ($1, $2, $3)", [
        board.id,
        DEFAULT_COLUMNS[i],
        positions[i],
      ]);
    }
    return board;
  });
}

export async function getBoardState(pool: Pool, boardId: number): Promise<BoardState | null> {
  const boardRes = await pool.query("SELECT * FROM boards WHERE id = $1", [boardId]);
  if (boardRes.rowCount === 0) return null;
  const [columns, cards, members] = await Promise.all([
    pool.query("SELECT * FROM board_columns WHERE board_id = $1 ORDER BY position, id", [boardId]),
    pool.query("SELECT * FROM cards WHERE board_id = $1 ORDER BY column_id, position, id", [boardId]),
    pool.query(
      `SELECT u.id, u.username FROM users u
       JOIN board_members m ON m.user_id = u.id
       WHERE m.board_id = $1 ORDER BY u.username`,
      [boardId],
    ),
  ]);
  return {
    board: toBoard(boardRes.rows[0]),
    columns: columns.rows.map(toColumn),
    cards: cards.rows.map(toCard),
    members: members.rows.map(toUser),
  };
}

export type AddMemberResult =
  | { ok: true; user: User; added: boolean }
  | { ok: false; status: number; error: string };

/** Only the owner can add people. Adding someone who is already a member is not an error. */
export async function addMember(pool: Pool, boardId: number, ownerId: number, username: string): Promise<AddMemberResult> {
  const board = await pool.query("SELECT owner_id FROM boards WHERE id = $1", [boardId]);
  if (board.rowCount === 0) return { ok: false, status: 404, error: "Board not found." };
  if (board.rows[0].owner_id !== ownerId) return { ok: false, status: 403, error: "Only the board owner can add people." };
  const found = await pool.query("SELECT id, username FROM users WHERE username = $1", [username]);
  if (found.rowCount === 0) return { ok: false, status: 404, error: `No user called "${username}".` };
  const user = toUser(found.rows[0]);
  const inserted = await pool.query(
    "INSERT INTO board_members (board_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [boardId, user.id],
  );
  return { ok: true, user, added: inserted.rowCount === 1 };
}
