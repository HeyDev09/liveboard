import pg from "pg";
import { schemaSql } from "../server/src/schema.ts";
import { e2eDatabaseUrl } from "./db-url.ts";

// Fresh database for every end-to-end run (run before the test server starts).
async function reset() {
  const url = new URL(e2eDatabaseUrl());
  const name = url.pathname.slice(1);
  const adminUrl = new URL(url.toString());
  adminUrl.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(schemaSql);
  await db.end();
}

await reset();
