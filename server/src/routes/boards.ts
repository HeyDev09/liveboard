import { Router } from "express";
import type { Server } from "socket.io";
import { requireAuth } from "../auth.js";
import { addMember, createBoard, getBoardState, isMember, listBoards } from "../boards.js";
import type { Pool } from "../db.js";
import { boardRoom } from "../realtime.js";
import { addMemberSchema, boardNameSchema, firstIssue } from "../validation.js";

export function boardRoutes(pool: Pool, secret: string, io: Server): Router {
  const router = Router();
  router.use(requireAuth(secret));

  router.get("/", async (req, res) => {
    res.json({ boards: await listBoards(pool, req.user!.id) });
  });

  router.post("/", async (req, res) => {
    const parsed = boardNameSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    res.status(201).json({ board: await createBoard(pool, req.user!.id, parsed.data.name) });
  });

  router.get("/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(404).json({ error: "Board not found." });
      return;
    }
    // A non-member gets 404, not 403, so board ids can't be probed.
    if (!(await isMember(pool, id, req.user!.id))) {
      res.status(404).json({ error: "Board not found." });
      return;
    }
    res.json(await getBoardState(pool, id));
  });

  router.post("/:id/members", async (req, res) => {
    const id = Number(req.params.id);
    const parsed = addMemberSchema.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ error: "Give a username." });
      return;
    }
    const result = await addMember(pool, id, req.user!.id, parsed.data.username);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (result.added) io.to(boardRoom(id)).emit("member:added", { boardId: id, user: result.user });
    res.status(result.added ? 201 : 200).json({ user: result.user });
  });

  return router;
}
