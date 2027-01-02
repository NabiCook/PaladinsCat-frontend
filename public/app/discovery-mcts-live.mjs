// rust-exception: rung 4. This browser module binds public Rust response fields to the existing dashboard renderer.
import { createMctsProjection, matchItemReferences, checkMarkers, restricted, integer, utc } from "./discovery-mcts-data.mjs?v=1";

// Keep the existing website session, resource grants and request cancellation.
// Only these five public reads switch provider. All other routes keep their own contract.
const source = "?source=mcts&live=1";
const marked = value => value?.source === "mcts" && value.stats_eligible === false && value.authoritative === false;
const byId = rows => new Map(rows.map(row => [Number(row.id), row]));

async function reference(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("Reference unavailable");
  return response.json();
}

let names, builds;
function projection(withBuilds) {
  names ??= Promise.all([reference("/data/champion-data.json"), reference("/app/champion-titles.json")])
    .then(([catalogue, titles]) => new Map(Object.entries(titles.championIds).map(([slug, id]) => [Number(id), catalogue[slug]])))
    .catch(() => { names = null; return new Map(); });
  if (withBuilds) builds ??= Promise.all([
    reference("/data/paladins-card-reference.json").then(byId),
    reference("/data/paladins-mcts-build-ids.json"),
    reference("/data/paladins-talent-reference.json").then(byId),
    Promise.all([reference("/data/paladins-items-reference.json"),
      reference("/data/paladins-active-items.json").catch(() => null)])
      .then(([historical, active]) => matchItemReferences(historical, active)),
  ]).catch(() => { builds = null; return []; });
  return Promise.all([names, withBuilds ? builds : []]).then(([champions, [cards, buildIds, talents, items]]) =>
    createMctsProjection({ champions, buildIds, cards: cards ?? new Map(), talents: talents ?? new Map(), items: items ?? new Map() }));
}

// Keep only observed labels within this document. Never infer a selection
// from a rotation or from the numeric value of an instance.
const arenas = new Map();
// A click from an already loaded page should never fetch that same page again.
const viewedEvents = new Set();
function arenaKey(row) {
  const id = Number(row.match_id);
  if (!row.dodged && Number.isSafeInteger(id) && id > 0 &&
      Number.isSafeInteger(row.queue_id) && row.queue_id > 0) return id + "/" + row.queue_id;
}
function arena(row) {
  const key = arenaKey(row);
  if (!key) return;
  const seen = arenas.get(key);
  if (row.map == null) {
    if (seen) row.map = seen;
  } else if (typeof row.map === "string" && row.map.trim() && row.map.length <= 100 &&
             !/^(?:unknown(?: map)?|—)$/i.test(row.map.trim())) {
    if (arenas.size >= 50 && !arenas.has(key)) arenas.delete(arenas.keys().next().value);
    // A conflict stays ineligible even if a later observation repeats one label.
    arenas.set(key, seen !== undefined && seen !== row.map ? null : row.map);
  }
  return arenas.get(key);
}

function history(archive, rows, id) {
  const page = archive.mctsHistory(rows, id).map(row => {
    const result = { ...row, entry_datetime: utc(row.entry_datetime), win_status: row.dodged ? null : row.win_status };
    arena(result);
    return result;
  });
  for (const event of page) {
    const key = arenaKey(event);
    if (!key) continue;
    const identity = id + "/" + key;
    viewedEvents.delete(identity);
    viewedEvents.add(identity);
    if (viewedEvents.size > 500) viewedEvents.delete(viewedEvents.values().next().value);
  }
  return page;
}

// Physical draft slots determine sides. A newer champion can arrive before
// its local artwork. Omit only that name and keep the other slots unchanged.
// Reject ambiguous ownership or a duplicate pick before using any of the draft.
function draftBans(draft, id, data) {
  if (!Array.isArray(draft) || !draft.length || draft.length > 8) return null;
  const slots = new Set(), picks = new Set(), bans = [];
  for (const slot of draft) {
    if (slot?.match_id !== id || restricted(slot)) return null;
    const { ban_slot, champion_id } = slot;
    if (!Number.isSafeInteger(ban_slot) || ban_slot < 1 || ban_slot > 8 || slots.has(ban_slot) ||
        !Number.isSafeInteger(champion_id) || champion_id < 0 || champion_id > 0xffffffff) return null;
    slots.add(ban_slot);
    if (champion_id === 0 || champion_id === 0xffffffff) continue;
    if (picks.has(champion_id)) return null;
    picks.add(champion_id);
    const champion_name = data.championName(champion_id);
    if (champion_name) bans.push({ match_id: id, ban_slot, champion_id, champion_name });
  }
  return bans.length ? bans.sort((a, b) => a.ban_slot - b.ban_slot) : null;
}

// Read one selected participant's public history. Check the raw row before
// remembering its arena. Other rows in this response never modify the board.
async function matchEvent(archive, get, match, player, timeout) {
  const pid = player.player_id;
  const rows = await get("/players/" + pid + "/matches" + source + "&limit=50&offset=0&labels=1", timeout);
  const event = archive.mctsHistory(rows, pid).find(row => Number(row.match_id) === match.match_id &&
    !row.dodged && row.queue_id === match.queue_id &&
    ["champion_id", "task_force", "kills", "deaths", "assists", "win_status"].every(key => row[key] === player[key]));
  if (event) return { ...event, entry_datetime: utc(event.entry_datetime) };
}

async function scoreboard(archive, get, raw, id, focus, data, deferArena) {
  const item = raw.matches?.[0];
  if (raw.count !== 1 || raw.matches.length !== 1 || !marked(item) || !marked(item.fact) ||
      item.match?.match_id !== id || item.dataStatus?.reason !== "native_match_rows" ||
      item.dataStatus.source !== "mcts" || item.bans !== null || item.fact.bans !== null ||
      JSON.stringify(item.match) !== JSON.stringify(item.fact.match) ||
      JSON.stringify(item.players) !== JSON.stringify(item.fact.players)) throw new Error("Invalid live scoreboard");
  for (const part of [item, item.fact, item.match, ...item.players]) {
    checkMarkers(part);
    if (part.source !== "mcts" || part.stats_eligible !== false || restricted(part)) throw new Error("Invalid live participant");
  }
  const match = { ...item.match };
  const player = item.players.find(row => row.player_id > 0 && (focus === null || String(row.player_id) === focus));
  const clockMissing = match.duration_seconds == null || match.entry_datetime == null;
  const key = arenaKey(match);
  // A clicked history entry can already have supplied the label. For a
  // direct URL, only the requested public participant can trigger a map read.
  if (match.map == null && key && arenas.get(key)) match.map = arenas.get(key);
  const needsArena = focus != null && match.map == null && key &&
    !arenas.has(key) && !viewedEvents.has(focus + "/" + key);
  if (player && (clockMissing || needsArena)) {
    const lookup = matchEvent(archive, get, match, player, clockMissing ? 2500 : 10000).catch(() => undefined);
    if (!clockMissing && deferArena) {
      // Score, teams, builds and export are ready before this optional lookup.
      deferArena(lookup.then(event => event && arena(event)));
    } else {
      const event = await lookup;
      if (event) {
        match.duration_seconds ??= event.duration_seconds;
        match.entry_datetime ??= event.entry_datetime;
        match.map ??= arena(event) ?? null;
        match.region ??= event.region;
      }
    }
  }
  const bans = draftBans(item.draft, id, data);
  const result = data.normalizeDetail({ ...item, match, bans }, id);
  archive.mctsMatchDetail(result, id);
  arena(result.matches[0].match);
  return result;
}

export async function websiteRead(get, path, archive = window.DiscoveryArchive, deferArena) {
  const [route, query] = path.split("?");
  const params = new URLSearchParams(query);
  const player = /^\/players\/([1-9]\d*)(?:\/(mcts-profile|matches|loadouts))?$/.exec(route);
  const match = /^\/matches\/([1-9]\d*)$/.exec(route);
  if ((!player && !match) || params.has("reference")) throw new Error("Invalid live resource");
  const id = integer(Number((player ?? match)[1]), 1);
  const kind = match ? "scoreboard" : player[2] || "profile";
  let target = route.replace(/\/mcts-profile$/, "/champions") + source;
  if (kind === "matches") {
    for (const key of ["limit", "offset"]) {
      if (params.has(key)) target += "&" + key + "=" + integer(Number(params.get(key)), key === "limit" ? 1 : 0);
    }
    if (params.get("retained") === "1") target += "&retained=1";
    return history(archive, await get(target + "&labels=1"), id);
  }
  const [raw, data] = await Promise.all([get(target), kind === "profile" ? null : projection(kind !== "mcts-profile")]);
  if (!marked(raw) || restricted(raw)) throw new Error("Invalid live MCTS source");
  if (kind === "profile") {
    if (raw.player?.id !== id || restricted(raw.player)) throw new Error("Profile mismatch");
    return raw;
  }
  let result;
  if (kind === "mcts-profile") {
    const career = raw.career;
    if (raw.player_id !== id || career?.player_id !== id) throw new Error("Career mismatch");
    result = data.normalizeCareer({ ...career,
      matches: career.matches.map(row => ({ ...row, entry_datetime: row.entry_datetime_utc })),
      mastery: { status: career.mastery?.available === false ? "absent" : career.mastery?.status, reason: career.mastery?.reason },
    }, raw);
  } else if (kind === "loadouts") {
    result = data.normalizeLoadouts(raw, id);
  } else {
    result = await scoreboard(archive, get, raw, id, params.get("player"), data, deferArena);
  }
  return { ...result, access: raw.access };
}

// Current public records for the existing verified matchup cards. Keep them
// separate from match-time facts, Elo snapshots and the scoreboard export.
export async function matchupRecord(get, player, archive = window.DiscoveryArchive) {
  const id = player.player_id, snapshot = player.profile_snapshot;
  if (!(id > 0) || player.private_slot != null || snapshot?.player_id !== id ||
      snapshot.source !== "mcts" || restricted(snapshot) || restricted(player)) return null;
  const path = "/players/" + integer(id, 1);
  const profile = await websiteRead(get, path, archive);
  checkMarkers(profile.player);
  const identity = archive.mctsProfile(profile, id);
  const record = { ...snapshot };
  if (identity.kbm_tier != null && identity.kbm_tier <= 27) {
    for (const field of ["kbm_tier", "kbm_points", "kbm_rank"]) {
      if (identity[field] != null) record[field] = identity[field];
    }
  }
  const career = await websiteRead(get, path + "/mcts-profile", archive).catch(error => {
    if ([401,403,429].includes(error.status) || error.name === "AbortError") throw error;
    return null;
  });
  if (!career || career.unavailable || career.player_id !== id) return record;
  const rows = career.champion_stats;
  function tally(prefix, entries) {
    if (!entries.length || entries.some(r => r.wins == null || r.losses == null)) return;
    const wins = entries.reduce((sum,r) => sum + r.wins, 0);
    const losses = entries.reduce((sum,r) => sum + r.losses, 0);
    if (!Number.isSafeInteger(wins + losses)) return;
    record[prefix + "_wins"] = wins;
    record[prefix + "_losses"] = losses;
  }
  tally("global", rows);
  tally("champion", rows.filter(r => (r.champion_resolved_id || r.champion_id) === player.champion_id));
  return record;
}
