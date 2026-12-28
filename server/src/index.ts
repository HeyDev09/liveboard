import { createLiveBoard } from "./app.js";
import { config } from "./config.js";
import { applySchema, createPool } from "./db.js";

const pool = createPool(config.databaseUrl);
await applySchema(pool);

const board = await createLiveBoard({
  pool,
  jwtSecret: config.jwtSecret,
  redisUrl: config.redisUrl,
  clientDist: config.clientDist,
});

board.http.listen(config.port, () => {
  console.log(`LiveBoard running on http://localhost:${config.port}${config.redisUrl ? " (Redis on)" : ""}`);
});

async function shutdown() {
  console.log("Shutting down...");
  await board.close();
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
