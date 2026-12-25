// rust-exception: rung 4. Runs in the existing Node-only frontend preview.
import { readFileSync } from "node:fs";
import { DATA_STATUS, factPlayerFor, MCTS_CAREER_ROW_FIELDS } from "./mcts-test-api.mjs";

const data = path => JSON.parse(readFileSync(new URL("../public/" + path, import.meta.url), "utf8"));
const catalogue = data("data/champion-data.json");
const champions = new Map(Object.entries(data("app/champion-titles.json").championIds)
  .map(([slug, id]) => [Number(id), catalogue[slug]]));
const cards = new Map(data("data/paladins-card-reference.json").map(row => [row.id, row]));
const talents = new Map(data("data/paladins-talent-reference.json").map(row => [row.id, row]));

export function integer(n, min = 0) {
  if (!Number.isSafeInteger(n) || n < min) throw new Error("Invalid integer field");
  return n;
}
function nullable(n) { return n == null ? null : integer(n); }
function label(value) { return typeof value === "string" && value.trim() || null; }
export function checkMarkers(row) {
  if (!row || typeof row !== "object" || Array.isArray(row) ||
      (row.source != null && row.source !== "mcts") ||
      (row.stats_eligible != null && row.stats_eligible !== false) ||
      (row.authoritative != null && row.authoritative !== false)) throw new Error("Conflicting MCTS source");
}
export function restricted(row) {
  return [row?.private, row?.private_profile, row?.is_private, row?.privacy_flag]
    .some(flag => flag != null && ![false, 0, "0"].includes(flag)) || String(row?.status).toLowerCase() === "private";
}
export function utc(value) {
  if (typeof value !== "string" || !/(?:Z|[+-]\d\d:\d\d)$/.test(value)) throw new Error("Missing UTC offset");
  return new Date(value).toISOString().replace(".000Z", "Z");
}
export function championName(id, fallback) { return champions.get(id)?.name || label(fallback); }

function checkOwner(row, playerId) {
  checkMarkers(row);
  if (restricted(row) || (row.player_id != null && row.player_id !== playerId)) {
    throw new Error("Invalid public player owner");
  }
}

// The career projection can contain K/D in its kda slot. Use the same
// half-assist calculation for each queue/champion pair and each scoreboard.
function kda({ kills, deaths, assists }) {
  if (kills == null || assists == null || !(deaths > 0)) return null;
  return Math.round((kills + assists / 2) * 100 / deaths) / 100;
}

function perMinute(value, duration) {
  return value != null && duration > 0 ? Math.round(value * 6000 / duration) / 100 : null;
}

export function normalizeCareer(body, source) {
  const playerId = integer(body.player_id, 1);
  checkOwner(source, playerId);
  checkOwner(source.career, playerId);
  if (source.row_count != null && source.row_count !== body.champion_stats.length) {
    throw new Error("Invalid public career count");
  }
  const seen = new Set();
  const stats = body.champion_stats.map((row, i) => {
    checkOwner(source.career.champion_stats[i], playerId);
    const id = integer(row.champion_id, 1);
    const key = id + ":" + integer(row.queue_id, 1);
    if (seen.has(key)) throw new Error("Repeated champion in one queue");
    seen.add(key);
    const stat = {};
    for (const field of MCTS_CAREER_ROW_FIELDS) if (field !== "champion_name") stat[field] = nullable(row[field]);
    stat.champion_name = championName(stat.champion_resolved_id || id, row.champion_name);
    stat.games = stat.wins == null || stat.losses == null ? null : integer(stat.wins + stat.losses);
    stat.kda = kda(stat);
    return stat;
  });
  const queues = (source.queues ?? []).map(q => {
    checkMarkers(q);
    const row = { queue_id: integer(q.queue_id, 1) };
    for (const key of ["name_msg_id", "desc_msg_id", "queue_type_value_id", "ranking_type_id", "sort_order", "ui_hint_value_id"]) {
      row[key] = nullable(q[key]);
    }
    return row;
  });
  if (new Set(queues.map(q => q.queue_id)).size !== queues.length) throw new Error("Repeated queue");
  const identities = body.champions.map((row, i) => {
    checkOwner(source.career.champions[i], playerId);
    return { champion_id: integer(row.champion_id, 1), champion_name: championName(row.champion_id, row.champion_name) };
  });
  const matches = body.matches.map((event, i) => {
    checkOwner(source.career.matches[i], playerId);
    return { match_id: integer(event.match_id, 1), queue_id: integer(event.queue_id, 1),
      entry_datetime: utc(event.entry_datetime) };
  });
  if (new Set(matches.map(row => row.match_id)).size !== matches.length) throw new Error("Repeated career event");
  // The aggregate carries only a mastery availability status and reason.
  const mastery = {};
  if (label(body.mastery?.status)) mastery.status = body.mastery.status;
  if (label(body.mastery?.reason)) mastery.reason = body.mastery.reason;
  return { ...DATA_STATUS, player_id: playerId, ...(label(body.name) && { name: label(body.name) }),
    ...(body.unavailable && { unavailable: body.unavailable }), mastery, champion_stats: stats, champions: identities, queues, matches };
}

export function normalizeLoadouts(result, id) {
  checkOwner(result, id);
  checkOwner(result.player, id);
  if (result.player.id !== id || !Array.isArray(result.loadouts) ||
      (result.loadout_count != null && result.loadout_count !== result.loadouts.length)) {
    throw new Error("Invalid loadout owner or count");
  }
  const loadouts = result.loadouts.map(row => {
    checkOwner(row, id);
    if (!Array.isArray(row.cards)) throw new Error("Missing card list");
    const talent = nullable(row.legendary_item_id);
    const owners = new Set([row.champion_id, talents.get(talent)?.championId].filter(Boolean));
    const deck = row.cards.filter(c => c.id !== 0).map(c => {
      checkOwner(c, id);
      const card = cards.get(integer(c.id, 1));
      if (card?.championId) owners.add(card.championId);
      return { id: c.id, name: card?.name ?? null, level: nullable(c.level), points: nullable(c.points) };
    });
    if (owners.size > 1) throw new Error("Loadout champion mismatch");
    const champion = [...owners][0] ?? null;
    return { loadout_id: nullable(row.loadout_id), name: label(row.name), legendary_item_id: talent,
      champion_id: nullable(champion), champion_name: championName(champion), cards: deck };
  });
  return { ...DATA_STATUS, player: { id }, loadouts };
}

const counters = ["kills", "deaths", "assists", "damage_done_physical", "damage_taken", "damage_mitigated",
  "healing", "gold_earned", "objective_assists", "healing_self", "time_in_match", "skin_id", "kills_bot",
  "damage_structure", "killing_spree_max", "multi_kill_max"];
function builds(row, matchId) {
  for (const key of ["cards","items","talents"]) {
    if (row[key] == null) continue;
    if (!Array.isArray(row[key])) throw new Error("Invalid build");
    for (const entry of row[key]) {
      if ((entry.match_id != null && entry.match_id !== matchId) ||
          (entry.player_id != null && entry.player_id !== row.player_id)) throw new Error("Build owner mismatch");
    }
  }
  const build = factPlayerFor(row, row);
  for (const key of ["cards","items","talents"]) {
    const type = key.slice(0, -1);
    if ((row[key]?.length ?? 0) > build[key].length) throw new Error("Invalid build entry");
    build[key].forEach((item, i) => {
      integer(item[type + "_id"], 1);
      const level = item[type + "_level"];
      if (level != null) integer(level);
      const name = type + "_name";
      item[name] ??= label(row[key]?.[i]?.[name]);
    });
  }
  return { ...build, talent_id: build.talents[0]?.talent_id ?? null };
}

// Select fields at the trust boundary. The fact mirror uses exactly the same
// objects as the scoreboard, including the slot identity of every masked player.
export function normalizeDetail(envelope, matchId, { pendingNames = false } = {}) {
  const native = envelope.dataStatus?.reason === "native_match_rows";
  checkMarkers(envelope);
  const h = envelope.match;
  checkMarkers(h);
  const winner = h.winning_task_force ?? null;
  if (winner != null && ![1,2].includes(winner)) throw new Error("Invalid winner");
  const match = { ...DATA_STATUS, match_id: matchId, queue_id: nullable(h.queue_id), queue_name: h.queue_name,
    map: h.map, region: h.region, winning_task_force: winner, team1_score: nullable(h.team1_score),
    team2_score: nullable(h.team2_score), duration_seconds: nullable(h.duration_seconds),
    entry_datetime: h.entry_datetime == null ? null : utc(h.entry_datetime),
    is_ranked: h.queue_id === 486 ? true : [424,452,469].includes(h.queue_id) ? false : null,
    surrendered: typeof h.surrendered === "boolean" ? h.surrendered : null };
  const parties = new Map();
  const players = envelope.players.map((row, index) => {
    checkMarkers(row);
    const slot = index + 1;
    if ((row.roster_slot ?? slot) !== slot || (row.match_id ?? matchId) !== matchId) throw new Error("Mixed roster");
    const masked = row.player_id === 0;
    if (masked ? row.private_slot !== slot || row.player_name !== "Private"
      : (!(native && pendingNames && row.player_name === null) && !label(row.player_name)) || row.private_slot != null || restricted(row)) throw new Error("Invalid identity");
    const champion = nullable(row.champion_id);
    const player = { ...DATA_STATUS, ...builds(row, matchId), match_id: matchId, roster_slot: slot,
      private_slot: masked ? slot : null, player_id: integer(row.player_id), player_name: row.player_name,
      champion_id: champion, champion_name: championName(champion, row.champion_name),
      task_force: row.task_force, party_id: masked ? null : nullable(row.party_id), party: 0,
      win_status: winner == null ? null : winner === row.task_force ? "Winner" : "Loser" };
    for (const field of counters) player[field] = nullable(row[field]);
    // scoreboard.rs names these two output fields differently from the dictionary.
    player.killing_spree_max ??= nullable(row.killing_spree);
    player.damage_structure ??= nullable(row.structure_damage);
    player.kda = kda(player);
    // scoreboard.rs uses the match clock, even when a player joined late.
    player.damage_per_minute = perMinute(player.damage_done_physical, match.duration_seconds);
    player.gold_per_minute = perMinute(player.gold_earned, match.duration_seconds);
    player.healing_per_minute = perMinute(player.healing, match.duration_seconds);
    player.mitigation_per_minute = perMinute(player.damage_mitigated, match.duration_seconds);
    player.self_healing_per_minute = perMinute(player.healing_self, match.duration_seconds);
    if (player.party_id) {
      const key = player.task_force + ":" + player.party_id;
      if (!parties.has(key)) parties.set(key, []);
      parties.get(key).push(player);
    }
    return player;
  });
  let badge = 0;
  for (const members of parties.values()) {
    if (members.length < 2) continue;
    badge++;
    for (const member of members) member.party = badge;
  }
  const bans = native && envelope.bans === null ? null : envelope.bans.map(b => ({ match_id: matchId, ban_slot: b.ban_slot,
    champion_id: b.champion_id, champion_name: b.champion_name }));
  if (bans && new Set(bans.map(b => b.ban_slot)).size !== bans.length) throw new Error("Duplicate ban slot");
  const fact = { ...DATA_STATUS, match, players, bans };
  const dataStatus = native ? { ...DATA_STATUS, status: "partial", reason: "native_match_rows" } : { ...DATA_STATUS };
  return { ...DATA_STATUS, count: 1, matches: [{ ...fact, fact }], dataStatus };
}
