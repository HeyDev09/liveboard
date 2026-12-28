# LiveBoard

A real-time task board for small teams. Cards sit in columns (To do, In progress, Done), and when anyone adds, edits, moves or deletes a card, everyone else on the board sees the change straight away, without refreshing.

![LiveBoard board view](docs/board.png)

## Features

- Boards with three columns; cards can be added, edited, dragged between columns and reordered
- Changes appear instantly for everyone on the board (WebSockets with Socket.IO)
- Shows who is online on the board right now
- Edits show up on screen before the server confirms them, and are rolled back if the server rejects them
- Safe concurrent editing: if two people change the same card at once, one change wins and the other person sees the latest version instead of silently overwriting it
- Reconnects on its own after a dropped connection and reloads anything it missed
- Accounts with bcrypt-hashed passwords and JWT login; login attempts are rate limited
- Board owners can add other users by username; only members can see or change a board
- Can run as several server instances behind a load balancer, sharing events through Redis

## Tech stack

TypeScript throughout. React and Vite on the frontend; Node.js, Express and Socket.IO on the backend; PostgreSQL for storage; optional Redis for running more than one server. Tests use Vitest, Supertest and Playwright.

## How it works

**Real-time updates.** Each board is a Socket.IO room. A client sends a change (for example `card:move`) over its WebSocket; the server checks it, saves it in PostgreSQL, and only then sends the new card to everyone in the room.

**Conflicts.** Every card has a `version` number that goes up by one on each change. A client sends the version it last saw, and the server updates the row only if that version still matches:

```sql
UPDATE cards SET title = $3, version = version + 1 WHERE id = $1 AND version = $2
```

If someone else changed the card in the meantime, the update matches no row. The server answers with a `conflict` and the current card, and the client shows that instead of its own change. This is optimistic concurrency control: no locks are held while people are editing.

**Card order.** Each card has a floating-point `position`. A card dropped between two others gets the midpoint of their positions, so a move changes one row instead of renumbering the whole column. If the gap ever gets too small to split, the server renumbers that column and broadcasts the new positions. Moves into a column take a row lock on that column (`SELECT ... FOR UPDATE`), so two cards dropped into the same spot at the same moment still end up in a clean order.

**Optimistic UI.** The client applies a change immediately and marks the card as pending. When the server answers, it either keeps the change (with the new version) or puts the card back. Events from other users are applied only if their version is newer than what the client already has, so old or duplicate events are ignored.

**Several servers.** With `REDIS_URL` set, Socket.IO uses the Redis adapter, so a change made through one server instance reaches users connected to another. Without it, a single server works on its own.

## Running it locally

You need Node.js 22 or newer and PostgreSQL. Redis is optional.

**Windows:** double-click `setup.bat`. The first time, it creates `server\.env` and opens it so you can put in your PostgreSQL password; then run `setup.bat` again. After that, `run.bat` starts the app and opens http://localhost:4000.

**macOS / Linux / manually:**

```bash
npm install
npm run setup        # first run creates server/.env: put your PostgreSQL password in DATABASE_URL
npm run setup        # creates the database and tables
npm run build
npm start            # http://localhost:4000
```

For development with hot reload, run `npm run dev` and open http://localhost:5173.

To try it with two people, open a second browser window in private/incognito mode, create another account, and add it to your board from the bar at the top.

## Tests

```bash
npm test             # server and client tests (needs PostgreSQL; the cluster test also uses Redis if it is running)
npm run test:e2e     # browser tests with two users at once (first time: npx playwright install chromium)
npm run typecheck
```

The tests create their own databases (`liveboard_test`, `liveboard_e2e`) and never touch the main one.

- **Server (37 tests):** accounts, permissions and rate limiting; real-time events between two connected users; two simultaneous edits of the same card (exactly one wins); 20 cards dropped into the same spot at once; renumbering a full column; two server instances sharing Redis.
- **Client (10 tests):** the board state logic, including ignoring stale events and undoing rejected changes.
- **Browser (4 tests):** two users in separate browser sessions adding, dragging, editing and deleting cards; a conflicting edit; access control; a server restart in the middle of a session.

## Project structure

```
shared/              types and ordering logic used by both sides
server/src/
  app.ts             Express + Socket.IO setup, Redis adapter
  realtime.ts        socket events, rooms and presence
  cards.ts           card changes with version checks and ordering
  boards.ts          boards and members
  routes/            REST API: auth and boards
  schema.ts          database tables
server/test/         API, real-time and multi-instance tests
client/src/
  components/        React components (board, columns, card dialog, ...)
  lib/boardReducer.ts  client-side board state and optimistic updates
e2e/                 Playwright browser tests
```

## Possible improvements

- Let users add, rename and reorder columns
- Store rate-limit counters in Redis so the limit holds across several servers
- Keep a per-card history of changes
- Add a deployment setup (Docker Compose with PostgreSQL, Redis and two app instances)
