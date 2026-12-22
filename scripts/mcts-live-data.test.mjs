// rust-exception: rung 4. Node tests for the loopback frontend adapter.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createMctsRelayLaneServer } from "./mcts-relay-lane.mjs";
import { normalizeLoadouts, normalizeCareer } from "./mcts-live-data.mjs";
import { aggregateCapture, tempestCapture } from "./mcts-captures.mjs";
import { historyStore } from "./mcts-history-store.mjs";

const context = { window: {}, URLSearchParams };
runInNewContext(readFileSync(new URL("../public/app/discovery-archive.js", import.meta.url), "utf8"), context);
const archive = context.window.DiscoveryArchive;
const id = 16706730, mid = 1283641600;
const row = { player_id: id, match_id: mid, entry_datetime: "2026-12-10T19:12:13Z", queue_id: 424,
  task_force: 1, champion_id: 2092, duration_seconds: 1198, dodged: false, win_status: "Winner",
  kills: 22, deaths: 14, assists: 17, damage_done: null, healing: null, gold_earned: null };
const identity = { player: { id, name: "public", avatar: "25021" } };
function detail() {
  return {
    match: { match_id: mid, map: "Ice Mines", queue_id: 424, queue_name: "Siege", region: "Europe",
      duration_seconds: 1198, winning_task_force: 1, team1_score: 4, team2_score: 1 },
    players: Array.from({length: 10}, (_, i) => ({
      player_id: i === 0 ? id : i + 100, player_name: "participant " + i, champion_id: 2092,
      task_force: i < 5 ? 1 : 2, kills: 22, deaths: 14, assists: 17, damage_done_physical: 45321, healing: 0,
      party_id: i < 2 || i === 5 ? 90 : 0, killing_spree: 6, structure_damage: 24, access: { tier: "verified" },
    })), bans: [],
  };
}

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return "http://127.0.0.1:" + server.address().port;
}
async function setup(t, options = {}) {
  const answers = { "mcts.player.profile": identity, "mcts.player.matches": [row], "mcts.match.detail": detail() };
  const calls = [];
  const relayUrl = await listen(t, createServer(async(req, res) => {
    let input = "";
    for await (const chunk of req) input += chunk;
    const { operation, requestId, args } = JSON.parse(input);
    calls.push([operation, args]);
    const result = answers[operation];
    res.writeHead(result ? 200 : 502, { "content-type": "application/json" });
    res.end(JSON.stringify(result ? { ok: true, operation, requestId, result }
      : { ok: false, operation, requestId, errorCode: "RELAY_OPERATION_FAILED", error: "expected ten participants" }));
  }));
  const root = await listen(t, createMctsRelayLaneServer({ relayUrl, historyFile: ":memory:", cacheTtlMs: 0, ...options }));
  const get = async path => {
    const response = await fetch(root + path);
    return { status: response.status, body: await response.json() };
  };
  return { get, answers, calls };
}

test("retention excludes current events, preserves zero and null, and drops revoked data", async t => {
  const { get, answers } = await setup(t);
  const path = "/players/" + id + "/matches";
  const older = "/archive" + path;
  assert.equal((await get(path)).body[0].damage_done, null);
  assert.deepEqual((await get(older)).body, []);
  answers["mcts.player.matches"] = [{ ...row, match_id: mid + 1, kills: 0 }];
  assert.equal((await get(path)).body[0].kills, 0);
  assert.equal((await get(older)).body[0].match_id, mid);
  answers["mcts.player.profile"] = { ...identity, privacy_flag: 1 };
  assert.equal((await get(older)).status, 403);
  answers["mcts.player.profile"] = identity;
  assert.deepEqual((await get(older)).body, []);
});

test("stored history keys include the public player, match and relay", () => {
  const db = historyStore(":memory:", "live");
  try {
    db.save(id, [row, { ...row, kills: 0 }], "2026-12-10T19:12:13Z");
    assert.deepEqual(db.older(id, []), [{ ...row, kills: 0 }]);
    assert.deepEqual(db.older(2, []), []);
    assert.deepEqual(db.older(id, [row]), []);
  } finally { db.close(); }
});

test("an unavailable scoreboard exposes only its verified owner's summary", async t => {
  const { get, answers } = await setup(t);
  answers["mcts.match.detail"] = null;
  const path = "/matches/" + mid + "?source=mcts&player=" + id;
  const result = await get(path);
  assert.equal(result.status, 502);
  assert.equal(result.body.summary.kills, 22);
  assert.equal((await get(path + "1")).body.summary, undefined);
  answers["mcts.player.matches"] = [];
  answers["mcts.player.profile"] = { player: { id, name: "old", private: true } };
  assert.equal((await get(path)).body.summary, undefined);
  assert.equal((await get("/matches/" + mid + "?reference=tempest")).status, 404);
});

test("actual website validator accepts the marked full mirror with two masked slots", async t => {
  const { get, answers } = await setup(t);
  const payload = answers["mcts.match.detail"];
  for (const i of [2, 3]) Object.assign(payload.players[i], { player_id: 0, player_name: "Private",
    private_slot: i + 1, private_player_id: 100000, private_account_alias: "secret", profile_snapshot: { name: "secret" } });
  const path = "/matches/" + mid + "?source=mcts&player=" + id;
  const { status, body } = await get(path);
  assert.equal(status, 200);
  archive.mctsMatchDetail(body, mid);
  const players = body.matches[0].players;
  assert.deepEqual(players.slice(0, 4).map(row => row.party), [1,1,0,0]);
  assert.equal(players[5].party, 0);
  assert.equal(players[0].kda, 2.18);
  assert.equal(players[0].killing_spree_max, 6);
  assert.equal(players[0].damage_structure, 24);
  assert.equal(players[0].objective_assists, null);
  assert.equal(players[0].healing, 0);
  assert.doesNotMatch(JSON.stringify(body), /access|private_player_id|secret/);
  const profile = (await get("/players/" + id)).body;
  assert.equal(profile.match_metrics[0].damage, 45321);
  assert.equal(profile.player.avatar_id, 25021);
  assert.equal(profile.match_metrics.length, 1);
  payload.players[1].match_id = mid + 1;
  assert.equal((await get(path)).status, 502);
  delete payload.players[1].match_id;
  delete payload.bans;
  assert.equal((await get(path)).status, 502);
});

test("a loadout uses the card catalogue without admitting inventory, levels or ownership guesses", () => {
  const response = { player: { id }, loadouts: [{ loadout_id: 1, cards: [{ id: 13316, level: null, points: null }] }],
    inventory: [{ item_id: 1000 }] };
  const body = normalizeLoadouts(response, id);
  assert.equal(body.inventory, undefined);
  assert.equal(body.loadouts[0].champion_name, "Androxus");
  assert.equal(body.loadouts[0].cards[0].level, null);
  assert.throws(() => normalizeLoadouts(response, id + 1));
  response.loadouts[0].champion_id = 2056;
  assert.throws(() => normalizeLoadouts(response, id));
});

test("public raw career control matches the independent queue and event totals", {
  skip: !process.env.MCTS_REFERENCE_CAREER_FILE,
}, async t => {
  const file = process.env.MCTS_REFERENCE_CAREER_FILE;
  const player = 13874728;
  const source = aggregateCapture(file, player);
  const normalized = normalizeCareer(source.career, source);
  assert.equal(normalized.queues.length, 67);
  const events = source.career.matches;
  assert.equal(events[0].match_id, 1282726390);
  assert.equal(events[0].entry_datetime, "2026-10-17T08:12:33Z");
  assert.equal(events[0].dodged, false);
  assert.equal(events[0].win_status, "Loser");
  assert.equal(events[0].damage_done, null);
  assert.throws(() => aggregateCapture(file, id));
  const { get, answers } = await setup(t, { careerFile: file });
  answers["mcts.player.profile"] = { player: { id: player, name: "public" } };
  const path = "/players/" + player + "/mcts-profile";
  const { body } = await get(path + "?reference=capture");
  assert.equal(body.previewReference, "MCTS capture");
  const rows = body.champion_stats;
  assert.equal(rows.length, 41);
  assert.equal(new Set(rows.map(r => r.champion_id)).size, 22);
  const totals = queue => ["games","wins","losses","kills","deaths","assists"].map(key =>
    rows.filter(row => row.queue_id === queue).reduce((sum, row) => sum + row[key], 0));
  assert.deepEqual(totals(486), [118,72,46,1569,611,1525]);
  assert.deepEqual(totals(424), [42,30,12,710,189,502]);
  assert.equal((await get(path)).status, 502);
});

test("Tempest is an explicit control, never a live substitute", {
  skip: !process.env.MCTS_REFERENCE_MATCH_FILE,
}, async t => {
  const file = process.env.MCTS_REFERENCE_MATCH_FILE;
  const matchId = 1283468576;
  const { get, calls } = await setup(t, { matchFile: file });
  assert.throws(() => tempestCapture(file, mid));
  const { body } = await get("/matches/" + matchId + "?reference=tempest");
  archive.mctsMatchDetail(body, matchId);
  assert.equal(body.previewReference, "Tempest Stats");
  const { match, players, bans } = body.matches[0];
  assert.deepEqual([match.team1_score, match.team2_score, match.map], [4, 2, "Ice Mines"]);
  assert.equal(bans.length, 8);
  assert.deepEqual(players.map(row => row.party), [0,1,0,1,0,0,2,3,3,2]);
  const first = players[0];
  assert.equal(first.damage_done_physical, 75876);
  assert.equal(first.kda, 1.58);
  assert.equal(first.gold_earned, 2961);
  assert.equal(first.items[0].item_level, 0);
  assert.equal(first.cards[0].card_level, 5);
  assert.equal(calls.length, 0);
  assert.equal((await get("/matches/" + matchId)).status, 502);
});
