/**
 * Unit tests for the loopback MCTS relay lane.
 *
 * The lane is proven against a stub relay on an ephemeral loopback port, so no
 * test reaches the VPS relay or the production API. Every mapping the lane owns
 * is pinned here: envelope shapes, id validation, the relay error-code split,
 * the unreachable and slow-relay paths, and the rule that a broken relay half
 * fails visibly instead of falling back to fixture data.
 *
 * refs: endpoints POST /v1/call, GET /health; contract scripts/mcts-test-api.mjs
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import {
  createMctsRelayLaneServer,
  RELAY_TIMEOUT_MS,
  resolveRelayUrl,
} from "./mcts-relay-lane.mjs";

/** Values that exist only in the fixture lane, never in a relay response. */
const FIXTURE_MARKERS = ["SkyeNo1", "mcts-fixture", "mcts-captures"];

/** The four data routes the lane serves, as `[path, operation]`. */
const DATA_ROUTES = [
  ["/players/16706730/mcts-profile", "mcts.player.profile"],
  ["/players/16706730/matches", "mcts.player.matches"],
  ["/matches/1283676580", "mcts.match.detail"],
];

const PROFILE_RESULT = { id: 16706730, name: "relayName", level: 12 };
const MATCH_RESULT = { match: { match_id: 1283676580 }, players: [{ player_id: 1 }], bans: [] };
const MATCHES_RESULT = [{ match_id: 1, champion_id: 2 }, { match_id: 3, champion_id: 4 }];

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

async function request(base, path) {
  const response = await fetch(base + path);
  return { status: response.status, body: await response.json() };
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
    send(response, 200, { ok: true, mode: "real", operation: call.body?.operation, requestId: call.body?.requestId, latencyMs: 1, result });
  };
}

/** A relay that answers every call with one refusal envelope. */
function relayRefusing(status, errorCode) {
  return (call, response) => {
    send(response, status, {
      ok: false, mode: "real", operation: call.body?.operation, requestId: call.body?.requestId,
      latencyMs: 0, error: `relay refused ${call.body?.operation}`, errorCode,
    });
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

test("an unparseable relay url is refused instead of guessed", () => {
  assert.throws(() => resolveRelayUrl("relay-without-scheme"), /MCTS_RELAY_URL/);
});

test("the relay url is normalised for the operation call", () => {
  assert.equal(resolveRelayUrl(" http://127.0.0.1:3015/ "), "http://127.0.0.1:3015");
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

test("the profile route passes the relay result through unchanged", async () => {
  const stub = await startStubRelay(relayAnswering(PROFILE_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/16706730/mcts-profile");
  assert.equal(status, 200);
  assert.deepEqual(body, PROFILE_RESULT);
  assert.equal(stub.calls.at(-1).body.operation, "mcts.player.profile");
  assert.deepEqual(stub.calls.at(-1).body.args, [16706730]);
});

test("the matches route wraps the relay's raw array in a typed envelope", async () => {
  const stub = await startStubRelay(relayAnswering(MATCHES_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/16706730/matches");
  assert.equal(status, 200);
  assert.deepEqual(body, { rows: MATCHES_RESULT });
  assert.equal(stub.calls.at(-1).body.operation, "mcts.player.matches");
});

test("the match route passes the relay match envelope through unchanged", async () => {
  const stub = await startStubRelay(relayAnswering(MATCH_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/matches/1283676580");
  assert.equal(status, 200);
  assert.deepEqual(body, MATCH_RESULT);
  assert.equal(stub.calls.at(-1).body.operation, "mcts.match.detail");
});

test("every relay call carries a request id", async () => {
  const stub = await startStubRelay(relayAnswering(PROFILE_RESULT));
  const { base } = await startLane(stub.url);
  await request(base, "/players/16706730/mcts-profile");
  assert.match(String(stub.calls.at(-1).body.requestId), /^[0-9a-f-]{36}$/);
});

test("GET /players/:id stays a 404 miss so the frontend fallback still fires", async () => {
  const stub = await startStubRelay(relayAnswering(PROFILE_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/16706730");
  assert.equal(status, 404);
  assert.deepEqual(Object.keys(body).sort(), ["captured", "error"]);
  assert.deepEqual(stub.calls, []);
});

test("a zero player id is refused before any relay call", async () => {
  const stub = await startStubRelay(relayAnswering(PROFILE_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/0/mcts-profile");
  assert.equal(status, 400);
  assert.equal(body.value, "0");
  assert.equal(body.operation, "mcts.player.profile");
  assert.deepEqual(stub.calls, []);
});

test("a negative player id is refused and named", async () => {
  const stub = await startStubRelay(relayAnswering(MATCHES_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/-4/matches");
  assert.equal(status, 400);
  assert.equal(body.value, "-4");
});

test("a non-numeric player id is refused and named", async () => {
  const stub = await startStubRelay(relayAnswering(PROFILE_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/skye/mcts-profile");
  assert.equal(status, 400);
  assert.equal(body.value, "skye");
});

test("a zero match id is refused before any relay call", async () => {
  const stub = await startStubRelay(relayAnswering(MATCH_RESULT));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/matches/0");
  assert.equal(status, 400);
  assert.equal(body.operation, "mcts.match.detail");
  assert.deepEqual(stub.calls, []);
});

test("a relay VALIDATION_ERROR becomes a 400 naming the operation", async () => {
  const stub = await startStubRelay(relayRefusing(400, "VALIDATION_ERROR"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/16706730/mcts-profile");
  assert.equal(status, 400);
  assert.equal(body.errorCode, "VALIDATION_ERROR");
  assert.equal(body.operation, "mcts.player.profile");
});

test("a relay RELAY_OPERATION_FAILED becomes a 502 naming the operation", async () => {
  const stub = await startStubRelay(relayRefusing(502, "RELAY_OPERATION_FAILED"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/matches/1283676580");
  assert.equal(status, 502);
  assert.equal(body.errorCode, "RELAY_OPERATION_FAILED");
  assert.equal(body.operation, "mcts.match.detail");
});

test("a relay RELAY_NOT_READY becomes a 503 naming the operation", async () => {
  const stub = await startStubRelay(relayRefusing(503, "RELAY_NOT_READY"));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/16706730/matches");
  assert.equal(status, 503);
  assert.equal(body.errorCode, "RELAY_NOT_READY");
  assert.equal(body.operation, "mcts.player.matches");
});

test("an unrecognised relay error code is a 502, never a 200", async () => {
  const stub = await startStubRelay(relayRefusing(500, "SOMETHING_NEW"));
  const { base } = await startLane(stub.url);
  const { status } = await request(base, "/players/16706730/mcts-profile");
  assert.equal(status, 502);
});

test("an unreachable relay is a 504 carrying the underlying reason", async () => {
  const { base } = await startLane(await deadRelayUrl());
  const { status, body } = await request(base, "/players/16706730/mcts-profile");
  assert.equal(status, 504);
  assert.equal(body.operation, "mcts.player.profile");
  assert.ok(String(body.detail).length > 0);
});

test("a slow relay is abandoned at the per-call timeout and reported as 504", async () => {
  const stub = await startStubRelay(() => {});
  const { base } = await startLane(stub.url, { timeoutMs: 50 });
  const { status, body } = await request(base, "/matches/1283676580");
  assert.equal(status, 504);
  assert.equal(body.operation, "mcts.match.detail");
});

test("a relay result of the wrong shape is a 502, not an empty body", async () => {
  const stub = await startStubRelay(relayAnswering({ rows: "not-an-array" }));
  const { base } = await startLane(stub.url);
  const { status, body } = await request(base, "/players/16706730/matches");
  assert.equal(status, 502);
  assert.equal(body.operation, "mcts.player.matches");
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
  assert.deepEqual(seen, [504, 504, 504]);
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
  const stub = await startStubRelay(relayAnswering(PROFILE_RESULT));
  const { base } = await startLane(stub.url);
  const response = await fetch(`${base}/players/16706730/mcts-profile`, { method: "POST" });
  assert.equal(response.status, 405);
  assert.deepEqual(stub.calls, []);
});
