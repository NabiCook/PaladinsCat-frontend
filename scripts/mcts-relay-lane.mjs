/**
 * Loopback-only MCTS relay lane for the PaladinsCat frontend.
 *
 * It exposes the four routes the frontend already consumes, served from the
 * VPS relay's single `POST /v1/call` operation surface, so a local `next dev`
 * can read live MCTS data through `NEXT_SERVER_API_URL` with no bespoke fetch
 * in a React component. Route surface, status codes and error shapes are the
 * fixture lane's (`scripts/mcts-test-api.mjs`): the two lanes are drop-in
 * interchangeable, and `/players/:id` stays a `404` miss so the frontend's
 * `/players/{id}` -> `/players/{id}/mcts-profile` fallback fires untouched.
 *
 * There is no fixture fallback here. A relay that is down, slow or refusing a
 * read answers a 5xx naming the operation; substituting captured data would
 * make a broken relay half indistinguishable from a working one.
 *
 * refs: endpoints GET /players/{id}, GET /matches/{id}, GET /players/{id}/matches,
 *       GET /players/{id}/mcts-profile; relay POST /v1/call, GET /health;
 *       contract scripts/mcts-test-api.mjs
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LOOPBACK = "127.0.0.1";
const DEFAULT_PORT = 3311;
const DEFAULT_RELAY_URL = "http://100.121.67.9:3015";

/** Per relay call: the same ceiling the fixture lane's upstream read uses. */
export const RELAY_TIMEOUT_MS = 15_000;

/** The relay's MCTS read operations, exactly as `POST /v1/call` names them. */
const OPERATION = Object.freeze({
  profile: "mcts.player.profile",
  matches: "mcts.player.matches",
  matchDetail: "mcts.match.detail",
});

/**
 * Relay error code -> served status. A half-broken relay stays visible, so the
 * map is fail-closed: an unrecognised code is an upstream `502`, never a `200`.
 * refs: hirez-relay-rust `VALIDATION_ERROR` 400, `RELAY_OPERATION_FAILED` 502,
 *       `RELAY_NOT_READY` 503
 */
const STATUS_BY_ERROR_CODE = Object.freeze({
  VALIDATION_ERROR: 400,
  RELAY_OPERATION_FAILED: 502,
  RELAY_NOT_READY: 503,
});

/**
 * The id grammar the routes accept: the same `[1-9]\d{0,11}` shape the fixture
 * lane's route patterns carry. It rejects a zero, a sign, a fraction, a padded
 * id and anything past twelve digits, which is also the range a Hi-Rez public
 * player or match id occupies.
 */
const ROUTE_ID = /^[1-9]\d{0,11}$/;

const PROFILE_ROUTE = /^\/players\/([^/]+)\/mcts-profile$/;
const HISTORY_ROUTE = /^\/players\/([^/]+)\/matches$/;
const PUBLIC_PROFILE_ROUTE = /^\/players\/([^/]+)$/;
const MATCH_ROUTE = /^\/matches\/([^/]+)$/;

/** A refused request, already resolved to the status and body to serve. */
class RelayFailure extends Error {
  constructor(status, body) {
    super(body.error);
    this.status = status;
    this.body = body;
  }
}

/**
 * Build one refusal: every error body names the operation and the lane, so a
 * failed read is traceable to the route and the relay operation behind it.
 * I/O types: `status: number, operation: string, fields: object -> RelayFailure`
 */
function refusal(status, operation, fields) {
  return new RelayFailure(status, { ...fields, operation, source: "mcts-relay" });
}

/**
 * Normalise the configured relay base url.
 * Contract: accepts only a parseable `http`/`https` url with a host; every
 * other value throws, so a typo stops the lane instead of pointing it at
 * nothing. Trailing slashes are dropped so operation paths join cleanly.
 * refs: env MCTS_RELAY_URL
 * I/O types: `raw: string -> base url without a trailing slash`
 */
export function resolveRelayUrl(raw) {
  const value = String(raw ?? "").trim();
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`MCTS_RELAY_URL is not a parseable url: ${JSON.stringify(value)}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`MCTS_RELAY_URL must be http or https: ${JSON.stringify(value)}`);
  }
  if (!parsed.hostname) {
    throw new Error(`MCTS_RELAY_URL has no host: ${JSON.stringify(value)}`);
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

function sendJson(response, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": payload.length,
    "cache-control": "no-store",
  });
  response.end(payload);
}

/** Parse a response body, treating an empty or non-JSON answer as `null`. */
async function readJson(response) {
  const text = await response.text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** One secret-free reason line for a failed transport read. */
function failureReason(cause, timeoutMs) {
  if (cause?.name === "TimeoutError" || cause?.name === "AbortError") {
    return `relay did not answer within ${timeoutMs} ms`;
  }
  const code = cause?.cause?.code ?? cause?.code;
  const message = String(cause?.message ?? cause);
  return code ? `${code}: ${message}` : message;
}

/** Project the relay's MCTS line into the health body, whatever the relay said. */
function mctsLine(relayHealth) {
  const line = relayHealth?.lines?.mcts;
  return {
    state: line?.state ?? null,
    healthy: line?.healthy === true,
    stopReason: line?.stopReason ?? null,
    activeIdentities: line?.activeIdentities ?? null,
  };
}

/**
 * One relay read: `POST /v1/call` with the operation, its single id argument and
 * a fresh request id.
 * Contract: returns the operation's `result` untouched (an object for the
 * profile and match reads, a raw array for the history read); every other
 * outcome throws a `RelayFailure` that names the operation.
 * refs: hirez-relay-rust POST /v1/call `{operation, args, requestId}` ->
 *       `{ok, mode, operation, requestId, latencyMs, result}`
 * I/O types: `id: number -> Promise<unknown>`
 */
async function callRelay(relayUrl, operation, id, timeoutMs) {
  let response;
  try {
    response = await fetch(`${relayUrl}/v1/call`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ operation, args: [id], requestId: randomUUID() }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (cause) {
    const detail = failureReason(cause, timeoutMs);
    throw refusal(504, operation, {
      error: `relay request failed: ${detail}`,
      detail,
      errorCode: "RELAY_UNREACHABLE",
    });
  }

  const envelope = await readJson(response);
  if (!response.ok || envelope?.ok !== true) {
    const errorCode = typeof envelope?.errorCode === "string" ? envelope.errorCode : null;
    throw refusal((errorCode && STATUS_BY_ERROR_CODE[errorCode]) || 502, operation, {
      error: typeof envelope?.error === "string" && envelope.error.length
        ? envelope.error
        : `relay returned HTTP ${response.status} for ${operation}`,
      errorCode: errorCode ?? "RELAY_ERROR",
      relayStatus: response.status,
    });
  }
  if (!Object.hasOwn(envelope, "result") || envelope.result === undefined) {
    throw refusal(502, operation, {
      error: `relay answered ${operation} without a result`,
      errorCode: "RELAY_BAD_RESULT",
    });
  }
  return envelope.result;
}

/**
 * Validate one route id before any relay call.
 * Contract: a non-matching segment throws a `400` naming the offending value
 * and the operation that would have been called; the relay is never asked to
 * validate it.
 * refs: relay refuses `playerId must be a positive integer`
 * I/O types: `segment: string, subject: string, operation: string -> number`
 */
function routeId(segment, subject, operation) {
  if (!ROUTE_ID.test(segment)) {
    throw refusal(400, operation, {
      error: `${subject} must be a positive integer`,
      value: segment,
      errorCode: "VALIDATION_ERROR",
    });
  }
  return Number(segment);
}

/** The relay's history rows, or `null` when its result carries no row array. */
function historyRows(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rows)) return result.rows;
  return null;
}

/**
 * `GET /health`: the lane is healthy only when the relay answers and its MCTS
 * line reports healthy. Never a fake `ok`.
 * refs: relay GET /health `lines.mcts.state`, `lines.mcts.activeIdentities`
 * I/O types: `-> {status, body}`
 */
async function healthAnswer(relayUrl, timeoutMs) {
  let relayHealth = null;
  let detail = null;
  try {
    const response = await fetch(`${relayUrl}/health`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    relayHealth = await readJson(response);
    if (!response.ok) detail = `relay /health answered HTTP ${response.status}`;
  } catch (cause) {
    detail = failureReason(cause, timeoutMs);
  }

  const line = mctsLine(relayHealth);
  if (relayHealth == null || line.healthy !== true) {
    return {
      status: 503,
      body: {
        status: "unavailable",
        source: "mcts-relay",
        relay: relayUrl,
        reason: detail ? "relay-unreachable" : "mcts-unhealthy",
        detail: detail ?? `relay mcts line is ${line.state ?? "unknown"}`,
        lines: { mcts: line },
        relayHealth,
      },
    };
  }
  return {
    status: 200,
    body: { status: "ok", source: "mcts-relay", relay: relayUrl, lines: { mcts: line }, relayHealth },
  };
}

/**
 * Serve one loopback request.
 * Contract: route order is fixed so `/players/:id/mcts-profile` and
 * `/players/:id/matches` win over the bare `/players/:id` miss.
 * refs: scripts/mcts-test-api.mjs route surface
 */
async function handleRequest(request, response, options) {
  const { relayUrl, timeoutMs } = options;
  const pathname = new URL(request.url ?? "/", `http://${LOOPBACK}`).pathname;

  if (request.method !== "GET") {
    sendJson(response, 405, { error: "method not allowed" });
    return;
  }
  if (pathname === "/health") {
    const answer = await healthAnswer(relayUrl, timeoutMs);
    sendJson(response, answer.status, answer.body);
    return;
  }
  if (pathname === "/auth/me") {
    // The SPA awaits this while loading a match and only treats 401/403 as
    // guest; the fixture lane answers the same body (mcts-test-api.mjs:970-975).
    sendJson(response, 401, { error: "not authenticated" });
    return;
  }

  const profileMatch = PROFILE_ROUTE.exec(pathname);
  if (profileMatch) {
    const id = routeId(profileMatch[1], "playerId", OPERATION.profile);
    sendJson(response, 200, await callRelay(relayUrl, OPERATION.profile, id, timeoutMs));
    return;
  }

  const historyMatch = HISTORY_ROUTE.exec(pathname);
  if (historyMatch) {
    const id = routeId(historyMatch[1], "playerId", OPERATION.matches);
    const rows = historyRows(await callRelay(relayUrl, OPERATION.matches, id, timeoutMs));
    if (rows === null) {
      throw refusal(502, OPERATION.matches, {
        error: "relay history result carries no row array",
        errorCode: "RELAY_BAD_RESULT",
      });
    }
    // The frontend's history mapper requires a typed envelope, not a bare array.
    sendJson(response, 200, { rows });
    return;
  }

  const matchMatch = MATCH_ROUTE.exec(pathname);
  if (matchMatch) {
    const id = routeId(matchMatch[1], "matchId", OPERATION.matchDetail);
    sendJson(response, 200, await callRelay(relayUrl, OPERATION.matchDetail, id, timeoutMs));
    return;
  }

  const publicProfileMatch = PUBLIC_PROFILE_ROUTE.exec(pathname);
  if (publicProfileMatch) {
    // A deliberate miss: the frontend's `profile(id)` requests this first and
    // falls back to `/players/{id}/mcts-profile` on 404
    // (docs/mcts-frontend-test-path.md, "The private page needs the pair").
    const segment = publicProfileMatch[1];
    sendJson(response, 404, {
      error: "no public player profile on the mcts relay lane",
      captured: ROUTE_ID.test(segment) ? Number(segment) : segment,
    });
    return;
  }

  sendJson(response, 404, { error: "not found" });
}

/**
 * Build the loopback lane server.
 * Contract: `relayUrl` defaults to `MCTS_RELAY_URL` (then the VPS default) and
 * is validated at construction; `timeoutMs` exists so the timeout path can be
 * asserted without a 15 s wait.
 * I/O types: `options?: {relayUrl?, timeoutMs?} -> http.Server`
 */
export function createMctsRelayLaneServer(options = {}) {
  const relayUrl = resolveRelayUrl(options.relayUrl ?? process.env.MCTS_RELAY_URL ?? DEFAULT_RELAY_URL);
  const timeoutMs = options.timeoutMs ?? RELAY_TIMEOUT_MS;
  return createServer((request, response) => {
    handleRequest(request, response, { relayUrl, timeoutMs }).catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      if (error instanceof RelayFailure) {
        sendJson(response, error.status, error.body);
        return;
      }
      sendJson(response, 500, {
        error: "mcts relay lane failure",
        detail: String(error?.message ?? error),
        source: "mcts-relay",
      });
    });
  });
}

const invokedDirectly = process.argv[1] != null && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  let relayUrl;
  try {
    relayUrl = resolveRelayUrl(process.env.MCTS_RELAY_URL ?? DEFAULT_RELAY_URL);
  } catch (error) {
    console.error(`mcts relay lane: ${error.message}`);
    process.exit(1);
  }
  const port = Number(process.env.PORT || DEFAULT_PORT);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    console.error(`mcts relay lane: PORT is not a valid port: ${JSON.stringify(process.env.PORT)}`);
    process.exit(1);
  }
  const server = createMctsRelayLaneServer({ relayUrl });
  server.listen(port, LOOPBACK, () => {
    console.log(`MCTS relay lane (relay ${relayUrl}) listening on http://${LOOPBACK}:${port}`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
