import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import path from "node:path";
import { createAdapter } from "@socket.io/redis-adapter";
import express, { type ErrorRequestHandler } from "express";
import { createClient } from "redis";
import { Server } from "socket.io";
import { type Pool } from "./db.js";
import { attachRealtime, type IO } from "./realtime.js";
import { authRoutes } from "./routes/auth.js";
import { boardRoutes } from "./routes/boards.js";

export interface AppOptions {
  pool: Pool;
  jwtSecret: string;
  redisUrl?: string;          // set it to run several instances side by side
  clientDist?: string;        // built React app to serve, if it exists
  authAttemptsPerWindow?: number;
}

export interface LiveBoard {
  http: HttpServer;
  io: IO;
  close(): Promise<void>;
}

export async function createLiveBoard(options: AppOptions): Promise<LiveBoard> {
  const { pool, jwtSecret } = options;
  const app = express();
  const http = createServer(app);
  const io: IO = new Server(http, { serveClient: false });

  const redisClients: ReturnType<typeof createClient>[] = [];
  if (options.redisUrl) {
    const pub = createClient({ url: options.redisUrl });
    const sub = pub.duplicate();
    await Promise.all([pub.connect(), sub.connect()]);
    redisClients.push(pub, sub);
    io.adapter(createAdapter(pub, sub));
  }

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  });
  app.use("/api/auth", authRoutes(pool, jwtSecret, options.authAttemptsPerWindow ?? 20));
  app.use("/api/boards", boardRoutes(pool, jwtSecret, io));
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  if (options.clientDist && existsSync(options.clientDist)) {
    app.use(express.static(options.clientDist));
    // Single-page app: every other GET gets index.html.
    app.get("/{*path}", (_req, res) => res.sendFile(path.join(options.clientDist!, "index.html")));
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid JSON." });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong." });
  };
  app.use(onError);

  const realtime = attachRealtime(io, pool, jwtSecret);

  return {
    http,
    io,
    async close() {
      realtime.stop();
      await io.close(); // also closes the HTTP server
      await Promise.all(redisClients.map((c) => c.quit()));
    },
  };
}
