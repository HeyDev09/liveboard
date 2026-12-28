import { spawn, type ChildProcess } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { e2eDatabaseUrl } from "./db-url.ts";

/** A separate browser session (own login) per person. */
async function person(browser: Browser, username: string, baseURL?: string): Promise<Page> {
  const context = await browser.newContext(baseURL ? { baseURL } : {});
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Your boards" })).toBeVisible();
  return page;
}

async function shareNewBoard(owner: Page, other: Page, otherName: string, boardName: string) {
  await owner.getByPlaceholder("New board name").fill(boardName);
  await owner.getByRole("button", { name: "Create board" }).click();
  await expect(owner.getByRole("heading", { name: boardName })).toBeVisible();
  await owner.getByPlaceholder("Add by username").fill(otherName);
  await owner.getByRole("button", { name: "Add", exact: true }).click();
  await expect(owner.getByText(`${otherName} can now open this board.`)).toBeVisible();
  await other.reload();
  await other.getByRole("link", { name: boardName }).click();
  await expect(other.getByRole("heading", { name: boardName })).toBeVisible();
}

const column = (page: Page, name: string) => page.getByTestId(`column-${name}`);

test("two people see each other's changes live", async ({ browser }) => {
  const riya = await person(browser, "riya");
  const aman = await person(browser, "aman");
  await shareNewBoard(riya, aman, "aman", "College fest");

  // Both are shown as online, on both screens.
  await expect(riya.getByTestId("presence").locator(".avatar")).toHaveCount(2);
  await expect(aman.getByTestId("presence").locator(".avatar")).toHaveCount(2);
  await expect(riya.getByTestId("connection")).toHaveText("Live");

  // Riya adds cards; Aman sees them without reloading.
  await riya.getByLabel("Add a card to To do").fill("Book the auditorium");
  await riya.getByLabel("Add a card to To do").press("Enter");
  await riya.getByLabel("Add a card to To do").fill("Print posters");
  await riya.getByLabel("Add a card to To do").press("Enter");
  await expect(column(aman, "To do").locator(".card")).toHaveText(["Book the auditorium", "Print posters"]);

  // Aman drags a card to Done; Riya sees it move.
  await column(aman, "To do").getByText("Book the auditorium").dragTo(column(aman, "Done"));
  await expect(column(riya, "Done").locator(".card")).toHaveText(["Book the auditorium"]);
  await expect(column(riya, "To do").locator(".card")).toHaveText(["Print posters"]);

  // Aman drags "Print posters" above "Book the auditorium" in Done.
  await column(aman, "To do").getByText("Print posters").dragTo(column(aman, "Done").getByText("Book the auditorium"), {
    targetPosition: { x: 20, y: 2 },
  });
  await expect(column(riya, "Done").locator(".card")).toHaveText(["Print posters", "Book the auditorium"]);

  // Riya edits notes; Aman sees them when he opens the card.
  await column(riya, "Done").getByText("Print posters").click();
  await riya.getByRole("textbox", { name: "Notes", exact: true }).fill("A3 size, 50 copies");
  await riya.getByRole("button", { name: "Save" }).click();
  await riya.getByRole("button", { name: "Close" }).click();
  await expect(column(aman, "Done").locator(".card", { hasText: "Print posters" }).locator(".card-has-notes")).toBeVisible();
  await column(aman, "Done").getByText("Print posters").click();
  await expect(aman.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("A3 size, 50 copies");
  await expect(aman.getByText("by riya")).toBeVisible();

  // Aman deletes it; it disappears for Riya.
  await aman.getByRole("button", { name: "Delete" }).click();
  await expect(column(riya, "Done").locator(".card")).toHaveText(["Book the auditorium"]);

  // Everything is saved: a reload shows the same board.
  await riya.reload();
  await expect(column(riya, "Done").locator(".card")).toHaveText(["Book the auditorium"]);
});

test("when two people edit the same card, the second save is undone and the latest version is shown", async ({ browser }) => {
  const neha = await person(browser, "neha");
  const kabir = await person(browser, "kabir");
  await shareNewBoard(neha, kabir, "kabir", "Shared notes");
  await neha.getByLabel("Add a card to To do").fill("Venue");
  await neha.getByLabel("Add a card to To do").press("Enter");
  await expect(column(kabir, "To do").locator(".card")).toHaveText(["Venue"]);

  // Both open the card. Neha starts typing but doesn't save yet.
  await column(neha, "To do").getByText("Venue").click();
  await neha.getByRole("textbox", { name: "Title", exact: true }).fill("Venue: main hall");
  await column(kabir, "To do").getByText("Venue").click();
  await kabir.getByRole("textbox", { name: "Title", exact: true }).fill("Venue: open ground");
  await kabir.getByRole("button", { name: "Save" }).click();

  // Neha is warned, and her save is rejected.
  await expect(neha.getByText("Someone else just changed this card")).toBeVisible();
  await neha.getByRole("button", { name: "Save" }).click();
  await expect(neha.getByText("Someone else changed this card first")).toBeVisible();
  await neha.getByRole("button", { name: "Close" }).click();
  await expect(column(neha, "To do").locator(".card")).toHaveText(["Venue: open ground"]);
  await expect(column(kabir, "To do").locator(".card")).toHaveText(["Venue: open ground"]);
});

test("shows wrong logins and keeps people out of boards that aren't theirs", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByLabel("Username").fill("nobody");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Wrong username or password.")).toBeVisible();

  const owner = await person(browser, "owner1");
  await owner.getByPlaceholder("New board name").fill("Private");
  await owner.getByRole("button", { name: "Create board" }).click();
  await expect(owner.getByRole("heading", { name: "Private" })).toBeVisible();
  const boardUrl = owner.url();

  const outsider = await person(browser, "outsider");
  await outsider.goto(boardUrl);
  await expect(outsider.getByText("You are not on this board.")).toBeVisible();
});

// Starts an extra server on its own port (same database), so the test can stop and restart it.
async function extraServer(port: number): Promise<ChildProcess> {
  const child = spawn("node", ["dist/server/src/index.js"], {
    cwd: "server",
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: e2eDatabaseUrl(),
      JWT_SECRET: "e2e-secret-that-is-long-enough",
      REDIS_URL: "",
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    const up = await fetch(`http://localhost:${port}/api/health`).then((r) => r.ok, () => false);
    if (up) return child;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server on port ${port} did not start`);
}

test("catches up on missed changes after its server restarts", async ({ browser }) => {
  // Asha uses the main server; Ravi uses a second one that will go down.
  let raviServer = await extraServer(4101);
  try {
    const asha = await person(browser, "asha");
    const ravi = await person(browser, "ravi", "http://localhost:4101");
    await asha.getByPlaceholder("New board name").fill("Restart test");
    await asha.getByRole("button", { name: "Create board" }).click();
    await asha.getByPlaceholder("Add by username").fill("ravi");
    await asha.getByRole("button", { name: "Add", exact: true }).click();
    await expect(asha.getByText("ravi can now open this board.")).toBeVisible();
    await ravi.reload();
    await ravi.getByRole("link", { name: "Restart test" }).click();
    await expect(ravi.getByTestId("connection")).toHaveText("Live");

    raviServer.kill("SIGKILL");
    await expect(ravi.getByTestId("connection")).toHaveText("Reconnecting...");

    await asha.getByLabel("Add a card to To do").fill("Added while Ravi was cut off");
    await asha.getByLabel("Add a card to To do").press("Enter");
    await expect(column(asha, "To do").locator(".card")).toHaveText(["Added while Ravi was cut off"]);

    raviServer = await extraServer(4101);
    await expect(ravi.getByTestId("connection")).toHaveText("Live", { timeout: 15_000 });
    await expect(column(ravi, "To do").locator(".card")).toHaveText(["Added while Ravi was cut off"]);
  } finally {
    raviServer.kill("SIGKILL");
  }
});
