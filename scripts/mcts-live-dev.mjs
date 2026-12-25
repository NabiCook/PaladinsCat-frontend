#!/usr/bin/env node
/**
 * Start the dev-only live MCTS lane and a second `next dev` pointed at it.
 *
 * The lane (`scripts/mcts-relay-lane.mjs`) binds loopback; the app reads it
 * through `NEXT_SERVER_API_URL`, so no React component ever fetches the relay
 * directly. Both are dev-only: the lane adds no authentication of its own, and
 * live mode uses the public PaladinsCat API over HTTPS.
 *
 * Contract: the launcher refuses to start rather than guess.
 * - the app port (`3110`) must be free, so it never replaces a running dev server,
 * - the fixture lane's port (`3310`) must be free, so live mode can never be
 *   mistaken for fixture mode and the fixture lane is never started or selected
 *   automatically here,
 * - an occupied lane port (`3311`) is reused only when it answers `/health` as
 *   this lane (`status:"ok"`, `source:"mcts-relay"`); anything else is refused.
 * After starting the lane it waits for that same readiness answer before the app
 * is spawned, and it never leaves the lane behind on exit.
 *
 * refs: endpoints GET /health; scripts/mcts-relay-lane.mjs;
 *       docs/mcts-frontend-test-path.md (Relay lane); env NEXT_SERVER_API_URL,
 *       NEXT_DIST_DIR, MCTS_TEST_API_PORT, PORT
 */
import { PUBLIC_API, resolveRelayUrl } from "./mcts-relay-lane.mjs";
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOST = "127.0.0.1";
const LANE_SOURCE = "mcts-relay";
const READY_TIMEOUT_MS = 10_000;
const READY_POLL_MS = 250;

/** The fixed surface live mode runs on; nothing here is discovered at runtime. */
export const LIVE = Object.freeze({
  host: HOST,
  lanePort: 3311,
  fixturePort: 3310,
  appPort: 3110,
  laneUrl: `http://${HOST}:3311`,
  distDir: ".next-mcts-live",
  source: LANE_SOURCE,
});

/**
 * Is something listening on this loopback port?
 * I/O types: `port: number, timeoutMs?: number -> Promise<boolean>`
 */
export function probePort(port, timeoutMs = 400) {
  return new Promise((resolveProbe) => {
    const socket = connect({ port, host: HOST });
    const finish = (open) => {
      socket.removeAllListeners();
      socket.destroy();
      resolveProbe(open);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

/**
 * Read the lane's own readiness answer.
 * Contract: ready only for `200 {status:"ok", source:"mcts-relay"}`; any other
 * listener, an unreachable port or a non-JSON answer is not this lane.
 * I/O types: `url: string -> Promise<{ready: boolean, detail?: string}>`
 */
export async function readLaneHealth(url, timeoutMs = 2_000) {
  try {
    // Provenance is local. Never ask a leftover private lane to probe its upstream.
    const options = { redirect: "error", signal: AbortSignal.timeout(timeoutMs) };
    const provenance = await fetch(url + "/_mcts/provenance", options);
    const info = await provenance.json();
    if (!provenance.ok || info?.source !== LANE_SOURCE ||
        resolveRelayUrl(info.relay) !== (url === LIVE.laneUrl ? PUBLIC_API : info.relay)) {
      return { ready: false, detail: "MCTS source does not match the configured endpoint" };
    }
    const response = await fetch(url + "/health", options);
    const body = await response.json();
    if (response.ok && body?.status === "ok" && body?.source === LANE_SOURCE) {
      return { ready: true, detail: null };
    }
    return {
      ready: false,
      detail: `${url} answered HTTP ${response.status} with source ${JSON.stringify(body?.source ?? null)}`,
    };
  } catch (error) {
    return { ready: false, detail: `${url} did not answer /health: ${String(error?.message ?? error)}` };
  }
}

/**
 * Decide whether live mode may start.
 * Contract: returns every reason it may not, plus whether the lane still has to
 * be started; probes and the health read are injectable so the decision is
 * testable without owning ports.
 * I/O types: `options?: {probe?, health?} -> Promise<{refusals, startLane}>`
 */
export async function preflightLiveStart(options = {}) {
  const probe = options.probe ?? probePort;
  const health = options.health ?? readLaneHealth;
  const refusals = [];

  if (await probe(LIVE.appPort)) {
    refusals.push({
      code: "app_port_in_use",
      message: `port ${LIVE.appPort} is already serving; stop that dev server before live mode`,
    });
  }
  if (await probe(LIVE.fixturePort)) {
    refusals.push({
      code: "fixture_lane_running",
      message: `port ${LIVE.fixturePort} is in use; the fixture lane must not be running in live mode`,
    });
  }

  let startLane = true;
  if (await probe(LIVE.lanePort)) {
    const answer = await health(LIVE.laneUrl);
    if (answer.ready) {
      startLane = false;
    } else {
      refusals.push({
        code: "lane_port_foreign",
        message: `port ${LIVE.lanePort} is owned by something that is not the mcts relay lane (${answer.detail ?? "no readiness answer"})`,
      });
    }
  }
  return { refusals, startLane };
}

/** The app's environment: the lane's url and a dist dir of its own. */
export function appEnvironment(base = process.env) {
  return { ...base, NEXT_SERVER_API_URL: LIVE.laneUrl, NEXT_DIST_DIR: LIVE.distDir, PALADINSCAT_MCTS_PREVIEW: "1" };
}

/** The `next dev` arguments: loopback host and the live-mode port. */
export function appArguments() {
  return ["dev", "--hostname", HOST, "--port", String(LIVE.appPort)];
}

function wait(ms) {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms));
}

/** Poll the lane until it reports ready, or the deadline passes. */
async function waitForLane(health = readLaneHealth) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const answer = await health(LIVE.laneUrl);
    if (answer.ready) return true;
    await wait(READY_POLL_MS);
  }
  return false;
}

async function main() {
  const { refusals, startLane } = await preflightLiveStart();
  if (refusals.length) {
    for (const refusal of refusals) console.error(`mcts-live: refusing to start: ${refusal.message}`);
    process.exit(1);
  }

  const children = [];
  const stop = (signal) => {
    for (const child of children) {
      if (child.exitCode == null) child.kill(signal);
    }
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  if (startLane) {
    const lane = spawn(process.execPath, [resolve(ROOT, "scripts/mcts-relay-lane.mjs")], {
      cwd: ROOT,
      stdio: "inherit",
      env: { ...process.env, PORT: String(LIVE.lanePort) },
    });
    children.push(lane);
    lane.on("exit", (code) => {
      if (code !== 0 && code != null) console.error(`mcts-live: the lane exited with code ${code}`);
    });
    if (!await waitForLane()) {
      console.error(`mcts-live: refusing to start: the lane did not report ready at ${LIVE.laneUrl} within ${READY_TIMEOUT_MS} ms`);
      stop("SIGTERM");
      process.exit(1);
    }
  } else {
    console.log(`mcts-live: reusing the ready lane at ${LIVE.laneUrl}`);
  }

  const nextBin = resolve(ROOT, "node_modules/next/dist/bin/next");
  const app = spawn(process.execPath, [nextBin, ...appArguments()], {
    cwd: ROOT,
    stdio: "inherit",
    env: appEnvironment(),
  });
  children.push(app);
  app.on("exit", (code) => {
    stop("SIGTERM");
    process.exit(code ?? 0);
  });
}

const invokedDirectly = process.argv[1] != null && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  await main();
}
