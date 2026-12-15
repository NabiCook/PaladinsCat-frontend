/**
 * Loopback-only MCTS test API for the PaladinsCat frontend.
 *
 * It serves the captured MCTS fixture through the same response mappers that a
 * live wrapper response uses, so the frontend can be exercised page-by-page
 * without the production API or Hi-Rez. Every served field is traceable to the
 * capture repo; every omitted field is listed with a reason in
 * GET /_mcts/provenance.
 *
 * refs: endpoint GET /players/{id}, GET /matches/{id}, GET /players/{id}/matches
 */
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BAN_CAPTURE, MATCH_CAPTURE, PROFILE_CAPTURE, ROSTER_CAPTURE } from "../test/fixtures/mcts-captures.mjs";

const LOOPBACK = "127.0.0.1";
const DEFAULT_PORT = 3310;
const CAPTURE = "tools/mcts_wrapper/rust/tests/";
const CONTRACT = `${CAPTURE}scoreboard_contract.rs`;
const FIXTURE = `${CAPTURE}scoreboard_1283676580.json`;
const API = "tools/mcts_wrapper/rust/src/api.rs";
const RANKED_SIEGE_QUEUE_ID = 486;

const DATA_STATUS = Object.freeze({
  source: "mcts",
  stats_eligible: false,
  authoritative: false,
  provisional: true,
});

const PROFILE_SERVED = Object.freeze({
  "player.id": `${API}:1004`,
  "player.name": `${API}:1005`,
  "player.level": `${API}:1007`,
  "player.avatar_id": `${API}:1008`,
  "dataStatus.source": `${API}:703`,
  "dataStatus.stats_eligible": `${API}:704`,
  "dataStatus.authoritative": `${API}:705`,
  "dataStatus.provisional": `${API}:701`,
});

const PROFILE_OMITTED = Object.freeze({
  "player.kbm_name": "omitted: the captured PLAYER_INFO_UPDATE row has no KBM name (api.rs:1004-1009)",
  "player.kbm_points": "omitted: no competitive points exist in the captured row; zero-filling would fabricate rank data",
  "player.kbm_tier": "omitted: no competitive tier exists in the captured row; zero-filling would fabricate rank data",
  "player.kbm_season": "omitted: no competitive season exists in the captured row",
  "player.kbm_wins": "omitted: no competitive win count exists in the captured row",
  "player.kbm_losses": "omitted: no competitive loss count exists in the captured row",
  "player.kbm_rank": "omitted: no competitive rank exists in the captured row",
  "player.kbm_leaves": "omitted: no competitive desertion count exists in the captured row",
  "player.kbm_trend": "omitted: no competitive trend exists in the captured row",
  "player.kbm_prev_rank": "omitted: no competitive previous rank exists in the captured row",
  "player.wins": "omitted: MCTS captures no account win total",
  "player.losses": "omitted: MCTS captures no account loss total",
  "player.leaves": "omitted: MCTS captures no desertion total",
  "player.mastery_level": "omitted: no mastery level exists in the captured row",
  "player.minutes_played": "omitted: MCTS captures no playtime total",
  "player.hours_played": "omitted: MCTS captures no playtime total",
  "player.total_achievements": "omitted: MCTS captures no achievement total",
  "player.total_matches": "omitted: MCTS captures no match total",
  "player.total_wins": "omitted: MCTS captures no win total",
  "player.total_losses": "omitted: MCTS captures no loss total",
  "player.avg_egpm": "omitted: derived rate; MCTS captures no aggregate performance rates",
  "player.avg_dpm": "omitted: derived rate; MCTS captures no aggregate performance rates",
  "player.avg_hpm": "omitted: derived rate; MCTS captures no aggregate performance rates",
  "player.avg_shpm": "omitted: derived rate; MCTS captures no aggregate performance rates",
  "player.avg_spm": "omitted: derived rate; MCTS captures no aggregate performance rates",
  "player.cheater": "omitted: a PaladinsCat moderation verdict, not an MCTS field",
  "player.exploiter": "omitted: a PaladinsCat moderation verdict, not an MCTS field",
  "player.dropper": "omitted: a PaladinsCat moderation verdict, not an MCTS field",
  "player.afk_wintrade": "omitted: a PaladinsCat moderation verdict, not an MCTS field",
  "player.alt_account": "omitted: a PaladinsCat moderation verdict, not an MCTS field",
  "player.boosted": "omitted: a PaladinsCat moderation verdict, not an MCTS field",
  "player.verified": "omitted: a PaladinsCat account verdict, not an MCTS field",
  "player.sus_count": "omitted: a PaladinsCat suspicion counter, not an MCTS field",
  "player.weirdo_count": "omitted: a PaladinsCat counter, not an MCTS field",
  "player.hall_of_fame_count": "omitted: a PaladinsCat counter, not an MCTS field",
  "player.privacy_flag": "omitted: PRIVACY_FLAG is a capture gate, not public profile data",
  "player.xp_level": "omitted: XP_LEVEL is capture provenance for account level, not a served profile field",
  "player.region": "omitted: the captured profile row carries no region",
  "player.platform": "omitted: the captured profile row carries no platform",
  "player.platform_name": "omitted: the captured profile row carries no platform name",
  "player.avatar_url": "omitted: only the avatar item id is captured",
  "player.title": "omitted: the captured profile row carries no title",
  "player.loading_frame": "omitted: the captured profile row carries no loading frame",
  "player.created_datetime": "omitted: the captured profile row carries no creation date",
  "player.last_login_datetime": "omitted: the captured profile row carries no login date",
  "player.personal_status_message": "omitted: the captured profile row carries no status message",
  "player.last_seen": "omitted: the captured profile row carries no presence timestamp",
  "player.first_seen": "omitted: the captured profile row carries no first-seen timestamp",
  "player.hirez_profile_refreshed_at": "omitted: refresh timestamps are backend work, not MCTS data",
  "player.custom_tag": "omitted: custom tags are PaladinsCat data, not MCTS data",
  "player.custom_tag_color": "omitted: custom tags are PaladinsCat data, not MCTS data",
  "player.name_anomaly_reason": "omitted: a PaladinsCat data-quality verdict, not an MCTS field",
  "player.profileRefresh": "omitted: refresh quota is backend scheduler state with no MCTS field",
  "player.statusRefresh": "omitted: refresh quota is backend scheduler state with no MCTS field",
  "player.refreshQuota": "omitted: refresh quota is backend scheduler state with no MCTS field",
  "player.presence": "omitted: live presence is not part of the captured profile row",
  "player.access": "omitted: access tiers are backend policy, not MCTS data",
  "queueRatings": "omitted: no captured queue rating rows exist",
  "championRatings": "omitted: no captured champion rating rows exist",
});

const MATCH_SERVED = Object.freeze({
  "matches[].match.match_id": `${CONTRACT}:74`,
  "matches[].match.map": `${CONTRACT}:75`,
  "matches[].match.region": `${CONTRACT}:76`,
  "matches[].match.queue_id": `${CONTRACT}:77`,
  "matches[].match.duration_seconds": `${CONTRACT}:78`,
  "matches[].match.entry_datetime": `${CONTRACT}:79`,
  "matches[].match.winning_task_force": `${CONTRACT}:82`,
  "matches[].match.team1_score": `${CONTRACT}:83`,
  "matches[].match.team2_score": `${CONTRACT}:84`,
  "matches[].match.queue_name": `${CONTRACT}:54`,
  "matches[].match.is_ranked": `derived: captured queue_id 486 = Ranked Siege (${CONTRACT}:77; frontend taxonomy lib/api-client.ts:2041)`,
  "matches[].players[].player_id": `${CONTRACT}:90`,
  "matches[].players[].source": `${CONTRACT}:91`,
  "matches[].players[].stats_eligible": `${CONTRACT}:92`,
  "matches[].players[].time_in_match": `${CONTRACT}:93`,
  "matches[].players[].party": `${CONTRACT}:94`,
  "matches[].players[].win_status": `${CONTRACT}:95`,
  "matches[].players[].champion_name": `${FIXTURE}:13-22`,
  "matches[].players[].champion_id": `${FIXTURE}:13-22`,
  "matches[].players[].task_force": `${FIXTURE}:13-22`,
  "matches[].players[].party_id": `${FIXTURE}:13-22`,
  "matches[].players[].kills": `${FIXTURE}:13-22`,
  "matches[].players[].deaths": `${FIXTURE}:13-22`,
  "matches[].players[].assists": `${FIXTURE}:13-22`,
  "matches[].players[].damage_done_physical": `${FIXTURE}:13-22`,
  "matches[].players[].damage_taken": `${FIXTURE}:13-22`,
  "matches[].players[].damage_mitigated": `${FIXTURE}:13-22`,
  "matches[].players[].healing": `${FIXTURE}:13-22`,
  "matches[].players[].gold_earned": `${FIXTURE}:13-22`,
  "matches[].players[].objective_assists": `${FIXTURE}:13-22`,
  "matches[].players[].kda": `${FIXTURE}:13-22`,
  "matches[].players[].cards[].card_id": `${CONTRACT}:114-120`,
  "matches[].players[].cards[].card_level": `${CONTRACT}:114-120`,
  "matches[].players[].items[].slot": `${CONTRACT}:125-130`,
  "matches[].players[].items[].item_id": `${CONTRACT}:125-130`,
  "matches[].players[].items[].item_level": `${CONTRACT}:125-130`,
  "matches[].players[].talents[].talent_id": `${CONTRACT}:124`,
  "matches[].players[].talent_id": `${CONTRACT}:124`,
  "matches[].players[].healing_self": `${CONTRACT}:113`,
  "matches[].bans[].ban_slot": `${FIXTURE}:3-10`,
  "matches[].bans[].match_id": `${FIXTURE}:3-10`,
  "matches[].bans[].champion_id": `${FIXTURE}:3-10`,
  "matches[].bans[].champion_name": `${FIXTURE}:3-10`,
  "dataStatus.source": `${API}:703`,
  "dataStatus.stats_eligible": `${API}:704`,
  "dataStatus.authoritative": `${API}:705`,
  "dataStatus.provisional": `${API}:701`,
});

const MATCH_OMITTED = Object.freeze({
  "matches[].match.recovered": "omitted: a backend recovery verdict; no MCTS field carries it",
  "matches[].match.broken": "omitted: a backend quality verdict; no MCTS field carries it",
  "matches[].match.private": "omitted: a backend visibility verdict; no MCTS field carries it",
  "matches[].match.limited": "omitted: a backend storage verdict; no MCTS field carries it",
  "matches[].match.limited_reason": "omitted: a backend storage verdict; no MCTS field carries it",
  "matches[].match.stats_scope": "omitted: a backend aggregation scope; no MCTS field carries it",
  "matches[].match.participant_model": "omitted: a backend projection model; no MCTS field carries it",
  "matches[].match.is_custom": "omitted: a backend queue verdict; no MCTS field carries it",
  "matches[].players[].player_name": "omitted: the capture fixture intentionally omits user identities",
  "matches[].players[].profile_snapshot": "omitted: the capture fixture intentionally omits profile snapshots",
  "matches[].players[].account_level": "omitted: no account level exists in the captured match row",
  "matches[].players[].mastery_level": "omitted: no mastery level exists in the captured match row",
  "matches[].players[].platform": "omitted: no platform exists in the captured match row",
  "matches[].players[].region": "omitted: no per-player region exists in the captured match row",
  "matches[].players[].tier": "omitted: no tier exists in the captured match row",
  "matches[].players[].league_tier": "omitted: no league tier exists in the captured match row",
  "matches[].players[].league_points": "omitted: no league points exist in the captured match row",
  "matches[].players[].league_wins": "omitted: no league wins exist in the captured match row",
  "matches[].players[].league_losses": "omitted: no league losses exist in the captured match row",
  "matches[].players[].damage_done_magical": "omitted: the capture fixture records physical damage only",
  "matches[].players[].damage_done_in_hand": "omitted: the capture fixture has no in-hand breakdown",
  "matches[].players[].damage_breakdown_available": "omitted: the capture fixture has no damage breakdown",
  "matches[].players[].damage_per_minute": "omitted: a derived rate, not a captured field",
  "matches[].players[].gold_per_minute": "omitted: a derived rate, not a captured field; the client derives credits/min",
  "matches[].players[].egpm": "omitted: a derived rate, not a captured field",
  "matches[].players[].mitigation_per_minute": "omitted: a derived rate, not a captured field",
  "matches[].players[].healing_per_minute": "omitted: a derived rate, not a captured field",
  "matches[].players[].healing_self_per_minute": "omitted: a derived rate, not a captured field",
  "matches[].players[].healing_bot": "omitted: no bot healing exists in the captured match row",
  "matches[].players[].healing_player_self": "omitted: no self healing exists in the captured match row",
  "matches[].players[].camps_cleared": "omitted: no camps cleared exists in the captured match row",
  "matches[].players[].structure_damage": "omitted: no structure damage exists in the captured match row",
  "matches[].players[].wards_placed": "omitted: no wards placed exists in the captured match row",
  "matches[].players[].towers_destroyed": "omitted: no towers destroyed exists in the captured match row",
  "matches[].players[].distance_traveled": "omitted: no distance exists in the captured match row",
  "matches[].players[].multi_kill_max": "omitted: no multi-kill counter exists in the captured match row",
  "matches[].players[].killing_spree": "omitted: no killing spree exists in the captured match row",
  "matches[].players[].kills_first_blood": "omitted: the capture fixture carries no first-blood field",
  "matches[].players[].kills_double": "omitted: the capture fixture carries no double-kill field",
  "matches[].players[].kills_triple": "omitted: the capture fixture carries no triple-kill field",
  "matches[].players[].kills_quadra": "omitted: the capture fixture carries no quadra-kill field",
  "matches[].players[].kills_penta": "omitted: the capture fixture carries no penta-kill field",
  "matches[].players[].final_match_level": "omitted: the capture fixture carries no final level",
  "matches[].players[].afk_rate": "omitted: a computed rate, not a captured field",
  "matches[].fact": "omitted: no captured loadout fact block exists",
  "matches[].facts": "omitted: no captured loadout fact rows exist",
  "matches[].loadouts": "omitted: no captured loadout block exists",
  "matches[].snapshots": "omitted: no captured rating snapshots exist",
  "matches[].rating_snapshots": "omitted: no captured rating snapshots exist",
  "matches[].ratingSnapshots": "omitted: no captured rating snapshots exist",
  "matches[].access": "omitted: access tiers are backend policy, not MCTS data",
});

const HISTORY_SERVED = Object.freeze({
  "player_id": `${API}:626`,
  "source": `${API}:703`,
  "stats_eligible": `${API}:704`,
  "row_count": "typed empty history; the repo has no captured history body",
  "unavailable_reason": "typed empty history; the repo has no captured history body",
});

const HISTORY_OMITTED = Object.freeze({});

const PROVENANCE_ROUTES = Object.freeze({
  "GET /players/:id": { served: PROFILE_SERVED, omitted: PROFILE_OMITTED },
  "GET /matches/:id": { served: MATCH_SERVED, omitted: MATCH_OMITTED },
  "GET /players/:id/matches": { served: HISTORY_SERVED, omitted: HISTORY_OMITTED },
});

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function avatarItemId(value) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value !== "string") return null;
  const pathMatch = /\/avatar\/([1-9]\d{0,9})/.exec(value);
  const match = pathMatch || /([1-9]\d{0,9})\s*$/.exec(value);
  return match ? Number(match[1]) : null;
}

function copyNumber(source, key, target) {
  const value = source[key];
  if (value == null || !Number.isFinite(Number(value))) return;
  target[key] = Number(value);
}

function mapProfileEnvelope(envelope) {
  const player = envelope?.player;
  if (!player || typeof player !== "object") throw new Error("wrapper envelope has no player object");
  const id = positiveInteger(player.id);
  if (!id) throw new Error("wrapper profile has no valid player id");
  if (typeof player.name !== "string" || player.name.length === 0) {
    throw new Error("wrapper profile has no player name");
  }
  const mapped = { id, name: player.name };
  const level = Number(player.level);
  if (player.level != null && Number.isSafeInteger(level) && level >= 0) mapped.level = level;
  const avatarId = avatarItemId(player.avatar);
  if (avatarId != null) mapped.avatar_id = avatarId;
  return {
    player: mapped,
    dataStatus: { ...DATA_STATUS },
    provenance: { served: PROFILE_SERVED, omitted: PROFILE_OMITTED },
  };
}

function mapMatchHeader(match) {
  const header = {};
  copyNumber(match, "match_id", header);
  if (typeof match.entry_datetime === "string" && match.entry_datetime.length) header.entry_datetime = match.entry_datetime;
  if (typeof match.map === "string" && match.map.length) header.map = match.map;
  if (typeof match.region === "string" && match.region.length) header.region = match.region;
  copyNumber(match, "queue_id", header);
  if (typeof match.queue_name === "string" && match.queue_name.length) header.queue_name = match.queue_name;
  if (header.queue_id === RANKED_SIEGE_QUEUE_ID) header.is_ranked = true;
  copyNumber(match, "duration_seconds", header);
  copyNumber(match, "team1_score", header);
  copyNumber(match, "team2_score", header);
  copyNumber(match, "winning_task_force", header);
  return header;
}

function mapCards(cards) {
  if (!Array.isArray(cards)) return [];
  return cards.map((card) => Array.isArray(card)
    ? { card_id: Number(card[0]), card_level: Number(card[1]) }
    : { card_id: Number(card.card_id), card_level: Number(card.card_level) });
}

function mapItems(items) {
  if (!Array.isArray(items)) return [];
  return items.map((item, index) => Array.isArray(item)
    ? { slot: index + 1, item_id: Number(item[0]), item_level: Number(item[1]) }
    : { slot: Number(item.slot ?? index + 1), item_id: Number(item.item_id), item_level: Number(item.item_level) });
}

function mapTalents(row) {
  if (Array.isArray(row.talents)) return row.talents.map((talent) => ({ talent_id: Number(talent.talent_id) }));
  if (row.talent_id != null) return [{ talent_id: Number(row.talent_id) }];
  return [];
}

function mapMatchPlayer(row) {
  const playerId = positiveInteger(row.player_id);
  if (!playerId) throw new Error("wrapper match row has no valid player id");
  const player = { player_id: playerId };
  copyNumber(row, "champion_id", player);
  if (typeof row.champion_name === "string" && row.champion_name.length) player.champion_name = row.champion_name;
  copyNumber(row, "task_force", player);
  for (const key of [
    "kills", "deaths", "assists", "damage_done_physical", "damage_taken", "damage_mitigated",
    "healing", "gold_earned", "objective_assists", "kda", "time_in_match", "party", "party_id",
  ]) copyNumber(row, key, player);
  if (typeof row.win_status === "string" && row.win_status.length) player.win_status = row.win_status;
  const cards = mapCards(row.cards);
  if (cards.length) player.cards = cards;
  const items = mapItems(row.items);
  if (items.length) player.items = items;
  const talents = mapTalents(row);
  if (talents.length) player.talents = talents;
  copyNumber(row, "talent_id", player);
  if (row.healing_self === null) player.healing_self = null;
  if (typeof row.source === "string" && row.source.length) player.source = row.source;
  if (typeof row.stats_eligible === "boolean") player.stats_eligible = row.stats_eligible;
  return player;
}

function mapMatchEnvelope(envelope) {
  if (!envelope?.match || typeof envelope.match !== "object") throw new Error("wrapper match envelope has no match object");
  if (!Array.isArray(envelope.players)) throw new Error("wrapper match envelope has no players array");
  if (!Array.isArray(envelope.bans)) throw new Error("wrapper match envelope has no bans array");
  return {
    matches: [{
      match: mapMatchHeader(envelope.match),
      players: envelope.players.map(mapMatchPlayer),
      bans: envelope.bans.map((ban) => ({ ...ban })),
    }],
    dataStatus: { ...DATA_STATUS },
    provenance: { served: MATCH_SERVED, omitted: MATCH_OMITTED },
  };
}

function mapHistoryEnvelope(envelope) {
  const rows = Array.isArray(envelope.rows) ? envelope.rows : [];
  const body = {
    player_id: positiveInteger(envelope.player_id),
    source: typeof envelope.source === "string" ? envelope.source : DATA_STATUS.source,
    stats_eligible: typeof envelope.stats_eligible === "boolean" ? envelope.stats_eligible : DATA_STATUS.stats_eligible,
    row_count: envelope.row_count == null ? rows.length : Number(envelope.row_count),
    rows,
  };
  if (typeof envelope.unavailable_reason === "string" && envelope.unavailable_reason.length) {
    body.unavailable_reason = envelope.unavailable_reason;
  }
  body.provenance = { served: HISTORY_SERVED, omitted: HISTORY_OMITTED };
  return body;
}

function fixtureProfileEnvelope() {
  return {
    source: DATA_STATUS.source,
    stats_eligible: DATA_STATUS.stats_eligible,
    authoritative: DATA_STATUS.authoritative,
    provisional: DATA_STATUS.provisional,
    player: {
      id: PROFILE_CAPTURE.player_id,
      name: PROFILE_CAPTURE.name,
      level: PROFILE_CAPTURE.level,
      avatar: PROFILE_CAPTURE.avatar_item_id,
    },
  };
}

function fixtureMatchEnvelope() {
  return {
    source: DATA_STATUS.source,
    stats_eligible: DATA_STATUS.stats_eligible,
    authoritative: DATA_STATUS.authoritative,
    provisional: DATA_STATUS.provisional,
    match: {
      match_id: MATCH_CAPTURE.match_id,
      entry_datetime: MATCH_CAPTURE.entry_datetime,
      map: MATCH_CAPTURE.map,
      region: MATCH_CAPTURE.region,
      queue_id: MATCH_CAPTURE.queue_id,
      queue_name: MATCH_CAPTURE.queue_name,
      duration_seconds: MATCH_CAPTURE.duration_seconds,
      team1_score: MATCH_CAPTURE.team1_score,
      team2_score: MATCH_CAPTURE.team2_score,
      winning_task_force: MATCH_CAPTURE.winning_task_force,
    },
    players: ROSTER_CAPTURE.rows.map((row, index) => ({
      player_id: ROSTER_CAPTURE.first_player_id + index,
      ...row,
      win_status: index < 5 ? "Winner" : "Loser",
      time_in_match: MATCH_CAPTURE.player_time_in_match_seconds,
      party: 0,
      healing_self: null,
      source: DATA_STATUS.source,
      stats_eligible: DATA_STATUS.stats_eligible,
    })),
    bans: BAN_CAPTURE,
  };
}

function fixtureHistoryEnvelope() {
  return {
    player_id: PROFILE_CAPTURE.player_id,
    source: DATA_STATUS.source,
    stats_eligible: DATA_STATUS.stats_eligible,
    row_count: 0,
    rows: [],
    unavailable_reason: "no captured history body exists in the repo for this player",
  };
}

function matchEnvelopeFromPayload(payload) {
  if (payload?.match && Array.isArray(payload.players) && Array.isArray(payload.bans)) {
    return {
      ...payload,
      source: payload.source ?? DATA_STATUS.source,
      stats_eligible: payload.stats_eligible ?? DATA_STATUS.stats_eligible,
    };
  }
  const detail = Array.isArray(payload?.matches) ? payload.matches[0] : null;
  if (detail?.match && Array.isArray(detail.players) && Array.isArray(detail.bans)) {
    return {
      source: detail.source ?? payload.source ?? DATA_STATUS.source,
      stats_eligible: detail.stats_eligible ?? payload.stats_eligible ?? DATA_STATUS.stats_eligible,
      authoritative: detail.authoritative ?? payload.authoritative ?? DATA_STATUS.authoritative,
      provisional: true,
      match: detail.match,
      players: detail.players,
      bans: detail.bans,
    };
  }
  throw new Error("upstream response does not contain a wrapper match envelope");
}

function historyEnvelopeFromPayload(payload, playerId) {
  if (Array.isArray(payload)) {
    return {
      player_id: playerId,
      source: DATA_STATUS.source,
      stats_eligible: DATA_STATUS.stats_eligible,
      row_count: payload.length,
      rows: payload,
    };
  }
  if (Array.isArray(payload?.rows)) return { player_id: playerId, ...payload };
  throw new Error("upstream response does not contain a typed history envelope");
}

async function fetchUpstream(upstream, pathname) {
  const base = String(upstream).replace(/\/+$/, "");
  const response = await fetch(base + pathname, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`upstream ${pathname} returned HTTP ${response.status}`);
  return response.json();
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

async function handleRequest(request, response, options) {
  const url = new URL(request.url ?? "/", `http://${LOOPBACK}`);
  const pathname = url.pathname;
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "method not allowed" });
    return;
  }
  if (pathname === "/health") {
    sendJson(response, 200, { status: "ok", source: options.upstream ? "mcts-live" : "mcts-fixture" });
    return;
  }
  if (pathname === "/_mcts/provenance") {
    sendJson(response, 200, { routes: PROVENANCE_ROUTES });
    return;
  }
  if (pathname === "/auth/me") {
    // The SPA awaits this while loading a match and only treats 401/403 as
    // "guest"; a 404 would fail the whole match view.
    sendJson(response, 401, { error: "not authenticated" });
    return;
  }

  const historyMatch = /^\/players\/([1-9]\d{0,11})\/matches$/.exec(pathname);
  if (historyMatch) {
    const id = Number(historyMatch[1]);
    if (!options.upstream) {
      if (id !== PROFILE_CAPTURE.player_id) {
        sendJson(response, 404, { error: "no captured profile for this id", captured: PROFILE_CAPTURE.player_id });
        return;
      }
      sendJson(response, 200, mapHistoryEnvelope(fixtureHistoryEnvelope()));
      return;
    }
    const payload = await fetchUpstream(options.upstream, `/players/${id}/matches`);
    sendJson(response, 200, mapHistoryEnvelope(historyEnvelopeFromPayload(payload, id)));
    return;
  }

  const profileMatch = /^\/players\/([1-9]\d{0,11})$/.exec(pathname);
  if (profileMatch) {
    const id = Number(profileMatch[1]);
    if (!options.upstream) {
      if (id !== PROFILE_CAPTURE.player_id) {
        sendJson(response, 404, { error: "no captured profile for this id", captured: PROFILE_CAPTURE.player_id });
        return;
      }
      sendJson(response, 200, mapProfileEnvelope(fixtureProfileEnvelope()));
      return;
    }
    const payload = await fetchUpstream(options.upstream, `/players/${id}`);
    sendJson(response, 200, mapProfileEnvelope(payload));
    return;
  }

  const matchMatch = /^\/matches\/([1-9]\d{0,11})$/.exec(pathname);
  if (matchMatch) {
    const id = Number(matchMatch[1]);
    if (!options.upstream) {
      if (id !== MATCH_CAPTURE.match_id) {
        sendJson(response, 404, { error: "no captured match for this id", captured: MATCH_CAPTURE.match_id });
        return;
      }
      sendJson(response, 200, mapMatchEnvelope(fixtureMatchEnvelope()));
      return;
    }
    const payload = await fetchUpstream(options.upstream, `/matches/${id}`);
    sendJson(response, 200, mapMatchEnvelope(matchEnvelopeFromPayload(payload)));
    return;
  }

  sendJson(response, 404, { error: "not found" });
}

/** Build the loopback HTTP server. `options.upstream` selects live pass-through mode. */
export function createMctsTestApiServer(options = {}) {
  const upstream = options.upstream ?? process.env.MCTS_TEST_API_UPSTREAM ?? null;
  return createServer((request, response) => {
    handleRequest(request, response, { upstream }).catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      sendJson(response, 502, { error: "upstream unavailable", detail: String(error?.message ?? error) });
    });
  });
}

const invokedDirectly = process.argv[1] != null && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const port = Number(process.env.MCTS_TEST_API_PORT || DEFAULT_PORT);
  const upstream = process.env.MCTS_TEST_API_UPSTREAM || null;
  const server = createMctsTestApiServer({ upstream });
  server.listen(port, LOOPBACK, () => {
    const mode = upstream ? `live -> ${upstream}` : "fixture";
    console.log(`MCTS test API (${mode}) listening on http://${LOOPBACK}:${port}`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
