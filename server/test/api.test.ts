import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newBoard, register, resetDatabase, share, start, testPool, type Running } from "./helpers.js";

const pool = testPool();
let app: Running;

beforeAll(async () => {
  app = await start(pool);
});
afterAll(async () => {
  await app.board.close();
  await pool.end();
});
beforeEach(() => resetDatabase(pool));

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("accounts", () => {
  it("registers a user, stores the name in lower case, and hides the password hash", async () => {
    const res = await request(app.url).post("/api/auth/register").send({ username: "  Dev_Patel ", password: "password123" });
    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({ id: 1, username: "dev_patel" });
    expect(typeof res.body.token).toBe("string");
    expect(JSON.stringify(res.body)).not.toContain("hash");
    const row = await pool.query("SELECT password_hash FROM users");
    expect(row.rows[0].password_hash).not.toContain("password123");
    expect(row.rows[0].password_hash.startsWith("$2")).toBe(true); // bcrypt
  });

  it("refuses a taken username, in any letter case", async () => {
    await register(app.url, "riya");
    const res = await request(app.url).post("/api/auth/register").send({ username: "RIYA", password: "password123" });
    expect(res.status).toBe(409);
  });

  it("checks the username and password rules", async () => {
    const bad = [
      { username: "ab", password: "password123" },
      { username: "has space", password: "password123" },
      { username: "riya", password: "short" },
      { username: "riya" },
      {},
    ];
    for (const body of bad) {
      const res = await request(app.url).post("/api/auth/register").send(body);
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe("string");
    }
  });

  it("logs in, and gives the same answer for a wrong password and an unknown user", async () => {
    await register(app.url, "riya", "password123");
    const ok = await request(app.url).post("/api/auth/login").send({ username: "riya", password: "password123" });
    expect(ok.status).toBe(200);
    const wrong = await request(app.url).post("/api/auth/login").send({ username: "riya", password: "password999" });
    const nobody = await request(app.url).post("/api/auth/login").send({ username: "nobody", password: "password123" });
    expect(wrong.status).toBe(401);
    expect(nobody.status).toBe(401);
    expect(wrong.body).toEqual(nobody.body);
  });

  it("needs a valid token for /me", async () => {
    const { token } = await register(app.url, "riya");
    expect((await request(app.url).get("/api/auth/me").set(auth(token))).body.user.username).toBe("riya");
    expect((await request(app.url).get("/api/auth/me")).status).toBe(401);
    expect((await request(app.url).get("/api/auth/me").set(auth(token + "x"))).status).toBe(401);
  });

  it("limits login attempts per IP", async () => {
    const limited = await start(pool, { authAttemptsPerWindow: 3 });
    try {
      const codes = [];
      for (let i = 0; i < 4; i++) {
        codes.push((await request(limited.url).post("/api/auth/login").send({ username: "riya", password: "password123" })).status);
      }
      expect(codes).toEqual([401, 401, 401, 429]);
    } finally {
      await limited.board.close();
    }
  });
});

describe("boards", () => {
  it("creates a board with three columns, and lists only your own boards", async () => {
    const riya = await register(app.url, "riya");
    const aman = await register(app.url, "aman");
    const state = await newBoard(app.url, riya.token, "College fest");
    expect(state.board.name).toBe("College fest");
    expect(state.columns.map((c) => c.title)).toEqual(["To do", "In progress", "Done"]);
    expect(state.members.map((m) => m.username)).toEqual(["riya"]);
    expect((await request(app.url).get("/api/boards").set(auth(riya.token))).body.boards).toHaveLength(1);
    expect((await request(app.url).get("/api/boards").set(auth(aman.token))).body.boards).toHaveLength(0);
  });

  it("returns 404 for a board you are not on, so ids can't be probed", async () => {
    const riya = await register(app.url, "riya");
    const aman = await register(app.url, "aman");
    const state = await newBoard(app.url, riya.token);
    expect((await request(app.url).get(`/api/boards/${state.board.id}`).set(auth(aman.token))).status).toBe(404);
    expect((await request(app.url).get(`/api/boards/999`).set(auth(riya.token))).status).toBe(404);
    expect((await request(app.url).get(`/api/boards/abc`).set(auth(riya.token))).status).toBe(404);
  });

  it("lets only the owner add members", async () => {
    const riya = await register(app.url, "riya");
    const aman = await register(app.url, "aman");
    await register(app.url, "neha");
    const { board } = await newBoard(app.url, riya.token);
    expect((await share(app.url, riya.token, board.id, "Aman")).status).toBe(201);
    expect((await share(app.url, riya.token, board.id, "aman")).status).toBe(200); // already a member
    expect((await share(app.url, aman.token, board.id, "neha")).status).toBe(403);
    expect((await share(app.url, riya.token, board.id, "ghost")).status).toBe(404);
    expect((await request(app.url).get(`/api/boards/${board.id}`).set(auth(aman.token))).status).toBe(200);
  });

  it("validates the board name", async () => {
    const riya = await register(app.url, "riya");
    const res = await request(app.url).post("/api/boards").set(auth(riya.token)).send({ name: "   " });
    expect(res.status).toBe(400);
  });
});

describe("server", () => {
  it("answers health checks, unknown API paths and broken JSON", async () => {
    expect((await request(app.url).get("/api/health")).body).toEqual({ ok: true });
    expect((await request(app.url).get("/api/nothing")).status).toBe(404);
    const broken = await request(app.url).post("/api/auth/login").set("Content-Type", "application/json").send("{oops");
    expect(broken.status).toBe(400);
  });
});
