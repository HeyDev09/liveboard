import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { checkPassword, hashPassword, requireAuth, signToken } from "../auth.js";
import { type Pool, toUser } from "../db.js";
import { credentialsSchema, firstIssue } from "../validation.js";

export function authRoutes(pool: Pool, secret: string, attemptsPerWindow: number): Router {
  const router = Router();
  // Slows down password guessing: limited attempts per IP every 15 minutes.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: attemptsPerWindow,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in a few minutes." },
  });

  router.post("/register", limiter, async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    const { username, password } = parsed.data;
    const hash = await hashPassword(password);
    const { rows } = await pool.query(
      "INSERT INTO users (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING RETURNING id, username",
      [username, hash],
    );
    if (!rows[0]) {
      res.status(409).json({ error: "That username is taken." });
      return;
    }
    const user = toUser(rows[0]);
    res.status(201).json({ token: signToken(user, secret), user });
  });

  router.post("/login", limiter, async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(401).json({ error: "Wrong username or password." });
      return;
    }
    const { username, password } = parsed.data;
    const { rows } = await pool.query("SELECT id, username, password_hash FROM users WHERE username = $1", [username]);
    // Same message whether the user exists or not, so usernames can't be probed.
    if (!rows[0] || !(await checkPassword(password, rows[0].password_hash))) {
      res.status(401).json({ error: "Wrong username or password." });
      return;
    }
    const user = toUser(rows[0]);
    res.json({ token: signToken(user, secret), user });
  });

  router.get("/me", requireAuth(secret), (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
