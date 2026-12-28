// npm run setup: creates server/.env if missing, then the database and its tables.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";

if (!existsSync(".env")) {
  copyFileSync(".env.example", ".env");
  const secret = randomBytes(32).toString("hex");
  writeFileSync(".env", readFileSync(".env", "utf8").replace("change-me-to-a-long-random-string", secret));
  console.log("Created server/.env. Put your PostgreSQL password in DATABASE_URL there, then run this again.");
  process.exit(0);
}

const { config } = await import("../src/config.js");
const { applySchema, createPool } = await import("../src/db.js");

const url = new URL(config.databaseUrl);
const dbName = url.pathname.slice(1);
const adminUrl = new URL(config.databaseUrl);
adminUrl.pathname = "/postgres";

const admin = new pg.Client({ connectionString: adminUrl.toString() });
try {
  await admin.connect();
} catch (err) {
  console.error(`Could not connect to PostgreSQL: ${(err as Error).message}`);
  console.error("Check that PostgreSQL is running and that DATABASE_URL in server/.env is right.");
  process.exit(1);
}
const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
if (exists.rowCount === 0) {
  await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
  console.log(`Created database ${dbName}.`);
}
await admin.end();

const pool = createPool(config.databaseUrl);
await applySchema(pool);
await pool.end();
console.log("Database is ready.");
