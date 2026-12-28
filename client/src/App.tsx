import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthPage } from "./components/AuthPage";
import { BoardPage } from "./components/BoardPage";
import { BoardsPage } from "./components/BoardsPage";
import { Toasts, useToasts } from "./components/Toasts";
import { loadSession, saveSession, type Session } from "./lib/session";
import { openSocket } from "./lib/socket";

/** "#/board/12" -> 12, anything else -> null (the board list). */
function boardIdFromHash(): number | null {
  const match = /^#\/board\/(\d+)$/.exec(window.location.hash);
  return match ? Number(match[1]) : null;
}

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [boardId, setBoardId] = useState<number | null>(boardIdFromHash);
  const toasts = useToasts();

  useEffect(() => {
    const onHash = () => setBoardId(boardIdFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const logIn = useCallback((s: Session) => {
    saveSession(s);
    setSession(s);
  }, []);

  const logOut = useCallback(() => {
    saveSession(null);
    setSession(null);
    window.location.hash = "";
  }, []);

  // One WebSocket connection per login, closed on log out.
  const socket = useMemo(() => (session ? openSocket(session.token) : null), [session]);
  useEffect(() => {
    if (!socket) return;
    return () => {
      socket.disconnect();
    };
  }, [socket]);

  const showToast = toasts.show; // stable: never changes between renders
  useEffect(() => {
    if (!socket) return;
    const onError = (err: Error) => {
      if (err.message === "unauthorized") {
        showToast("Your login has expired. Please log in again.");
        logOut();
      }
    };
    socket.on("connect_error", onError);
    return () => {
      socket.off("connect_error", onError);
    };
  }, [socket, logOut, showToast]);

  let page;
  if (!session || !socket) page = <AuthPage onLoggedIn={logIn} />;
  else if (boardId === null) page = <BoardsPage session={session} onLogOut={logOut} onExpired={logOut} toast={showToast} />;
  else page = <BoardPage key={boardId} boardId={boardId} session={session} socket={socket} onLogOut={logOut} toast={showToast} />;

  return (
    <>
      {page}
      <Toasts items={toasts.items} onDismiss={toasts.dismiss} />
    </>
  );
}
