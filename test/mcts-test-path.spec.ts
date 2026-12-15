import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const PROFILE_ID = "16706730";
const MATCH_ID = "1283676580";
const screenshotDir = resolve(__dirname, "screenshots");

test.beforeAll(async () => {
  await mkdir(screenshotDir, { recursive: true });
});

test("the MCTS profile page renders the captured player without fabricated values", async ({ page }) => {
  const response = await page.request.get(`/api/players/${PROFILE_ID}`);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.player).toMatchObject({
    id: 16706730,
    name: "SkyeNo1",
    level: 33,
    avatar_id: 25021,
  });
  for (const key of ["kbm_tier", "kbm_points", "mastery_level", "wins", "losses"]) {
    expect(Object.hasOwn(body.player, key), `served player must omit ${key}`).toBe(false);
  }

  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(`/players/${PROFILE_ID}`);
  await expect(page.getByRole("heading", { name: "SkyeNo1", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".players-profile-hero")).toBeVisible();

  // The SPA hero replaces its provisional "Player 16706730" heading with the
  // captured name and renders the numeric id in its profile shortcut links.
  expect(await page.locator("body").innerText()).toContain("SkyeNo1");
  expect(page.url()).toContain(`/players/${PROFILE_ID}`);
  await expect(page.locator(`a[href*="/players/${PROFILE_ID}"]`).first()).toBeVisible();
  expect(pageErrors).toEqual([]);

  const path = resolve(screenshotDir, "mcts-profile.png");
  await page.screenshot({ path, fullPage: true });
  await test.info().attach("mcts-profile.png", { path, contentType: "image/png" });
});

test("the MCTS match page renders the captured map, id, roster and team 1 winner", async ({ page }) => {
  const response = await page.request.get(`/api/matches/${MATCH_ID}?skipRecovery=true`);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.matches[0].match.map).toBe("Ranked Serpent Beach");

  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(`/matches/${MATCH_ID}`);
  await expect(page.getByRole("heading", { name: `Match ${MATCH_ID}` })).toBeVisible({ timeout: 30_000 });
  // The scoreboard strips the "Ranked " queue prefix when rendering the map
  // name; the captured full map string is asserted on the API body above.
  await expect(page.getByText("Serpent Beach", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(MATCH_ID, { exact: true }).first()).toBeVisible();
  // Champion names are rendered as the visible champion icon title/alt.
  await expect(page.locator('[title="Kinessa"]').first()).toBeVisible();
  await expect(page.locator('[title="Jenos"]').first()).toBeVisible();

  const teamOne = page.locator("#team-one-summary");
  const teamTwo = page.locator("#team-two-summary");
  await expect(teamOne).toBeVisible();
  await expect(teamTwo).toBeVisible();
  await expect(teamOne).toContainText(/Victory|Win/i);
  await expect(teamTwo).toContainText(/Defeat|Loss/i);
  expect(pageErrors).toEqual([]);

  const path = resolve(screenshotDir, "mcts-match.png");
  await page.screenshot({ path, fullPage: true });
  await test.info().attach("mcts-match.png", { path, contentType: "image/png" });
});
