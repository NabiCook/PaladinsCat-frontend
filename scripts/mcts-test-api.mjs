/**
 * Loopback-only MCTS test API for the PaladinsCat frontend.
 *
 * It serves the captured MCTS fixture through the same response mappers that a
 * live wrapper response uses, so the frontend can be exercised page-by-page
 * without the production API or Hi-Rez. Every served field is traceable to the
 * capture repo; every omitted field is listed with a reason in
 * GET /_mcts/provenance.
 *
 * refs: endpoint GET /players/{id}, GET /matches/{id}, GET /players/{id}/matches,
 *       GET /players/{id}/mcts-profile
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BAN_CAPTURE,
  MATCH_CAPTURE,
  MCTS_PROFILE_CAPTURE,
  MCTS_PROFILE_CAPTURE_ID,
  MCTS_PROFILE_CAPTURE_SHA256,
  PROFILE_CAPTURE,
  ROSTER_CAPTURE,
} from "../test/fixtures/mcts-captures.mjs";

const LOOPBACK = "127.0.0.1";
const DEFAULT_PORT = 3310;
const CAPTURE = "tools/mcts_wrapper/rust/tests/";
const CONTRACT = `${CAPTURE}scoreboard_contract.rs`;
const FIXTURE = `${CAPTURE}scoreboard_1283676580.json`;
const API = "tools/mcts_wrapper/rust/src/api.rs";
const WRAPPER_SCOREBOARD = "tools/mcts_wrapper/rust/src/scoreboard.rs";
const RANKED_SIEGE_QUEUE_ID = 486;
const TALENT_REFERENCE = "public/data/paladins-talent-reference.json";
const CARD_REFERENCE = "public/data/paladins-card-reference.json";
const ITEM_REFERENCE = "public/data/paladins-items-reference.json";

export const DATA_STATUS = Object.freeze({
  source: "mcts",
  stats_eligible: false,
  authoritative: false,
  provisional: true,
});

const PROFILE_SERVED = Object.freeze({
  "player.id": `${API}:1004`,
  "player.name": `${API}:1005`,
  "player.level": `${API}:1007`,
  "player.avatar_id": `${API}:1008 avatar item id, normalized by avatarItemId (a positive integer, or the trailing id of an avatar URL)`,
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
  "matches[].players[].party": `derived: ${WRAPPER_SCOREBOARD}:274-282 display field; a badge exists only for a (task_force, party_id) group of two or more players, and its 1-based ordinal is assigned across the whole match in first-appearance order (team 1, then team 2), never restarted per team; a solo player carries no ordinal, so a match with no repeated party_id carries no badge at all (${CONTRACT}:94 asserts party 0 for every row of the captured match), from ${FIXTURE}:13-22`,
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
  "matches[].fact.match_id": `${CONTRACT}:74`,
  "matches[].fact.players[].player_id": `${CONTRACT}:90`,
  "matches[].fact.players[].talents[].talent_id": `${CONTRACT}:124`,
  "matches[].fact.players[].talents[].talent_name": `derived: ${TALENT_REFERENCE} entry.name looked up by the captured talents[0].talent_id, accepted only when entry.championId equals the captured champion_id`,
  "matches[].fact.players[].talents[].icon_url": `derived: ${TALENT_REFERENCE} entry.iconUrl looked up by the same id and champion_id rule`,
  "matches[].fact.players[].cards[].card_id": `${CONTRACT}:114-120`,
  "matches[].fact.players[].cards[].card_level": `${CONTRACT}:114-120`,
  "matches[].fact.players[].cards[].card_name": `derived: ${CARD_REFERENCE} entry.name looked up by the captured cards[].card_id, accepted only when entry.championId equals the captured champion_id`,
  "matches[].fact.players[].items[].slot": `${CONTRACT}:125-130`,
  "matches[].fact.players[].items[].item_id": `${CONTRACT}:125-130`,
  "matches[].fact.players[].items[].item_level": `${CONTRACT}:125-130`,
  "matches[].fact.players[].items[].item_name": `derived: ${ITEM_REFERENCE} entry.name looked up by the captured items[].item_id`,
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
  "matches[].facts": "omitted: the captured loadout is served once through matches[].fact.players; duplicating it here would double the same rows",
  "matches[].loadouts": "omitted: the captured loadout is served once through matches[].fact.players; duplicating it here would double the same rows",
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

/**
 * Identity columns of the private career body. Each one is a real column of
 * `mcts_player`, in the order the route serves them.
 * refs: migrations: 290_mcts_player_identity.sql (mcts_player)
 */
const MCTS_IDENTITY_FIELDS = Object.freeze([
  "player_id",
  "mcts_player_id",
  "name",
  "gamer_tag",
  "privacy_flag",
  "is_private",
  "status",
  "xp_level",
  "source",
  "first_seen_at",
  "last_observed_at",
]);

/**
 * Captured career counters in capture order: `mcts_player_champion_stats`
 * without its audit columns (`source`, `observed_at`, `updated_at`) and without
 * `player_id`, which is the route's own subject.
 * refs: migrations: 302_mcts_match_history.sql (mcts_player_champion_stats)
 */
export const MCTS_CAREER_ROW_FIELDS = Object.freeze([
  "queue_id",
  "champion_id",
  "champion_resolved_id",
  "champion_name",
  "wins",
  "losses",
  "kills",
  "deaths",
  "assists",
  "minion_kills",
  "building_kills",
  "camps_cleared",
  "distance_traveled",
  "accolade_hold_the_line",
  "accolade_no_scope",
  "accolade_obj_steal",
  "accolade_revenge",
  "accolade_tower_dive",
  "kills_single",
  "kills_double",
  "kills_triple",
  "kills_quadra",
  "kills_penta",
  "kills_first_blood",
  "kills_fire_giant",
  "kills_gold_fury",
  "kills_phoenix",
  "kills_siege_juggernaut",
  "kills_wild_juggernaut",
  "kills_bull_king",
  "spree_killing",
  "spree_rampage",
  "spree_unstoppable",
  "spree_godlike",
  "spree_immortal",
  "spree_divine",
  "spree_shutdown",
]);

/**
 * Imported match columns, in capture order. `paladinscat_match` and
 * `private_player_id` are served as captured: `false` and `null` are genuine
 * values here, not absences.
 * refs: migrations: 302_mcts_match_history.sql (mcts_player_match)
 */
const MCTS_MATCH_ROW_FIELDS = Object.freeze([
  "match_id",
  "queue_id",
  "champion_id",
  "champion_name",
  "task_force",
  "win",
  "kills",
  "deaths",
  "assists",
  "level",
  "duration_seconds",
  "entry_datetime",
  "character_stats_log_id",
  "paladinscat_match",
  "private_player_id",
]);

/**
 * Queue ids the SPA has no label for: PRIVATE_QUEUES carries no entry, so the
 * renderer falls back to `Queue #<id>` under scope `special`.
 * refs: public/app/discovery-player-details.js:504 (PRIVATE_QUEUES), :512 (privateQueueInfo)
 */
const MCTS_UNMAPPED_QUEUE_IDS = Object.freeze([481, 10279, 10307, 10325, 10336, 10342, 10343]);

/** The name join both career and match rows use; never a hardcoded name table. */
const CHAMPION_NAME_JOIN =
  "derived: champion_name = champions:name where champions:id = COALESCE(champion_resolved_id,champion_id)";

const UNMAPPED_QUEUE_REASON =
  `absent: queue names for ${MCTS_UNMAPPED_QUEUE_IDS.join(", ")} — absent from the canonical registry ` +
  "paladinscat-wiki/documents/04-game-data/queue-ids.md and therefore from the frontend copy PRIVATE_QUEUES; " +
  "the renderer shows Queue #<id>, and a name is never guessed";

function identitySource(field) {
  return `mcts_player:${field}; migration=290_mcts_player_identity.sql; player_id=${MCTS_PROFILE_CAPTURE_ID}; key=player_id`;
}

function careerSource(field) {
  return `mcts_player_champion_stats:${field}; migration=302_mcts_match_history.sql; player_id=${MCTS_PROFILE_CAPTURE_ID}; key=(queue_id,champion_id)`;
}

function matchSource(field) {
  return `mcts_player_match:${field}; migration=302_mcts_match_history.sql; player_id=${MCTS_PROFILE_CAPTURE_ID}; key=match_id`;
}

const MCTS_PROFILE_SERVED = Object.freeze({
  ...Object.fromEntries(MCTS_IDENTITY_FIELDS.map((field) => [field, identitySource(field)])),
  captured_at_utc:
    `derived: metadata.captured_at_utc of test/fixtures/mcts-champstats-1994750.json ` +
    `(sha256 ${MCTS_PROFILE_CAPTURE_SHA256}) — the read moment of every row in this body`,
  ...Object.fromEntries(MCTS_CAREER_ROW_FIELDS.map((field) => [`champion_stats[].${field}`, careerSource(field)])),
  "champion_stats[].champion_name": CHAMPION_NAME_JOIN,
  "champion_stats[].games":
    "derived: games = wins + losses; inputs=mcts_player_champion_stats:wins,losses; " +
    "served because the champion table reads row.games (public/app/discovery-player-details.js:537-542) " +
    "and would render 0 for every champion without it",
  "champions[].champion_id":
    `mcts_player_champion_stats:champion_resolved_id; migration=302_mcts_match_history.sql; ` +
    `player_id=${MCTS_PROFILE_CAPTURE_ID}; key=(queue_id,champion_id); distinct champion set`,
  "champions[].champion_name": CHAMPION_NAME_JOIN,
  ...Object.fromEntries(MCTS_MATCH_ROW_FIELDS.map((field) => [`matches[].${field}`, matchSource(field)])),
  "matches[].champion_name": CHAMPION_NAME_JOIN,
  "mastery.status": "absent: no mcts_player_champion row exists for an MCTS-only account; the capture records status `absent`",
  "mastery.reason":
    "absent: reason recorded by the capture — the public pipeline has never seen this account, so no mastery row exists",
  metadata:
    `captured: test/fixtures/mcts-champstats-1994750.json (sha256 ${MCTS_PROFILE_CAPTURE_SHA256}); ` +
    "capture provenance block — row counts, selection reason, migration refs; not a served data field",
});

const MCTS_PROFILE_OMITTED = Object.freeze({
  "player.portal_id":
    "absent: the capture omits portal_user_id as sensitive (metadata.identity_omitted_columns); no portal identity is served",
  "player.battle_pass_xp": "absent: no renderer reads it, so the career body does not carry it",
  "player.char_profiles": "absent: the character-profile body is a separate capture (migration 294) and is not part of this route",
  "player.loadouts": "absent: the loadout body is a separate capture (migration 294) and is not part of this route",
  "player.inventory": "absent: the inventory body is a separate capture (migration 294) and is not part of this route",
  "player.observations": "absent: observation count is capture bookkeeping, not profile data",
  "player.privacy_changed_at": "absent: privacy history lives in mcts_player_observation",
  "player.last_run_id": "absent: capture bookkeeping — which ingestion run produced the row",
  "player.last_member": "absent: capture bookkeeping",
  "player.account_level":
    "derived: account_level = accountLevel(xp_level); the renderer derives it " +
    "(public/app/discovery-player-details.js:497), so no stored level is served",
  "champions[].xp":
    "absent: champions[].xp / level — MCTS-only account has no player_champions row; mastery reads as unavailable, never 0",
  "champions[].level":
    "absent: champions[].xp / level — MCTS-only account has no player_champions row; mastery reads as unavailable, never 0",
  "champion_stats[].kda":
    "derived: kda = (kills + assists/2) / max(deaths,1); renderer formula, not served — privateKdaText prefers a " +
    "served row.kda, so serving it would silently replace the private path's half-assist value",
  "champion_stats[].win_rate":
    "derived: win_rate = wins / (wins + losses); the renderer computes it (recordWinRate), so no rate is served",
  "champion_stats[].queue_name": UNMAPPED_QUEUE_REASON,
  "matches[].queue_name": UNMAPPED_QUEUE_REASON,
  "matches[].champion_resolved_id":
    "absent: the captured match row carries champion_id and the joined champion_name; the resolved catalogue id is not in the captured body",
  champion_catalog:
    "absent: the capture's catalogue copy duplicates public/data reference tables and is not served",
  "mastery.rows": "absent: no mastery row exists to serve (status absent)",
});

const PROVENANCE_ROUTES = Object.freeze({
  "GET /players/:id": { served: PROFILE_SERVED, omitted: PROFILE_OMITTED },
  "GET /matches/:id": { served: MATCH_SERVED, omitted: MATCH_OMITTED },
  "GET /players/:id/matches": { served: HISTORY_SERVED, omitted: HISTORY_OMITTED },
  "GET /players/:id/mcts-profile": { served: MCTS_PROFILE_SERVED, omitted: MCTS_PROFILE_OMITTED },
});

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/**
 * Load one checked-in reference table keyed by game id.
 * Contract: reads `public/data` at module load; a missing or malformed file
 * throws instead of serving an id with an invented label. No network access.
 * refs: public/data/paladins-*-reference.json
 * I/O types: `relativePath: string -> Map<number, object>`.
 */
function loadReferenceTable(relativePath) {
  const rows = JSON.parse(readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8"));
  return new Map(rows.map((row) => [Number(row.id), row]));
}

const TALENTS_BY_ID = loadReferenceTable(TALENT_REFERENCE);
const CARDS_BY_ID = loadReferenceTable(CARD_REFERENCE);
const ITEMS_BY_ID = loadReferenceTable(ITEM_REFERENCE);

/**
 * Resolve one reference row for a captured id, rejecting a champion mismatch.
 * Contract: returns null for an unknown id, or when the reference row names a
 * positive championId that contradicts the captured champion_id, so the caller
 * keeps the captured id without a label it cannot prove.
 * refs: public/data/paladins-{talent,card,item}-reference.json
 * I/O types: `table: Map<number, object>, id: number, championId: number -> object | null`.
 */
function referenceEntry(table, id, championId) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const entry = table.get(id);
  if (!entry) return null;
  const entryChampion = Number(entry.championId);
  if (Number.isSafeInteger(championId) && championId > 0
    && Number.isSafeInteger(entryChampion) && entryChampion > 0 && entryChampion !== championId) return null;
  return entry;
}

/**
 * Derive each player's 1-based party badge ordinal for one match.
 * Contract: a badge exists only for a `(task_force, party_id)` group of two or
 * more players, because a badge marks a group, not a party id. Ordinals are
 * assigned across the whole match in order of first appearance (team 1 first,
 * then team 2) and never restart per team, so `1,1,2,2,3,3` is three groups and
 * a solo player carries no ordinal at all. `null`/`0`/missing ids and
 * one-member groups yield no entry. Pure: the captured rows are never mutated
 * or reordered.
 * refs: scoreboard.rs:274-282 (badge loop: only `parties[&key].len() > 1`
 *       groups consume an ordinal, in `groups` first-appearance order),
 *       scoreboard_contract.rs:94 (`party` display field, asserted 0 for every
 *       row of the captured match), scoreboard_1283676580.json:13-22
 * I/O types: `rows: object[] -> Map<number, number>` (player_id -> ordinal).
 */
export function derivePartyOrdinals(rows) {
  const membersByGroup = new Map();
  for (const row of rows) {
    const playerId = positiveInteger(row.player_id);
    const partyId = positiveInteger(row.party_id);
    if (!playerId || !partyId) continue;
    const key = `${String(row.task_force ?? "")}:${partyId}`;
    const members = membersByGroup.get(key) ?? [];
    members.push(playerId);
    membersByGroup.set(key, members);
  }
  const ordinals = new Map();
  let badge = 0;
  for (const members of membersByGroup.values()) {
    if (members.length < 2) continue;
    badge += 1;
    for (const playerId of members) ordinals.set(playerId, badge);
  }
  return ordinals;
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

export function mapProfileEnvelope(envelope) {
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

/** First usable captured talent id: array entry first, scalar as the fallback. */
function capturedTalentId(row) {
  if (Array.isArray(row.talents)) {
    const entry = row.talents.find((talent) => positiveInteger(talent?.talent_id));
    if (entry) return entry.talent_id;
  }
  return row.talent_id;
}

/**
 * Build one fact talent entry, resolving the name and icon from the reference.
 * Contract: the captured id is always kept; an unknown id or a champion
 * mismatch leaves the entry with the id only. A missing captured id yields null
 * so the caller omits the entry instead of writing talent_id 0.
 * refs: public/data/paladins-talent-reference.json, scoreboard_contract.rs:124
 * I/O types: `row: object, championId: number -> { talent_id, talent_name?, icon_url? } | null`.
 */
function factTalent(row, championId) {
  const talentId = positiveInteger(capturedTalentId(row));
  if (!talentId) return null;
  const talent = { talent_id: talentId };
  const entry = referenceEntry(TALENTS_BY_ID, talentId, championId);
  if (!entry) return talent;
  if (typeof entry.name === "string" && entry.name.length) talent.talent_name = entry.name;
  if (typeof entry.iconUrl === "string" && entry.iconUrl.length) talent.icon_url = entry.iconUrl;
  return talent;
}

/**
 * Build the fact card rows, preserving order, multiplicity and level 0.
 * Contract: card_id/card_level are kept verbatim; card_name is added only from
 * a champion-consistent reference row. The original player-level array is not
 * modified.
 * refs: public/data/paladins-card-reference.json, scoreboard_contract.rs:114-120
 * I/O types: `row: object, championId: number -> object[]`.
 */
function factCards(row, championId) {
  if (!Array.isArray(row.cards)) return [];
  return row.cards.map((card) => {
    const tuple = Array.isArray(card);
    const cardId = positiveInteger(tuple ? card[0] : card.card_id);
    const level = tuple ? card[1] : card.card_level;
    const mapped = {};
    if (cardId) mapped.card_id = cardId;
    if (level !== undefined && level !== null && Number.isFinite(Number(level))) mapped.card_level = Number(level);
    const entry = cardId ? referenceEntry(CARDS_BY_ID, cardId, championId) : null;
    if (entry && typeof entry.name === "string" && entry.name.length) mapped.card_name = entry.name;
    return mapped;
  });
}

/**
 * Build the fact item rows, deriving the slot from tuple position.
 * Contract: slot is explicit when captured and otherwise the 1-based tuple
 * position; item_id and item_level (including a genuine 0) are preserved;
 * item_name is added only from a known reference row.
 * refs: public/data/paladins-items-reference.json, scoreboard_contract.rs:125-130
 * I/O types: `row: object -> object[]`.
 */
function factItems(row) {
  if (!Array.isArray(row.items)) return [];
  return row.items.map((item, index) => {
    const tuple = Array.isArray(item);
    const mapped = { slot: tuple ? index + 1 : Number(item.slot ?? index + 1) };
    const itemId = positiveInteger(tuple ? item[0] : item.item_id);
    const level = tuple ? item[1] : item.item_level;
    if (itemId) mapped.item_id = itemId;
    if (level !== undefined && level !== null && Number.isFinite(Number(level))) mapped.item_level = Number(level);
    const entry = itemId ? ITEMS_BY_ID.get(itemId) : null;
    if (entry && typeof entry.name === "string" && entry.name.length) mapped.item_name = entry.name;
    return mapped;
  });
}

/**
 * Project one player's loadout into the matches[].fact.players shape.
 * Contract: the row is resolved by player_id by the caller, so the projection
 * never depends on array position; the player-level arrays stay untouched.
 * refs: scoreboard_contract.rs:90,114-130
 * I/O types: `player: { player_id }, row: object -> { player_id, talents, cards, items }`.
 */
export function factPlayerFor(player, row) {
  const championId = positiveInteger(row.champion_id);
  const talent = factTalent(row, championId);
  return {
    player_id: player.player_id,
    talents: talent ? [talent] : [],
    cards: factCards(row, championId),
    items: factItems(row),
  };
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
    "healing", "gold_earned", "objective_assists", "kda", "time_in_match", "party_id",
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

/**
 * Map one wrapper match envelope into the served detail, deriving party
 * ordinals and projecting the single canonical `fact` loadout block.
 * Contract: players keep capture order; each fact row is resolved by player_id
 * (a duplicate id makes the join ambiguous and throws); `fact` is the only
 * loadout block served, `facts`/`loadouts` stay omitted.
 * refs: scoreboard_contract.rs:74-130, public/data/paladins-*-reference.json
 * I/O types: `envelope: { match, players, bans } -> { matches: [detail], dataStatus, provenance }`.
 */
export function mapMatchEnvelope(envelope) {
  if (!envelope?.match || typeof envelope.match !== "object") throw new Error("wrapper match envelope has no match object");
  if (!Array.isArray(envelope.players)) throw new Error("wrapper match envelope has no players array");
  if (!Array.isArray(envelope.bans)) throw new Error("wrapper match envelope has no bans array");
  const rows = envelope.players;
  const rowsByPlayerId = new Map();
  for (const row of rows) {
    const playerId = positiveInteger(row.player_id);
    if (!playerId) throw new Error("wrapper match row has no valid player id");
    if (rowsByPlayerId.has(playerId)) {
      throw new Error(`duplicate player_id ${playerId} makes the loadout join ambiguous`);
    }
    rowsByPlayerId.set(playerId, row);
  }
  const ordinals = derivePartyOrdinals(rows);
  const players = rows.map((row) => {
    const player = mapMatchPlayer(row);
    const ordinal = ordinals.get(player.player_id);
    if (ordinal !== undefined) player.party = ordinal;
    return player;
  });
  return {
    matches: [{
      match: mapMatchHeader(envelope.match),
      players,
      bans: envelope.bans.map((ban) => ({ ...ban })),
      fact: {
        match_id: positiveInteger(envelope.match.match_id),
        players: players.map((player) => factPlayerFor(player, rowsByPlayerId.get(player.player_id))),
      },
    }],
    dataStatus: { ...DATA_STATUS },
    provenance: { served: MATCH_SERVED, omitted: MATCH_OMITTED },
  };
}

export function mapHistoryEnvelope(envelope) {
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

/**
 * Copy the whitelisted fields of one captured row, preserving genuine zeros,
 * `false` and `null` values exactly as captured. Audit columns and any field the
 * body does not serve are dropped, never defaulted.
 * Contract: presence-based; a field the capture lacks is left out.
 * refs: migrations: 302_mcts_match_history.sql
 * I/O types: `row: object, fields: string[] -> served row`.
 */
function copyCapturedFields(row, fields) {
  const served = {};
  if (!row || typeof row !== "object") return served;
  for (const field of fields) {
    if (Object.hasOwn(row, field)) served[field] = row[field];
  }
  return served;
}

/**
 * One career row: the captured counters plus the `games` sum the champion table
 * reads. Rates stay out — the renderer derives them.
 * refs: public/app/discovery-player-details.js:537-542
 * I/O types: `captured row -> served row`.
 */
function mapCareerRow(row) {
  const served = copyCapturedFields(row, MCTS_CAREER_ROW_FIELDS);
  const wins = served.wins;
  const losses = served.losses;
  if (Number.isSafeInteger(wins) && Number.isSafeInteger(losses)) served.games = wins + losses;
  return served;
}

/**
 * Champion identity only: the id and the joined name. No `xp` and no `level`,
 * because an MCTS-only account has no `player_champions` row to take them from.
 * refs: migrations: 302_mcts_match_history.sql
 * I/O types: `captured champion {id,name} -> {champion_id,champion_name}`.
 */
function mapChampionIdentity(row) {
  const served = {};
  const championId = positiveInteger(row?.champion_id ?? row?.champion_resolved_id ?? row?.id);
  if (championId != null) served.champion_id = championId;
  const name = typeof row?.champion_name === "string" ? row.champion_name : row?.name;
  if (typeof name === "string") served.champion_name = name;
  return served;
}

/**
 * Mastery as captured: status, rows and reason. An absent status is served with
 * its reason so the renderer can say "unavailable" instead of inventing a level.
 * refs: mcts_player_champion (migration 294 body tables)
 * I/O types: `captured mastery -> served mastery`.
 */
function mapMastery(mastery) {
  const served = {};
  if (!mastery || typeof mastery !== "object") return served;
  if (typeof mastery.status === "string") served.status = mastery.status;
  if (Array.isArray(mastery.rows)) served.rows = mastery.rows.map((row) => ({ ...row }));
  if (typeof mastery.reason === "string") served.reason = mastery.reason;
  return served;
}

/**
 * Flatten one captured career dataset into the body the private profile route
 * serves: identity and counts at the root, career rows keyed by
 * (queue_id, champion_id), match rows keyed by match_id, mastery stated.
 * Contract: accepts either the capture shape (`player` nested) or an already
 * flattened upstream body; every value is copied, only `games` is computed.
 * refs: test/fixtures/mcts-champstats-1994750.json; public/app/discovery-player-details.js:22-45
 * I/O types: `capture|upstream body -> served body`.
 */
export function mapMctsProfileEnvelope(payload) {
  const player = payload?.player && typeof payload.player === "object" ? payload.player : payload;
  if (!player || typeof player !== "object") throw new Error("MCTS profile payload has no player row");
  const id = positiveInteger(player.player_id);
  if (id == null) throw new Error("MCTS profile payload has no valid player id");

  const body = {};
  for (const field of MCTS_IDENTITY_FIELDS) {
    if (Object.hasOwn(player, field)) body[field] = player[field];
  }
  const capturedAt = payload.captured_at_utc ?? payload.captured_at ?? payload.metadata?.captured_at_utc;
  if (typeof capturedAt === "string" && capturedAt.length) body.captured_at_utc = capturedAt;
  body.champion_stats = (Array.isArray(payload.champion_stats) ? payload.champion_stats : []).map(mapCareerRow);
  body.champions = (Array.isArray(payload.champions) ? payload.champions : []).map(mapChampionIdentity);
  body.matches = (Array.isArray(payload.matches) ? payload.matches : []).map((row) =>
    copyCapturedFields(row, MCTS_MATCH_ROW_FIELDS));
  body.mastery = mapMastery(payload.mastery);
  if (payload.metadata && typeof payload.metadata === "object") body.metadata = payload.metadata;
  body.provenance = { served: MCTS_PROFILE_SERVED, omitted: MCTS_PROFILE_OMITTED };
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

export function matchEnvelopeFromPayload(payload) {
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

  const mctsProfileMatch = /^\/players\/([1-9]\d{0,11})\/mcts-profile$/.exec(pathname);
  if (mctsProfileMatch) {
    const id = Number(mctsProfileMatch[1]);
    if (!options.upstream) {
      if (id !== MCTS_PROFILE_CAPTURE_ID) {
        sendJson(response, 404, { error: "no captured MCTS profile for this id", captured: MCTS_PROFILE_CAPTURE_ID });
        return;
      }
      sendJson(response, 200, mapMctsProfileEnvelope(MCTS_PROFILE_CAPTURE));
      return;
    }
    const payload = await fetchUpstream(options.upstream, `/players/${id}/mcts-profile`);
    sendJson(response, 200, mapMctsProfileEnvelope(payload));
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
