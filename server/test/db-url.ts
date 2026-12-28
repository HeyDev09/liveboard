import { config } from "dotenv";

config({ quiet: true });

/** The test database: same server as DATABASE_URL, name + "_test". */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const url = new URL(process.env.DATABASE_URL ?? "postgres://postgres@localhost:5432/liveboard");
  url.pathname = `${url.pathname.slice(1) || "liveboard"}_test`;
  return url.toString();
}
