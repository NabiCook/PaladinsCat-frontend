import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const PROFILE_ID = "16706730";
const MATCH_ID = "1283676580";
const screenshotDir = resolve(__dirname, "screenshots");

test.describe.configure({ mode: "serial" });
// The Next dev server compiles each route on its first request; a cold compile
// of the match page outlives the 30s default, so allow for it.
test.setTimeout(120_000);

test.beforeAll(async () => {
  await mkdir(screenshotDir, { recursive: true });
});

type RenderedRow = {
  champion: string;
  party: number | null;
  talentId: number;
  talentName: string;
  kda: string;
  credits: string;
  objective: string;
  damage: string;
  taken: string;
  shielding: string;
  healing: string;
};

// Captured per-player values for match 1283676580, keyed by champion identity so
// the assertions never depend on display order.
const CAPTURED_ROWS: RenderedRow[] = [
  { champion: "Vora", party: 1, talentId: 25572, talentName: "Unyielding Pressure", kda: "13 / 14 / 21", credits: "3,971", objective: "16", damage: "107,879", taken: "64,259", shielding: "0", healing: "0" },
  { champion: "Furia", party: 2, talentId: 23394, talentName: "Cherish", kda: "7 / 7 / 24", credits: "4,094", objective: "32", damage: "44,055", taken: "47,092", shielding: "11,119", healing: "127,649" },
  { champion: "Kinessa", party: null, talentId: 16456, talentName: "Steady Aim", kda: "28 / 6 / 24", credits: "5,408", objective: "4", damage: "192,018", taken: "47,634", shielding: "0", healing: "0" },
  { champion: "Terminus", party: null, talentId: 19943, talentName: "Undying", kda: "8 / 12 / 14", credits: "3,981", objective: "269", damage: "75,689", taken: "142,541", shielding: "0", healing: "0" },
  { champion: "Khan", party: 3, talentId: 22890, talentName: "Storm of Bullets", kda: "10 / 7 / 30", credits: "4,130", objective: "72", damage: "85,615", taken: "104,766", shielding: "51,478", healing: "7,664" },
  { champion: "Jenos", party: 1, talentId: 19223, talentName: "Luminary", kda: "2 / 7 / 33", credits: "4,360", objective: "34", damage: "12,768", taken: "44,129", shielding: "4,095", healing: "170,311" },
  { champion: "Lian", party: 2, talentId: 18816, talentName: "Alacrity", kda: "14 / 14 / 23", credits: "4,645", objective: "32", damage: "148,587", taken: "70,465", shielding: "0", healing: "0" },
  { champion: "Androxus", party: null, talentId: 19292, talentName: "Dark Stalker", kda: "21 / 15 / 5", credits: "4,281", objective: "14", damage: "89,529", taken: "67,625", shielding: "0", healing: "0" },
  { champion: "Yagorath", party: 3, talentId: 26699, talentName: "Corrosive Acid", kda: "6 / 16 / 15", credits: "3,794", objective: "69", damage: "74,868", taken: "174,065", shielding: "0", healing: "4,259" },
  { champion: "Inara", party: 4, talentId: 16601, talentName: "Mother's Grace", kda: "7 / 14 / 12", credits: "4,293", objective: "342", damage: "80,540", taken: "139,372", shielding: "38,444", healing: "0" },
];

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
  // captured name.
  expect(await page.locator("body").innerText()).toContain("SkyeNo1");
  expect(page.url()).toContain(`/players/${PROFILE_ID}`);

  // The captured level (player.level: 33) renders in the account overview.
  await expect(page.getByText(/Lv\s*33\b/).first()).toBeVisible();

  // Fields the MCTS capture lacks are omitted from the served body (already
  // asserted above for kbm_tier) and render as the em-dash absence marker
  // rather than a fabricated zero.
  expect(Object.hasOwn(body.player, "kbm_tier"), "served player must omit kbm_tier").toBe(false);
  await expect(page.locator(".players-profile-ranked .players-ranked-identity strong")).toHaveText("—");
  await expect(page.locator(".players-profile-ranked .players-ranked-record dd")).toHaveText(["—", "—", "—"]);
  await expect(page.locator(".players-profile-account .players-profile-overall .players-profile-stat dd")).toHaveText([
    "—",
    "—",
    "—",
    "—",
    "—",
  ]);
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
  await expect(page.locator("#browser-scoreboard .status-tag.ranked")).toHaveText("Ranked");

  // The captured loadout is served exactly once, through matches[].fact.players,
  // joined by player_id rather than array position.
  const factPlayers = body.matches[0].fact.players;
  expect(factPlayers).toHaveLength(10);
  for (const [index, player] of body.matches[0].players.entries()) {
    expect(factPlayers[index].player_id).toBe(player.player_id);
  }

  // Captured header values: score, bans and roster size.
  await expect(page.locator(".team-one-score")).toHaveText("4");
  await expect(page.locator(".team-two-score")).toHaveText("3");
  await expect(page.locator("#browser-scoreboard .score-bans .ban-pick")).toHaveCount(8);
  const rows = page.locator("#browser-scoreboard .player-row");
  await expect(rows).toHaveCount(10);
  await expect(page.locator("#browser-scoreboard a.talent-link")).toHaveCount(10);

  // Every rendered row is matched by champion identity, never by display order.
  for (const expected of CAPTURED_ROWS) {
    const row = rows.filter({ has: page.locator(`img.champion-icon[alt="${expected.champion}"]`) });
    await expect(row, `${expected.champion} row`).toHaveCount(1);

    if (expected.party == null) {
      await expect(row.locator(".party-badge")).toHaveCount(0);
    } else {
      await expect(row.locator(".party-badge")).toHaveText(String(expected.party));
    }

    const slug = expected.champion.toLowerCase().replace(/[^a-z0-9]/g, "");
    const talentLink = row.locator(`a.talent-link[href="/stats/loadouts/${slug}?talentId=${expected.talentId}"]`);
    await expect(talentLink).toHaveAttribute("title", expected.talentName);
    await expect(talentLink.locator("img")).toHaveAttribute("alt", expected.talentName);
    await expect(talentLink.locator("img")).toHaveAttribute("src", /Talent[^/]*\.avif$/);

    await expect(row.locator(".metric.kda")).toHaveText(expected.kda);
    await expect(row.locator(".metric.credits")).toHaveText(expected.credits);
    await expect(row.locator(".metric.obj")).toHaveText(expected.objective);
    await expect(row.locator(".metric.damage")).toHaveText(expected.damage);
    await expect(row.locator(".metric.taken")).toHaveText(expected.taken);
    await expect(row.locator(".metric.shield")).toHaveText(expected.shielding);
    await expect(row.locator(".metric.heal")).toHaveText(expected.healing);
  }

  expect(pageErrors).toEqual([]);

  const path = resolve(screenshotDir, "mcts-match.png");
  await page.screenshot({ path, fullPage: true });
  await test.info().attach("mcts-match.png", { path, contentType: "image/png" });
});
