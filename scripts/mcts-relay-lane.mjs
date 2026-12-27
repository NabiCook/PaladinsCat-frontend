// rust-exception: rung 4. The existing Next dev launcher imports these JavaScript projections in Node.
/**
 * Loopback-only MCTS relay lane for the PaladinsCat frontend.
 *
 * It serves the routes the frontend already consumes using the PaladinsCat
 * website API over HTTPS, so a local `next dev` can read live
 * MCTS data through `NEXT_SERVER_API_URL` with no bespoke fetch in a React
 * component. The route bodies are the ones the shipped consumers validate:
 *
 * - `GET /players/:id` -> the fixture lane's public-profile projection, marked
 *   provisional (`public/app/discovery-archive.js:21-39`),
 * - `GET /players/:id/mcts-profile` -> the fixture lane's career projection, or
 *   an explicit `career_unavailable` answer,
 * - `GET /players/:id/matches` -> a BARE marked history array in the column
 *   allowlist `public/app/discovery-archive.js:42-109` enforces,
 * - `GET /matches/:id` -> the validated full scoreboard and fact mirror, or
 *   `match_unprojectable` when the payload cannot fill a 10-slot scoreboard.
 *
 * Shared reference joins feed the live projections in mcts-live-data.mjs.
 * There is no fixture fallback here: a relay that is down,
 * slow or refusing a read answers a 5xx naming the operation, because
 * substituting captured data would make a broken relay indistinguishable from a
 * working one.
 *
 * A single relay reply is a bounded window and no paging exists in the wire
 * format, so the history route says so in `x-mcts-coverage: window` and never
 * claims full history anywhere.
 *
 * refs: endpoints GET /players/{id}, GET /players/{id}/matches,
 *       GET /players/{id}/mcts-profile, GET /matches/{id}, GET /health,
 *       GET /_mcts/provenance; relay POST /v1/call, GET /health;
 *       projections scripts/mcts-test-api.mjs;
 *       consumers public/app/discovery-player-details.js:22-44,427-442,
 *       public/app/discovery-players.js:23, public/app/discovery-archive.js:21-109,
 *       public/app/discovery-browse.js:118-137, public/app/discovery-match-features.js:46-71
 */
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { lookup } from "node:dns";
import { BlockList, isIPv4 } from "node:net";
import { Agent, fetch as agentFetch, getSetCookies } from "undici";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DATA_STATUS,
  mapHistoryEnvelope,
  mapMctsProfileEnvelope,
  mapProfileEnvelope,
  matchEnvelopeFromPayload,
} from "./mcts-test-api.mjs";
import { championName, checkMarkers, normalizeCareer, normalizeDetail, normalizeLoadouts, utc, integer, restricted } from "./mcts-live-data.mjs";
import { aggregateCapture, tempestCapture } from "./mcts-captures.mjs";
import { historyStore } from "./mcts-history-store.mjs";

const LOOPBACK = "127.0.0.1";
const DEFAULT_PORT = 3311;


/** Per relay call: the same ceiling the fixture lane's upstream read uses. */
export const RELAY_TIMEOUT_MS = 15_000;

/** Memory-only positive cache lifetime; no prefetch or polling. */
export const CACHE_TTL_MS = 15_000;

/** Bounded cache entry count; the oldest entry is evicted when it is reached. */
const CACHE_MAX_ENTRIES = 64;

/** History page size the archive consumer asks for (`playerMatches(..., 25, 0)`). */
const HISTORY_PAGE_LIMIT = 25;

/** A single relay reply is a bounded window, so one page can never exceed it. */
const HISTORY_PAGE_MAX = 50;

/** The relay's MCTS read operations, exactly as `POST /v1/call` names them. */
const OPERATION = Object.freeze({
  profile: "mcts.player.profile",
  batch: "mcts.players.batch",
  loadouts: "mcts.player.loadouts",
  champions: "mcts.player.champions",
  matches: "mcts.player.matches",
  matchDetail: "mcts.match.detail",
  profileClasses: "mcts.catalog.profileClasses",
  voicePacks: "mcts.catalog.voicePacks",
  esportsMatchups: "mcts.esports.matchups",
  fullActivities: "mcts.activities.full",
  playerActivities: "mcts.player.activities",
});

/**
 * The relay's catalogue and activity reads, each with the collection it must
 * declare and the row key that may not repeat.
 * refs: contracts/mcts-read-projections.json frontend_routes fields
 */
const COLLECTION_ROUTES = Object.freeze([
  {
    path: "/catalog/profile-classes",
    operation: OPERATION.profileClasses,
    coverage: "catalog",
    count: "class_count",
    rows: "classes",
    key: "profile_id",
    extra: [],
  },
  {
    path: "/catalog/profile-class-voice-packs",
    operation: OPERATION.voicePacks,
    coverage: "catalog",
    count: "voice_pack_count",
    rows: "voice_packs",
    key: "item_id",
    extra: [],
  },
  {
    path: "/esports/matchups",
    operation: OPERATION.esportsMatchups,
    coverage: "esports",
    count: "matchup_count",
    rows: "matchups",
    key: "esports_matchup_id",
    extra: [
      { count: "event_count", rows: "events", key: "esports_event_id" },
      { count: "team_count", rows: "teams", key: null },
    ],
  },
  {
    path: "/activities/full",
    operation: OPERATION.fullActivities,
    coverage: "activities",
    count: "activity_count",
    rows: "activities",
    key: "activity_id",
    extra: [
      { count: "goal_group_count", rows: "goal_groups", key: "activity_goal_group_id" },
    ],
  },
]);

/** Career sections the private profile route must state explicitly. */
const CAREER_SECTIONS = Object.freeze(["champion_stats", "champions", "matches", "mastery"]);

/**
 * The history column allowlist `mctsHistory` enforces, and the only columns
 * this lane serves; any other relay column is dropped rather than forwarded as
 * a suspect extra field.
 * refs: public/app/discovery-archive.js:42-47 (backend validate_history_rows)
 */
const HISTORY_COLUMNS = Object.freeze([
  "source", "authoritative", "stats_eligible", "player_id", "match_id",
  "entry_datetime", "queue_id", "duration_seconds", "champion_id",
  "champion_name", "task_force", "win_status", "dodged", "kills", "deaths",
  "assists", "damage_done", "healing", "gold_earned",
]);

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
const PLAYER_ACTIVITIES_PATH = /^\/players\/([^/]+)\/activities$/;
const PUBLIC_PROFILE_ROUTE = /^\/players\/([^/]+)$/;
/**
 * The match-id route accepts a numeric segment only. A non-numeric segment
 * (`/matches/overview`) is not an id route at all, so it falls through to the
 * lane's unknown-route 404 instead of being parsed as a match id; a numeric
 * segment still goes through `routeId`'s positive-id grammar and a `0` stays a
 * `400 VALIDATION_ERROR`.
 * refs: scripts/mcts-relay-lane.mjs MATCH_ROUTE / routeId; `/matches/overview`
 */
const MATCH_ROUTE = /^\/matches\/(\d+)$/;

// Only the public reads needed to reach a player from the dashboard. Never
// forward a remote search/refresh, a session or an unsuccessful MCTS request.
const PREVIEW_READS = new Map([
  ["/system/hirez-status", []],
  ["/stats/presence", ["view"]],
  ["/matches/overview", ["view"]],
  ["/players/overview", []],
  ["/search/universal", ["q", "limit"]],
]);

// The dev server is a first-party website client. It establishes its own
// short-lived guest context from the public landing page. No local browser
// session, developer key or raw relay operation crosses the public boundary.
export const PUBLIC_API = "https://paladinscat.com/api";
function websiteClient(api) {
  let guest, checking;
  let availableUntil = 0;
  async function openGuest(signal) {
    if (api !== PUBLIC_API) return null; // isolated loopback tests
    const response = await directFetch(new URL("/", api), { signal, headers: { accept: "text/html" } });
    await response.body?.cancel();
    const cookie = getSetCookies(response.headers).find(c => c.name === "__Host-pc_guest" && c.secure && !c.domain && c.path === "/");
    if (!response.ok || !cookie?.value) throw new Error("Website guest admission unavailable");
    return cookie.name + "=" + cookie.value;
  }
  async function get(path, signal) {
    guest ??= openGuest(signal).catch(error => { guest = null; throw error; });
    const cookie = await guest;
    const headers = { accept: "application/json" };
    if (cookie) headers.cookie = cookie;
    const response = await directFetch(api + path, { signal, headers });
    if (response.status === 401 || response.status === 403) guest = null;
    return response;
  }
  async function check(signal) {
    const response = await get("/players/overview?source=mcts&live=1", signal);
    const body = await readJson(response);
    if (!response.ok || body?.source !== "mcts" || typeof body.healthy !== "boolean") {
      throw refusal(503, "health", { errorCode: "MCTS_PUBLIC_ENDPOINT_REQUIRED", error: "The public API has no live MCTS route." });
    }
    if (!body.healthy) throw refusal(503, "health", { errorCode: "RELAY_NOT_READY", error: "MCTS relay unavailable" });
    availableUntil = Date.now() + CACHE_TTL_MS;
  }
  function ready(signal) {
    if (Date.now() < availableUntil) return Promise.resolve();
    checking ??= check(signal).finally(() => { checking = null; });
    return checking;
  }
  async function read(operation, args, timeoutMs) {
    const signal = AbortSignal.timeout(timeoutMs);
    const id = args[0];
    const path = {
      [OPERATION.profile]: "/players/" + id,
      [OPERATION.matches]: "/players/" + id + "/matches",
      [OPERATION.champions]: "/players/" + id + "/champions",
      [OPERATION.loadouts]: "/players/" + id + "/loadouts",
      [OPERATION.matchDetail]: "/matches/" + id,
    }[operation];
    if (!path || !Number.isSafeInteger(id) || id < 1) {
      throw refusal(404, operation, { error: "Unsupported website resource" });
    }
    try {
      await ready(signal);
      const response = await get(path + "?source=mcts&live=1", signal);
      const result = await readJson(response);
      if (!response.ok) {
        const errorCode = result?.error?.code;
        const error = refusal(response.status, operation, { errorCode, error: "MCTS website read unavailable" });
        error.privacyRefused = [401, 403].includes(response.status) || errorCode === "MCTS_PLAYER_UNAVAILABLE";
        error.publicMiss = response.status === 404;
        error.transportFailure = response.status >= 500;
        throw error;
      }
      const marked = row => row?.source === "mcts" && row.authoritative === false && row.stats_eligible === false;
      if (operation === OPERATION.matches
        ? !Array.isArray(result) || !result.every(marked) || (!result.length && response.headers.get("x-paladinscat-mcts") !== "live")
        : !marked(result)) {
        availableUntil = 0;
        throw refusal(503, operation, { errorCode: "MCTS_PUBLIC_ENDPOINT_REQUIRED", error: "Live MCTS attribution missing" });
      }
      return { result, requestId: response.headers.get("x-request-id") ?? null };
    } catch (cause) {
      if (cause instanceof RelayFailure) throw cause;
      const error = refusal(504, operation, { errorCode: "RELAY_UNREACHABLE", error: "Website unavailable" });
      error.transportFailure = true;
      throw error;
    }
  }
  return { get, ready, read };
}

async function previewRead(response, runtime, url) {
  const allowed = PREVIEW_READS.get(url.pathname);
  if ([...url.searchParams.keys()].some(key => !allowed.includes(key))) {
    return sendJson(response, 400, { error: "unsupported preview query" });
  }
  try {
    const upstream = runtime.website
      ? await runtime.website.get(url.pathname + url.search, AbortSignal.timeout(Math.min(runtime.timeoutMs, 5000)))
      : await directFetch(runtime.previewApiUrl + url.pathname + url.search, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(Math.min(runtime.timeoutMs, 5000)),
    });
    const body = await readJson(upstream);
    if (body !== null) return sendJson(response, upstream.status, body);
  } catch {
    // Never substitute relay readiness for the API's actual outage status.
  }
  sendJson(response, 502, { error: "preview API unavailable" });
}

/** A refused request, already resolved to the status and body to serve. */
class RelayFailure extends Error {
  constructor(status, body) {
    super(body.error);
    this.status = status;
    this.body = body;
    /** The source refused because the account is private, not because it is absent. */
    this.privacyRefused = false;
    /** The source answered that this public identity does not exist. */
    this.publicMiss = false;
    /** The transport failed, so every cached answer is now suspect. */
    this.transportFailure = false;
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

/** One malformed-result failure: what a route validator returns, never a body. */
function malformed(error, extra = {}) {
  return { status: 502, body: { error, errorCode: "RELAY_BAD_RESULT", ...extra } };
}

/**
 * The relay alternates the wording of one source privacy refusal per read:
 * live it answered `502 {"error":"private or redacted gamer tag",
 * "errorCode":"RELAY_OPERATION_FAILED"}` for player 1994750 and also served a
 * text containing `privacy` (e.g. `"private privacy flag"`) for the same
 * account. Both are the same refusal, so all three markers classify alike.
 * refs: observed live for player id 1994750 as `502 "private or redacted gamer
 *       tag"` and `502 "private privacy flag"`; relay source refusal text
 */
const PRIVACY_REFUSAL = /privacy|private|redacted gamer tag/i;

/**
 * A privacy refusal is the source saying "this account is private"; it is not a
 * public miss and it is never converted into data.
 */
function isPrivacyRefusal(envelope) {
  return PRIVACY_REFUSAL.test(String(envelope?.error ?? ""));
}

/**
 * A genuine public miss: an explicit not-found from the source. Only an
 * explicit miss becomes a `404`, so the documented career fallback still runs.
 */
function isPublicMiss(status, envelope) {
  const text = String(envelope?.error ?? "");
  if (status === 404) return true;
  return /\b(?:player|profile)\b[^.]{0,40}\bnot found\b/i.test(text)
    || /\bunknown player\b|\bno public player\b/i.test(text);
}

// Check literal addresses and the DNS result used by each new connection.
const nonPublic = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
]) nonPublic.addSubnet(address, prefix);

const direct = new Agent({
  connect: {
    family: 4,
    lookup(host, _options, done) {
      lookup(host, { family: 4 }, (error, address) => {
        if (error) return done(error);
        if (!isIPv4(address) || nonPublic.check(address)) return done(new Error("Public IPv4 required"));
        done(null, address, 4);
      });
    },
  },
});

function directFetch(url, options) {
  return agentFetch(url, { ...options, dispatcher: direct, redirect: "error" });
}

/** Explicit public HTTPS base, or explicit loopback for local tests. */
export function resolveRelayUrl(raw) {
  let parsed;
  try {
    parsed = new URL(String(raw ?? "").trim());
  } catch {
    throw new Error("MCTS_RELAY_URL requires an explicit public HTTPS endpoint");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const local = host === LOOPBACK || host === "[::1]";
  if (parsed.username || parsed.password || parsed.search || parsed.hash ||
      (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) ||
      (!local && (host.startsWith("[") || host.endsWith(".ts.net") ||
        (isIPv4(host) && nonPublic.check(host))))) {
    throw new Error("MCTS_RELAY_URL requires public HTTPS or explicit loopback");
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

/** Send one JSON answer; the browser is never allowed to store it. */
function sendJson(response, status, body, headers = {}) {
  const payload = Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": payload.length,
    "cache-control": "no-store",
    ...headers,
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

/**
 * One relay read: `POST /v1/call` with the operation, its validated argument
 * array and a fresh request id.
 * Contract: returns the operation's `result` and the request id that produced
 * it; every other outcome throws a `RelayFailure` that names the operation.
 * refs: hirez-relay-rust POST /v1/call `{operation, args, requestId}` ->
 *       `{ok, mode, operation, requestId, latencyMs, result}`
 * I/O types: `operation: string, args: number[] -> Promise<{result, requestId}>`
 */
async function callRelay(relayUrl, operation, args, timeoutMs) {
  const requestId = randomUUID();
  let response;
  try {
    response = await directFetch(`${relayUrl}/v1/call`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ operation, args, requestId }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (cause) {
    const detail = failureReason(cause, timeoutMs);
    const failure = refusal(504, operation, {
      error: `relay request failed: ${detail}`,
      detail,
      errorCode: "RELAY_UNREACHABLE",
    });
    failure.transportFailure = true;
    throw failure;
  }

  const envelope = await readJson(response);
  if (envelope?.ok === true && ((envelope.operation != null && envelope.operation !== operation) ||
      (envelope.requestId != null && envelope.requestId !== requestId))) {
    throw refusal(502, operation, { error: "Mismatched relay response", errorCode: "RELAY_BAD_RESULT" });
  }
  if (!response.ok || envelope?.ok !== true) {
    const errorCode = typeof envelope?.errorCode === "string" ? envelope.errorCode : null;
    const failure = refusal((errorCode && STATUS_BY_ERROR_CODE[errorCode]) || 502, operation, {
      error: typeof envelope?.error === "string" && envelope.error.length
        ? envelope.error
        : `relay returned HTTP ${response.status} for ${operation}`,
      errorCode: errorCode ?? "RELAY_ERROR",
      relayStatus: response.status,
    });
    failure.privacyRefused = isPrivacyRefusal(envelope);
    failure.publicMiss = isPublicMiss(response.status, envelope);
    throw failure;
  }
  if (!Object.hasOwn(envelope, "result") || envelope.result === undefined) {
    throw refusal(502, operation, {
      error: `relay answered ${operation} without a result`,
      errorCode: "RELAY_BAD_RESULT",
    });
  }
  const echoed = typeof envelope.requestId === "string" && envelope.requestId.length
    ? envelope.requestId
    : requestId;
  return { result: envelope.result, requestId: echoed };
}

// An idle upstream lane can be dropped between the ready check and the
// first read. Share one reconnect attempt across coalesced requests within
// the original time budget. Source refusals and timeouts are final.
async function readWithRecovery(relayUrl, operation, args, timeoutMs) {
  const start = performance.now();
  try {
    return await callRelay(relayUrl, operation, args, timeoutMs);
  } catch (error) {
    const remaining = Math.floor(timeoutMs - (performance.now() - start));
    if (remaining < 1 || error.status !== 503 || error.body?.relayStatus !== 503 ||
        error.body?.errorCode !== "RELAY_NOT_READY" || error.privacyRefused || error.publicMiss ||
        error.body.error !== "MCTS lane is not serving this read") throw error;
    return callRelay(relayUrl, operation, args, remaining);
  }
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

/**
 * One query parameter the history route honours.
 * Contract: an absent parameter takes the default; a non-integer, an
 * out-of-range value or a `limit` below one is a `400` naming the parameter, so
 * a caller never gets a silently different page than it asked for.
 * I/O types: `params: URLSearchParams, name, fallback, min, max: number -> number`
 */
function pageParam(params, name, fallback, min, max) {
  const raw = params.get(name);
  if (raw == null) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw refusal(400, OPERATION.matches, {
      error: `${name} must be an integer`,
      value: raw,
      errorCode: "VALIDATION_ERROR",
    });
  }
  const value = Number(raw);
  if (value < min || value > max) {
    throw refusal(400, OPERATION.matches, {
      error: `${name} must be between ${min} and ${max}`,
      value: raw,
      errorCode: "VALIDATION_ERROR",
    });
  }
  return value;
}

/**
 * Project one relay history row into the marked, allowlisted row the archive
 * consumer accepts. Extra relay columns are dropped, the three source marks are
 * set from the operation (never copied from a provider), and the identity,
 * time, queue and dodge fields the consumer requires are checked.
 * refs: public/app/discovery-archive.js:42-109
 * I/O types: `row: object, playerId: number -> {row} | {failure}`
 */
function projectHistoryRow(row, playerId) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return { failure: malformed("relay history row is not an object") };
  }
  const served = {};
  for (const key of HISTORY_COLUMNS) {
    if (Object.hasOwn(row, key)) served[key] = row[key];
  }
  served.source = DATA_STATUS.source;
  served.stats_eligible = DATA_STATUS.stats_eligible;
  served.authoritative = DATA_STATUS.authoritative;
  if (!ROUTE_ID.test(String(served.player_id ?? "")) || String(served.player_id) !== String(playerId)) {
    return { failure: malformed("relay history row does not belong to the requested player") };
  }
  if (!ROUTE_ID.test(String(served.match_id ?? ""))) {
    return { failure: malformed("relay history row carries no match id") };
  }
  if (typeof served.entry_datetime !== "string" || !served.entry_datetime.trim()) {
    return { failure: malformed("relay history row carries no entry time") };
  }
  if (!Number.isSafeInteger(served.queue_id) || served.queue_id < 0) {
    return { failure: malformed("relay history row carries no queue id") };
  }
  if (typeof served.dodged !== "boolean") {
    return { failure: malformed("relay history row carries no dodged flag") };
  }
  try {
    checkMarkers(row);
    if (restricted(row)) throw new Error("Restricted history row");
    served.entry_datetime = utc(served.entry_datetime);
    for (const key of ["duration_seconds","champion_id","kills","deaths","assists","damage_done","healing","gold_earned"]) {
      served[key] = served[key] == null ? null : integer(served[key]);
    }
    served.champion_name = championName(served.champion_id, served.champion_name);
    if (served.task_force != null && ![1,2].includes(served.task_force)) throw new Error("Invalid team");
    if (served.win_status != null && !["Winner","Loser"].includes(served.win_status)) throw new Error("Invalid outcome");
    if (served.dodged) served.win_status = null;
  } catch (error) {
    return { failure: malformed(error.message) };
  }
  return { row: served };
}

/**
 * Normalise one relay history reply into the window this lane pages over.
 * Contract: the reply must carry a row array (bare or under `rows`); the typed
 * envelope is the fixture lane's own history normalization, every row is
 * projected to the consumer allowlist, and a repeated match id is refused
 * rather than served twice.
 * refs: scripts/mcts-test-api.mjs mapHistoryEnvelope; discovery-archive.js:84-109
 * I/O types: `result: unknown, playerId: number -> {rows} | {failure}`
 */
function historyWindow(result, playerId) {
  if (!Array.isArray(result)) {
    try {
      checkMarkers(result);
      if (restricted(result)) throw new Error("Restricted history");
    } catch (error) {
      return { failure: malformed(error.message) };
    }
  }
  if (!Array.isArray(result) && result && (result.player_id != null && Number(result.player_id) !== playerId ||
      result.row_count != null && result.row_count !== result.rows?.length)) {
    return { failure: malformed("relay history owner or count mismatch") };
  }
  const source = Array.isArray(result) ? result : Array.isArray(result?.rows) ? result.rows : null;
  if (!source) {
    return { failure: malformed("relay history result carries no row array") };
  }
  const envelope = mapHistoryEnvelope({
    player_id: playerId,
    source: DATA_STATUS.source,
    stats_eligible: DATA_STATUS.stats_eligible,
    row_count: source.length,
    rows: source,
  });
  const rows = [];
  const seen = new Set();
  for (const row of envelope.rows) {
    const projected = projectHistoryRow(row, playerId);
    if (projected.failure) return projected;
    if (seen.has(String(projected.row.match_id))) {
      return { failure: malformed("relay history repeats a match id") };
    }
    seen.add(String(projected.row.match_id));
    rows.push(projected.row);
  }
  return { rows };
}

/** True when two windows hold the same match ids in the same order. */
function sameWindow(previous, rows) {
  if (previous.length !== rows.length) return false;
  return previous.every((row, index) => String(row.match_id) === String(rows[index].match_id));
}

/** Which career sections the relay's champions result actually carries. */
function missingCareerSections(payload) {
  return CAREER_SECTIONS.filter((section) => section === "mastery"
    ? !payload?.mastery || typeof payload.mastery !== "object"
    : !Array.isArray(payload?.[section]));
}

/**
 * Project the relay champions envelope's nested career object into the fixture
 * lane's career shape. The aggregate's event rows name their time
 * `entry_datetime_utc`; the career contract names it `entry_datetime`. Mastery
 * unavailable is mapped to the declared absent status, never an invented body.
 * I/O types: `career: object -> mapMctsProfileEnvelope input`.
 * refs: WatchCat tools/mcts_wrapper/rust/src/fallback.rs champions;
 *       paladinscat-wiki documents/06-reference/routes/mcts-history-aggregate.md
 */
function careerProjectionInput(career) {
  const matches = Array.isArray(career.matches)
    ? career.matches.map((row) => {
        if (!row || typeof row !== "object") return row;
        const { entry_datetime_utc: entryDatetime, ...rest } = row;
        return { ...rest, ...(entryDatetime != null ? { entry_datetime: entryDatetime } : {}) };
      })
    : career.matches;
  const mastery = career.mastery && typeof career.mastery === "object"
    ? {
        status: career.mastery.status ?? (career.mastery.available === false ? "absent" : undefined),
        rows: career.mastery.rows,
        reason: career.mastery.reason,
      }
    : career.mastery;
  return {
    player: {
      player_id: career.player_id,
      ...(Object.hasOwn(career, "player_name") && career.player_name != null
        ? { name: career.player_name }
        : {}),
    },
    champion_stats: career.champion_stats,
    champions: career.champions,
    matches,
    mastery,
  };
}

/** The relay's own player identity key differs by projection: `id` or `player_id`. */
function normalizeIdentity(result) {
  const player = result?.player;
  if (!player || typeof player !== "object" || Array.isArray(player)) return result;
  const withId = player.id ?? player.player_id;
  const withPlayerId = player.player_id ?? player.id;
  if (withId === player.id && withPlayerId === player.player_id) return result;
  return { ...result, player: { ...player, id: withId, player_id: withPlayerId } };
}

/**
 * Project the relay's public-profile result through the fixture lane's own
 * public-profile shape, marked provisional so the archive consumer accepts it.
 * A result with no valid player identity is malformed, never an empty profile.
 * refs: public/app/discovery-archive.js:21-39;
 *       public/app/discovery-player-details.js:22-44
 * I/O types: `result: unknown, playerId: number -> {body} | {failure}`
 */
function projectPublicProfile(result, playerId) {
  try {
    checkMarkers(result);
    checkMarkers(result.player);
    if (restricted(result) || restricted(result.player) ||
        (result.player_id != null && Number(result.player_id) !== playerId) ||
        (result.player.player_id != null && Number(result.player.player_id) !== playerId)) {
      return { failure: malformed("Unexpected private or mismatched profile") };
    }
    if (result.player.level != null) integer(result.player.level);
    const projected = mapProfileEnvelope(normalizeIdentity(result));
    if (projected.player.id !== playerId) {
      return { failure: malformed(`relay profile identity ${projected.player.id} does not own playerId ${playerId}`) };
    }
    const player = { ...projected.player };
    const avatar = result?.player?.avatar;
    player.name = player.name.trim();
    if (!player.name) throw new Error("Blank player name");
    if (typeof avatar === "string" && /^(?:https:\/\/hirez-api\.onrender\.com\/paladins\/avatar\/)?[1-9]\d{0,9}$/.test(avatar.trim())) {
      player.avatar = avatar.trim();
    } else if (typeof avatar !== "number") delete player.avatar_id;
    if (player.avatar_id == null && Number.isSafeInteger(result.player.avatar_id) && result.player.avatar_id > 0) {
      player.avatar_id = result.player.avatar_id;
    }
    return {
      body: {
        ...DATA_STATUS,
        player,
        dataStatus: projected.dataStatus,
      },
    };
  } catch (error) {
    return { failure: malformed(`relay profile result is not projectable: ${error.message}`) };
  }
}

/**
 * Project the relay's career result, or state exactly what the relay cannot
 * supply. An identity-only payload is never served as an empty career body.
 * refs: public/app/discovery-player-details.js:616-640 (renderMctsProfile)
 * I/O types: `result: unknown, playerId: number -> {body} | {failure}`
 */
function projectCareer(result, playerId) {
  const career = result?.career;
  const missing = missingCareerSections(career);
  if (missing.length === CAREER_SECTIONS.length) {
    return {
      failure: {
        status: 502,
        body: {
          error: "career_unavailable",
          reason: "career_not_supplied",
          unavailable: missing,
          errorCode: "CAREER_UNAVAILABLE",
        },
      },
    };
  }
  if (Number(result?.player_id) !== playerId) {
    return { failure: malformed(`relay champions identity ${result?.player_id} does not own playerId ${playerId}`) };
  }
  try {
    const body = mapMctsProfileEnvelope(careerProjectionInput(career));
    if (Number(body.player_id) !== playerId) {
      return { failure: malformed(`relay career identity ${body.player_id} does not own playerId ${playerId}`) };
    }
    if (missing.length) body.unavailable = missing;
    return { body: normalizeCareer(body, result) };
  } catch (error) {
    return { failure: malformed(`relay career result is not projectable: ${error.message}`) };
  }
}

/**
 * One `match_unprojectable` refusal naming the field the payload cannot supply.
 * I/O types: `reason: string, detail?: string -> failure`
 */
function matchUnprojectable(reason, detail) {
  return {
    status: 502,
    body: {
      error: "match_unprojectable",
      reason,
      errorCode: "MATCH_UNPROJECTABLE",
      ...(detail ? { detail } : {}),
    },
  };
}

/**
 * The first field the wrapper scoreboard projection needs and this payload
 * cannot supply, or `null` when a complete 10-participant balanced scoreboard is
 * projectable. Never a partial scoreboard.
 * refs: mcts_wrapper/rust/src/scoreboard.rs:87-133,182-191,271-287 (top-level
 *       bans, map, region and queue names; ten ordered slots, balanced 5v5);
 *       fallback.rs:220-222 (the vendored fallback omits them)
 * I/O types: `envelope: object, matchId: number -> string | null`
 */
function scoreboardGap(envelope, matchId, native) {
  const match = envelope?.match;
  if (!match || typeof match !== "object") return "match";
  const matchIdValue = match.match_id ?? match.id;
  if (!ROUTE_ID.test(String(matchIdValue ?? "")) || Number(matchIdValue) !== matchId) return "match.match_id";
  for (const field of ["map", "region", "queue_name"]) {
    if (native && match[field] === null) continue;
    if (typeof match[field] !== "string" || !match[field].trim()) return `match.${field}`;
  }
  if (!Array.isArray(envelope.players) || envelope.players.length !== 10) return "players";
  const ids = new Set();
  const forces = { 1: 0, 2: 0 };
  for (const player of envelope.players) {
    if (!player || typeof player !== "object") return "players";
    if (player.player_id !== 0) {
      if (!ROUTE_ID.test(String(player.player_id ?? ""))) return "players[].player_id";
      if (ids.has(String(player.player_id))) return "players[].player_id";
      ids.add(String(player.player_id));
    }
    if (player.task_force !== 1 && player.task_force !== 2) return "players[].task_force";
    forces[player.task_force] += 1;
  }
  if (forces[1] !== 5 || forces[2] !== 5) return "players[].task_force";
  if (native && envelope.bans === null) return null;
  if (!Array.isArray(envelope.bans)) return "bans";
  for (const ban of envelope.bans) {
    if (!ban || typeof ban !== "object") return "bans";
    if (!ROUTE_ID.test(String(ban.match_id ?? "")) || Number(ban.match_id) !== matchId) return "bans[].match_id";
    if (!Number.isInteger(ban.ban_slot) || ban.ban_slot < 1) return "bans[].ban_slot";
    if (!Number.isSafeInteger(ban.champion_id)) return "bans[].champion_id";
    if (typeof ban.champion_name !== "string" || !ban.champion_name.trim()) return "bans[].champion_name";
  }
  return null;
}

// The native match call contains slot identities and builds. Public names
// require a separate, privacy-checked read. Never request a masked slot.
function nativeRoster(result, verifiedNames) {
  const detail = result.matches[0];
  const { match, players, fact, dataStatus } = detail;
  for (const part of [result, detail, match, fact, ...players]) {
    checkMarkers(part);
    if (part.source !== "mcts" || part.stats_eligible !== false || restricted(part)) throw new Error("Invalid native source");
  }
  checkMarkers(dataStatus);
  if (result.count !== 1 || dataStatus.source !== "mcts" || dataStatus.status !== "partial" ||
      detail.bans !== null || fact.bans !== null || !isDeepStrictEqual(fact.match, match) ||
      !isDeepStrictEqual(fact.players, players)) throw new Error("Invalid native detail mirror");
  integer(match.queue_id, 1);
  if (![1, 2].includes(match.winning_task_force)) throw new Error("Invalid native winner");
  players.forEach((row, index) => {
    if (row.roster_slot !== index + 1 || row.match_id !== match.match_id ||
        (row.player_id !== 0 && (verifiedNames ? typeof row.player_name !== 'string' || !row.player_name.trim() : row.player_name !== null)) ||
        row.win_status !== (row.task_force === match.winning_task_force ? "Winner" : "Loser")) {
      throw new Error("Invalid native slot");
    }
    integer(row.champion_id, 1);
    for (const stat of ["kills", "deaths", "assists"]) integer(row[stat]);
  });
  return detail;
}

function batchGap(value, ids) {
  try {
    checkMarkers(value);
    if (value.source !== "mcts" || value.stats_eligible !== false || restricted(value) ||
        value.requested !== ids.length || !Array.isArray(value.results) || value.results.length !== ids.length ||
        value.results.some((entry, i) => entry?.id !== ids[i])) throw new Error("Invalid batch roster");
  } catch (error) {
    return malformed(error.message);
  }
  return null;
}

async function namedRoster(runtime, players) {
  const ids = players.map(p => p.player_id).filter(id => id > 0);
  const names = new Map();
  if (ids.length) {
    const batch = await runtime.read(OPERATION.batch, [ids], "profiles", value => batchGap(value, ids)).catch(() => null);
    for (const entry of batch?.results ?? []) {
      if (entry.status !== "ok" || entry.reason != null || restricted(entry) ||
          entry.source !== "mcts" || entry.stats_eligible !== false || entry.authoritative !== false ||
          entry.profile?.source !== "mcts" || entry.profile.stats_eligible !== false) continue;
      const projected = projectPublicProfile(entry.profile, entry.id);
      if (projected.body) names.set(entry.id, projected.body.player.name);
    }
  }
  return players.map(row => {
    if (!row.player_id) return row;
    const name = names.get(row.player_id);
    if (name) return { ...row, player_name: name };
    const masked = { ...row, player_id: 0, player_name: "Private", private_slot: row.roster_slot, party_id: null };
    delete masked.profile_snapshot;
    for (const key of ["cards", "talents", "items"]) {
      masked[key] = row[key]?.map(item => ({ ...item, player_id: 0 }));
    }
    return masked;
  });
}

async function completeNativeDetail(runtime, detail, requested) {
  const players = runtime.website ? detail.players : await namedRoster(runtime, detail.players);
  const match = { ...detail.match };
  const id = match.match_id;
  const focus = requested ?? runtime.history?.observedPlayer(id);
  const player = players.find(row => row.player_id && (focus == null || String(row.player_id) === String(focus)));
  if (player && (match.duration_seconds == null || match.entry_datetime == null)) {
    const pid = player.player_id;
    const history = await historyAnswer(runtime, pid, new URLSearchParams()).catch(() => null);
    const recent = history && runtime.window(OPERATION.matches, [pid]);
    const owns = row => Number(row.match_id) === id && Number(row.player_id) === pid;
    const row = recent && (recent.find(owns) ?? runtime.history?.older(pid, recent).find(owns));
    if (row && !row.dodged && row.queue_id === match.queue_id &&
        ["champion_id", "task_force", "kills", "deaths", "assists", "win_status"].every(key => row[key] === player[key])) {
      match.duration_seconds ??= row.duration_seconds;
      match.entry_datetime ??= row.entry_datetime;
    }
  }
  return normalizeDetail({ ...detail, match, players }, id);
}

/**
 * Project a single MCTS detail into the SPA's full fact mirror.
 * refs: public/app/discovery-match-features.js:46-71 (`raw.matches[0]`)
 * I/O types: `result: unknown, matchId: number -> {body} | {failure}`
 */
function projectMatch(result, matchId, verifiedNames = false) {
  let envelope;
  const native = result?.matches?.[0]?.dataStatus?.reason === "native_match_rows";
  try {
    checkMarkers(result);
    if (result.matches && result.matches.length !== 1) throw new Error("Ambiguous detail");
    envelope = native ? nativeRoster(result, verifiedNames) : matchEnvelopeFromPayload(result);
  } catch (error) {
    return { failure: matchUnprojectable("match", error.message) };
  }
  const gap = scoreboardGap(envelope, matchId, native);
  if (gap) return { failure: matchUnprojectable(gap) };
  try {
    // Legacy captures can include an untyped profile blob even on a masked
    // slot. Discard it here, before the strict native snapshot validator.
    if (!native) {
      envelope = { ...envelope, players: envelope.players.map(row => {
        if (row.player_id !== 0 || row.profile_snapshot == null) return row;
        const copy = { ...row };
        delete copy.profile_snapshot;
        return copy;
      }) };
    }
    const body = normalizeDetail(envelope, matchId, { pendingNames: native });
    return { body, native: native ? envelope : null };
  } catch (error) {
    return { failure: matchUnprojectable("match", error.message) };
  }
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
 * `GET /health`: the lane is healthy only when the relay answers and its MCTS
 * line reports healthy. Never a configuration-presence check dressed as
 * readiness.
 * refs: relay GET /health `lines.mcts.state`, `lines.mcts.activeIdentities`
 * I/O types: `-> {status, body}`
 */
async function healthAnswer(relayUrl, timeoutMs) {
  let relayHealth = null;
  let detail = null;
  try {
    const response = await directFetch(`${relayUrl}/health`, {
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
 * The lane's per-server read state: a memory-only positive cache, at most two
 * simultaneous HTTP reads, coalesced identical concurrent reads, the last
 * call's provenance and the history window a traversal is paging over.
 *
 * Policy: entries live `cacheTtlMs` (15 s) and are keyed by operation +
 * validated argument + source generation; errors, privacy refusals and
 * malformed results are never stored. Only the idle connection case gets a
 * retry. Revocations and confirmed transport failures invalidate
 * every entry.
 * I/O types: `options: {relayUrl, timeoutMs, cacheTtlMs, now} -> runtime`
 */
function createLaneRuntime(options) {
  const { relayUrl, timeoutMs, cacheTtlMs, now, website } = options;
  const history = options.historyFile ? historyStore(options.historyFile, relayUrl) : null;
  const observed = new WeakMap();
  const cache = new Map();
  const inFlight = new Map();
  const windows = new Map();
  // Only public scoreboard counters for the player whose link was opened.
  // Never fan out one history window into dozens of detail requests.
  const metrics = new Map();
  let generation = 0;
  // Overlap the overview's history and career round trips. The relay
  // still serializes the wire and owns all identity checks.
  const waiting = [];
  let active = 0;
  function invalidate() {
    generation++;
    metrics.clear();
    cache.clear();
    windows.clear();
  }
  let lastCall = null;

  function key(operation, args) {
    return `${generation}|${operation}|${args.join(",")}`;
  }

  function summary(operation, entry, coverage, cached) {
    return {
      source: "mcts-relay",
      relay: relayUrl,
      operation,
      requestId: entry.requestId,
      retrievedAt: entry.retrievedAt,
      cached,
      coverage,
    };
  }

  function store(cacheKey, entry) {
    if (cache.size >= CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(cacheKey, entry);
  }

  /** Apply one route's validator to an answer; a failure is never kept. */
  function check(entry, cacheKey, operation, validate) {
    const failure = validate ? validate(entry.result) : null;
    if (failure) {
      cache.delete(cacheKey);
      throw refusal(failure.status, operation, failure.body);
    }
    return entry;
  }

  async function enqueue(cacheKey, operation, args, coverage, validate) {
    const version = generation;
    const current = () => {
      if (generation !== version) {
        throw refusal(503, operation, { error: "MCTS read invalidated", errorCode: "RELAY_NOT_READY" });
      }
    };
    if (active < 2) active++;
    else await new Promise(resolve => waiting.push(resolve));
    try {
      current();
      const hit = cache.get(cacheKey);
      if (hit && hit.expiresAt > now()) {
        const entry = check(hit, cacheKey, operation, validate);
        lastCall = summary(operation, entry, coverage, true);
        return entry;
      }
      cache.delete(cacheKey);
      const readAt = new Date(now()).toISOString();
      let answer;
      try {
        answer = website ? await website.read(operation, args, timeoutMs)
          : await readWithRecovery(relayUrl, operation, args, timeoutMs);
      } catch (error) {
        if (error.privacyRefused || error.publicMiss) {
          if (operation.startsWith("mcts.player.")) history?.purge(args[0]);
          invalidate();
        } else if (error instanceof RelayFailure && error.transportFailure && version === generation) {
          invalidate();
        }
        throw error;
      }
      if (operation.startsWith("mcts.player.") && [answer.result, answer.result?.player, answer.result?.career].some(restricted)) {
        history?.purge(args[0]);
        invalidate();
        const denied = refusal(403, operation, { error: "Private player", reason: "source_private_profile" });
        denied.privacyRefused = true;
        throw denied;
      }
      // A sibling request may have revoked this result during the await.
      current();
      const failure = validate ? validate(answer.result) : null;
      if (failure) throw refusal(failure.status, operation, failure.body);
      if (answer.result && typeof answer.result === "object") observed.set(answer.result, readAt);
      const entry = {
        result: answer.result,
        requestId: answer.requestId,
        retrievedAt: readAt,
        expiresAt: now() + cacheTtlMs,
      };
      store(cacheKey, entry);
      lastCall = summary(operation, entry, coverage, false);
      return entry;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  /**
   * Read one operation for one validated argument array through the cache.
   * Contract: returns the operation's `result`; a cached or coalesced answer is
   * marked `cached` in the provenance record; the validator decides what counts
   * as malformed, and a malformed answer is dropped from the cache. The cache
   * key carries the operation and every argument, so two ids never share an
   * entry and a no-argument read never collides with a player-scoped one.
   * I/O types: `operation, args: number[], coverage: string, validate? -> Promise<unknown>`
   */
  async function read(operation, args, coverage, validate) {
    const cacheKey = key(operation, args);
    const pending = inFlight.get(cacheKey);
    if (pending) {
      const entry = check(await pending, cacheKey, operation, validate);
      lastCall = summary(operation, entry, coverage, true);
      return entry.result;
    }
    const hit = cache.get(cacheKey);
    if (hit && hit.expiresAt > now()) {
      const entry = check(hit, cacheKey, operation, validate);
      lastCall = summary(operation, entry, coverage, true);
      return entry.result;
    }
    const task = enqueue(cacheKey, operation, args, coverage, validate);
    inFlight.set(cacheKey, task);
    try {
      return (await task).result;
    } finally {
      if (inFlight.get(cacheKey) === task) inFlight.delete(cacheKey);
    }
  }

  return {
    relayUrl,
    website,
    previewApiUrl: options.previewApiUrl,
    history,
    observed,
    metrics,
    matchFile: options.matchFile,
    careerFile: options.careerFile,
    timeoutMs,
    read,
    /** The last upstream read's safe diagnostics; no id, token or payload body. */
    provenance() {
      return lastCall ?? {
        source: "mcts-relay",
        relay: relayUrl,
        operation: null,
        requestId: null,
        retrievedAt: null,
        cached: false,
        coverage: null,
      };
    },
    /** The window the current traversal is paging over, if any. */
    window(operation, args) {
      return windows.get(key(operation, args)) ?? null;
    },
    rememberWindow(operation, args, rows) {
      windows.set(key(operation, args), rows);
    },
  };
}

/**
 * `GET /players/:id/matches`: one page of a bare, marked history array.
 * Contract: the page is a slice of ONE relay window, so it can neither drop nor
 * duplicate a row; a window that changed under an in-progress traversal is
 * reported as `409 history_snapshot_changed` instead of silently skipping rows;
 * the reply states its coverage so the window is never mistaken for full
 * history.
 * I/O types: `runtime, id: number, params: URLSearchParams -> {page, windowRows}`
 */
async function historyAnswer(runtime, id, params, older = false) {
  const limit = pageParam(params, "limit", HISTORY_PAGE_LIMIT, 1, HISTORY_PAGE_MAX);
  const offset = pageParam(params, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
  const result = await runtime.read(
    OPERATION.matches,
    [id],
    "window",
    (value) => historyWindow(value, id).failure ?? null,
  );
  const { rows: recent } = historyWindow(result, id);
  runtime.history?.save(id, recent, runtime.observed.get(result));
  const scoped = older ? "retained" : OPERATION.matches;
  const projected = older ? historyWindow(runtime.history.older(id, recent), id) : { rows: recent };
  if (projected.failure) throw refusal(502, OPERATION.matches, projected.failure.body);
  const { rows } = projected;
  const previous = runtime.window(scoped, [id]);
  if (previous && offset > 0 && !sameWindow(previous, rows)) {
    throw refusal(409, OPERATION.matches, {
      error: "history_snapshot_changed",
      reason: "source_changed_mid_traversal",
      restart: true,
      errorCode: "HISTORY_SNAPSHOT_CHANGED",
    });
  }
  runtime.rememberWindow(scoped, [id], rows);
  return { page: rows.slice(offset, offset + limit), windowRows: rows.length };
}

/**
 * One declared collection inside a relay envelope, or the reason it cannot be
 * served: the array must be present, the declared count must equal its length,
 * and every row must carry a distinct positive integer key. A collection whose
 * key is `null` (an upstream-empty set the wrapper may not populate) is checked
 * for presence and emptiness only.
 * I/O types: `value: object, spec: {count, rows, key}, operation: string -> string | null`
 */
function collectionGap(value, spec, operation) {
  const rows = value[spec.rows];
  if (!Array.isArray(rows)) {
    return `${operation} result carries no ${spec.rows} array`;
  }
  if (!Number.isSafeInteger(value[spec.count]) || value[spec.count] !== rows.length) {
    return `${operation} ${spec.count} ${JSON.stringify(value[spec.count])} does not match ${rows.length} rows`;
  }
  if (spec.key == null) return null;
  const seen = new Set();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return `${operation} ${spec.rows} row is not an object`;
    }
    const key = row[spec.key];
    if (!Number.isSafeInteger(key) || key <= 0) {
      return `${operation} ${spec.rows} row carries no ${spec.key}`;
    }
    if (seen.has(key)) {
      return `${operation} ${spec.rows} repeats ${spec.key} ${key}`;
    }
    seen.add(key);
  }
  return null;
}

/**
 * Validate one catalogue or activity envelope the wrapper produced.
 * Contract: the non-authoritative marks must be the wrapper's own literals, and
 * every declared collection must agree with its rows; a player-scoped reply
 * must echo the requested id. Anything else is malformed, never a partial body.
 * refs: mcts_wrapper/rust/src/reads.rs envelope(), project_full_activities,
 *       project_player_activities
 * I/O types: `result: unknown, route: object, playerId?: number -> failure | null`
 */
function projectCollection(result, route, playerId = null) {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return malformed(`${route.operation} result is not an envelope object`);
  }
  if (result.source !== DATA_STATUS.source) {
    return malformed(`${route.operation} result is not marked source ${DATA_STATUS.source}`);
  }
  if (result.stats_eligible !== false || result.authoritative !== false) {
    return malformed(`${route.operation} result is not marked non-authoritative`);
  }
  if (playerId != null && Number(result.player_id) !== playerId) {
    return malformed(`${route.operation} identity ${result.player_id} does not own playerId ${playerId}`);
  }
  const gap = collectionGap(result, route, route.operation)
    ?? (route.extra ?? []).map((spec) => collectionGap(result, spec, route.operation))
      .find((reason) => reason != null)
    ?? null;
  return gap ? malformed(gap) : null;
}

/**
 * `GET /players/:id/activities`: the caller's own goal rows, or the relay's
 * explicit upstream failure. The operation is callable but the archived reply
 * is a failure marker, so a refusal is reported as the relay sent it and never
 * turned into an empty collection.
 * refs: contracts/mcts-read-projections.json mcts.player.activities
 */
const PLAYER_ACTIVITIES_ROUTE = Object.freeze({
  operation: OPERATION.playerActivities,
  coverage: "activities",
  count: "goal_count",
  rows: "goals",
  key: "activity_goal_id",
});

/**
 * Serve one loopback request.
 * Contract: route order is fixed so `/players/:id/mcts-profile` and
 * `/players/:id/matches` win over the bare `/players/:id` route.
 * refs: scripts/mcts-test-api.mjs route surface
 */
async function handleRequest(request, response, runtime) {
  const url = new URL(request.url ?? "/", `http://${LOOPBACK}`);
  const pathname = url.pathname;

  if (request.method !== "GET") {
    sendJson(response, 405, { error: "method not allowed" });
    return;
  }
  if (runtime.previewApiUrl && PREVIEW_READS.has(pathname)) {
    return previewRead(response, runtime, url);
  }
  if (!runtime.relayUrl && pathname !== "/_mcts/provenance" && pathname !== "/auth/me") {
    sendJson(response, 503, {
      status: "unavailable", source: "mcts-relay", errorCode: "MCTS_PUBLIC_ENDPOINT_REQUIRED",
      error: "Configure a public HTTPS MCTS endpoint for this preview",
    });
    return;
  }
  if (pathname === "/health") {
    if (runtime.website) {
      try {
        await runtime.website.ready(AbortSignal.timeout(runtime.timeoutMs));
        return sendJson(response, 200, { status: "ok", source: "mcts-relay", relay: runtime.relayUrl, lines: { mcts: { healthy: true } } });
      } catch (error) {
        return sendJson(response, 503, { status: "unavailable", source: "mcts-relay", errorCode: error.body?.errorCode ?? "RELAY_UNREACHABLE" });
      }
    }
    const answer = await healthAnswer(runtime.relayUrl, runtime.timeoutMs);
    sendJson(response, answer.status, answer.body);
    return;
  }
  if (pathname === "/_mcts/provenance") {
    sendJson(response, 200, runtime.provenance());
    return;
  }
  if (pathname === "/auth/me") {
    // The SPA awaits this while loading a match and only treats 401/403 as
    // guest; the fixture lane answers the same body (mcts-test-api.mjs:970-975).
    sendJson(response, 401, { error: "not authenticated" });
    return;
  }

  const collection = COLLECTION_ROUTES.find((route) => route.path === pathname);
  if (collection) {
    const result = await runtime.read(
      collection.operation,
      [],
      collection.coverage,
      (value) => projectCollection(value, collection),
    );
    sendJson(response, 200, result, { "x-mcts-coverage": collection.coverage });
    return;
  }

  const activitiesMatch = PLAYER_ACTIVITIES_PATH.exec(pathname);
  if (activitiesMatch) {
    const id = routeId(activitiesMatch[1], "playerId", OPERATION.playerActivities);
    const result = await runtime.read(
      OPERATION.playerActivities,
      [id],
      PLAYER_ACTIVITIES_ROUTE.coverage,
      (value) => projectCollection(value, PLAYER_ACTIVITIES_ROUTE, id),
    );
    sendJson(response, 200, result, { "x-mcts-coverage": PLAYER_ACTIVITIES_ROUTE.coverage });
    return;
  }

  // A supported public profile is the admission check for every local
  // player section, including retained observations and local controls.
  const section = /^\/(?:archive\/)?players\/(\d+)\/(matches|mcts-profile|loadouts)$/.exec(pathname);
  if (runtime.history && section) {
    const id = routeId(section[1], "playerId", OPERATION.profile);
    await publicIdentity(runtime, id);
  }
  const loadouts = /^\/players\/(\d+)\/loadouts$/.exec(pathname);
  if (loadouts) {
    const id = routeId(loadouts[1], "playerId", OPERATION.loadouts);
    const result = await runtime.read(OPERATION.loadouts, [id], "loadouts", value => {
      try { normalizeLoadouts(value, id); return null; }
      catch (error) { return malformed(error.message); }
    });
    return sendJson(response, 200, normalizeLoadouts(result, id));
  }
  const profileMatch = PROFILE_ROUTE.exec(pathname);
  if (profileMatch) {
    const id = routeId(profileMatch[1], "playerId", OPERATION.champions);
    if (url.searchParams.has("reference")) {
      if (url.searchParams.get("reference") !== "capture" || !runtime.careerFile || !runtime.history) {
        return sendJson(response, 404, { error: "No career reference" });
      }
      let result;
      try { result = aggregateCapture(runtime.careerFile, id); }
      catch { return sendJson(response, 404, { error: "No matching career capture" }); }
      const projection = projectCareer(result, id);
      if (projection.failure) return sendJson(response, 502, projection.failure.body);
      return sendJson(response, 200, { ...projection.body, previewReference: "MCTS capture" });
    }
    let result;
    try {
      result = await runtime.read(
        OPERATION.champions,
        [id],
        "career",
        (value) => projectCareer(value, id).failure ?? null,
      );
    } catch (error) {
      if (error instanceof RelayFailure && error.privacyRefused) {
        // A private account has no career body to serve, and an empty one would
        // be a fabricated answer: say what is unavailable instead.
        throw refusal(502, OPERATION.champions, {
          error: "career_unavailable",
          reason: "source_private_profile",
          errorCode: "CAREER_UNAVAILABLE",
        });
      }
      throw error;
    }
    sendJson(response, 200, projectCareer(result, id).body);
    return;
  }

  const older = Boolean(runtime.history && pathname.startsWith("/archive/"));
  const historyMatch = HISTORY_ROUTE.exec(older ? pathname.slice("/archive".length) : pathname);
  if (historyMatch) {
    const id = routeId(historyMatch[1], "playerId", OPERATION.matches);
    const { page, windowRows } = await historyAnswer(runtime, id, url.searchParams, older);
    sendJson(response, 200, page, {
      "x-mcts-coverage": older ? "retained" : "window",
      "x-mcts-row-count": String(page.length),
      "x-mcts-window-count": String(windowRows),
    });
    return;
  }

  const matchMatch = MATCH_ROUTE.exec(pathname);
  if (matchMatch) {
    const id = routeId(matchMatch[1], "matchId", OPERATION.matchDetail);
    if (url.searchParams.has("reference")) {
      if (url.searchParams.get("reference") !== "tempest" || !runtime.matchFile) {
        return sendJson(response, 404, { error: "No match reference" });
      }
      let result;
      try { result = tempestCapture(runtime.matchFile, id); }
      catch { return sendJson(response, 404, { error: "No matching match reference" }); }
      const { body, failure } = projectMatch(result, id);
      if (failure) return sendJson(response, 502, failure.body);
      body.previewReference = body.dataStatus.reference = "Tempest Stats";
      return sendJson(response, 200, body);
    }
    try {
      const result = await runtime.read(OPERATION.matchDetail, [id], "detail",
        (value) => projectMatch(value, id, !!runtime.website).failure ?? null);
      const projected = projectMatch(result, id, !!runtime.website);
      const playerId = url.searchParams.get("player");
      const body = projected.native ? await completeNativeDetail(runtime, projected.native, playerId) : projected.body;
      if (runtime.website && result.access) body.access = result.access;
      const { match, players } = body.matches[0];
      const player = players.find(p => p.player_id > 0 && String(p.player_id) === playerId);
      if (player && !player.private_slot) {
        const key = playerId + "/" + id;
        runtime.metrics.delete(key);
        if (runtime.metrics.size >= CACHE_MAX_ENTRIES) runtime.metrics.delete(runtime.metrics.keys().next().value);
        runtime.metrics.set(key, {
          ...DATA_STATUS, player_id: player.player_id, match_id: id, queue_id: match.queue_id,
          champion_id: player.champion_id, task_force: player.task_force, duration_seconds: match.duration_seconds,
          time_in_match: player.time_in_match, damage: player.damage_done_physical, healing: player.healing,
          healing_self: player.healing_self,
          credits: player.gold_earned, shielding: player.damage_mitigated, objective: player.objective_assists,
        });
      }
      sendJson(response, 200, body);
    } catch (error) {
      if (runtime.history && error.status === 502 && !error.privacyRefused && !error.publicMiss) {
        const requested = url.searchParams.getAll("player");
        const player = requested.length ? requested[0] : runtime.history.observedPlayer(id);
        if (requested.length <= 1 && ROUTE_ID.test(String(player)) && Number.isSafeInteger(Number(player))) {
          // Keep this separate from the ten-slot detail envelope. The client can
          // render a limited view, but a retry must always attempt the full read.
          const personal = await personalSummary(runtime, Number(player), id).catch(() => null);
          if (personal) {
            // Multiple viewers can share the failed upstream request. Their
            // history context belongs to this response only.
            return sendJson(response, error.status, {
              ...error.body, ...personal, ...(!requested.length && { observedPlayer: player }),
            });
          }
        }
      }
      throw error;
    }
    return;
  }

  const publicProfileMatch = PUBLIC_PROFILE_ROUTE.exec(pathname);
  if (publicProfileMatch) {
    const id = routeId(publicProfileMatch[1], "playerId", OPERATION.profile);
    let result;
    try {
      result = await publicIdentity(runtime, id);
    } catch (error) {
      if (error instanceof RelayFailure && error.privacyRefused) {
        // A privacy refusal is not a public miss you may convert into data, and
        // not a 404 that invents a career from an identity. Answer a miss with a
        // machine-readable reason and no profile-shaped body, so the documented
        // `/players/:id/mcts-profile` fallback runs.
        sendJson(response, 404, {
          error: "player profile is private at the source",
          reason: "source_private_profile",
          operation: OPERATION.profile,
          source: "mcts-relay",
        });
        return;
      }
      if (error instanceof RelayFailure && error.publicMiss) {
        // A genuine public miss is the only reason to answer 404 without one.
        sendJson(response, 404, {
          error: "no public player profile",
          reason: "public_profile_missing",
          operation: OPERATION.profile,
          source: "mcts-relay",
        });
        return;
      }
      throw error;
    }
    sendJson(response, 200, { ...projectPublicProfile(result, id).body,
      ...(runtime.website && result.access ? { access: result.access } : {}), observed_at: runtime.observed.get(result),
      match_metrics: [...runtime.metrics.values()].filter(row => row.player_id === id) });
    return;
  }

  sendJson(response, 404, { error: "not found" });
}

/**
 * Build the loopback lane server.
 * Contract: the launcher supplies `websiteApiUrl`. A test-only `relayUrl`
 * is validated at construction; `timeoutMs`, `cacheTtlMs` and `now` exist so the
 * timeout, TTL and clock paths can be asserted without a 15 s wait.
 * I/O types: `options?: {websiteApiUrl?, relayUrl?, previewApiUrl?, timeoutMs?, cacheTtlMs?, now?} -> http.Server`
 */
export function createMctsRelayLaneServer(options = {}) {
  const configured = options.websiteApiUrl ?? options.relayUrl;
  const relayUrl = configured ? resolveRelayUrl(configured) : null;
  if (relayUrl && relayUrl !== PUBLIC_API && !["127.0.0.1", "[::1]"].includes(new URL(relayUrl).hostname)) {
    throw new Error("Use the public PaladinsCat API or an isolated loopback test");
  }
  if (relayUrl === PUBLIC_API && !options.websiteApiUrl) throw new Error("Raw relay transport is loopback only");
  const runtime = createLaneRuntime({
    website: options.websiteApiUrl ? websiteClient(relayUrl) : null,
    historyFile: relayUrl && options.historyFile, careerFile: options.careerFile, matchFile: options.matchFile,
    relayUrl,
    previewApiUrl: options.websiteApiUrl ? relayUrl : options.previewApiUrl ? resolveRelayUrl(options.previewApiUrl) : null,
    timeoutMs: options.timeoutMs ?? RELAY_TIMEOUT_MS,
    cacheTtlMs: options.cacheTtlMs ?? CACHE_TTL_MS,
    now: options.now ?? Date.now,
  });
  const server = createServer((request, response) => {
    handleRequest(request, response, runtime).catch((error) => {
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
  server.once("close", () => runtime.history?.close());
  return server;
}

function publicIdentity(runtime, id) {
  return runtime.read(OPERATION.profile, [id], "profile", value => projectPublicProfile(value, id).failure ?? null);
}

async function personalSummary(runtime, id, matchId) {
  let profile;
  try {
    profile = await publicIdentity(runtime, id);
  } catch (error) {
    // A player switch can produce a transient refusal before any identity is
    // returned. Never retry a wrong returned identity or a privacy refusal.
    if (error.status !== 502 || error.privacyRefused || error.body?.errorCode !== "RELAY_OPERATION_FAILED" ||
        error.body?.error !== "player mismatch") throw error;
    profile = await publicIdentity(runtime, id);
  }
  const summaryProfile = projectPublicProfile(profile, id).body;
  if (!summaryProfile) return null;
  await historyAnswer(runtime, id, new URLSearchParams());
  const current = runtime.window(OPERATION.matches, [id]);
  const row = current.find(r => Number(r.match_id) === matchId)
    ?? runtime.history.older(id, current).find(r => Number(r.match_id) === matchId);
  const summary = row && projectHistoryRow(row, id).row;
  return summary ? { summary, summaryProfile } : null;
}

const invokedDirectly = process.argv[1] != null && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const port = Number(process.env.PORT || DEFAULT_PORT);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    console.error(`mcts relay lane: PORT is not a valid port: ${JSON.stringify(process.env.PORT)}`);
    process.exit(1);
  }
  const server = createMctsRelayLaneServer({
    websiteApiUrl: PUBLIC_API,
    historyFile: process.env.MCTS_HISTORY_FILE || ".next-mcts-live/mcts-history.sqlite",
    matchFile: process.env.MCTS_REFERENCE_MATCH_FILE, careerFile: process.env.MCTS_REFERENCE_CAREER_FILE,
  });
  server.listen(port, LOOPBACK, () => {
    console.log(`MCTS relay lane (website ${PUBLIC_API}) listening on http://${LOOPBACK}:${port}`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
