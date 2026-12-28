// rust-exception: rung 4. Decoded JSON controls for the Node preview only.
// Explicit references never fill a failed relay call. No remote requests.
import { readFileSync } from "node:fs";
import { DATA_STATUS, MCTS_CAREER_ROW_FIELDS } from "./mcts-test-api.mjs";
import { championName, integer, utc } from "./mcts-live-data.mjs";

function publicId(value, namespace) {
  const unit = 2 ** 32;
  if (Math.floor(integer(value, 1) / unit) !== namespace) throw new Error("Unexpected MCTS id namespace");
  return integer(value % unit, 1);
}
function owner(value, id) {
  if (publicId(value, 9) !== id) throw new Error("Capture player mismatch");
}
function timestamp(value) {
  if (!/^\d{18}$/.test(value)) throw new Error("Missing FILETIME");
  return utc(new Date(Number(BigInt(value) / 10000n - 11644473600000n)).toISOString());
}
function read(file) {
  // Keep FILETIME ticks intact before numeric conversion.
  return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""), (key, value, context) =>
    key === "value" && typeof value === "number" && !Number.isSafeInteger(value) ? context.source : value);
}
function fields(nodes) {
  const values = {};
  for (const node of nodes) {
    if (Object.hasOwn(values, node.name)) throw new Error("Ambiguous raw field");
    if (node.children) {
      if (node.decoded !== node.total || node.total !== node.children.length) throw new Error("Partial capture");
      values[node.name] = node.children.map(r => fields(r.children));
    } else values[node.name] = node.value;
  }
  return values;
}

// REQUEST_HISTORY_AGGREGATE, response corpus 8.1. Use exactly one response,
// never a union over repeated requests, separately keyed by player and queue.
export function aggregateCapture(file, id) {
  const capture = read(file);
  const frame = capture.fields[0];
  if (capture.name !== "REQUEST_HISTORY_AGGREGATE" || frame.direction !== "live") throw new Error("Wrong capture");
  const raw = fields(frame.tree.flatMap(entry => entry.children));
  if (raw.PRIVACY_FLAG || raw.FULL_FLAG !== "y") throw new Error("Restricted aggregate");
  owner(raw.PLAYER_ID, id);
  const champions = new Map();
  const champion_stats = raw.DATA_SET.map(row => {
    owner(row.PLAYER_ID, id);
    const champion_id = integer(row.PROFILE_ID, 1);
    const identity = { champion_id, champion_name: championName(champion_id) };
    champions.set(champion_id, identity);
    const result = { ...identity, queue_id: publicId(row.MATCH_QUEUE_ID, 10) };
    for (const key of MCTS_CAREER_ROW_FIELDS) {
      if (key.startsWith("champion_") || key === "queue_id") continue;
      const value = row[key === "kills" ? "KILLS_PLAYER" : key.toUpperCase()];
      result[key] = value == null ? null : integer(value);
    }
    return result;
  });
  const queues = raw.DATA_SET_QUEUES.map(row => ({
    queue_id: publicId(row.MATCH_QUEUE_ID, 10), sort_order: row.SORT_ORDER, name_msg_id: row.NAME_MSG_ID,
    queue_type_value_id: row.QUEUE_TYPE_VALUE_ID, ranking_type_id: row.RANKING_TYPE_ID, ui_hint_value_id: row.UI_HINT_VALUE_ID,
  }));
  const matches = raw.DATA_SET_EVENTS.map(r => {
    owner(r.PLAYER_ID, id);
    const duration = r.MATCH_DURATION ?? null;
    const dodged = duration != null && duration <= 1 && [r.KILLS_PLAYER,r.DEATHS,r.ASSISTS].every(n => n == null);
    const decided = !dodged && [1,2].includes(r.TASK_FORCE) && [1,2].includes(r.WINNING_TASKFORCE);
    return { source: "mcts", authoritative: false, stats_eligible: false, player_id: id,
      match_id: publicId(r.MAP_INSTANCE_ID, 7), queue_id: publicId(r.MATCH_QUEUE_ID, 10),
      entry_datetime: timestamp(r.ENTRY_DATETIME), champion_id: r.PROFILE_ID, champion_name: championName(r.PROFILE_ID),
      duration_seconds: duration, dodged, task_force: r.TASK_FORCE ?? null,
      win_status: decided ? (r.TASK_FORCE === r.WINNING_TASKFORCE ? "Winner" : "Loser") : null,
      kills: r.KILLS_PLAYER ?? null, deaths: r.DEATHS ?? null, assists: r.ASSISTS ?? null,
      damage_done: null, healing: null, gold_earned: null };
  });
  return { ...DATA_STATUS, player_id: id, queues, career: { player_id: id, champion_stats,
    champions: [...champions.values()], matches, mastery: { available: false } } };
}

// Public Tempest match prop. Already-decoded item levels here are 1-based.
// The wrapper outputs 0-based shop tiers, but keeps card levels as points.
export function tempestScores(m) {
  const winner = m.winningTaskForce;
  const scores = [integer(m.side1Score), integer(m.side2Score)];
  if ([424,486].includes(m.queueId) && m.surrendered === false) {
    const high = Math.max(...scores);
    if (![1,2].includes(winner) || high < 1 || high > 4) throw new Error("Ambiguous Siege score");
    // A completed sweep still encodes its margin on either side.
    // refs: hirez-relay-rust/src/mcts_match.rs, Tempest match score controls
    if (Math.min(...scores) === 0) {
      scores[winner - 1] = 4;
      scores[2 - winner] = 4 - high;
    }
    if (scores[winner - 1] !== 4 || scores[2 - winner] >= 4) throw new Error("Inconsistent Siege score");
  }
  return scores;
}

export function tempestCapture(file, id) {
  const m = read(file);
  if (publicId(m.matchId, 7) !== id || m.partial !== false || m.playersPerSide !== 5) throw new Error("Wrong match");
  const winner = m.winningTaskForce;
  const scores = tempestScores(m);
  const match = { match_id: id, queue_id: m.queueId, queue_name: m.queueName, map: m.mapName,
    region: m.siteName, duration_seconds: m.durationSeconds, entry_datetime: utc(m.endedAt),
    team1_score: scores[0], team2_score: scores[1], winning_task_force: winner, surrendered: m.surrendered };
  const players = m.players.map((p, i) => {
    if (typeof p.privateProfile !== "boolean" || p.won !== (p.taskForce === winner)) throw new Error("Invalid participant");
    return {
      player_id: p.privateProfile ? 0 : publicId(p.playerId, 9), private_slot: p.privateProfile ? i + 1 : null,
      player_name: p.privateProfile ? "Private" : p.playerName, champion_id: p.championId, champion_name: p.championName,
      task_force: p.taskForce, party_id: p.privateProfile || !p.partyId ? 0 : publicId(p.partyId, 12),
      kills: p.kills, deaths: p.deaths, assists: p.assists, damage_done_physical: p.damage, healing: p.healing,
      gold_earned: p.gold, damage_taken: p.damageTaken, damage_mitigated: p.damageMitigated, healing_self: p.healingSelf,
      objective_assists: p.objectiveAssists, time_in_match: p.timeInMatchSeconds, skin_id: p.skinId,
      kills_bot: p.killsBot, damage_structure: p.damageStructure, killing_spree_max: p.killingSpreeMax, multi_kill_max: p.multiKillMax,
      cards: p.cards.map(c => ({ card_id: c.itemId, card_level: c.level, card_name: c.name })),
      talents: p.talent ? [{ talent_id: p.talent.itemId, talent_name: p.talent.name }] : [],
      items: p.items.map(c => ({ item_id: c.itemId, item_level: integer(c.level, 1) - 1, item_name: c.name })),
    };
  });
  const bans = m.bans.map((b, i) => ({ match_id: id, ban_slot: i + 1, champion_id: b.profileId, champion_name: b.name }));
  return { match, players, bans };
}
