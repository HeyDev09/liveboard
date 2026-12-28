import { useEffect, useState, type FormEvent } from "react";
import type { Board } from "../../../shared/types";
import { api, ApiError } from "../lib/api";
import type { Session } from "../lib/session";

interface Props {
  session: Session;
  onLogOut: () => void;
  onExpired: () => void;
  toast: (text: string) => void;
}

export function BoardsPage({ session, onLogOut, onExpired, toast }: Props) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    api<{ boards: Board[] }>("/boards", { token: session.token })
      .then((res) => setBoards(res.boards))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onExpired();
        else toast(err.message);
      });
  }, [session.token, onExpired, toast]);

  async function create(e: FormEvent) {
    e.preventDefault();
    try {
      const { board } = await api<{ board: Board }>("/boards", { token: session.token, body: { name } });
      window.location.hash = `#/board/${board.id}`;
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <span className="logo">LiveBoard</span>
        <span className="spacer" />
        <span className="muted">{session.user.username}</span>
        <button className="ghost" onClick={onLogOut}>
          Log out
        </button>
      </header>
      <main className="boards">
        <h2>Your boards</h2>
        {boards === null ? (
          <p className="muted">Loading...</p>
        ) : boards.length === 0 ? (
          <p className="muted">No boards yet. Create one below, or ask someone to add you to theirs.</p>
        ) : (
          <ul className="board-list">
            {boards.map((b) => (
              <li key={b.id}>
                <a href={`#/board/${b.id}`}>
                  {b.name}
                  {b.ownerId === session.user.id && <span className="tag">owner</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
        <form className="inline-form" onSubmit={create}>
          <input placeholder="New board name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          <button className="primary">Create board</button>
        </form>
      </main>
    </div>
  );
}
