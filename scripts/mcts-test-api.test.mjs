import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { decodePlayerProfileResponse } from "../lib/player-profile-response.ts";
import { createMctsTestApiServer, derivePartyOrdinals, mapMatchEnvelope } from "../scripts/mcts-test-api.mjs";

let server;
let base;

before(async () => {
  server = createMctsTestApiServer({ upstream: null });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server) return;
  await new Promise((resolve) => server.close(resolve));
});

async function get(path) {
  const response = await fetch(base + path);
  return { status: response.status, body: await response.json() };
}

function collectLeaves(value, prefix = "") {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((item) => collectLeaves(item, `${prefix}[]`));
  if (typeof value === "object") {
    return Object.entries(value)
      .filter(([key]) => !(prefix === "" && key === "provenance"))
      .flatMap(([key, child]) => collectLeaves(child, prefix ? `${prefix}.${key}` : key));
  }
  return [{ path: prefix, value }];
}

test("the served profile decodes through the frontend presence-based boundary", async () => {
  const { status, body } = await get("/players/16706730");
  assert.equal(status, 200);
  const decoded = decodePlayerProfileResponse(body);
  assert.equal(decoded.ok, true, decoded.ok ? "" : `${decoded.code} at ${decoded.path}`);
  assert.equal(decoded.value.player.id, "16706730");
  assert.equal(decoded.value.player.name, "SkyeNo1");
  assert.equal(decoded.value.player.level, 33);
  assert.equal(decoded.value.player.avatar_id, 25021);
  assert.equal(body.dataStatus.source, "mcts");
  assert.equal(body.dataStatus.stats_eligible, false);
  assert.equal(body.dataStatus.authoritative, false);
  assert.equal(body.dataStatus.provisional, true);
});

test("absent profile fields are omitted, never zero-filled", async () => {
  const { body } = await get("/players/16706730");
  assert.equal(Object.hasOwn(body.player, "kbm_tier"), false);
  assert.equal(Object.hasOwn(body.player, "kbm_points"), false);
  assert.equal(Object.hasOwn(body.player, "mastery_level"), false);
  assert.equal(Object.hasOwn(body.player, "wins"), false);
  assert.equal(Object.hasOwn(body.player, "losses"), false);
  assert.equal(Object.hasOwn(body.player, "queueRatings"), false);
});

test("the captured match header and roster values are served byte-for-byte", async () => {
  const { status, body } = await get("/matches/1283676580");
  assert.equal(status, 200);
  assert.equal(body.matches.length, 1);
  const detail = body.matches[0];
  assert.equal(detail.match.match_id, 1283676580);
  assert.equal(detail.match.map, "Ranked Serpent Beach");
  assert.equal(detail.match.queue_id, 486);
  assert.equal(detail.match.queue_name, "Ranked Siege");
  assert.equal(detail.match.duration_seconds, 1026);
  assert.equal(detail.match.entry_datetime, "2026-12-12T22:05:55Z");
  assert.equal(detail.match.winning_task_force, 1);
  assert.equal(detail.match.team1_score, 4);
  assert.equal(detail.match.team2_score, 3);
  assert.equal(detail.players.length, 10);
  assert.equal(detail.bans.length, 8);

  const kinessa = detail.players.find((player) => player.champion_name === "Kinessa");
  assert.ok(kinessa);
  assert.equal(kinessa.kills, 28);
  assert.equal(kinessa.damage_done_physical, 192018);
  assert.equal(kinessa.gold_earned, 5408);
  assert.equal(kinessa.objective_assists, 4);
  assert.equal(kinessa.kda, 6.67);
  assert.equal(kinessa.time_in_match, 1035);
  assert.equal("party" in kinessa, false);
  assert.equal(kinessa.win_status, "Winner");
  assert.deepEqual(kinessa.cards[0], { card_id: 11809, card_level: 2 });
  assert.deepEqual(kinessa.items[0], { slot: 1, item_id: 12010, item_level: 1 });
  assert.deepEqual(kinessa.talents, [{ talent_id: 16456 }]);
  assert.ok(detail.players.every((player) => player.healing_self === null));
  assert.ok(detail.players.slice(5).every((player) => player.win_status === "Loser"));
  assert.equal(detail.match.is_ranked, true);
  assert.equal("recovered" in detail.match, false);
  assert.equal("broken" in detail.match, false);
  assert.equal("private" in detail.match, false);
  assert.equal("limited" in detail.match, false);
});

test("party ordinals are first-seen distinct party_id within each task force", async () => {
  const { body } = await get("/matches/1283676580");
  const parties = Object.fromEntries(body.matches[0].players.map((player) => [player.champion_name, player.party ?? null]));
  assert.deepEqual(parties, {
    Vora: 1, Furia: 2, Kinessa: null, Terminus: null, Khan: 3,
    Jenos: 1, Lian: 2, Androxus: null, Yagorath: 3, Inara: 4,
  });
});

test("a repeated party_id shares one ordinal and opposing teams never collide", () => {
  const rows = [
    { player_id: 1, task_force: 1, party_id: 77 },
    { player_id: 2, task_force: 1, party_id: 77 },
    { player_id: 3, task_force: 1, party_id: 88 },
    { player_id: 4, task_force: 1, party_id: 0 },
    { player_id: 5, task_force: 2, party_id: 77 },
  ];
  assert.deepEqual(Object.fromEntries(derivePartyOrdinals(rows)), { 1: 1, 2: 1, 3: 2, 5: 1 });
});

test("the fact projection resolves the captured talent name and icon", async () => {
  const { body } = await get("/matches/1283676580");
  const vora = body.matches[0].fact.players.find((player) => player.player_id === 100001);
  assert.deepEqual(vora.talents, [{
    talent_id: 25572,
    talent_name: "Unyielding Pressure",
    icon_url: "/images/champions/Talent Vora Unyielding Pressure.avif",
  }]);
});

test("the fact projection resolves card and item names and keeps a genuine level zero", async () => {
  const { body } = await get("/matches/1283676580");
  const vora = body.matches[0].fact.players.find((player) => player.player_id === 100001);
  assert.deepEqual(vora.cards[0], { card_id: 25573, card_level: 2, card_name: "A Broken Path" });
  assert.deepEqual(vora.items[0], { slot: 1, item_id: 12010, item_level: 2, item_name: "Life Rip" });
  assert.deepEqual(vora.items[3], { slot: 4, item_id: 13229, item_level: 0, item_name: "Haven" });
});

test("the loadout join follows player_id even when the roster order changes", () => {
  const detail = mapMatchEnvelope({
    match: { match_id: 7 },
    players: [
      { player_id: 22, champion_id: 2491, task_force: 1, talent_id: 23394 },
      { player_id: 11, champion_id: 2536, task_force: 1, talent_id: 25572 },
    ],
    bans: [],
  }).matches[0];
  assert.deepEqual(
    detail.fact.players.map((player) => [player.player_id, player.talents[0].talent_name]),
    [[22, "Cherish"], [11, "Unyielding Pressure"]],
  );
});

test("unknown or champion-inconsistent reference ids keep the captured id without a label", () => {
  const detail = mapMatchEnvelope({
    match: { match_id: 8 },
    players: [
      { player_id: 31, champion_id: 2536, talent_id: 16456, cards: [[999999, 1]], items: [[999999, 2]] },
      { player_id: 32, champion_id: 9999, talent_id: 25572 },
    ],
    bans: [],
  }).matches[0];
  assert.deepEqual(detail.fact.players, [
    {
      player_id: 31,
      talents: [{ talent_id: 16456 }],
      cards: [{ card_id: 999999, card_level: 1 }],
      items: [{ slot: 1, item_id: 999999, item_level: 2 }],
    },
    { player_id: 32, talents: [{ talent_id: 25572 }], cards: [], items: [] },
  ]);
});

test("a player with no captured talent id carries no talent entry", () => {
  const detail = mapMatchEnvelope({
    match: { match_id: 9 },
    players: [{ player_id: 41, champion_id: 2536 }],
    bans: [],
  }).matches[0];
  assert.deepEqual(detail.fact.players[0], { player_id: 41, talents: [], cards: [], items: [] });
});

test("the fact block is served once and the duplicate loadout blocks stay omitted", async () => {
  const { body } = await get("/matches/1283676580");
  assert.equal("matches[].fact" in body.provenance.omitted, false);
  assert.match(body.provenance.omitted["matches[].facts"], /matches\[\]\.fact\.players/);
});

test("the provenance route agrees with both served field maps in both directions", async () => {
  const { body: index } = await get("/_mcts/provenance");
  const match = await get("/matches/1283676580");
  const profile = await get("/players/16706730");
  assert.deepEqual(index.routes["GET /matches/:id"], match.body.provenance);
  assert.deepEqual(index.routes["GET /players/:id"], profile.body.provenance);
});

test("every served non-null field names a capture file and line", async () => {
  for (const route of ["/players/16706730", "/matches/1283676580"]) {
    const { body } = await get(route);
    for (const leaf of collectLeaves(body)) {
      const source = body.provenance?.served?.[leaf.path];
      assert.ok(source, `${route}: no provenance for ${leaf.path}`);
      assert.match(source, /^(derived:|.*\.(rs|json):\d)/, `${route}: ${leaf.path} -> ${source}`);
    }
  }
});

test("history is typed but deliberately empty and fabricated rows are absent", async () => {
  const { status, body } = await get("/players/16706730/matches");
  assert.equal(status, 200);
  assert.equal(body.player_id, 16706730);
  assert.equal(body.source, "mcts");
  assert.equal(body.stats_eligible, false);
  assert.equal(body.row_count, 0);
  assert.deepEqual(body.rows, []);
  assert.match(body.unavailable_reason, /no captured history body/);
});

test("/auth/me reports a guest session so the match loader can finish", async () => {
  const response = await fetch(`${base}/auth/me`);
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.match(body.error, /not authenticated/);
});

test("an uncaptured match id is a 404 that names the captured id", async () => {
  const { status, body } = await get("/matches/999999999");
  assert.equal(status, 404);
  assert.equal(body.captured, 1283676580);
  assert.match(body.error, /no captured match/);
});

test("an uncaptured player id is a 404 that names the captured id", async () => {
  const { status, body } = await get("/players/999999999");
  assert.equal(status, 404);
  assert.equal(body.captured, 16706730);
  assert.match(body.error, /no captured profile/);
});
