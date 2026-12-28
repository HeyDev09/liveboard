import pg from "pg";
import type { Board, Card, Column, User } from "../../shared/types.js";
import { schemaSql } from "./schema.js";

export type Pool = pg.Pool;
export type Client = pg.PoolClient;

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10 });
}

export async function applySchema(pool: pg.Pool): Promise<void> {
  await pool.query(schemaSql);
}

/** Run fn inside BEGIN/COMMIT; roll back if it throws. */
export async function withTransaction<T>(pool: pg.Pool, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// Row -> object helpers (the database uses snake_case).

export function toUser(row: { id: number; username: string }): User {
  return { id: row.id, username: row.username };
}

export function toBoard(row: { id: number; name: string; owner_id: number }): Board {
  return { id: row.id, name: row.name, ownerId: row.owner_id };
}

export function toColumn(row: { id: number; board_id: number; title: string; position: number }): Column {
  return { id: row.id, boardId: row.board_id, title: row.title, position: row.position };
}

export interface CardRow {
  id: number;
  board_id: number;
  column_id: number;
  title: string;
  description: string;
  position: number;
  version: number;
  updated_at: Date;
  updated_by: number | null;
}

export function toCard(row: CardRow): Card {
  return {
    id: row.id,
    boardId: row.board_id,
    columnId: row.column_id,
    title: row.title,
    description: row.description,
    position: row.position,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
    updatedBy: row.updated_by,
  };
}
