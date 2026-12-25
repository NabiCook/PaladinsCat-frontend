/**
 * Unit tests for the dev-only live MCTS launcher.
 *
 * The decision that guards live mode is proven without owning a port or
 * spawning Next: port probes and the lane readiness read are injected. The
 * readiness read itself is proven against a real lane server and a real
 * impostor listener on ephemeral loopback ports.
 *
 * refs: endpoints GET /health; scripts/mcts-live-dev.mjs;
 *       scripts/mcts-relay-lane.mjs
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import { appArguments, appEnvironment, LIVE, preflightLiveStart, probePort, readLaneHealth } from "./mcts-live-dev.mjs";
import { createMctsRelayLaneServer } from "./mcts-relay-lane.mjs";

const openServers = new Set();

/** A probe answering `true` only for the ports in `occupied`. */
function probeOccupied(occupied) {
  return async (port) => occupied.includes(port);
}

/** A readiness read answering the given verdict. */
function healthAnswering(ready, detail = null) {
  return async () => ({ ready, detail });
}

async function listen(server) {
  openServers.add(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function send(response, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  response.writeHead(status, { "content-type": "application/json", "content-length": payload.length });
  response.end(payload);
}

/** A relay whose MCTS line reports healthy. */
function healthyRelay() {
  const server = createServer((request, response) => {
    if (request.url === "/health") {
      send(response, 200, { status: "ok", lines: { mcts: { state: "ready", healthy: true, activeIdentities: 1 } } });
      return;
    }
    send(response, 404, { error: "not found" });
  });
  return server;
}

after(async () => {
  for (const server of openServers) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("live mode refuses to start when the app port is already serving", async () => {
  const { refusals } = await preflightLiveStart({
    probe: probeOccupied([LIVE.appPort]),
    health: healthAnswering(true),
  });
  assert.equal(refusals[0].code, "app_port_in_use");
});

test("live mode refuses to start while the fixture lane owns its port", async () => {
  const { refusals } = await preflightLiveStart({
    probe: probeOccupied([LIVE.fixturePort]),
    health: healthAnswering(true),
  });
  assert.equal(refusals[0].code, "fixture_lane_running");
});

test("a lane port owned by something else is refused, never reused", async () => {
  const { refusals } = await preflightLiveStart({
    probe: probeOccupied([LIVE.lanePort]),
    health: healthAnswering(false, "occupied by another listener"),
  });
  assert.equal(refusals[0].code, "lane_port_foreign");
});

test("live mode starts the lane when all three ports are free", async () => {
  const { refusals, startLane } = await preflightLiveStart({
    probe: probeOccupied([]),
    health: healthAnswering(true),
  });
  assert.deepEqual({ refusals, startLane }, { refusals: [], startLane: true });
});

test("a ready lane is reused instead of starting a second one", async () => {
  const { refusals, startLane } = await preflightLiveStart({
    probe: probeOccupied([LIVE.lanePort]),
    health: healthAnswering(true),
  });
  assert.deepEqual({ refusals, startLane }, { refusals: [], startLane: false });
});

test("the app is pointed at the lane and given its own dist dir", () => {
  const env = appEnvironment({ PATH: "/usr/bin" });
  assert.deepEqual(
    { api: env.NEXT_SERVER_API_URL, dist: env.NEXT_DIST_DIR, path: env.PATH },
    { api: "http://127.0.0.1:3311", dist: ".next-mcts-live", path: "/usr/bin" },
  );
});

test("live mode never selects the fixture lane", () => {
  assert.equal(appEnvironment({}).NEXT_SERVER_API_URL.includes(`:${LIVE.fixturePort}`), false);
});

test("the app runs on loopback at the live port", () => {
  assert.deepEqual(appArguments(), ["dev", "--hostname", "127.0.0.1", "--port", "3110"]);
});

test("readiness accepts only a lane that answers as this lane", async () => {
  const stub = await listen(healthyRelay());
  const lane = await listen(createMctsRelayLaneServer({ relayUrl: stub }));
  const answer = await readLaneHealth(lane);
  assert.deepEqual(answer, { ready: true, detail: null });
});

test("a leftover private lane never gets a health probe", async () => {
  const calls = [];
  const old = await listen(createServer((request, response) => {
    calls.push(request.url);
    send(response, 200, { source: "mcts-relay", relay: "http://100.70.0.1:3015" });
  }));
  assert.equal((await readLaneHealth(old)).ready, false);
  assert.deepEqual(calls, ["/_mcts/provenance"]);
});

test("readiness rejects a listener that answers as another server", async () => {
  const impostor = await listen(createServer((request, response) => {
    send(response, 200, { status: "ok", source: "mcts-fixture" });
  }));
  const answer = await readLaneHealth(impostor);
  assert.equal(answer.ready, false);
});

test("a port probe reports a listener on a bound loopback port", async () => {
  const server = await listen(createServer((request, response) => response.end("ok")));
  const port = Number(new URL(server).port);
  assert.equal(await probePort(port), true);
});

test("a port probe reports nothing on a port with no listener", async () => {
  const server = createServer((request, response) => response.end("ok"));
  openServers.add(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  openServers.delete(server);
  assert.equal(await probePort(port), false);
});
