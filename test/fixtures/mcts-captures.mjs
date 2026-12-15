/**
 * Captured MCTS values used by the local test path.
 *
 * Every value below is transcribed from the read-only capture repo. No value
 * is synthetic and no default is invented here; fields the capture does not
 * carry are simply absent.
 *
 * Provenance of the career dataset (MCTS_PROFILE_CAPTURE below): one read-only
 * capture of the production Postgres tables for private account 1994750,
 * `test/fixtures/mcts-champstats-1994750.json`, sha256
 * 1cd79e887f8b0f3e3fedd3fcd47d8ebd149976f77d24bfca71c88a3ae00b5518, 287101 bytes,
 * byte-identical across two independent sessions. The file is the fixture; the
 * values in it are never edited by hand.
 *
 * Provenance:
 * - match header: tools/mcts_wrapper/rust/tests/scoreboard_contract.rs:74-84
 *   (match_id, map, region, queue_id, duration_seconds, entry_datetime,
 *   winning_task_force, team1_score, team2_score)
 * - queue_name: tools/mcts_wrapper/rust/tests/scoreboard_contract.rs:54
 * - per-player time and source flags: tools/mcts_wrapper/rust/tests/scoreboard_contract.rs:91-95
 * - bans: tools/mcts_wrapper/rust/tests/scoreboard_1283676580.json:3-10
 * - roster: tools/mcts_wrapper/rust/tests/scoreboard_1283676580.json:13-22
 * - profile row: tools/mcts_wrapper/rust/src/api.rs:1004-1009
 *   (PLAYER_ID (9 << 32) | 16706730, NAME "SkyeNo1", PRIVACY_FLAG 0,
 *   LEVEL 33, AVATAR_ITEM_ID 25021, XP_LEVEL 11430666)
 */
import { readFileSync } from "node:fs";

/** Match header asserted by the wrapper scoreboard contract. */
export const MATCH_CAPTURE = {
  match_id: 1283676580,
  map: "Ranked Serpent Beach",
  region: "NA",
  queue_id: 486,
  queue_name: "Ranked Siege",
  duration_seconds: 1026,
  entry_datetime: "2026-12-12T22:05:55Z",
  winning_task_force: 1,
  team1_score: 4,
  team2_score: 3,
  player_time_in_match_seconds: 1035,
};

/**
 * Ten roster rows exactly as captured in the wrapper fixture. The fixture
 * preserves gameplay values but omits user identities and snapshots, so the
 * wrapper contract assigns the stable placeholder ids 100001..100010.
 */
export const ROSTER_CAPTURE = {
  first_player_id: 100001,
  rows: [
    {
      champion_id: 2536,
      champion_name: "Vora",
      task_force: 1,
      party_id: 40445,
      kills: 13,
      deaths: 14,
      assists: 21,
      damage_done_physical: 107879,
      damage_taken: 64259,
      damage_mitigated: 0,
      healing: 0,
      gold_earned: 3971,
      objective_assists: 16,
      kda: 1.68,
      cards: [[25573, 2], [25576, 5], [25579, 2], [25580, 1], [25585, 5]],
      items: [[12010, 2], [11683, 1], [11826, 2], [13229, 0]],
      talent_id: 25572,
    },
    {
      champion_id: 2491,
      champion_name: "Furia",
      task_force: 1,
      party_id: 37252,
      kills: 7,
      deaths: 7,
      assists: 24,
      damage_done_physical: 44055,
      damage_taken: 47092,
      damage_mitigated: 11119,
      healing: 127649,
      gold_earned: 4094,
      objective_assists: 32,
      kda: 2.71,
      cards: [[23339, 3], [23361, 2], [23370, 5], [23371, 3], [23372, 2]],
      items: [[11723, 2]],
      talent_id: 23394,
    },
    {
      champion_id: 2249,
      champion_name: "Kinessa",
      task_force: 1,
      party_id: 0,
      kills: 28,
      deaths: 6,
      assists: 24,
      damage_done_physical: 192018,
      damage_taken: 47634,
      damage_mitigated: 0,
      healing: 0,
      gold_earned: 5408,
      objective_assists: 4,
      kda: 6.67,
      cards: [[11809, 2], [13152, 3], [13155, 4], [13164, 5], [13243, 1]],
      items: [[12010, 1], [13224, 2], [13229, 1], [13235, 2]],
      talent_id: 16456,
    },
    {
      champion_id: 2477,
      champion_name: "Terminus",
      task_force: 1,
      party_id: 0,
      kills: 8,
      deaths: 12,
      assists: 14,
      damage_done_physical: 75689,
      damage_taken: 142541,
      damage_mitigated: 0,
      healing: 0,
      gold_earned: 3981,
      objective_assists: 269,
      kda: 1.25,
      cards: [[19899, 1], [19909, 3], [19913, 5], [19926, 1], [20063, 5]],
      items: [[11826, 2], [13224, 2], [13165, 1]],
      talent_id: 19943,
    },
    {
      champion_id: 2479,
      champion_name: "Khan",
      task_force: 1,
      party_id: 37870,
      kills: 10,
      deaths: 7,
      assists: 30,
      damage_done_physical: 85615,
      damage_taken: 104766,
      damage_mitigated: 51478,
      healing: 7664,
      gold_earned: 4130,
      objective_assists: 72,
      kda: 3.57,
      cards: [[22872, 4], [22874, 4], [22885, 2], [22886, 1], [22887, 4]],
      items: [[13165, 2], [11826, 2], [13229, 1]],
      talent_id: 22890,
    },
    {
      champion_id: 2431,
      champion_name: "Jenos",
      task_force: 2,
      party_id: 40383,
      kills: 2,
      deaths: 7,
      assists: 33,
      damage_done_physical: 12768,
      damage_taken: 44129,
      damage_mitigated: 4095,
      healing: 170311,
      gold_earned: 4360,
      objective_assists: 34,
      kda: 2.64,
      cards: [[19164, 5], [19169, 5], [19173, 1], [19177, 1], [19226, 3]],
      items: [[11723, 2], [33070, 1], [14633, 1]],
      talent_id: 19223,
    },
    {
      champion_id: 2417,
      champion_name: "Lian",
      task_force: 2,
      party_id: 40589,
      kills: 14,
      deaths: 14,
      assists: 23,
      damage_done_physical: 148587,
      damage_taken: 70465,
      damage_mitigated: 0,
      healing: 0,
      gold_earned: 4645,
      objective_assists: 32,
      kda: 1.82,
      cards: [[18765, 2], [18773, 5], [18801, 3], [18805, 1], [18809, 4]],
      items: [[11723, 2], [13071, 1], [12010, 2], [11826, 1]],
      talent_id: 18816,
    },
    {
      champion_id: 2205,
      champion_name: "Androxus",
      task_force: 2,
      party_id: 0,
      kills: 21,
      deaths: 15,
      assists: 5,
      damage_done_physical: 89529,
      damage_taken: 67625,
      damage_mitigated: 0,
      healing: 0,
      gold_earned: 4281,
      objective_assists: 14,
      kda: 1.57,
      cards: [[13290, 2], [13291, 2], [13293, 5], [13319, 4], [14216, 2]],
      items: [[12010, 2], [11646, 1], [11683, 2], [13071, 1]],
      talent_id: 19292,
    },
    {
      champion_id: 2538,
      champion_name: "Yagorath",
      task_force: 2,
      party_id: 33391,
      kills: 6,
      deaths: 16,
      assists: 15,
      damage_done_physical: 74868,
      damage_taken: 174065,
      damage_mitigated: 0,
      healing: 4259,
      gold_earned: 3794,
      objective_assists: 69,
      kda: 0.84,
      cards: [[26683, 4], [26686, 4], [26694, 2], [26695, 1], [26696, 4]],
      items: [[13229, 1], [33070, 1], [13224, 1], [33082, 1]],
      talent_id: 26699,
    },
    {
      champion_id: 2348,
      champion_name: "Inara",
      task_force: 2,
      party_id: 40497,
      kills: 7,
      deaths: 14,
      assists: 12,
      damage_done_physical: 80540,
      damage_taken: 139372,
      damage_mitigated: 38444,
      healing: 0,
      gold_earned: 4293,
      objective_assists: 342,
      kda: 0.93,
      cards: [[16612, 5], [16620, 1], [16624, 5], [16658, 3], [16662, 1]],
      items: [[13229, 2], [11723, 1], [11826, 2]],
      talent_id: 16601,
    },
  ],
};

/** Eight bans exactly as captured; match_id is part of the wrapper fixture. */
export const BAN_CAPTURE = [
  { ban_slot: 1, match_id: 1283676580, champion_id: 2071, champion_name: "Fernando" },
  { ban_slot: 2, match_id: 1283676580, champion_id: 2288, champion_name: "Makoa" },
  { ban_slot: 3, match_id: 1283676580, champion_id: 2541, champion_name: "Vatu" },
  { ban_slot: 4, match_id: 1283676580, champion_id: 2092, champion_name: "Cassie" },
  { ban_slot: 5, match_id: 1283676580, champion_id: 2420, champion_name: "Zhin" },
  { ban_slot: 6, match_id: 1283676580, champion_id: 2533, champion_name: "Corvus" },
  { ban_slot: 7, match_id: 1283676580, champion_id: 2147, champion_name: "Buck" },
  { ban_slot: 8, match_id: 1283676580, champion_id: 2267, champion_name: "Ying" },
];

/**
 * Profile fields captured by the packed-profile fixture. The wire row stores
 * PLAYER_ID as (9 << 32) | 16706730; the served public envelope carries the
 * low 32 bits, as asserted by LIVE_PID at api.rs:626.
 */
export const PROFILE_CAPTURE = {
  player_id: 16706730,
  name: "SkyeNo1",
  privacy_flag: 0,
  level: 33,
  avatar_item_id: 25021,
  xp_level: 11430666,
};

/**
 * Career dataset captured for private account 1994750 (`privacy_flag = 1`,
 * `source = mcts`). The JSON file is the authority: it is read once at module
 * load and never rewritten, so a served value can only come from the capture.
 * refs: test/fixtures/mcts-champstats-1994750.json (sha256 below)
 * I/O types: `JSON file -> { metadata, player, champion_stats, champions, matches, champion_catalog, mastery }`.
 */
export const MCTS_PROFILE_CAPTURE = JSON.parse(
  readFileSync(new URL("./mcts-champstats-1994750.json", import.meta.url), "utf8"),
);

/** Player id the career capture was taken for. */
export const MCTS_PROFILE_CAPTURE_ID = MCTS_PROFILE_CAPTURE.player.player_id;

/** sha256 of the checked-in capture file, recorded so a substitution is visible. */
export const MCTS_PROFILE_CAPTURE_SHA256 = "1cd79e887f8b0f3e3fedd3fcd47d8ebd149976f77d24bfca71c88a3ae00b5518";
