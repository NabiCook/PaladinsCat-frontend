// rust-exception: rung 4. These tests import the Node dev server into the existing node:test process.
/**
 * Unit tests for the loopback MCTS relay lane.
 *
 * The lane is proven against a stub relay on an ephemeral loopback port, so no
 * test reaches the VPS relay or the production API. Every contract the lane owns
 * is pinned here: the four route projections the shipped consumers validate, the
 * privacy and public-miss split, career availability, the bare history array with
 * its coverage headers and window slicing, the match fail-closed projection, the
 * provenance record, the cache policy and the id validation.
 *
 * refs: endpoints POST /v1/call, GET /health, GET /_mcts/provenance;
 *       contract scripts/mcts-test-api.mjs
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import {
  CACHE_TTL_MS,
  createMctsRelayLaneServer,
  RELAY_TIMEOUT_MS,
  resolveRelayUrl,
} from "./mcts-relay-lane.mjs";

const PLAYER_ID = 16706730;
const MATCH_ID = 1283676580;

/** Values that exist only in the fixture lane, never in a relay response. */
const FIXTURE_MARKERS = ["SkyeNo1", "mcts-fixture", "mcts-captures"];

/** The nine data routes the lane serves, as `[path, operation, args]`. */
const DATA_ROUTES = [
  ["/players/16706730", "mcts.player.profile", [PLAYER_ID]],
  ["/players/16706730/mcts-profile", "mcts.player.champions", [PLAYER_ID]],
  ["/players/16706730/matches", "mcts.player.matches", [PLAYER_ID]],
  ["/matches/1283676580", "mcts.match.detail", [MATCH_ID]],
  ["/catalog/profile-classes", "mcts.catalog.profileClasses", []],
  ["/catalog/profile-class-voice-packs", "mcts.catalog.voicePacks", []],
  ["/esports/matchups", "mcts.esports.matchups", []],
  ["/activities/full", "mcts.activities.full", []],
  ["/players/16706730/activities", "mcts.player.activities", [PLAYER_ID]],
];

/** The history column allowlist the archive consumer enforces. */
const HISTORY_COLUMNS = [
  "source", "authoritative", "stats_eligible", "player_id", "match_id",
  "entry_datetime", "queue_id", "duration_seconds", "champion_id",
  "champion_name", "task_force", "win_status", "dodged", "kills", "deaths",
  "assists", "damage_done", "healing", "gold_earned",
];

const openServers = new Set();

/**
 * Start a stub relay on an ephemeral loopback port.
 * Contract: every request is recorded (`path`, `body`) before the handler runs,
 * so a test can assert which operations the lane actually called.
 * refs: POST /v1/call `{operation, args, requestId}`
 * I/O types: `handler: (call, response) -> void -> {url, calls, close}`
 */
async function startStubRelay(handler) {
  const calls = [];
  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => { raw += chunk; });
    request.on("end", () => {
      const call = {
        method: request.method,
        path: request.url,
        headers: request.headers,
        body: raw.length ? JSON.parse(raw) : null,
      };
      calls.push(call);
      handler(call, response);
    });
  });
  openServers.add(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { url: `http://127.0.0.1:${server.address().port}`, calls, server };
}

/** Start the lane in front of `relayUrl` on an ephemeral loopback port. */
async function startLane(relayUrl, options = {}) {
  const server = createMctsRelayLaneServer({ relayUrl, ...options });
  openServers.add(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { base: `http://127.0.0.1:${server.address().port}`, server };
}

/** One loopback GET: status, headers and the parsed JSON body. */
async function request(base, path, init) {
  const response = await fetch(base + path, init);
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text.length ? JSON.parse(text) : null,
  };
}

/** A loopback base URL with nothing listening on it. */
async function deadRelayUrl() {
  const stub = await startStubRelay(() => {});
  const { url } = stub;
  await new Promise((resolve) => stub.server.close(resolve));
  openServers.delete(stub.server);
  return url;
}

function send(response, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  response.writeHead(status, { "content-type": "application/json", "content-length": payload.length });
  response.end(payload);
}

/** A relay that answers one operation with `result`, and records the call. */
function relayAnswering(result, healthBody) {
  return (call, response) => {
    if (call.path === "/health") {
      send(response, 200, healthBody);
      return;
    }
    send(response, 200, {
      ok: true, mode: "real", operation: call.body?.operation,
      requestId: call.body?.requestId, latencyMs: 1, result,
    });
  };
}

/** A relay that answers every call with one refusal envelope. */
function relayRefusing(status, errorCode, error = null) {
  return (call, response) => {
    send(response, status, {
      ok: false, mode: "real", operation: call.body?.operation, requestId: call.body?.requestId,
      latencyMs: 0, error: error ?? `relay refused ${call.body?.operation}`, errorCode,
    });
  };
}

/** The relay's `mcts.player.profile` answer: identity only, no career sections. */
function profilePayload() {
  return { player: { id: PLAYER_ID, name: "relayName", level: 12, avatar: 2205 } };
}

/** The relay's `mcts.player.champions` answer with the nested career object. */
function careerPayload() {
  const championStats = [{ queue_id: 486, champion_id: 2205, wins: 3, losses: 2, kills: 30, deaths: 20 }];
  const career = {
    player_id: PLAYER_ID,
    player_name: "relayName",
    champion_stats: championStats,
    champions: [{ champion_id: 2205 }],
    matches: [{ match_id: MATCH_ID, queue_id: 486, entry_datetime_utc: "2026-12-16T20:00:00Z" }],
    mastery: { available: false, reason: "career aggregate carries no mastery data" },
  };
  return {
    source: "mcts",
    authoritative: false,
    stats_eligible: false,
    player_id: PLAYER_ID,
    row_count: championStats.length,
    champions: championStats,
    queues: [{ queue_id: 486, sort_order: 1 }],
    career,
  };
}

/** One relay history row, unmarked and unprojected on purpose. */
function historyRow(index, overrides = {}) {
  return {
    player_id: PLAYER_ID,
    match_id: 1000 + index,
    entry_datetime: `2026-12-1${index}T20:00:00Z`,
    queue_id: 486,
    duration_seconds: 600 + index,
    champion_id: 2205,
    champion_name: "Cassie",
    task_force: 1,
    win_status: "Winner",
    dodged: false,
    kills: index,
    deaths: 1,
    assists: 2,
    damage_done: 1000 + index,
    healing: 0,
    gold_earned: 500,
    ...overrides,
  };
}

function historyPayload(count = 4) {
  return Array.from({ length: count }, (_, index) => historyRow(index));
}

/** A complete wrapper match envelope: metadata, ten balanced slots, one ban. */
function matchPayload() {
  const players = Array.from({ length: 10 }, (_, index) => ({
    player_id: 9000 + index,
    player_name: "Player " + index,
    champion_id: 2205 + index,
    champion_name: `Champion${index}`,
    task_force: index < 5 ? 1 : 2,
    kills: index,
    deaths: 2,
    assists: 6,
    damage_done_physical: 2000,
    damage_taken: 900,
    damage_mitigated: 100,
    healing: 0,
    gold_earned: 800,
    objective_assists: 2,
    kda: 3.1,
    win_status: index < 5 ? "Winner" : "Loser",
    party_id: 0,
  }));
  return {
    match: {
      match_id: MATCH_ID,
      entry_datetime: "2026-12-12T22:05:55Z",
      map: "Serpent Beach",
      region: "NA",
      queue_id: 486,
      queue_name: "Ranked Siege",
      duration_seconds: 1026,
      team1_score: 4,
      team2_score: 3,
      winning_task_force: 1,
    },
    players,
    bans: [{ match_id: MATCH_ID, ban_slot: 1, champion_id: 2205, champion_name: "Cassie" }],
  };
}

after(async () => {
  for (const server of openServers) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the lane advertises the fixture lane's upstream timeout", () => {
  assert.equal(RELAY_TIMEOUT_MS, 15_000);
});

test("the cache lifetime is the documented fifteen seconds", () => {
  assert.equal(CACHE_TTL_MS, 15_000);
});

test("an unparseable relay url is refused instead of guessed", () => {
  assert.throws(() => resolveRelayUrl("relay-without-scheme"), /MCTS_RELAY_URL/);
});

test("the relay url is normalised for the operation call", () => {
  assert.equal(resolveRelayUrl(" http://127.0.0.1:3015/ "), "http://127.0.0.1:3015");
});

test("only public HTTPS or explicit loopback can be used for preview traffic", () => {
  for (const url of ["http://paladinscat.com", "https://100.70.0.1:3015", "https://10.1.2.3",
    "https://relay.example.ts.net.", "https://[fd00::1]", "https://user:pass@example.org"]) {
    assert.throws(() => resolveRelayUrl(url), /MCTS_RELAY_URL/);
    assert.throws(() => createMctsRelayLaneServer({ relayUrl: "http://127.0.0.1", previewApiUrl: url }), /MCTS_RELAY_URL/);
  }
  assert.equal(resolveRelayUrl("https://paladinscat.com/api/"), "https://paladinscat.com/api");
});

test("missing public origin fails immediately without a fallback", async () => {
  const { base } = await startLane("");
  for (const path of ["/health", "/players/123", "/matches/123"]) {
    const { status, body } = await request(base, path);
    assert.equal(status, 503);
    assert.equal(body.errorCode, "MCTS_PUBLIC_ENDPOINT_REQUIRED");
  }
  assert.equal((await request(base, "/auth/me")).status, 401);
});

test("a redirect cannot switch the relay origin or forward its POST", async () => {
  const other = await startStubRelay(relayAnswering(profilePayload()));
  const stub = await startStubRelay((call, response) => {
    response.writeHead(307, { location: other.url + call.path });
    response.end();
  });
  const { base } = await startLane(stub.url);
  assert.equal((await request(base, "/health")).status, 503);
  assert.equal((await request(base, "/players/" + PLAYER_ID)).status, 504);
  assert.equal(other.calls.length, 0);
});

test("health reflects the relay's mcts state and active identities", async () => {
  const relayHealth = {
    status: "ok",
    ready: true,
    lines: {
      hirez: { state: "ok", healthy: true },
      mcts: { state: "ready", healthy: true, stopReason: null, activeIdentities: 1 },
    },
  };
  const stub = await startStubRelay(relayAnswering(null, relayHealth));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/health");
  assert.equal(status, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.source, "mcts-relay");
  assert.equal(body.relay, stub.url);
  assert.equal(body.lines.mcts.state, "ready");
  assert.equal(body.lines.mcts.activeIdentities, 1);
  assert.deepEqual(body.relayHealth, relayHealth);
});

test("health is 503 when the relay reports the mcts line unhealthy", async () => {
  const stub = await startStubRelay(relayAnswering(null, {
    status: "degraded",
    lines: { mcts: { state: "halted", healthy: false, stopReason: "ban", activeIdentities: 0 } },
  }));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/health");
  assert.equal(status, 503);
  assert.equal(body.source, "mcts-relay");
});

test("health never reports ok for a relay that is not answering", async () => {
  const { base } = await startLane(await deadRelayUrl());
  const { status, body } = await request(base, "/health");
  assert.equal(status, 503);
  assert.notEqual(body.status, "ok");
  assert.equal(body.source, "mcts-relay");
});

test("the optional preview API serves only public navigation reads, without browser credentials", async () => {
  const api = await startStubRelay((call, response) => send(response, 200, { path: call.path }));
  const relay = await startStubRelay(relayAnswering(profilePayload()));
  const { base } = await startLane(relay.url, { previewApiUrl: api.url });
  for (const path of ["/system/hirez-status", "/players/overview", "/matches/overview?view=activity-v3",
    "/stats/presence?view=activity-v4", "/search/universal?q=Player+Name&limit=36"]) {
    const { status, body, headers } = await request(base, path, {
      headers: { cookie: "test=1", authorization: "Bearer test", "x-api-key": "test" },
    });
    assert.equal(status, 200);
    assert.deepEqual(body, { path });
    assert.equal(headers.get("cache-control"), "no-store");
    const sent = api.calls.at(-1);
    assert.equal(sent.method, "GET");
    for (const key of ["cookie", "authorization", "x-api-key"]) assert.equal(sent.headers[key], undefined);
  }
  assert.equal((await request(base, "/search/universal?q=name&remote=true")).status, 400);
  assert.equal((await request(base, "/players/overview", { method: "POST" })).status, 405);
  assert.equal((await request(base, "/operations")).status, 404);
  assert.equal((await request(base, "/auth/me")).status, 401);
  assert.equal((await request(base, `/players/${PLAYER_ID}?source=mcts`)).status, 200);
  assert.deepEqual(relay.calls.map(call => call.body.operation), ["mcts.player.profile"]);
  assert.equal(api.calls.length, 5);
});

test("the live preview preserves status and never invents an outage or sends a failed relay read to the API", async () => {
  const healthy = { status: "ok", outage: false, activeOutages: [] };
  const api = await startStubRelay((call, response) => send(response, 200, healthy));
  const { base } = await startLane(await deadRelayUrl(), { previewApiUrl: api.url });
  assert.deepEqual((await request(base, "/system/hirez-status")).body, healthy);
  assert.equal((await request(base, `/players/${PLAYER_ID}`)).status, 504);
  assert.equal(api.calls.length, 1);
  const down = await startLane(await deadRelayUrl(), { previewApiUrl: await deadRelayUrl() });
  assert.equal((await request(down.base, "/system/hirez-status")).status, 502);
});

test("the career route serves the fixture lane's career projection", async () => {
  const stub = await startStubRelay(relayAnswering(careerPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.equal(status, 200);
  assert.equal(body.player_id, PLAYER_ID);
  assert.equal(body.champion_stats[0].games, 5);
  assert.equal(body.matches[0].match_id, MATCH_ID);
  assert.equal(stub.calls.at(-1).body.operation, "mcts.player.champions");
  assert.deepEqual(stub.calls.at(-1).body.args, [PLAYER_ID]);
  assert.equal(body.name, "relayName");
  assert.equal(body.matches[0].entry_datetime, "2026-12-16T20:00:00Z");
  assert.deepEqual(body.mastery, {
    status: "absent",
    reason: "career aggregate carries no mastery data",
  });
});

test("the career route marks the sections the relay cannot supply", async () => {
  const payload = careerPayload();
  delete payload.career.mastery;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { body } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.deepEqual(body.unavailable, ["mastery"]);
});

test("an identity-only career answer is career_unavailable, not an empty career", async () => {
  const stub = await startStubRelay(relayAnswering(profilePayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.equal(status, 502);
  assert.equal(body.error, "career_unavailable");
  assert.equal(body.reason, "career_not_supplied");
  assert.equal(body.operation, "mcts.player.champions");
});

test("a private profile refusal on the career route names the source, not the relay", async () => {
  const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED", "private privacy flag"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.equal(status, 502);
  assert.equal(body.error, "career_unavailable");
  assert.equal(body.reason, "source_private_profile");
  assert.equal(body.operation, "mcts.player.champions");
});

test("the public profile route projects the relay identity through the fixture shape", async () => {
  const stub = await startStubRelay(relayAnswering(profilePayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}`);
  assert.equal(status, 200);
  assert.equal(body.source, "mcts");
  assert.equal(body.provisional, true);
  assert.equal(body.stats_eligible, false);
  assert.equal(body.player.id, PLAYER_ID);
  assert.equal(body.player.avatar_id, 2205);
  assert.equal(body.dataStatus.source, "mcts");
});

test("the profile and career routes call their distinct relay operations", async () => {
  const answers = {
    "mcts.player.profile": profilePayload(),
    "mcts.player.champions": careerPayload(),
  };
  const stub = await startStubRelay((call, response) => {
    if (call.path === "/health") {
      send(response, 200, { status: "ok", lines: { mcts: { state: "running", healthy: true } } });
      return;
    }
    send(response, 200, {
      ok: true, mode: "real", operation: call.body?.operation,
      requestId: call.body?.requestId, latencyMs: 1, result: answers[call.body?.operation],
    });
  });
  const { base } = await startLane(stub.url);
  const profile = await request(base, `/players/${PLAYER_ID}`);
  const career = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.deepEqual({
    profile: profile.status,
    career: career.status,
    operations: stub.calls.map((call) => call.body.operation),
  }, {
    profile: 200,
    career: 200,
    operations: ["mcts.player.profile", "mcts.player.champions"],
  });
});

test("a privacy refusal is a 404 miss with a reason and no profile body", async () => {
  const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED", "private privacy flag"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}`);
  assert.equal(status, 404);
  assert.equal(body.reason, "source_private_profile");
  assert.equal(Object.hasOwn(body, "player"), false);
});

test("a genuine public miss is a 404 with its own reason", async () => {
  const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED", `player ${PLAYER_ID} not found`));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}`);
  assert.equal(status, 404);
  assert.equal(body.reason, "public_profile_missing");
});

/** Both live relay wordings of the same source privacy refusal. */
const LIVE_PRIVACY_REFUSALS = [
  "private or redacted gamer tag",
  "private privacy flag",
];

for (const text of LIVE_PRIVACY_REFUSALS) {
  test(`a privacy refusal (${text}) answers 404 source_private_profile on /players/:id`, async () => {
    const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED", text));
    const { base } = await startLane(stub.url);
    const { status, body } = await request(base, `/players/${PLAYER_ID}`);
    assert.deepEqual({ status, reason: body.reason }, { status: 404, reason: "source_private_profile" });
  });

  test(`a privacy refusal (${text}) answers 502 career_unavailable on /players/:id/mcts-profile`, async () => {
    const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED", text));
    const { base } = await startLane(stub.url);
    const { status, body } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
    assert.deepEqual({ status, error: body.error, reason: body.reason }, {
      status: 502,
      error: "career_unavailable",
      reason: "source_private_profile",
    });
  });
}

test("an unprojectable public profile is a 502, not an invented identity", async () => {
  const stub = await startStubRelay(relayAnswering({ name: "relayName" }));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}`);
  assert.equal(status, 502);
  assert.equal(body.errorCode, "RELAY_BAD_RESULT");
});

test("the history route serves a bare marked array, never a rows envelope", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/matches`);
  assert.equal(status, 200);
  assert.equal(Array.isArray(body), true);
});

test("history rows carry the mcts marks and nothing outside the allowlist", async () => {
  const stub = await startStubRelay(relayAnswering([
    historyRow(0, { private_note: "handler-only column" }),
  ]));
  const { base } = await startLane(stub.url);
  const { body } = await request(base, `/players/${PLAYER_ID}/matches`);
  assert.deepEqual(Object.keys(body[0]).sort(), [...HISTORY_COLUMNS].sort());
  assert.equal(body[0].source, "mcts");
  assert.equal(body[0].stats_eligible, false);
});

test("a conflicting upstream source cannot be relabelled as MCTS", async () => {
  const stub = await startStubRelay(relayAnswering([historyRow(0, { stats_eligible: true, source: "hirez" })]));
  const { base } = await startLane(stub.url);
  assert.equal((await request(base, '/players/' + PLAYER_ID + '/matches')).status, 502);
});

test("history paging slices one window so no row is dropped or repeated", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  const first = await request(base, `/players/${PLAYER_ID}/matches?limit=2&offset=0`);
  const second = await request(base, `/players/${PLAYER_ID}/matches?limit=2&offset=2`);
  const ids = [...first.body, ...second.body].map((row) => row.match_id);
  assert.deepEqual(ids, [1000, 1001, 1002, 1003]);
});

test("history paging over one window costs one relay read", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}/matches?limit=2&offset=0`);
  await request(base, `/players/${PLAYER_ID}/matches?limit=2&offset=2`);
  assert.equal(stub.calls.length, 1);
});

test("the history reply states its window coverage", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  const { headers } = await request(base, `/players/${PLAYER_ID}/matches?limit=2&offset=0`);
  assert.equal(headers.get("x-mcts-coverage"), "window");
  assert.equal(headers.get("x-mcts-row-count"), "2");
  assert.equal(headers.get("x-mcts-window-count"), "4");
});

test("a history window that changes mid-traversal restarts instead of skipping", async () => {
  let payload = historyPayload(4);
  const stub = await startStubRelay((call, response) => {
    send(response, 200, { ok: true, operation: call.body?.operation, requestId: call.body?.requestId, result: payload });
  });
  const { base } = await startLane(stub.url, { cacheTtlMs: 0 });
  await request(base, `/players/${PLAYER_ID}/matches?limit=2&offset=0`);
  payload = historyPayload(3);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/matches?limit=2&offset=2`);
  assert.equal(status, 409);
  assert.equal(body.reason, "source_changed_mid_traversal");
});

test("a repeated match id in one window is refused", async () => {
  const rows = [historyRow(0), historyRow(0)];
  const stub = await startStubRelay(relayAnswering(rows));
  const { base } = await startLane(stub.url);
  const { status } = await request(base, `/players/${PLAYER_ID}/matches`);
  assert.equal(status, 502);
});

test("a limit above the window bound is a 400 naming the parameter", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/matches?limit=51`);
  assert.equal(status, 400);
  assert.equal(body.value, "51");
});

test("a relay result of the wrong shape is a 502, not an empty body", async () => {
  const stub = await startStubRelay(relayAnswering({ rows: "not-an-array" }));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/matches`);
  assert.equal(status, 502);
  assert.equal(body.operation, "mcts.player.matches");
});

test("the match route projects the relay detail into the shell envelope", async () => {
  const stub = await startStubRelay(relayAnswering(matchPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/matches/${MATCH_ID}`);
  assert.equal(status, 200);
  assert.equal(body.matches[0].match.map, "Serpent Beach");
  assert.equal(body.matches[0].fact.players.length, 10);
  assert.equal(stub.calls.at(-1).body.operation, "mcts.match.detail");
});

function nativeMatch() {
  const marks = { source: "mcts", stats_eligible: false };
  const { match, players } = matchPayload();
  Object.assign(match, marks, { duration_seconds: null, map: null, region: null, queue_name: null, entry_datetime: null });
  players.forEach((row, i) => Object.assign(row, marks, {
    roster_slot: i + 1, match_id: MATCH_ID, player_name: null, private_slot: null, party_id: 19,
  }));
  Object.assign(players[9], { player_name: "Private", player_id: 0, private_slot: 10, party_id: null });
  const fact = { ...marks, match, players, bans: null };
  const dataStatus = { source: "mcts", reason: "native_match_rows", status: "partial" };
  return { ...marks, count: 1, matches: [{ ...fact, fact: structuredClone(fact), dataStatus }] };
}

function nativeStub(wrongHistory = false) {
  return startStubRelay((call, response) => {
    const { operation, args } = call.body;
    const marks = { source: "mcts", stats_eligible: false, authoritative: false };
    let result;
    if (operation === "mcts.match.detail") result = nativeMatch();
    if (operation === "mcts.players.batch") {
      const [ids] = args;
      result = { ...marks, requested: ids.length, results: ids.map((id, i) => ({
        ...marks, id, status: i === 2 ? "error" : "ok",
        profile: { ...marks, player: { id: i === 3 ? 9999 : id, name: "Public" + i, private: i === 1 } },
      })) };
    }
    if (operation === "mcts.player.matches") result = [historyRow(0, {
      player_id: args[0], match_id: MATCH_ID, deaths: 2, assists: wrongHistory ? 9 : 6,
    })];
    relayAnswering(result)(call, response);
  });
}

test("native scoreboard joins only verified names and matching history without filling unknown metadata", async () => {
  const stub = await nativeStub();
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/matches/${MATCH_ID}?player=9000`);
  assert.equal(status, 200, JSON.stringify(body.error));
  const { match, players, bans, fact } = body.matches[0];
  assert.equal(match.duration_seconds, 600);
  assert.equal(match.map, null);
  assert.equal(bans, null);
  assert.equal(body.dataStatus.reason, "native_match_rows");
  assert.equal(players.length, 10);
  assert.equal(players[0].player_name, "Public0");
  assert.equal(players[0].kda, 1.5);
  assert.equal(players[0].damage_per_minute, 200);
  assert.deepEqual(players, fact.players);
  assert.deepEqual(stub.calls[1].body.args, [Array.from({ length: 9 }, (_, i) => 9000 + i)]);
  for (const i of [1, 2, 3, 9]) {
    assert.equal(players[i].player_id, 0);
    assert.equal(players[i].party_id, null);
    assert.equal(players[i].private_slot, i + 1);
    assert.equal(players[i].player_name, "Private");
  }
});

test("a foreign history clock cannot fill a native scoreboard", async () => {
  const stub = await nativeStub(true);
  const { base } = await startLane(stub.url);
  const { body } = await request(base, `/matches/${MATCH_ID}?player=9000`);
  assert.equal(body.matches[0].match.duration_seconds, null);
  assert.equal(body.matches[0].players[0].damage_per_minute, null);
});

test("invalid native ownership, mirror or team is refused before requesting profiles", async () => {
  for (const tamper of [
    detail => { detail.fact.players[0].kills++; },
    detail => { detail.match.stats_eligible = true; },
    detail => { detail.players[0].task_force = detail.fact.players[0].task_force = 2; },
    detail => { detail.players[0].player_name = detail.fact.players[0].player_name = "Injected"; },
    detail => { delete detail.dataStatus; },
  ]) {
    const result = nativeMatch();
    tamper(result.matches[0]);
    const stub = await startStubRelay(relayAnswering(result));
    const { base } = await startLane(stub.url);
    assert.equal((await request(base, `/matches/${MATCH_ID}`)).status, 502);
    assert.equal(stub.calls.length, 1);
  }
});

test("an unprojectable match names the missing header field", async () => {
  const payload = matchPayload();
  delete payload.match.map;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/matches/${MATCH_ID}`);
  assert.equal(status, 502);
  assert.equal(body.reason, "match.map");
});

test("an unbalanced match names the roster field", async () => {
  const payload = matchPayload();
  payload.players = payload.players.slice(0, 9);
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/matches/${MATCH_ID}`);
  assert.equal(status, 502);
  assert.equal(body.reason, "players");
});

test("a ban row without a champion name names the ban field", async () => {
  const payload = matchPayload();
  delete payload.bans[0].champion_name;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/matches/${MATCH_ID}`);
  assert.equal(status, 502);
  assert.equal(body.reason, "bans[].champion_name");
});

test("provenance reports the last call without ids, tokens or bodies", async () => {
  const stub = await startStubRelay(relayAnswering(profilePayload()));
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}`);
  const { status, body } = await request(base, "/_mcts/provenance");
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ["cached", "coverage", "operation", "relay", "requestId", "retrievedAt", "source"]);
  assert.equal(body.source, "mcts-relay");
  assert.equal(body.relay, stub.url);
  assert.equal(body.operation, "mcts.player.profile");
  assert.equal(JSON.stringify(body).includes("relayName"), false);
});

test("provenance carries the configured relay base url and no fixture path", async () => {
  const stub = await startStubRelay(relayAnswering(profilePayload()));
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}`);
  const { status, body } = await request(base, "/_mcts/provenance");
  assert.equal(status, 200);
  assert.equal(body.relay, stub.url);
  assert.equal(JSON.stringify(body).includes("http://127.0.0.1:3310"), false);
  assert.equal(JSON.stringify(body).includes("mcts-fixture"), false);
});

test("every data answer forbids browser caching", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  const { headers } = await request(base, `/players/${PLAYER_ID}/matches`);
  assert.equal(headers.get("cache-control"), "no-store");
});

test("an answered read is served from the cache inside its ttl", async () => {
  const stub = await startStubRelay(relayAnswering(profilePayload()));
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}`);
  await request(base, `/players/${PLAYER_ID}`);
  assert.equal(stub.calls.length, 1);
});

test("the cache expires after its ttl", async () => {
  let clock = 1_000_000;
  const stub = await startStubRelay(relayAnswering(profilePayload()));
  const { base } = await startLane(stub.url, { now: () => clock });
  await request(base, `/players/${PLAYER_ID}`);
  clock += CACHE_TTL_MS + 1;
  await request(base, `/players/${PLAYER_ID}`);
  assert.equal(stub.calls.length, 2);
});

test("public preview uses only website GET routes, with verified native names and no RPC", async () => {
  const marks = { source: "mcts", stats_eligible: false, authoritative: false };
  const detail = nativeMatch(), roster = detail.matches[0];
  roster.players.forEach((row, i) => { if (row.player_id) row.player_name = "Public" + i; });
  roster.fact.players = structuredClone(roster.players);
  const profile = "/api/players/" + PLAYER_ID;
  const api = await startStubRelay((call, response) => {
    const path = call.path.split("?")[0];
    const routes = {
      "/api/players/overview": { source: "mcts", healthy: true },
      [profile]: { ...marks, ...profilePayload(), access: { remaining: 8 } },
      [profile + "/matches"]: historyPayload().map(row => ({ ...marks, ...row })),
      [profile + "/champions"]: careerPayload(),
      [profile + "/loadouts"]: { ...marks, player: { id: PLAYER_ID }, loadout_count: 0, loadouts: [] },
      ["/api/matches/" + MATCH_ID]: { ...detail, ...marks, access: { remaining: 5 } },
    };
    send(response, routes[path] ? 200 : 404, routes[path] ?? {});
  });
  const { base } = await startLane(null, { websiteApiUrl: api.url + "/api", historyFile: ":memory:" });
  const player = "/players/" + PLAYER_ID;
  const identity = await request(base, player);
  assert.equal(identity.status, 200);
  assert.equal(identity.body.player.name, "relayName");
  assert.equal(identity.body.access.remaining, 8);
  const [history, career, decks, game] = await Promise.all(
    [player + "/matches", player + "/mcts-profile", player + "/loadouts", "/matches/" + MATCH_ID + "?player=" + PLAYER_ID].map(p => request(base, p)));
  assert.deepEqual([history.status, career.status, decks.status, game.status], [200, 200, 200, 200]);
  assert.equal(history.body[0].source, "mcts");
  assert.equal(career.body.champion_stats[0].queue_id, 486);
  assert.equal(game.body.access.remaining, 5);
  assert.equal(game.body.matches[0].players[0].player_name, "Public0");
  assert.deepEqual(game.body.matches[0].players, game.body.matches[0].fact.players);
  assert.equal(api.calls.length, 6);
  for (const c of api.calls) {
    assert.equal(c.method, "GET");
    assert.ok(c.path.startsWith("/api/"));
    assert.ok(c.path.endsWith("?source=mcts&live=1"));
    assert.equal(c.headers.cookie, undefined);
    assert.equal(c.headers.authorization, undefined);
  }
});

test("ordinary website responses cannot be used as live MCTS or trigger ordinary match recovery", async () => {
  const old = await startStubRelay((_, res) => send(res, 200, { ranked: [] }));
  const { base } = await startLane(null, { websiteApiUrl: old.url + "/api" });
  assert.equal((await request(base, "/matches/" + MATCH_ID)).body.errorCode, "MCTS_PUBLIC_ENDPOINT_REQUIRED");
  assert.deepEqual(old.calls.map(c => c.path), ["/api/players/overview?source=mcts&live=1"]);
  const mixed = await startStubRelay((c, res) => send(res, 200, c.path.includes("overview")
    ? { source: "mcts", healthy: true } : { ...profilePayload(), source: "direct" }));
  const lane = await startLane(null, { websiteApiUrl: mixed.url + "/api" });
  assert.equal((await request(lane.base, "/players/" + PLAYER_ID)).status, 503);
  assert.equal((await request(lane.base, "/_mcts/provenance")).body.operation, null);
});

test("a cold overview overlaps history and career after identity, with a two-request bound", async () => {
  let active = 0, peak = 0;
  const stub = await startStubRelay((call, response) => {
    const { operation } = call.body;
    const payload = {
      "mcts.player.profile": profilePayload, "mcts.player.matches": historyPayload,
      "mcts.player.champions": careerPayload, "mcts.match.detail": matchPayload,
    }[operation]();
    peak = Math.max(peak, ++active);
    setTimeout(() => { active--; relayAnswering(payload)(call, response); }, 100);
  });
  const { base } = await startLane(stub.url, { historyFile: ":memory:" });
  const overview = async () => {
    const start = performance.now();
    const profile = await request(base, `/players/${PLAYER_ID}`);
    assert.equal(profile.status, 200);
    const answers = await Promise.all(["matches", "mcts-profile"].map(section =>
      request(base, `/players/${PLAYER_ID}/${section}`)));
    assert.deepEqual(answers.map(a => a.status), [200, 200]);
    return Math.round(performance.now() - start);
  };
  const cold = await overview();
  const warm = await overview();
  console.log("Local overview timing (100 ms fixture)", { cold, warm, peak });
  assert.equal(stub.calls.length, 3);
  assert.equal(stub.calls[0].body.operation, "mcts.player.profile");
  assert.equal(peak, 2);
});

test("a private career invalidates a simultaneous history read and the previous identity", async () => {
  let release;
  const started = Promise.withResolvers();
  let histories = 0;
  const stub = await startStubRelay((call, response) => {
    if (call.body.operation === "mcts.player.profile") return relayAnswering(profilePayload())(call, response);
    if (call.body.operation === "mcts.player.champions") {
      return relayRefusing(502, "RELAY_OPERATION_FAILED", "private privacy flag")(call, response);
    }
    const answer = () => relayAnswering(historyPayload())(call, response);
    if (++histories > 1) return answer();
    release = answer;
    started.resolve();
  });
  const { base } = await startLane(stub.url, { historyFile: ":memory:" });
  const player = "/players/" + PLAYER_ID;
  const pending = request(base, player + "/matches");
  await started.promise;
  try {
    const career = await request(base, player + "/mcts-profile");
    assert.equal(career.body.reason, "source_private_profile");
  } finally { release(); }
  assert.equal((await pending).status, 503);
  assert.equal((await request(base, player + "/matches")).status, 200);
  assert.equal(histories, 2);
  assert.equal(stub.calls.filter(c => c.body.operation === "mcts.player.profile").length, 2);
});

test("a third distinct request waits for a free slot", async () => {
  let active = 0, peak = 0;
  const stub = await startStubRelay((call, response) => {
    peak = Math.max(peak, ++active);
    setTimeout(() => {
      active--;
      relayRefusing(502, "RELAY_OPERATION_FAILED", "read failed")(call, response);
    }, 40);
  });
  const { base } = await startLane(stub.url);
  const results = await Promise.all([1, 2, 3, 4].map(id => request(base, "/players/" + id)));
  assert.deepEqual(results.map(r => r.status), [502, 502, 502, 502]);
  assert.equal(peak, 2);
});

test("identical concurrent reads coalesce into one relay call", async () => {
  const stub = await startStubRelay((call, response) => {
    setTimeout(() => send(response, 200, {
      ok: true, operation: call.body?.operation, requestId: call.body?.requestId, result: profilePayload(),
    }), 30);
  });
  const { base } = await startLane(stub.url);
  const both = await Promise.all([
    request(base, `/players/${PLAYER_ID}`),
    request(base, `/players/${PLAYER_ID}`),
  ]);
  assert.equal(both.every((answer) => answer.status === 200), true);
  assert.equal(stub.calls.length, 1);
});

test("a failed read is never cached", async () => {
  const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED"));
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}`);
  await request(base, `/players/${PLAYER_ID}`);
  assert.equal(stub.calls.length, 2);
});

test("a transport failure clears the cached source generation", async () => {
  const deadPlayerId = 16706731;
  const stub = await startStubRelay((call, response) => {
    if (call.body?.args?.[0] === deadPlayerId) {
      response.socket?.destroy();
      return;
    }
    send(response, 200, {
      ok: true, operation: call.body?.operation, requestId: call.body?.requestId, result: profilePayload(),
    });
  });
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}`);
  await request(base, `/players/${deadPlayerId}`);
  await request(base, `/players/${PLAYER_ID}`);
  assert.equal(stub.calls.length, 3);
});

test("every relay call carries a request id", async () => {
  const stub = await startStubRelay(relayAnswering(careerPayload()));
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.match(String(stub.calls.at(-1).body.requestId), /^[0-9a-f-]{36}$/);
});

test("a zero player id is refused before any relay call", async () => {
  const stub = await startStubRelay(relayAnswering(careerPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/0/mcts-profile");
  assert.equal(status, 400);
  assert.equal(body.value, "0");
  assert.equal(body.operation, "mcts.player.champions");
  assert.deepEqual(stub.calls, []);
});

test("a negative player id is refused and named", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/-4/matches");
  assert.equal(status, 400);
  assert.equal(body.value, "-4");
});

test("a non-numeric player id is refused and named", async () => {
  const stub = await startStubRelay(relayAnswering(careerPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/skye/mcts-profile");
  assert.equal(status, 400);
  assert.equal(body.value, "skye");
});

test("a zero match id is refused before any relay call", async () => {
  const stub = await startStubRelay(relayAnswering(matchPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/matches/0");
  assert.equal(status, 400);
  assert.equal(body.operation, "mcts.match.detail");
  assert.deepEqual(stub.calls, []);
});

test("a non-numeric match id is an unknown route, never parsed as a match id", async () => {
  const stub = await startStubRelay(relayAnswering(matchPayload()));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/matches/overview");
  assert.deepEqual({ status, body, calls: stub.calls.length }, {
    status: 404,
    body: { error: "not found" },
    calls: 0,
  });
});

test("a relay VALIDATION_ERROR becomes a 400 naming the operation", async () => {
  const stub = await startStubRelay(relayRefusing(400, "VALIDATION_ERROR"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.equal(status, 400);
  assert.equal(body.errorCode, "VALIDATION_ERROR");
  assert.equal(body.operation, "mcts.player.champions");
});

test("a relay RELAY_OPERATION_FAILED becomes a 502 naming the operation", async () => {
  const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/matches/${MATCH_ID}`);
  assert.equal(status, 502);
  assert.equal(body.errorCode, "RELAY_OPERATION_FAILED");
  assert.equal(body.operation, "mcts.match.detail");
});

test("a relay RELAY_NOT_READY becomes a 503 naming the operation", async () => {
  const stub = await startStubRelay(relayRefusing(503, "RELAY_NOT_READY"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/matches`);
  assert.equal(status, 503);
  assert.equal(body.errorCode, "RELAY_NOT_READY");
  assert.equal(body.operation, "mcts.player.matches");
});

test("an idle lane gets one shared reconnect read and a persistent outage stays visible", async () => {
  for (const recover of [true, false]) {
    const unavailable = relayRefusing(503, "RELAY_NOT_READY", "MCTS lane is not serving this read");
    const serve = relayAnswering(historyPayload());
    const stub = await startStubRelay((call, res) =>
      (recover && stub.calls.length === 2 ? serve : unavailable)(call, res));
    const { base } = await startLane(stub.url);
    const read = () => request(base, `/players/${PLAYER_ID}/matches`);
    const answers = await Promise.all([read(), read()]);
    assert.deepEqual(answers.map(answer => answer.status), recover ? [200, 200] : [503, 503]);
    assert.equal(stub.calls.length, 2);
    assert.notEqual(stub.calls[0].body.requestId, stub.calls[1].body.requestId);
  }
});

test("an unrecognised relay error code is a 502, never a 200", async () => {
  const stub = await startStubRelay(relayRefusing(500, "SOMETHING_NEW"));
  const { base } = await startLane(stub.url);
  const { status } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.equal(status, 502);
});

test("an unreachable relay is a 504 carrying the underlying reason", async () => {
  const { base } = await startLane(await deadRelayUrl());
  const { status, body } = await request(base, `/players/${PLAYER_ID}/mcts-profile`);
  assert.equal(status, 504);
  assert.equal(body.operation, "mcts.player.champions");
  assert.ok(String(body.detail).length > 0);
});

test("a slow relay is abandoned at the per-call timeout and reported as 504", async () => {
  const stub = await startStubRelay(() => {});
  const { base } = await startLane(stub.url, { timeoutMs: 50 });
  const { status, body } = await request(base, `/matches/${MATCH_ID}`);
  assert.equal(status, 504);
  assert.equal(body.operation, "mcts.match.detail");
});

test("no data route serves fixture data while the relay is down", async () => {
  const { base } = await startLane(await deadRelayUrl());
  const seen = [];
  for (const [path] of DATA_ROUTES) {
    const { status, body } = await request(base, path);
    seen.push(status);
    const text = JSON.stringify(body);
    for (const marker of FIXTURE_MARKERS) assert.ok(!text.includes(marker), `${path} served ${marker}`);
  }
  assert.deepEqual(seen, [504, 504, 504, 504, 504, 504, 504, 504, 504]);
});

test("no data route answers with a rows envelope any more", async () => {
  const stub = await startStubRelay(relayAnswering(historyPayload()));
  const { base } = await startLane(stub.url);
  const { body } = await request(base, `/players/${PLAYER_ID}/matches`);
  assert.equal(Object.hasOwn(body, "rows"), false);
});

test("the auth route answers 401 exactly as the fixture lane does", async () => {
  const { base } = await startLane(await deadRelayUrl());
  const { status, body } = await request(base, "/auth/me");
  assert.equal(status, 401);
  assert.deepEqual(body, { error: "not authenticated" });
});

test("an unknown path is a 404 json body", async () => {
  const { base } = await startLane(await deadRelayUrl());
  const { status, body } = await request(base, "/nope");
  assert.equal(status, 404);
  assert.deepEqual(body, { error: "not found" });
});

test("a non-GET request is refused without touching the relay", async () => {
  const stub = await startStubRelay(relayAnswering(careerPayload()));
  const { base } = await startLane(stub.url);
  const response = await fetch(`${base}/players/${PLAYER_ID}/mcts-profile`, { method: "POST" });
  assert.equal(response.status, 405);
  assert.deepEqual(stub.calls, []);
});

/** The relay's `mcts.catalog.profileClasses` answer: two marked class rows. */
function profileClassesPayload() {
  return {
    source: "mcts",
    stats_eligible: false,
    authoritative: false,
    class_count: 2,
    classes: [
      { profile_id: 1, class_name: "Front Line", class_msg_id: "Class_FrontLine", desc_msg_id: 10 },
      { profile_id: 2, class_name: "Damage", class_msg_id: "Class_Damage", desc_msg_id: null },
    ],
  };
}

/** The relay's `mcts.catalog.voicePacks` answer: one marked voice pack row. */
function voicePacksPayload() {
  const packs = [{
    item_id: 12,
    item_type_value_id: 3,
    item_subtype_value_id: null,
    quality_value_id: 4,
    icon_id: 5,
    name_msg_id: 6,
    desc_msg_id: 7,
    required_level: 0,
    use_leveling_flag: true,
    obtainability: 1,
  }];
  return {
    source: "mcts",
    stats_eligible: false,
    authoritative: false,
    voice_pack_count: packs.length,
    voice_packs: packs,
  };
}

/** The relay's `mcts.esports.matchups` answer: one event, one matchup, no teams. */
function esportsPayload() {
  const events = [{ esports_event_id: 7, active_flag: true, event_type_value_id: 2, max_picks: 3, name: "Event" }];
  const matchups = [{
    esports_matchup_id: 11,
    esports_event_id: 7,
    season_number: 1,
    round_type_value_id: 2,
    grouping_number: 1,
    featured_flag: false,
    start_datetime: "2026-12-01T00:00:00Z",
    pick_count_1: 0,
    pick_count_2: 0,
    pick_count_split: false,
    team_1: { team_id: 21, abbreviation: "AAA", name: "Team A" },
    team_2: { team_id: 22, abbreviation: "BBB", name: "Team B" },
    winner_team_id: null,
  }];
  return {
    source: "mcts",
    stats_eligible: false,
    authoritative: false,
    event_count: events.length,
    events,
    matchup_count: matchups.length,
    matchups,
    team_count: 0,
    teams: [],
  };
}

/** The relay's `mcts.activities.full` answer: one activity in one goal group. */
function fullActivitiesPayload() {
  const activities = [{
    activity_id: 5,
    activity_goal_group_id: 3,
    active_flag: true,
    activity_type_value_id: 1,
    category_value_id: 2,
    name_msg_id: 3,
    title_msg_id: 4,
    desc_msg_id: 5,
    display_order: 1,
  }];
  const goalGroups = [{ activity_goal_group_id: 3, type_value_id: 1, ui_category_value_id: 2, goals: [], precursors: [] }];
  return {
    source: "mcts",
    stats_eligible: false,
    authoritative: false,
    activity_count: activities.length,
    activities,
    goal_group_count: goalGroups.length,
    goal_groups: goalGroups,
  };
}

/** The relay's `mcts.player.activities` answer once the source serves it. */
function playerActivitiesPayload() {
  const goals = [{
    activity_goal_id: 9,
    activity_id: 5,
    activity_goal_group_id: 3,
    count: 4,
    active_flag: true,
    episode: 1,
  }];
  return { source: "mcts", stats_eligible: false, authoritative: false, player_id: PLAYER_ID, goal_count: goals.length, goals };
}

/** Every new operation's positive answer, keyed by operation name. */
const NEW_READ_PAYLOADS = {
  "mcts.catalog.profileClasses": profileClassesPayload,
  "mcts.catalog.voicePacks": voicePacksPayload,
  "mcts.esports.matchups": esportsPayload,
  "mcts.activities.full": fullActivitiesPayload,
  "mcts.player.activities": playerActivitiesPayload,
};

/** A relay that answers each operation from `NEW_READ_PAYLOADS`. */
function relayByOperation() {
  return (call, response) => {
    const operation = call.body?.operation;
    const reply = (result) => send(response, 200, {
      ok: true, mode: "real", operation, requestId: call.body?.requestId, latencyMs: 1, result,
    });
    if (call.path === "/health") {
      send(response, 200, { lines: { mcts: { state: "ready", healthy: true, stopReason: null, activeIdentities: 1 } } });
      return;
    }
    const payload = NEW_READ_PAYLOADS[operation];
    if (!payload) {
      send(response, 200, { ok: true, mode: "real", operation, requestId: call.body?.requestId, latencyMs: 1, result: null });
      return;
    }
    reply(payload());
  };
}

test("the lane serves all nine mapped reads under the relay's own operations", () => {
  assert.equal(DATA_ROUTES.length, 9);
  assert.deepEqual(DATA_ROUTES.map(([, operation]) => operation), [
    "mcts.player.profile",
    "mcts.player.champions",
    "mcts.player.matches",
    "mcts.match.detail",
    "mcts.catalog.profileClasses",
    "mcts.catalog.voicePacks",
    "mcts.esports.matchups",
    "mcts.activities.full",
    "mcts.player.activities",
  ]);
});

/** The coverage each new route reports, matching the relay contract's grouping. */
const COVERAGE_BY_PATH = Object.freeze({
  "/catalog/profile-classes": "catalog",
  "/catalog/profile-class-voice-packs": "catalog",
  "/esports/matchups": "esports",
  "/activities/full": "activities",
  "/players/16706730/activities": "activities",
});

for (const [path, operation, args] of DATA_ROUTES.slice(4)) {
  test(`${path} sends ${operation} with its validated arguments`, async () => {
    const stub = await startStubRelay(relayByOperation());
    const { base } = await startLane(stub.url);
    const { status, body, headers } = await request(base, path);
    assert.equal(status, 200);
    assert.equal(stub.calls.length, 1);
    assert.equal(stub.calls[0].body.operation, operation);
    assert.deepEqual(stub.calls[0].body.args, args);
    assert.equal(headers.get("x-mcts-coverage"), COVERAGE_BY_PATH[path]);
    assert.equal(body.source, "mcts");
    assert.equal(body.stats_eligible, false);
    assert.equal(body.authoritative, false);
  });
}

test("a collection whose declared count disagrees with its rows is refused", async () => {
  const payload = profileClassesPayload();
  payload.class_count = 3;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/catalog/profile-classes");
  assert.equal(status, 502);
  assert.equal(body.errorCode, "RELAY_BAD_RESULT");
  assert.equal(body.operation, "mcts.catalog.profileClasses");
  assert.match(body.error, /class_count 3 does not match 2 rows/);
});

test("a collection with a repeated row key is refused", async () => {
  const payload = voicePacksPayload();
  payload.voice_packs.push({ ...payload.voice_packs[0] });
  payload.voice_pack_count = 2;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/catalog/profile-class-voice-packs");
  assert.equal(status, 502);
  assert.match(body.error, /repeats item_id 12/);
});

test("a reply without the wrapper's non-authoritative marks is refused", async () => {
  const payload = esportsPayload();
  payload.stats_eligible = true;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/esports/matchups");
  assert.equal(status, 502);
  assert.match(body.error, /not marked non-authoritative/);
});

test("a reply whose nested goal-group count disagrees is refused", async () => {
  const payload = fullActivitiesPayload();
  payload.goal_group_count = 2;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/activities/full");
  assert.equal(status, 502);
  assert.match(body.error, /goal_group_count 2 does not match 1 rows/);
});

test("a reply that is not an envelope object is refused", async () => {
  const stub = await startStubRelay(relayAnswering([profileClassesPayload()]));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/catalog/profile-classes");
  assert.equal(status, 502);
  assert.match(body.error, /is not an envelope object/);
});

test("player activities echoes the requested id and never another player's rows", async () => {
  const payload = playerActivitiesPayload();
  payload.player_id = PLAYER_ID + 1;
  const stub = await startStubRelay(relayAnswering(payload));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/activities`);
  assert.equal(status, 502);
  assert.match(body.error, /does not own playerId/);
});

test("player activities reports the relay's upstream failure instead of an empty collection", async () => {
  const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED", "failure-marked reply"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, `/players/${PLAYER_ID}/activities`);
  assert.equal(status, 502);
  assert.equal(body.errorCode, "RELAY_OPERATION_FAILED");
  assert.equal(body.operation, "mcts.player.activities");
  assert.equal(stub.calls.length, 1);
});

test("a malformed player activities id is refused before any relay call", async () => {
  const stub = await startStubRelay(relayByOperation());
  const { base } = await startLane(stub.url);
  for (const segment of ["0", "-1", "1.5", "abc"]) {
    const { status, body } = await request(base, `/players/${segment}/activities`);
    assert.equal(status, 400, `segment ${segment}`);
    assert.equal(body.value, segment);
    assert.equal(body.operation, "mcts.player.activities");
  }
  assert.deepEqual(stub.calls, []);
});

test("player-scoped activity reads never share a cache entry across ids", async () => {
  const stub = await startStubRelay((call, response) => {
    const id = call.body?.args?.[0];
    send(response, 200, {
      ok: true, mode: "real", operation: call.body?.operation, requestId: call.body?.requestId, latencyMs: 1,
      result: { ...playerActivitiesPayload(), player_id: id },
    });
  });
  const { base } = await startLane(stub.url);
  await request(base, `/players/${PLAYER_ID}/activities`);
  await request(base, `/players/${PLAYER_ID + 1}/activities`);
  await request(base, `/players/${PLAYER_ID}/activities`);
  assert.equal(stub.calls.length, 2);
});

test("the no-argument catalogue read is cached under its own operation", async () => {
  const stub = await startStubRelay(relayByOperation());
  const { base } = await startLane(stub.url);
  await request(base, "/catalog/profile-classes");
  await request(base, "/catalog/profile-classes");
  assert.equal(stub.calls.length, 1);
  const { body } = await request(base, "/_mcts/provenance");
  assert.equal(body.operation, "mcts.catalog.profileClasses");
  assert.equal(body.cached, true);
  assert.equal(body.coverage, "catalog");
});
