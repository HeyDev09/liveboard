import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import type { User } from "../../shared/types.js";

const BCRYPT_ROUNDS = 10;
const TOKEN_TTL = "7d";

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function checkPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(user: User, secret: string): string {
  return jwt.sign({ username: user.username }, secret, { subject: String(user.id), expiresIn: TOKEN_TTL });
}

/** The user inside a valid token, or null for a missing, expired or forged one. */
export function readToken(token: unknown, secret: string): User | null {
  if (typeof token !== "string" || token.length === 0) return null;
  try {
    const payload = jwt.verify(token, secret) as jwt.JwtPayload;
    const id = Number(payload.sub);
    if (!Number.isInteger(id) || typeof payload.username !== "string") return null;
    return { id, username: payload.username };
  } catch {
    return null;
  }
}

declare module "express-serve-static-core" {
  interface Request {
    user?: User;
  }
}

/** Express middleware: needs "Authorization: Bearer <token>". */
export function requireAuth(secret: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.get("authorization") ?? "";
    const user = readToken(header.startsWith("Bearer ") ? header.slice(7) : "", secret);
    if (!user) {
      res.status(401).json({ error: "Please log in." });
      return;
    }
    req.user = user;
    next();
  };
}
