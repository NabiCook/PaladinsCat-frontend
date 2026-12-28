// rust-exception: rung 4. Node tests for the loopback frontend adapter.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createMctsRelayLaneServer } from "./mcts-relay-lane.mjs";
import { normalizeLoadouts, normalizeCareer, factPlayerFor } from "./mcts-live-data.mjs";
import { aggregateCapture, tempestCapture, tempestScores } from "./mcts-captures.mjs";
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

test("live profile and history keep valid zeroes and reject mixed, private or malformed values", async t => {
  const { get, answers } = await setup(t);
  const path = "/players/" + id;
  answers["mcts.player.profile"] = { player: { ...identity.player, name: " public ", level: 0, portal_id: 12 } };
  const profile = (await get(path)).body.player;
  assert.deepEqual(profile, { id, name: "public", level: 0, avatar: "25021", avatar_id: 25021 });
  answers["mcts.player.matches"] = [{ ...row, kills: 0, assists: undefined, kda: 123, healing: 0 }];
  const history = (await get(path + "/matches")).body;
  archive.mctsHistory(history, id);
  assert.equal(history[0].champion_name, "Cassie");
  assert.equal(history[0].kda, undefined);
  assert.deepEqual([history[0].kills, history[0].assists, history[0].healing], [0, null, 0]);
  for (const bad of [[{ ...row, task_force: 3 }], [{ ...row, private_profile: true }],
    { source: "hirez", rows: [row] }]) {
    answers["mcts.player.matches"] = bad;
    assert.equal((await get(path + "/matches")).status, 502);
  }
  answers["mcts.player.profile"] = { player: { ...identity.player, level: false } };
  assert.equal((await get(path)).status, 502);
  answers["mcts.player.profile"] = { ...identity, player_id: id + 1 };
  assert.equal((await get(path)).status, 502);
});

test("career uses queue-specific raw counters, ignores relay K/D and preserves unknowns", async t => {
  const { get, answers } = await setup(t);
  const path = "/players/" + id + "/mcts-profile";
  const entry = { champion_id: 2092, queue_id: 424, kills: 22, deaths: 14, assists: 17, wins: 4, losses: 1,
    kda: 1.57, games: 1000, win_rate: 0.4 };
  const stats = [entry, { ...entry, queue_id: 486, deaths: 0, wins: 0 }, { ...entry, queue_id: 469,
    assists: undefined, losses: null, kills_double: 0 }];
  answers["mcts.player.champions"] = {
    player_id: id, row_count: 3, champions: stats, queues: [{ queue_id: 424, queue_type_value_id: 2 }],
    career: { player_id: id, champion_stats: stats, champions: [{ champion_id: 2092 }],
      matches: [{ match_id: mid, queue_id: 424, entry_datetime_utc: row.entry_datetime }],
      mastery: { available: false, rows: [{ private_player_id: 1000 }] } },
  };
  const { status, body } = await get(path);
  assert.equal(status, 200);
  const [casual, ranked, missing] = body.champion_stats;
  assert.deepEqual([casual.games, casual.kda, casual.win_rate], [5, 2.18, undefined]);
  assert.deepEqual([ranked.games, ranked.kda, ranked.deaths], [1, null, 0]);
  assert.deepEqual([missing.games, missing.kda, missing.assists, missing.kills_double], [null, null, null, 0]);
  assert.equal(body.queues[0].queue_type_value_id, 2);
  assert.equal(body.matches[0].entry_datetime, row.entry_datetime);
  assert.deepEqual(body.mastery, { status: "absent" });
  entry.player_id = id + 1;
  assert.equal((await get(path)).status, 502);
  delete entry.player_id;
  entry.private_profile = true;
  assert.equal((await get(path)).status, 502);
});

test("detail rates use the match duration, and deathless KDA and missing rates stay null", async t => {
  const { get, answers } = await setup(t);
  const payload = answers["mcts.match.detail"];
  const path = "/matches/" + mid + "?source=mcts&player=" + id;
  Object.assign(payload.players[0], { deaths: 0, kda: 30.5, healing_self: 599, gold_earned: 1198,
    time_in_match: 599, damage_per_minute: 9999, gold_per_minute: 9999, mitigation_per_minute: 9999 });
  delete payload.players[1].assists;
  payload.players[2].kills = payload.players[2].assists = 0;
  const { body } = await get(path);
  archive.mctsMatchDetail(body, mid);
  const [first, second, third] = body.matches[0].players;
  assert.deepEqual([first.kda, first.deaths, second.kda, second.assists, third.kda], [null, 0, null, null, 0]);
  assert.deepEqual([first.damage_per_minute, first.gold_per_minute, first.healing_per_minute,
    first.self_healing_per_minute, first.mitigation_per_minute], [2269.83, 60, 0, 30, null]);
  const metrics = (await get("/players/" + id)).body.match_metrics[0];
  assert.deepEqual([metrics.healing, metrics.healing_self, metrics.duration_seconds], [0, 599, 1198]);
  payload.match.duration_seconds = 0;
  assert.equal((await get(path)).body.matches[0].players[0].damage_per_minute, null);
  payload.players[0].privacy_flag = 1;
  assert.equal((await get(path)).status, 502);
});

test("an unavailable scoreboard exposes only its verified owner's summary", async t => {
  const { get, answers } = await setup(t);
  answers["mcts.match.detail"] = null;
  const path = "/matches/" + mid + "?source=mcts&player=" + id;
  const result = await get(path);
  assert.equal(result.status, 502);
  assert.equal(result.body.summary.kills, 22);
  assert.equal(archive.mctsProfile(result.body.summaryProfile, id).name, 'public');
  assert.equal(result.body.observedPlayer, undefined);
  assert.equal((await get(path + "1")).body.summary, undefined);
  answers["mcts.player.matches"] = [];
  answers["mcts.player.profile"] = { player: { id, name: "old", private: true } };
  assert.equal((await get(path)).body.summary, undefined);
  assert.equal((await get("/matches/" + mid + "?reference=tempest")).status, 404);
});

test("a bare match link resolves only one retained owner and checks live access again", async t => {
  const { get, answers } = await setup(t);
  answers["mcts.match.detail"] = null;
  const path = "/matches/" + mid + "?source=mcts";
  assert.equal((await get(path)).body.summary, undefined);
  await get("/players/" + id + "/matches");
  const { status, body } = await get(path);
  assert.equal(status, 502);
  assert.equal(body.observedPlayer, id);
  assert.equal(body.summary.player_id, id);
  assert.equal(body.summaryProfile.player.name, "public");
  for (const suffix of ["&player=", "&player=0", "&player=" + id + "&player=42"]) {
    assert.equal((await get(path + suffix)).body.summary, undefined);
  }
  answers["mcts.player.profile"] = { player: { id, name: "public", is_private: true } };
  assert.equal((await get(path)).body.summary, undefined);
  answers["mcts.player.profile"] = identity;
  assert.equal((await get(path)).body.summary, undefined);
});

test("history cannot choose a different viewer's match context", () => {
  const store = historyStore(":memory:", "live");
  try {
    store.save(id, [row], row.entry_datetime);
    assert.equal(store.observedPlayer(mid), id);
    store.save(5, [{ ...row, player_id: 5 }], row.entry_datetime);
    assert.equal(store.observedPlayer(mid), null);
  } finally { store.close(); }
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
  assert.doesNotMatch(JSON.stringify(body), /access|private_player_id|secret|profile_snapshot/);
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
  response.loadouts[0].cards[0].player_id = id + 1;
  assert.throws(() => normalizeLoadouts(response, id));
  delete response.loadouts[0].cards[0].player_id;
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
  const stat = (queue, name) => rows.find(row => row.queue_id === queue && row.champion_name === name);
  assert.equal(stat(486, "Skye").kda, 2.95);
  assert.equal(stat(424, "Skye").kda, 5.43);
  assert.equal(stat(424, "Ying").kda, null);
  assert.equal((await get(path)).status, 502);
});

test("the comparison reader orients a sweep by team and keeps surrender scores literal", () => {
  const input = {queueId:486, winningTaskForce:2, side1Score:4, side2Score:0, surrendered:false};
  assert.deepEqual(tempestScores(input), [0,4]);
  assert.deepEqual(tempestScores({...input,side1Score:1,side2Score:2,surrendered:true}), [1,2]);
  assert.throws(() => tempestScores({...input,side1Score:3,side2Score:1}), /Inconsistent/);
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

test("native item IDs keep their owner and level when the artwork index differs", () => {
  const data = name => JSON.parse(readFileSync(new URL("../public/data/paladins-"+name+".json", import.meta.url), "utf8"));
  const bindings = data("mcts-build-ids");
  for (const kind of ["card","talent"]) {
    const catalog = new Map(data(kind+"-reference").map(entry => [entry.id,entry]));
    for (const [key,[owner,asset]] of Object.entries(bindings[kind+"s"])) {
      const id = Number(key);
      const row = { player_id:7, champion_id:owner, cards:[{card_id:id,card_level:4}], talents:[{talent_id:id}] };
      const fact = factPlayerFor(row,row)[kind+"s"][0];
      assert.equal(catalog.get(asset).championId,owner);
      assert.equal(fact[kind+"_id"],id);
      assert.equal(fact[kind+"_name"],catalog.get(asset).name);
      if (kind === "card") assert.equal(fact.card_level,4);
      const other = factPlayerFor(row,{...row,champion_id:owner+1})[kind+"s"][0];
      assert.equal(other[kind+"_name"],undefined);
    }
  }
});

test("every audited shop ID preserves the actual slot, zero-based level and store name", () => {
  const store = JSON.parse(readFileSync(new URL("../public/data/paladins-active-items.json", import.meta.url), "utf8"));
  for (const { fallbackId, name } of store.items) {
    for (const level of [0,1,2]) {
      const row = { player_id:id, champion_id:2092, items:[{slot:3,item_id:fallbackId,item_level:level}] };
      assert.deepEqual(factPlayerFor(row, row).items, [{slot:3,item_id:fallbackId,item_level:level,item_name:name}]);
    }
  }
});

test("the public dashboard uses session-backed live reads and preserves the grant and source", async t => {
  t.mock.method(globalThis, "fetch", async path => ({
    ok: true, json: () => JSON.parse(readFileSync(new URL("../public" + path, import.meta.url), "utf8")),
  }));
  const { websiteRead } = await import("../public/app/discovery-mcts-live.mjs");
  const marks = { source: "mcts", stats_eligible: false, authoritative: false, provisional: true };
  const access = { remaining: 6 };
  const profile = "/players/" + id;
  const game = detail();
  game.players[0].items = [{slot:1,item_id:33070,item_level:2}];
  game.match = { ...marks, ...game.match, region_source: "participant_majority", duration_seconds: null };
  game.players = game.players.map((player, index) => {
    const { access: discarded, ...values } = player;
    assert.ok(discarded);
    return { ...marks, ...values, roster_slot: index+1, match_id: mid, win_status: index < 5 ? "Winner" : "Loser" };
  });
  Object.assign(game.players[9], { player_id: 0, player_name: "Private", private_slot: 10, party_id: null });
  const fact = { ...marks, ...game, bans: null };
  const item = { ...fact, fact: structuredClone(fact), dataStatus: { source: "mcts", reason: "native_match_rows", status: "partial" } };
  const responses = {
    [profile]: { ...marks, ...identity, access },
    [profile+"/matches"]: [{ ...marks, ...row }],
    [profile+"/champions"]: { ...marks, player_id: id, access, career: { player_id: id,
      champion_stats: [424,486].map(queue_id => ({ queue_id, champion_id: 2092, wins: 1, losses: 2, kills: 9, deaths: 5, assists: 8 })),
      champions: [], matches: [], mastery: { available: false } } },
    [profile+"/loadouts"]: { ...marks, player: { id }, loadout_count: 0, loadouts: [], access },
    ["/matches/"+mid]: { ...marks, count: 1, matches: [item], access },
  };
  delete responses[profile+"/matches"][0].provisional;
  const paths = [];
  const get = async path => {
    paths.push(path);
    if (path.startsWith(profile + "/matches?")) {
      assert.match(path, /\?source=mcts&live=1(?:&limit=50&offset=0)?&labels=1$/);
    } else {
      assert.match(path, /\?source=mcts&live=1$/);
    }
    return responses[path.split("?")[0]];
  };
  const read = path => websiteRead(get, path, archive);
  assert.equal(archive.mctsProfile(await read(profile), id).name, "public");
  assert.equal((await read(profile+"/matches?limit=50&offset=0")).length, 1);
  assert.equal(paths.at(-1), profile+"/matches?source=mcts&live=1&limit=50&offset=0&labels=1");
  const career = await read(profile+"/mcts-profile");
  assert.deepEqual(career.champion_stats.map(r => [r.queue_id, r.kda]), [[424,2.6],[486,2.6]]);
  assert.deepEqual((await read(profile+"/loadouts")).loadouts, []);
  const route = "/matches/"+mid+"?source=mcts&player="+id;
  const result = await read(route);
  archive.mctsMatchDetail(result, mid);
  assert.equal(result.matches[0].match.duration_seconds, 1198);
  assert.equal(result.matches[0].fact.match.region_source, "participant_majority");
  assert.equal(result.matches[0].players[9].private_slot, 10);
  assert.deepEqual(result.matches[0].fact.players[0].items, [{slot:1,item_id:33070,item_name:"Bloodbath",item_level:2}]);
  assert.deepEqual(result.access, access);
  // A direct match URL has no in-document history and both clocks can already be present.
  // The published name is a test input, never a production match-to-map table.
  const direct = async (suffix, eventChanges = {}, focus = id, detailMap = null) => {
    const fresh = await import("../public/app/discovery-mcts-live.mjs?history=" + suffix);
    const payload = structuredClone(responses["/matches/"+mid]);
    const entry = payload.matches[0];
    for (const header of [entry.match, entry.fact.match]) {
      Object.assign(header, {map:detailMap, entry_datetime:row.entry_datetime, duration_seconds:1198});
    }
    const urls = [];
    const event = {...responses[profile+"/matches"][0], map:"Splitstone Quarry", ...eventChanges};
    const request = async path => {
      urls.push(path);
      if (path.startsWith("/matches/")) return payload;
      if (suffix === "unavailable") throw new Error("History unavailable");
      return [event];
    };
    const view = await fresh.websiteRead(request, "/matches/"+mid+"?player="+focus, archive);
    assert.equal(view.matches[0].match.map, view.matches[0].fact.match.map);
    assert.equal(entry.match.map, detailMap);
    return {urls, name:view.matches[0].match.map, request, fresh};
  };
  const opened = await direct("complete-clock");
  assert.equal(opened.name, "Splitstone Quarry");
  assert.equal(opened.urls[1], profile+"/matches?source=mcts&live=1&limit=50&offset=0&labels=1");
  assert.equal((await direct("detail-wins", {}, id, "Ice Mines")).urls.length, 1);
  assert.equal((await direct("outside-roster", {}, 888)).urls.length, 1);
  assert.equal((await direct("unavailable")).name, null);
  for (const [field, wrong] of Object.entries({player_id:888, match_id:mid+1, queue_id:486, dodged:true,
    kills:111, champion_id:7, task_force:2, map:"Unknown map", source:"direct"})) {
    assert.equal((await direct("reject-"+field, {[field]:wrong})).name, null, field);
  }
  const separate = await import("../public/app/discovery-mcts-live.mjs?history=delayed");
  let done, pending;
  const paused = new Promise(resolve => { done = resolve; });
  const delayed = async path => {
    if (!path.startsWith("/matches/")) return paused;
    const raw = structuredClone(responses["/matches/"+mid]);
    for (const part of [raw.matches[0],raw.matches[0].fact]) {
      Object.assign(part.match,{map:null,duration_seconds:1198,entry_datetime:row.entry_datetime});
    }
    return raw;
  };
  const first = await separate.websiteRead(delayed,route,archive,p => { pending = p; });
  assert.equal(first.matches[0].players.length,10);
  assert.equal(first.matches[0].match.map,null);
  done([{...responses[profile+"/matches"][0],match_id:String(mid),map:"Splitstone Quarry"}]);
  assert.equal(await pending, "Splitstone Quarry");
  const again = await separate.websiteRead(delayed,route,archive,() => assert.fail("redundant history read"));
  assert.equal(again.matches[0].fact.match.map,"Splitstone Quarry");
  const clicked = await import("../public/app/discovery-mcts-live.mjs?history=clicked-missing");
  const unnamed = structuredClone(responses["/matches/"+mid]);
  for (const part of [unnamed.matches[0],unnamed.matches[0].fact]) {
    Object.assign(part.match,{map:null,duration_seconds:1198,entry_datetime:row.entry_datetime});
  }
  await clicked.websiteRead(get,profile+"/matches?limit=50&offset=0",archive);
  let count = 0;
  const checked = await clicked.websiteRead(async path => {
    count++;
    assert.ok(path.startsWith("/matches/"));
    return unnamed;
  },route,archive);
  assert.equal(checked.matches[0].match.map,null);
  assert.equal(count,1);
  const pick = (ban_slot, champion_id) => ({match_id:mid, ban_slot, champion_id});
  item.draft = [pick(8,2288),pick(2,0xffffffff),pick(3,2071),pick(4,999999),pick(1,0)];
  const observed = (await read(route)).matches[0];
  assert.deepEqual(observed.bans,[
    {...pick(3,2071),champion_name:"Fernando"}, {...pick(8,2288),champion_name:"Makoa"},
  ]);
  assert.deepEqual(observed.fact.bans,observed.bans);
  for (const bad of [
    [pick(1,2071),pick(1,2288)], [pick(2,2071),pick(3,2071)], [pick(2,0xffffffff)],
    [pick(9,2071)], [pick(1,999999)], [pick(1,2071),{...pick(8,2288),match_id:mid+1}],
    [pick(1,2071),{...pick(2,2288),privacy_flag:1}],
  ]) {
    item.draft = bad;
    assert.equal((await read(route)).matches[0].bans,null);
  }
  delete item.draft;
  // Reuse an observed name only on the same game and queue. Never infer a
  // rotating arena from the queue, and never add a per-row detail request.
  const beforeMaps = paths.length;
  const event = responses[profile+"/matches"][0];
  const matches = () => read(profile+"/matches?limit=50&offset=0");
  assert.equal((await matches())[0].map, "Ice Mines");
  assert.equal(paths.length, beforeMaps + 1);
  event.queue_id = 486;
  assert.equal((await matches())[0].map, undefined);
  event.queue_id = 424;
  event.dodged = true;
  assert.equal((await matches())[0].map, undefined);
  event.dodged = false;
  for (const part of [item, item.fact]) Object.assign(part.match, {map:null,duration_seconds:1198,entry_datetime:event.entry_datetime});
  const beforeDetail = paths.length;
  assert.equal((await read(route)).matches[0].match.map, "Ice Mines");
  assert.equal(paths.length, beforeDetail + 1);
  event.map = "Fish Market";
  assert.equal((await matches())[0].map, "Fish Market");
  delete event.map;
  assert.equal((await matches())[0].map, undefined);
  for (const part of [item, item.fact]) part.match.duration_seconds = null;
  responses[profile+"/matches"][0].kills++;
  assert.equal((await read(route)).matches[0].match.duration_seconds, null);
  item.fact.players[9].player_id = 111;
  await assert.rejects(read(route), /scoreboard/);
  responses[profile].source = "direct";
  await assert.rejects(read(profile), /source/);
  responses[profile+"/champions"].career.player_id++;
  await assert.rejects(read(profile+"/mcts-profile"), /mismatch/);
  await assert.rejects(read(profile+"/mcts-profile?reference=capture"), /Invalid live/);
});

test("live matchup joins the public player's rank and complete career without changing match facts", async () => {
  const { matchupRecord } = await import("../public/app/discovery-mcts-live.mjs");
  const marks = { source: "mcts", stats_eligible: false, authoritative: false, provisional: true };
  const player = { player_id:id, champion_id:2092, profile_snapshot:{ source:"mcts", player_id:id, level:505 } };
  const original = structuredClone(player);
  const profile = { ...marks, player:{id, name:"Public", kbm_tier:25, kbm_points:0, kbm_rank:133} };
  const career = { ...marks, player_id:id, career:{ player_id:id, champions:[], matches:[],
    champion_stats:[
      {champion_id:2092, queue_id:424, wins:2, losses:1},
      {champion_id:2092, queue_id:486, wins:8, losses:2},
      {champion_id:2288, queue_id:486, wins:0, losses:4},
    ] } };
  const calls = [];
  const get = async path => {
    calls.push(path);
    return path.includes("/champions?") ? career : profile;
  };
  for (const masked of [{...player,player_id:0},{...player,private_slot:4},
      {...player,profile_snapshot:{...player.profile_snapshot,player_id:id+1}}]) {
    assert.equal(await matchupRecord(get, masked, archive), null);
  }
  assert.equal(calls.length, 0);
  const record = await matchupRecord(get, player, archive);
  assert.deepEqual(calls, ["/players/"+id+"?source=mcts&live=1","/players/"+id+"/champions?source=mcts&live=1"]);
  assert.deepEqual([record.kbm_tier,record.kbm_points,record.kbm_rank],[25,0,133]);
  assert.deepEqual([record.champion_wins,record.champion_losses,record.global_wins,record.global_losses],[10,3,10,7]);
  assert.equal(record.queue_elo, undefined);
  assert.deepEqual(player,original);
  career.career.champion_stats[2].wins = null;
  const partial = await matchupRecord(get, player, archive);
  assert.equal(partial.global_wins, undefined);
  assert.equal(partial.champion_wins,10);
  career.career.player_id++;
  const wrong = await matchupRecord(get, player, archive);
  assert.equal(wrong.champion_wins, undefined);
  assert.equal(wrong.kbm_tier,25);
  profile.player.private_profile=true;
  const before = calls.length;
  await assert.rejects(matchupRecord(get,player,archive), /mismatch/);
  assert.equal(calls.length,before+1);
});
