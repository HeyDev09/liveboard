// Database schema. Every statement is safe to run again on an existing database.
export const schemaSql = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS boards (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  owner_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS board_members (
  board_id INT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (board_id, user_id)
);
CREATE INDEX IF NOT EXISTS board_members_user_idx ON board_members (user_id);

CREATE TABLE IF NOT EXISTS board_columns (
  id       SERIAL PRIMARY KEY,
  board_id INT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title    TEXT NOT NULL,
  position DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS cards (
  id          SERIAL PRIMARY KEY,
  board_id    INT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  column_id   INT NOT NULL REFERENCES board_columns(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position    DOUBLE PRECISION NOT NULL,
  version     INT NOT NULL DEFAULT 1,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  INT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS cards_column_position_idx ON cards (column_id, position);
`;

export const resetSql = `TRUNCATE users, boards, board_members, board_columns, cards RESTART IDENTITY CASCADE;`;
