import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { decodePlayerProfileResponse } from "../lib/player-profile-response.ts";
import { createMctsTestApiServer, derivePartyOrdinals, mapMatchEnvelope } from "../scripts/mcts-test-api.mjs";
import { MCTS_PROFILE_CAPTURE, MCTS_PROFILE_CAPTURE_SHA256 } from "../test/fixtures/mcts-captures.mjs";

let server;
let base;

/**
 * Blocks that are served but carry no per-field mapping: `provenance` is the
 * map itself and `metadata` is the capture's own provenance record (row counts,
 * selection reason, file sha). Their content is asserted directly instead.
 */
const OPAQUE_CAPTURE_BLOCKS = new Set(["provenance", "metadata"]);

/** Provenance sources the career route is allowed to name. */
const CAREER_SOURCE = /^(derived:|mcts_player|mcts_player_champion_stats|mcts_player_match|champions:|absent:)/;

/** The captured career row without the read-time `games` sum, for one-to-one comparison. */
function withoutGames(row) {
  return Object.fromEntries(Object.entries(row).filter(([field]) => field !== "games"));
}

/** Group served career rows by queue id: rows and games, the two figures the tab bar splits on. */
function groupByQueue(rows) {
  const groups = new Map();
  for (const row of rows) {
    const group = groups.get(row.queue_id) ?? { rows: 0, games: 0 };
    group.rows += 1;
    group.games += row.games;
    groups.set(row.queue_id, group);
  }
  return groups;
}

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
      .filter(([key]) => !(prefix === "" && OPAQUE_CAPTURE_BLOCKS.has(key)))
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

/** Party badge per roster row, in capture order; `null` where no badge is drawn. */
function badges(rows) {
  const ordinals = derivePartyOrdinals(rows);
  return rows.map((row) => ordinals.get(row.player_id) ?? null);
}

test("the captured match renders no party badge at all", async () => {
  const { body } = await get("/matches/1283676580");
  assert.deepEqual(body.matches[0].players.map((player) => player.party ?? null),
    [null, null, null, null, null, null, null, null, null, null]);
});

test("a match whose party ids never repeat renders zero badges", () => {
  const rows = [
    { player_id: 1, task_force: 1, party_id: 71 },
    { player_id: 2, task_force: 1, party_id: 72 },
    { player_id: 3, task_force: 1, party_id: 0 },
    { player_id: 4, task_force: 1, party_id: 0 },
    { player_id: 5, task_force: 1, party_id: 73 },
    { player_id: 6, task_force: 2, party_id: 81 },
    { player_id: 7, task_force: 2, party_id: 82 },
    { player_id: 8, task_force: 2, party_id: 0 },
    { player_id: 9, task_force: 2, party_id: 83 },
    { player_id: 10, task_force: 2, party_id: 84 },
  ];
  assert.deepEqual(badges(rows), [null, null, null, null, null, null, null, null, null, null]);
});

test("only a group of two or more players gets a badge, numbered across the match", () => {
  const rows = [
    { player_id: 1, task_force: 1, party_id: 501 },
    { player_id: 2, task_force: 1, party_id: 501 },
    { player_id: 3, task_force: 1, party_id: 502 },
    { player_id: 4, task_force: 1, party_id: 502 },
    { player_id: 5, task_force: 1, party_id: 0 },
    { player_id: 6, task_force: 2, party_id: 601 },
    { player_id: 7, task_force: 2, party_id: 601 },
    { player_id: 8, task_force: 2, party_id: 602 },
    { player_id: 9, task_force: 2, party_id: 0 },
    { player_id: 10, task_force: 2, party_id: 0 },
  ];
  // Team 2's group continues the numbering at 3; the solo, the one-member
  // group 602 and both zero ids carry no badge.
  assert.deepEqual(badges(rows), [1, 1, 2, 2, null, 3, 3, null, null, null]);
});

test("the same party id on opposing teams is two separate badges", () => {
  const rows = [
    { player_id: 1, task_force: 1, party_id: 501 },
    { player_id: 2, task_force: 1, party_id: 501 },
    { player_id: 3, task_force: 1, party_id: 0 },
    { player_id: 4, task_force: 1, party_id: 0 },
    { player_id: 5, task_force: 1, party_id: 0 },
    { player_id: 6, task_force: 2, party_id: 501 },
    { player_id: 7, task_force: 2, party_id: 501 },
    { player_id: 8, task_force: 2, party_id: 0 },
    { player_id: 9, task_force: 2, party_id: 0 },
    { player_id: 10, task_force: 2, party_id: 0 },
  ];
  assert.deepEqual(badges(rows), [1, 1, null, null, null, 2, 2, null, null, null]);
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

test("the checked-in career fixture is the captured file, byte for byte", () => {
  const bytes = readFileSync(new URL("../test/fixtures/mcts-champstats-1994750.json", import.meta.url));
  assert.equal(bytes.length, 287101);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), MCTS_PROFILE_CAPTURE_SHA256);
  assert.equal(MCTS_PROFILE_CAPTURE.player.player_id, 1994750);
});

test("the private career profile serves the captured identity at the root", async () => {
  const { status, body } = await get("/players/1994750/mcts-profile");
  assert.equal(status, 200);
  assert.deepEqual(
    Object.fromEntries(Object.keys(body).filter((key) => key !== "provenance" && key !== "metadata" && key !== "champion_stats" && key !== "champions" && key !== "matches" && key !== "mastery").map((key) => [key, body[key]])),
    {
      player_id: 1994750,
      mcts_player_id: 38656700414,
      name: "Barø",
      gamer_tag: "Dharix",
      privacy_flag: 1,
      is_private: true,
      status: "private",
      xp_level: 1503414192,
      source: "mcts",
      first_seen_at: "2026-11-03T14:22:07+00:00",
      last_observed_at: "2026-11-03T14:22:07+00:00",
      captured_at_utc: "2026-12-15T19:36:55.878746Z",
    },
  );
  assert.equal(body.metadata.captured_at_utc, body.captured_at_utc);
  assert.deepEqual(body.metadata.source_row_counts.mcts_player_champion_stats.rows_for_player, 261);
});

test("every captured career row is served one-to-one with the fixture", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  assert.equal(body.champion_stats.length, 261);
  assert.equal(body.champion_stats.length, MCTS_PROFILE_CAPTURE.champion_stats.length);
  const servedByKey = new Map(body.champion_stats.map((row) => [`${row.queue_id}:${row.champion_id}`, row]));
  assert.equal(servedByKey.size, 261, "the (queue_id, champion_id) key must stay unique");
  for (const captured of MCTS_PROFILE_CAPTURE.champion_stats) {
    const served = servedByKey.get(`${captured.queue_id}:${captured.champion_id}`);
    assert.ok(served, `missing career row ${captured.queue_id}/${captured.champion_id}`);
    // Every captured counter is served verbatim, genuine zeros included.
    assert.deepEqual(withoutGames(served), captured, `row ${captured.queue_id}/${captured.champion_id}`);
  }
});

test("the four named modes keep their captured rows and games", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  const groups = groupByQueue(body.champion_stats);
  const named = [486, 424, 452, 469].reduce((carry, queueId) => ({ ...carry, [queueId]: groups.get(queueId) }), {});
  assert.deepEqual(named, {
    486: { rows: 27, games: 57 },
    424: { rows: 58, games: 12254 },
    452: { rows: 56, games: 4348 },
    469: { rows: 55, games: 2267 },
  });
  assert.equal(groups.size, 19);
});

test("fifty-six champions carry rows in more than one queue", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  const queuesByChampion = new Map();
  for (const row of body.champion_stats) {
    const queues = queuesByChampion.get(row.champion_resolved_id) ?? new Set();
    queues.add(row.queue_id);
    queuesByChampion.set(row.champion_resolved_id, queues);
  }
  assert.equal(queuesByChampion.size, 59);
  assert.equal([...queuesByChampion.values()].filter((queues) => queues.size > 1).length, 56);
});

test("a witness career row reconciles and a genuine zero stays present", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  const androxus = body.champion_stats.find((row) => row.queue_id === 424 && row.champion_name === "Androxus");
  assert.ok(androxus);
  assert.deepEqual(
    {
      champion_id: androxus.champion_id,
      champion_resolved_id: androxus.champion_resolved_id,
      wins: androxus.wins,
      losses: androxus.losses,
      kills: androxus.kills,
      deaths: androxus.deaths,
      assists: androxus.assists,
      minion_kills: androxus.minion_kills,
      games: androxus.games,
    },
    {
      champion_id: 2205,
      champion_resolved_id: 2205,
      wins: 469,
      losses: 462,
      kills: 9733,
      deaths: 8562,
      assists: 6598,
      minion_kills: 3131,
      games: 931,
    },
  );
  // A counter that is genuinely 0 in every captured row is data, not an absence.
  assert.equal(androxus.building_kills, 0);
  assert.equal(Object.hasOwn(androxus, "building_kills"), true);
  // A captured uint32 wrap-around is served as captured, never "cleaned up".
  const wrapped = body.champion_stats.find((row) => row.queue_id === 452 && row.champion_name === "Androxus");
  assert.equal(wrapped.kills_wild_juggernaut, 4294966766);
});

test("career rows serve the games sum but never win_rate or kda", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  for (const row of body.champion_stats) {
    assert.equal(row.games, row.wins + row.losses, `games for ${row.queue_id}/${row.champion_id}`);
    assert.equal(Object.hasOwn(row, "win_rate"), false, `win_rate served on ${row.queue_id}/${row.champion_id}`);
    assert.equal(Object.hasOwn(row, "kda"), false, `kda served on ${row.queue_id}/${row.champion_id}`);
  }
  // The renderer prefers a served row.kda over its own formula (privateKdaText,
  // public/app/discovery-player-details.js:501); serving it would replace the
  // half-assist value the private path renders.
  assert.match(body.provenance.omitted["champion_stats[].kda"], /kills \+ assists\/2/);
});

test("champion identity is served without xp or level and the absence is stated", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  assert.equal(body.champions.length, 59);
  for (const champion of body.champions) {
    assert.deepEqual(Object.keys(champion).sort(), ["champion_id", "champion_name"]);
  }
  assert.deepEqual(body.mastery, {
    status: "absent",
    rows: [],
    reason: "account is MCTS-only; no player_champions row",
  });
  assert.match(body.provenance.omitted["champions[].xp"], /player_champions/);
  assert.match(body.provenance.omitted["champions[].level"], /player_champions/);
});

test("the seven unmapped queues keep all fifty rows and invent no name", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  const unmapped = new Set([481, 10279, 10307, 10325, 10336, 10342, 10343]);
  const rows = body.champion_stats.filter((row) => unmapped.has(row.queue_id));
  assert.equal(rows.length, 50);
  assert.deepEqual([...new Set(rows.map((row) => row.queue_id))].sort((a, b) => a - b), [...unmapped].sort((a, b) => a - b));
  for (const row of [...body.champion_stats, ...body.matches]) {
    assert.equal(Object.hasOwn(row, "queue_name"), false, `queue_name inventable on queue ${row.queue_id}`);
  }
  assert.match(body.provenance.omitted["champion_stats[].queue_name"], /PRIVATE_QUEUES/);
  assert.match(body.provenance.omitted["champion_stats[].queue_name"], /481, 10279, 10307, 10325, 10336, 10342, 10343/);
  assert.match(
    body.provenance.omitted["champion_stats[].queue_name"],
    /paladinscat-wiki\/documents\/04-game-data\/queue-ids\.md/,
  );
  assert.match(body.provenance.omitted["champion_stats[].queue_name"], /never guessed/);
});

test("the four imported matches are served verbatim and attributed", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  assert.deepEqual(body.matches, MCTS_PROFILE_CAPTURE.matches);
  assert.equal(body.matches.length, 4);
  for (const row of body.matches) {
    assert.equal(row.paladinscat_match, false);
    assert.equal(row.private_player_id, null);
    assert.equal(row.level, 0);
  }
});

test("the two KDA formulas diverge on the captured counters", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  const rows = body.champion_stats.filter((row) => row.champion_name === "Androxus");
  const kills = rows.reduce((total, row) => total + row.kills, 0);
  const deaths = rows.reduce((total, row) => total + row.deaths, 0);
  const assists = rows.reduce((total, row) => total + row.assists, 0);
  // public/app/discovery-player-details.js:500 — the private path halves the assists.
  const rendererKda = (kills + assists / 2) / Math.max(deaths, 1);
  // mcts_profile.rs:106 — the backend credits every assist.
  const backendKda = (kills + assists) / Math.max(deaths, 1);
  assert.deepEqual([kills, deaths, assists], [19782, 16524, 13134]);
  assert.equal(rendererKda.toFixed(2), "1.59");
  assert.equal(backendKda.toFixed(2), "1.99");
  assert.notEqual(rendererKda.toFixed(2), backendKda.toFixed(2));
  // The divergence is the reason the body serves no kda at all.
  assert.equal(body.champion_stats.some((row) => Object.hasOwn(row, "kda")), false);
});

test("the public route 404s for the private account and stays 200 for the public fixture", async () => {
  const priv = await get("/players/1994750");
  assert.equal(priv.status, 404);
  assert.match(priv.body.error, /no captured profile/);
  const pub = await get("/players/16706730");
  assert.equal(pub.status, 200);
  assert.equal(pub.body.player.id, 16706730);
});

test("the career provenance walker explains every served leaf and duplicates nothing", async () => {
  const { body } = await get("/players/1994750/mcts-profile");
  const served = body.provenance.served;
  const omitted = body.provenance.omitted;
  for (const leaf of collectLeaves(body)) {
    const source = served[leaf.path];
    assert.ok(source, `no provenance for ${leaf.path}`);
    assert.match(source, CAREER_SOURCE, `${leaf.path} -> ${source}`);
  }
  for (const path of Object.keys(served)) {
    assert.equal(Object.hasOwn(omitted, path), false, `${path} is both served and omitted`);
  }
  // The capture block is opaque on purpose; its identity is pinned by the sha.
  assert.match(served.metadata, new RegExp(MCTS_PROFILE_CAPTURE_SHA256));
});

test("the provenance route covers the career endpoint", async () => {
  const { body: index } = await get("/_mcts/provenance");
  const career = await get("/players/1994750/mcts-profile");
  assert.deepEqual(index.routes["GET /players/:id/mcts-profile"], career.body.provenance);
  assert.equal(index.routes["GET /players/:id/mcts-profile"].served["champion_stats[].wins"],
    "mcts_player_champion_stats:wins; migration=302_mcts_match_history.sql; player_id=1994750; key=(queue_id,champion_id)");
});

