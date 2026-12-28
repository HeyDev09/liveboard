import { config } from "dotenv";

config({ path: "server/.env", quiet: true });

/** The end-to-end test database: same server as DATABASE_URL in server/.env, name + "_e2e". */
export function e2eDatabaseUrl(): string {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  const url = new URL(process.env.DATABASE_URL ?? "postgres://postgres@localhost:5432/liveboard");
  url.pathname = `${url.pathname.slice(1) || "liveboard"}_e2e`;
  return url.toString();
}
