# MCTS-only frontend test path

## Canonical sources

This document records how the test path realises the wiki contract; it defines no new mapping. The authority is the wiki,
cited here rather than restated:

- `paladinscat-wiki/documents/04-game-data/queue-ids.md` is the canonical queue-ID registry, 74 entries, "open-ended and
  non-exhaustive — do not hardcode a total count" (`:24`, `:43`). Its taxonomy table (`:28-34`: Ranked Siege `486` only,
  Siege casual `424`, TDM `469`, Onslaught `452`, Special) is the taxonomy the scope bar implements. Authority for queue
  names and scopes.
- `paladinscat-wiki/documents/06-reference/routes/mcts-private-player-history.md` §"Rendering contract — private profile
  page" (`:220`), rules `:224-228`, is the authority for behaviour: queue ids resolved through that registry with the
  frontend copy `PRIVATE_QUEUES` and ids absent from the registry rendered `Queue #<id>` with no guessed name (`:224`); the
  `?scope=` segment offered only for scopes present (`:225`); `mcts_player_champion_stats` unique on
  `(player_id, queue_id, champion_id)` so a champion appears at most once per scope (`:226`); a `Queues` breakdown table on
  Stats and inside Champion Stats (`:227`); win rate always recomputed (`:228`). The level curve sits at `:53`.
- `paladinscat-wiki/documents/06-reference/routes/mcts-player-profile.md:121-126` is the `DATA_SET` table mapping plus the
  inherited rule "counters verbatim; rates derived at read time (`games`, `win_rate`, `kda` in route SQL)".

Every number below measures the captured fixture and serves as evidence for that contract, not as a replacement for it.

## Start and run

Fixture API: `node scripts/mcts-test-api.mjs` binds `127.0.0.1:${MCTS_TEST_API_PORT:-3310}`.
Second dev server: `NEXT_SERVER_API_URL=http://127.0.0.1:3310 NEXT_DIST_DIR=.next-mcts` plus `npx next dev --hostname 127.0.0.1 --port 3110`.
Playwright config starts both servers; standalone run: `npx playwright test -c test/mcts-test-path.config.ts`.
Unit test: `node --experimental-strip-types --test scripts/mcts-test-api.test.mjs`.
The config clears `AI_AGENT` so Next does not stop for its agent upgrade nudge, and enables watcher polling because the repo sits on a network share.
The config uses `PLAYWRIGHT_CHANNEL` when set; otherwise it launches installed Chrome because no Playwright Chromium download exists on this host.
Next dev registers `.next-mcts` in `next-env.d.ts` and `tsconfig.json`; restore those two tracked files after a run to keep the worktree unchanged.
On Windows, check ports `3310` and `3110` after a Playwright run and terminate any surviving node child process.
Render path: the two pages are the shell views rendered by `public/app/discovery-player-details.js` (profile) and `public/app/discovery-scoreboard.js` (match, which joins `matches[].fact.players[]` by stringified `player_id` and draws the party badge and talent link); the React match-detail surface is not on this path.

## Relay lane (dev-only live data)

`scripts/mcts-relay-lane.mjs` maps ten operations from the VPS relay's single `POST /v1/call` operation
surface, so a local `next dev` reads live MCTS data through `NEXT_SERVER_API_URL` with no bespoke fetch in any React
component. In development the launcher sets `PALADINSCAT_MCTS_PREVIEW=1`. Only that shell
enables the MCTS-first player, chart and match views. They work independently of the Hi-Rez status gate.
The ordinary dev launcher and production use the existing API routes. `local/api-before-mcts-feb95c7e`
marks the prior committed API state. Preserve uncommitted files separately.
The live lane shares catalogue lookups with the fixture mapper and constructs the full fact mirror in
`scripts/mcts-live-data.mjs`. The five catalogue and
activity routes serve the relay envelope the wrapper produced, after the lane re-checks its marks and collection
counts, because no shipped consumer shape exists for them yet.

| Env var | Default | Meaning |
| --- | --- | --- |
| `MCTS_RELAY_URL` | `http://100.121.67.9:3015` | Relay base URL; an unparseable value stops the lane at start |
| `MCTS_PREVIEW_API_URL` | unset | Optional private PaladinsCat backend API base URL from the runtime topology. Set in the launcher environment before starting the lane. |
| `PORT` | `3311` | Loopback port the lane binds |

```
npm run dev:mcts-live      # lane on 127.0.0.1:3311 + next dev on 127.0.0.1:3110, dist dir .next-mcts-live
npm run test:mcts-live     # both suites named below
```

`node scripts/mcts-relay-lane.mjs` alone starts just the lane. `npm run dev:mcts-live` refuses to start unless the
app port `3110` and the fixture lane's port `3310` are free, reuses an occupied `3311` only when it answers `/health`
as this lane, and waits for that readiness answer before spawning `next dev` with
`NEXT_SERVER_API_URL=http://127.0.0.1:3311` and `NEXT_DIST_DIR=.next-mcts-live`. The fixture lane on `3310` is never
started or selected in live mode.

With `MCTS_PREVIEW_API_URL` set, the dashboard can read `/system/hirez-status`, `/stats/presence`,
`/matches/overview`, `/players/overview` and local-index search at `/search/universal`. Only GETs are forwarded,
with no browser credentials. Status comes from the backend. Profile, history, career and match detail still use
the live relay regardless of that status. A failed relay read never falls through to the backend.

The lane binds `127.0.0.1` only and logs the resolved relay URL and port on start. It is **dev-only and
unauthenticated on loopback**: it adds no authentication of its own, so it must never be bound to a non-loopback
interface, and the relay it reads stays on the tailnet interface — the relay is never exposed publicly.

| Route | Relay operation | Served |
| --- | --- | --- |
| `GET /health` | `GET /health` | `200 {status:"ok", source:"mcts-relay", relay, lines:{mcts:{state, healthy, stopReason, activeIdentities}}, relayHealth}` only when the relay answers and its MCTS line is healthy; otherwise `503 {status:"unavailable", reason:"relay-unreachable"\|"mcts-unhealthy", lines, relayHealth}` — never a configuration check dressed as readiness |
| `GET /players/:id` | `mcts.player.profile` | Verified public identity, optional level and avatar, `observed_at` and session `match_metrics`. Private or missing player returns 404 with a reason. No private fallback. |
| `GET /players/:id/mcts-profile` | `mcts.player.champions` | Public career, champion and queue dictionary, match index and mastery availability. A missing career returns 502. The live lane checks the public identity before serving any section. |
| `GET /players/:id/matches` | `mcts.player.matches` | **a bare** marked history array (`[{source:"mcts", stats_eligible:false, authoritative:false, player_id, match_id, …}]`) in the archive column allowlist, sliced from one window by `limit` (default `25`, max `50`) and `offset`, with `x-mcts-coverage: window`, `x-mcts-row-count` and `x-mcts-window-count`. A window that changes under an in-progress traversal is `409 {reason:"source_changed_mid_traversal"}` instead of a silent skip |
| `GET /matches/:id` | `mcts.match.detail` | One marked match and exact fact mirror, ten balanced roster slots, explicit bans and masked identities. A 502 may include the requested public player's personal summary after ownership and history checks. |
| `GET /players/:id/loadouts` | `mcts.player.loadouts` | Saved decks and known card data. Inventory is excluded. |
| `GET /archive/players/:id/matches` | `mcts.player.matches` | Previously observed public events outside the current window, newest first. |
| `GET /catalog/profile-classes` | `mcts.catalog.profileClasses` | the wrapper's own envelope, re-checked before it is served: `{source:"mcts", stats_eligible:false, authoritative:false, class_count, classes:[{profile_id, class_name, class_msg_id, desc_msg_id}]}`, `x-mcts-coverage: catalog`. The reply is `502 {errorCode:"RELAY_BAD_RESULT"}` when a mark is missing, `classes` is not an array, `class_count` disagrees with the row count, or a `profile_id` is absent, non-positive or repeated |
| `GET /catalog/profile-class-voice-packs` | `mcts.catalog.voicePacks` | the same gate over `{voice_pack_count, voice_packs:[{item_id, item_type_value_id, item_subtype_value_id, quality_value_id, icon_id, name_msg_id, desc_msg_id, required_level, use_leveling_flag, obtainability_value_id}]}`, keyed by `item_id`, `x-mcts-coverage: catalog` |
| `GET /esports/matchups` | `mcts.esports.matchups` | the same gate over `{event_count, events[…], matchup_count, matchups[…], team_count, teams}`, keyed by `esports_event_id` and `esports_matchup_id`; `teams` is empty and `team_count` is `0` by contract, `x-mcts-coverage: esports` |
| `GET /activities/full` | `mcts.activities.full` | the same gate over `{activity_count, activities[…], goal_group_count, goal_groups[…]}`, keyed by `activity_id` and `activity_goal_group_id`, `x-mcts-coverage: activities` |
| `GET /players/:id/activities` | `mcts.player.activities` | the same gate plus an identity check: a reply whose `player_id` is not the requested id is `502` rather than another player's goals, `x-mcts-coverage: activities`. The operation is callable but evidence-limited — the only archived transaction is an upstream failure marker, so the relay's `502 {errorCode:"RELAY_OPERATION_FAILED", error:"failure-marked reply"}` is passed through and never turned into an empty goal list |
| `GET /auth/me` | none | `401 {error:"not authenticated"}` |
| `GET /_mcts/provenance` | none | `{source, operation, requestId, retrievedAt, cached, coverage}` for the last read — no account ids, tokens or payload bodies |

A single relay reply is a **bounded window** and no paging exists in the wire format, so the history route says
`x-mcts-coverage: window` and nothing here claims full history.

Relay error mapping, with the operation named in every error body: `VALIDATION_ERROR` → `400`,
`RELAY_OPERATION_FAILED` → `502`, `RELAY_NOT_READY` → `503`, an unrecognised code → `502`, and a network failure or
the 15 s per-call timeout → `504` carrying the underlying reason. A route id is validated before any relay call
(`0`, a negative, a non-numeric or a padded id is a `400` naming the offending value).

Reads go through a memory-only positive cache: 15 s TTL, keyed by operation + its validated argument array (empty
for the no-argument catalogue and activity reads) + source generation, one upstream read in flight at a time,
identical concurrent reads coalesced, bounded entry count, and
`Cache-Control: no-store` to the browser. Errors, privacy refusals and malformed results are never cached; there is
no prefetch, no polling, no retry and no stale-on-error, and a confirmed transport failure clears the generation.
Relay failures keep their live error. A failed call never substitutes a comparison record.
On the public player page the client repeats the identity read once only for the relay's exact
HTTP 502 `mcts.player.profile` / `RELAY_OPERATION_FAILED` / `player mismatch` refusal. It validates
the response again. Private players, wrong returned IDs and other failures do not qualify.

### Local history and optional controls

The dev launcher stores projected history in `MCTS_HISTORY_FILE` (default `.next-mcts-live/mcts-history.sqlite`).
This SQLite file is local and separate from the short-lived request cache. Rows are keyed by relay, player and
match. A privacy refusal clears that player's observations. Older history requires the public identity and
a successful current window. The charts join public counters from matches the viewer opened with a player link.
Only matching player, match, champion, queue, team and duration are eligible. Missing metrics stay unavailable.

Set these variables before starting `npm run dev:mcts-live` to enable explicit local controls. Neither file
is bundled or fetched automatically.

- `MCTS_REFERENCE_CAREER_FILE` points to WatchCat's decoded `data/paladins-8.1/probe/response_corpus/REQUEST_HISTORY_AGGREGATE.json`.
  Open `/players/13874728/champions?reference=capture&queue=486`. The first complete response carries 41 rows.
  The lane checks its identity against the public profile and keeps the capture out of live history.
- `MCTS_REFERENCE_MATCH_FILE` points to the public deferred `match` JSON object from
  [Tempest Stats](https://stats.lowrezstudio.com/matches/1283468576). Open
  `/matches/1283468576?reference=tempest`. This is a website projection. It supplies no proof of the
  underlying MCTS response. Shop tiers convert to zero-based levels once. The displayed Siege score follows
  `scoreboard.rs`. Existing guest, account and verified visibility applies.

Run `npm run test:mcts-live` for the loopback adapter, launcher and DOM/React consumer suites. The two real
capture cases run when their corresponding file is configured. All other cases run without external network.

## Captured data

Match: `1283676580`, `Ranked Serpent Beach`, `NA`, queue `486` `Ranked Siege`, duration `1026`, entry `2026-12-12T22:05:55Z`, winner team `1`, score `4` to `3`, ten players, eight bans.
Profile: `16706730`, `SkyeNo1`, level `33`, avatar item `25021`.
Sources: `Z:/NABI/Project/PaladinsCat-WatchCat/tools/mcts_wrapper/rust/tests/scoreboard_contract.rs:74-95,113-130`, `scoreboard_1283676580.json:3-22`, `tools/mcts_wrapper/rust/src/api.rs:626,701-705,1004-1009`.
Reference enrichment reads the checked-in `public/data/paladins-talent-reference.json`, `paladins-card-reference.json` and `paladins-items-reference.json` by captured id at serve time; no network call and no hardcoded name table.
The fixture values live in `test/fixtures/mcts-captures.mjs`; no synthetic values or defaults are present.
An uncaptured player or match id returns `404` with the captured id in `captured`.

## Routes

| Route | Response |
| --- | --- |
| `GET /health` | `{status:"ok", source:"mcts-fixture"}`; `mcts-live` when `MCTS_TEST_API_UPSTREAM` is set |
| `GET /players/:id` | Frontend `PlayerResponse` from one wrapper-envelope mapper; uncaptured id `404` |
| `GET /matches/:id` | `{matches:[detail], dataStatus, provenance}`; `detail` carries match, ten players, eight bans and one `fact` loadout block; uncaptured id `404` |
| `GET /players/:id/matches` | Typed empty history: `row_count:0`, `rows:[]`, `unavailable_reason` |
| `GET /players/:id/mcts-profile` | Private career body for `1994750`: identity at the root, `champion_stats[]`, `champions[]`, `matches[]`, `mastery`, `captured_at_utc`, `metadata`, `provenance`; any other id `404` with `captured:1994750` |
| `GET /auth/me` | `401 {error:"not authenticated"}`; the SPA match loader treats `401` as guest and fails the view on `404` |
| `GET /_mcts/provenance` | Full served and omitted field maps for the four data routes |

The private page needs the pair of behaviours, not just the new route: `profile(id)` in
`public/app/discovery-player-details.js:22-45` requests `/players/{id}` first and only on HTTP `404` falls back to
`/players/{id}/mcts-profile`, building `{raw:{mcts}, player:{id, name, mcts:true}, mcts}`. So `GET /players/1994750` stays
`404` (the public API cannot serve a private account) and `GET /players/16706730` stays `200`.

Live mode: `MCTS_TEST_API_UPSTREAM=http://172.16.7.2:8099` makes the same four data routes call upstream and pass the wrapper
envelope through the same mappers; `/auth/me` stays guest.

## Field map: profile

Three states only: `mapped` (copied from the capture), `derived` (computed from capture values by the named rule), `absent` (the capture carries no such field, so the key is not served).

| Field | State | Source or rule |
| --- | --- | --- |
| `player.id` | mapped | `api.rs:1004` |
| `player.name` | mapped | `api.rs:1005` |
| `player.level` | mapped | `api.rs:1007` |
| `player.avatar_id` | derived | `api.rs:1008` `AVATAR_ITEM_ID`, normalized by `avatarItemId` (`scripts/mcts-test-api.mjs:309`): a positive integer is kept, an avatar URL yields its trailing id; the captured `25021` is served unchanged |
| `dataStatus.provisional` | mapped | `api.rs:701` |
| `dataStatus.source` | mapped | `api.rs:703` |
| `dataStatus.stats_eligible` | mapped | `api.rs:704` |
| `dataStatus.authoritative` | mapped | `api.rs:705` |

Absent groups and reasons; nothing below is zero-filled. Unless a reason says otherwise, `api.rs:1004-1009` carries no such field.

| Absent group | Fields | Reason |
| --- | --- | --- |
| Competitive / KBM | `kbm_name`, `kbm_points`, `kbm_tier`, `kbm_season`, `kbm_wins`, `kbm_losses`, `kbm_rank`, `kbm_leaves`, `kbm_trend`, `kbm_prev_rank` | Captured `PLAYER_INFO_UPDATE` row carries no competitive data; zero-filling would fabricate rank |
| Account totals | `wins`, `losses`, `leaves`, `mastery_level`, `minutes_played`, `hours_played`, `total_achievements`, `total_matches`, `total_wins`, `total_losses` | MCTS captures no account totals |
| Derived rates | `avg_egpm`, `avg_dpm`, `avg_hpm`, `avg_shpm`, `avg_spm` | Derived, not captured |
| PaladinsCat verdicts | `cheater`, `exploiter`, `dropper`, `afk_wintrade`, `alt_account`, `boosted`, `verified`, `sus_count`, `weirdo_count`, `hall_of_fame_count`, `custom_tag`, `custom_tag_color`, `name_anomaly_reason` | PaladinsCat moderation or quality data, not MCTS |
| Capture gates | `privacy_flag`, `xp_level` | Capture gates or provenance, not public profile fields |
| Row metadata | `region`, `platform`, `platform_name`, `avatar_url`, `title`, `loading_frame`, `created_datetime`, `last_login_datetime`, `personal_status_message`, `last_seen`, `first_seen`, `hirez_profile_refreshed_at` | Captured row carries no such field, or only an avatar id |
| Backend state | `profileRefresh`, `statusRefresh`, `refreshQuota`, `presence`, `access` | Scheduler, presence or policy state, not MCTS data |
| Rating rows | `queueRatings`, `championRatings` | No captured rating rows |

## Field map: match

| Field | State | Source or rule |
| --- | --- | --- |
| `match.match_id`, `map`, `region`, `queue_id`, `queue_name`, `duration_seconds`, `entry_datetime`, `winning_task_force`, `team1_score`, `team2_score` | mapped | `scoreboard_contract.rs:74-84` |
| `match.is_ranked` | derived | `mapMatchHeader` (`scripts/mcts-test-api.mjs:351`) sets `true` for captured `queue_id` `486` = `Ranked Siege` (`scoreboard_contract.rs:77`; frontend taxonomy `lib/api-client.ts:2041`) |
| `players[].player_id`, `source`, `stats_eligible`, `time_in_match`, `win_status` | mapped | `scoreboard_contract.rs:90-95` |
| `players[].champion_id`, `champion_name`, `task_force`, `party_id`, `kills`, `deaths`, `assists`, `damage_done_physical`, `damage_taken`, `damage_mitigated`, `healing`, `gold_earned`, `objective_assists`, `kda`, `cards`, `items`, `talent_id` | mapped | `scoreboard_1283676580.json:13-22`, shapes `scoreboard_contract.rs:114-130` |
| `players[].healing_self` | mapped (`null`) | `scoreboard_contract.rs:113` — explicit null, never zero |
| `players[].talents[].talent_id` | mapped | mirrors the captured `talent_id` (`scoreboard_contract.rs:124`) |
| `players[].party` | derived | `derivePartyOrdinals` (`scripts/mcts-test-api.mjs:478`, applied at `:709-713`): a badge exists only for a `(task_force, party_id)` group of **two or more** players, and its 1-based ordinal is assigned across the whole match in first-appearance order (team 1, then team 2), never restarted per team — the same rule the wrapper applies (`scoreboard.rs:274-282`, contract `scoreboard_contract.rs:94` asserts `party` `0` for every row of the captured match, roster `scoreboard_1283676580.json:13-22`). Solo players, `null`/`0`/missing ids and one-member groups yield no field, so a match with no repeated party id carries no badge at all. `party_id` stays verbatim and the roster order is untouched |
| `bans[].ban_slot`, `match_id`, `champion_id`, `champion_name` | mapped | `scoreboard_1283676580.json:3-10` |
| `dataStatus.*` | mapped | `api.rs:701-705` |
| `fact.match_id` | mapped | `scoreboard_contract.rs:74` |
| `fact.players[].player_id` | mapped | `scoreboard_contract.rs:90`; every fact row is joined to its scoreboard row by `player_id`, never by array position (`scripts/mcts-test-api.mjs:520-533`), and a duplicate captured id throws instead of guessing |
| `fact.players[].talents[0].talent_id` | mapped | captured `talents[0].talent_id`, with the scalar `talent_id` as fallback (`scoreboard_contract.rs:124`); no captured id omits the entry, never `0` |
| `fact.players[].talents[0].talent_name`, `icon_url` | derived | `public/data/paladins-talent-reference.json` entry `name`/`iconUrl` looked up by the captured talent id and accepted only while `entry.championId` equals the captured `champion_id`; an unknown or champion-inconsistent id keeps the id and drops the label |
| `fact.players[].cards[].card_id`, `card_level` | mapped | `scoreboard_contract.rs:114-120`; order, multiplicity and a genuine level `0` are preserved |
| `fact.players[].cards[].card_name` | derived | `public/data/paladins-card-reference.json` entry `name` by captured card id, with the same champion check |
| `fact.players[].items[].item_id`, `item_level` | mapped | `scoreboard_contract.rs:125-130`; level `0` preserved |
| `fact.players[].items[].slot` | derived | the explicit captured `slot`, otherwise the 1-based tuple position in the captured array |
| `fact.players[].items[].item_name` | derived | `public/data/paladins-items-reference.json` entry `name` by captured item id |

`fact` is the only loadout block served; the captured player-level `cards`, `items` and `talent_id` arrays are left untouched beside it.

Absent groups and reasons:

| Absent group | Fields | Reason |
| --- | --- | --- |
| Backend match verdicts | `match.recovered`, `match.broken`, `match.private`, `match.limited`, `match.limited_reason`, `match.stats_scope`, `match.participant_model`, `match.is_custom` | Storage, recovery, queue or visibility verdicts no MCTS field carries |
| Player identities | `players[].player_name`, `players[].profile_snapshot` | The capture fixture intentionally omits identities and snapshots; the roster renders `Unknown` rather than a fabricated name |
| Player metadata | `account_level`, `mastery_level`, `platform`, `region`, `tier`, `league_tier`, `league_points`, `league_wins`, `league_losses` | Captured match row carries none |
| Damage detail | `damage_done_magical`, `damage_done_in_hand`, `damage_breakdown_available` | Fixture records physical damage only, so the weapon/non-weapon split is absent |
| Derived rates | `damage_per_minute`, `gold_per_minute`, `egpm`, `mitigation_per_minute`, `healing_per_minute`, `healing_self_per_minute`, `afk_rate` | Derived, not captured; the client derives credits per minute |
| Absent counters | `healing_bot`, `healing_player_self`, `camps_cleared`, `structure_damage`, `wards_placed`, `towers_destroyed`, `distance_traveled`, `multi_kill_max`, `killing_spree`, `kills_first_blood`, `kills_double`, `kills_triple`, `kills_quadra`, `kills_penta`, `final_match_level` | Capture fixture carries none |
| Loadout duplicates and access | `facts`, `loadouts`, `snapshots`, `rating_snapshots`, `ratingSnapshots`, `access` | The capture carries one loadout per player, already served as `fact`; duplicating it into `facts`/`loadouts` would double the same rows, and no snapshot or access block exists |

## Private career profile: player 1994750

### Capture

File: `test/fixtures/mcts-champstats-1994750.json`, 287101 bytes,
sha256 `1cd79e887f8b0f3e3fedd3fcd47d8ebd149976f77d24bfca71c88a3ae00b5518`, byte-identical across two independent read-only
sessions (`metadata.determinism` in the file). The fixture is the capture; no value in it is edited by hand and the sha is
asserted by the unit test, so a substitution cannot pass silently.
`metadata.captured_at_utc` = `2026-12-15T19:36:55.878746Z`; source tables `mcts_player`, `mcts_player_champion_stats`,
`mcts_player_match`, `champions`, `player_champions`; migrations `290_mcts_player_identity.sql`,
`302_mcts_match_history.sql`; `metadata.identity_omitted_columns` = `portal_user_id`, `payload_sha256` (sensitive, never served).
Selection (`metadata.selection_reason`): `privacy_flag = 1`, ranked `486` and casual `424` present, 17 further named queues, 56
champions in more than one queue, 4 imported matches, highest `SUM(wins+losses) = 19024` among 23 qualifying accounts.
Totals served from it: 261 career rows, 59 champions, 4 matches, 19 distinct queue ids.

### What the renderer does with the body

`renderMctsProfile` (`public/app/discovery-player-details.js:117173`) renders three tabs `['', 'matches', 'champions']` from
this one body and nothing else: `privateMatches(data)` reads `data.matches` keyed by `match_id` and sorted `entry_datetime`
desc, `privateChampions(data, matches, scope)` reads `data.champion_stats`, `privateScopes(data, matches)` builds the mode tab
bar from the queue ids present, and mastery comes from `data.champions[].xp`.

| Served block | Renderer surface |
| --- | --- |
| identity at the root | hero: `name`/`gamer_tag`, `Source: MCTS`, `Private account` tag, account level from `xp_level` |
| `champion_stats[]` grouped by `queue_id` | mode tab bar (`All queues` + one tab per scope present) and the `Queues` panel |
| `champion_stats[]` rows of the active scope | `Champion stats` table: champion, games, wins, losses, win rate, K/D/A, KDA |
| `champions[]` | mastery join only (`level`); absent means no `Level` column at all |
| `matches[]` | `matches` tab: date, queue, champion, result, K/D/A, duration |
| `mastery` | none — served so the absence is stated rather than inferred |

### Served structure

```
{ player_id, mcts_player_id, name, gamer_tag, privacy_flag, is_private, status, xp_level, source,
  first_seen_at, last_observed_at,          # mcts_player identity, at the root, not nested
  captured_at_utc,                          # metadata.captured_at_utc
  champion_stats: [ { queue_id, champion_id, champion_resolved_id, champion_name, <33 counters>, games } ],
  champions:      [ { champion_id, champion_name } ],
  matches:        [ { match_id, queue_id, champion_id, champion_name, task_force, win, kills, deaths,
                      assists, level, duration_seconds, entry_datetime, character_stats_log_id,
                      paladinscat_match, private_player_id } ],
  mastery:        { status: "absent", rows: [], reason: "account is MCTS-only; no player_champions row" },
  metadata, provenance: { served, omitted } }
```

### Field map: career rows

Three states only: `mapped` (copied from the capture), `derived` (computed from capture values by the named rule), `absent`
(no such field exists, so the key is not served). 70 served provenance entries and 19 omitted entries; a walker test requires
every non-null served leaf outside `metadata` to be explained and forbids a path that is both served and omitted.

| Field | State | Source or rule |
| --- | --- | --- |
| `queue_id`, `champion_id`, `champion_resolved_id` | mapped | `mcts_player_champion_stats` (migration 302); the key is `(queue_id, champion_id)` |
| `champion_name` | derived | `champions:name where champions:id = COALESCE(champion_resolved_id, champion_id)`; resolved for 261/261 rows, never a hardcoded table |
| `wins`, `losses`, `kills`, `deaths`, `assists`, `minion_kills`, `building_kills`, `camps_cleared`, `distance_traveled` | mapped | `mcts_player_champion_stats` columns of the same name |
| `accolade_hold_the_line`, `accolade_no_scope`, `accolade_obj_steal`, `accolade_revenge`, `accolade_tower_dive` | mapped | same table, `accolade_*` columns |
| `kills_single`, `kills_double`, `kills_triple`, `kills_quadra`, `kills_penta`, `kills_first_blood`, `kills_fire_giant`, `kills_gold_fury`, `kills_phoenix`, `kills_siege_juggernaut`, `kills_wild_juggernaut`, `kills_bull_king` | mapped | same table, `kills_*` columns |
| `spree_killing`, `spree_rampage`, `spree_unstoppable`, `spree_godlike`, `spree_immortal`, `spree_divine`, `spree_shutdown` | mapped | same table, `spree_*` columns |
| `games` | derived | `wins + losses`; see the deviation note below |
| `win_rate` | absent (derived by the renderer) | `wins / (wins + losses)`, computed by `recordWinRate` in the renderer; no stored or served rate |
| `kda` | absent (derived by the renderer) | `(kills + assists/2) / max(deaths,1)`, `privateKda`; see the divergence note |
| `queue_name` | absent | No label exists for the 7 ids absent from the canonical registry (below); every other name comes from `PRIVATE_QUEUES`, never from the body |
| `champions[].xp`, `champions[].level` | absent | No `player_champions` row exists for an MCTS-only account; mastery must read as unavailable, never `0` |
| `matches[].champion_resolved_id` | absent | Not in the captured match body (see `mcts_player_match.champion_id` + the joined name) |
| `champion_catalog` | absent | The capture's catalogue copy duplicates `public/data` reference tables |

Genuine zeros are data, not absences: 22 of the 33 captured counters are `0` in all 261 rows (`building_kills`,
`camps_cleared`, `distance_traveled`, all five `accolade_*`, `kills_single` … `kills_first_blood`, `kills_phoenix`, all seven
`spree_*`), and each is served as `0`. Captured uint32 wrap-arounds are served as captured, e.g. Androxus/452
`kills_wild_juggernaut = 4294966766` — never "cleaned up", because correcting it would be fabrication.

### Queue taxonomy: 12 registry-named, 7 registry-absent

`privateQueueInfo` (`:505`) reads `PRIVATE_QUEUES` only and ignores any served name; an unknown id becomes `Queue #<id>` with
scope `special`.

| Group | Queue ids | Rows | Games |
| --- | --- | --- | --- |
| ranked | `486` `Ranked Siege` | 27 | 57 |
| casual | `424` `Casual Siege` | 58 | 12254 |
| onslaught | `452` `Casual Onslaught` | 56 | 4348 |
| tdm | `469` `Team Deathmatch` | 55 | 2267 |
| special (named) | `423`, `430`, `431`, `433`, `458`, `480`, `10332`, `10362` | 15 | 15 |
| special (registry-absent) | `481` (13), `10279` (17), `10325` (14), `10336` (3), `10307`, `10342`, `10343` (1 each) | 50 | 50 |

That is 19 distinct queue ids: 12 named by `PRIVATE_QUEUES` (211 rows) and 7 absent from the canonical registry (50 rows).
The 7 registry-absent ids are the documented fallback — they render as `Queue #481` … `Queue #10343` under the `Special` tab,
with every one of their 50 rows preserved. No name is invented for them, and no `queue_name` is served on any row for that
reason.

### Mastery and the matches tab

`mastery` is served exactly as captured: `status: "absent"`, `rows: []`, reason `account is MCTS-only; no player_champions
row`. `champions[]` therefore carries identity only, `privateChampionStats` finds no `xp` for any champion and omits the
`Level` column entirely — the page says nothing rather than `0`, and no level is inferred from the 4 imported matches.

The 4 imported match rows are served verbatim: `1283333317` (424 Zhin), `1283284068` (424 Zhin), `1283283871` (486 Terminus,
win), `1282973760` (424 Terminus), all with `paladinscat_match: false`, `private_player_id: null` and `level: 0` as genuine
captured values. Queue attribution on the tab comes from the same `PRIVATE_QUEUES` lookup, so these rows read
`Casual Siege` / `Ranked Siege`.

### Two derived-value notes

`games` is the one counter the body computes. The renderer's champion table sums `row.games`
(`discovery-player-details.js:537-542`) and its per-champion `winRate` is `recordWinRate(row.wins, row.games, null)`, so a
body without `games` renders `0` games and a blank win rate for all 59 champions. The serving rule is therefore
`games = wins + losses`, exactly the accumulation the production route performs in SQL
(`paladinscat-backend/src/backend-rust/src/routes/players/mcts_profile.rs:106-108`: "Rates are derived here, at read time, and
never stored"). This is the one place where the career body departs from "raw counters only": it makes `games` explicit and
declares it in provenance as `derived:`. `win_rate` and `kda` stay unserved.

KDA is genuinely two formulas. The private path uses `privateKda` (`:500`) = `(kills + assists/2) / max(deaths,1)` and
`privateKdaText` prefers a served `row.kda` when present; the production backend serves a full-assist KDA
(`mcts_profile.rs:106`). Serving `kda` here would silently replace the half-assist value the private path is supposed to
show, so the body serves none and the rendered numbers are the renderer's own: Androxus all-scope `1.59`
(`(19782 + 13134/2) / 16524`), casual `1.52`, onslaught `1.68`, team deathmatch `1.66`. The backend formula on the same
counters reads `1.99` / `1.91` / `2.08` / `2.09` — a different number for the same data, which is exactly why the served
`kda` must stay empty here.

### What a future capture would add

Deeper match history (the capture keeps a 500-row window ordered `entry_datetime DESC`, only 4 rows exist for this account),
mastery for accounts the public pipeline has seen (`player_champions.xp` → a real level column), and per-queue coverage for
the 7 registry-absent ids once the canonical registry gains labels for them. None of these can be filled from the current capture,
and the route serves no placeholder for them.

## Cross-checked against an independent MCTS implementation

Account `1994750` and match `1283676580` were compared against **Tempest Stats** (`https://stats.lowrezstudio.com`), an
independent MCTS-only implementation serving the same fixture account. The comparison record, with every reference number, is
the browser capture `tempest-reference-verification.md` (2026-12-15); nothing below was re-fetched for this document.

### Champion stats: 57 of 59 champions bit-exact

| Compared | Result |
| --- | --- |
| Champion roster | `59` vs `59` names, identical, no extras on either side |
| Champions bit-exact on games / W / L / KDA | **`57 / 59`** |
| Bomb King | ours `382 W / 370 L` (`752`) · reference `382 / 371` (`753`) · KDA `1.53` both |
| Terminus | ours `101 / 74` (`175`) · reference `102 / 74` (`176`) · KDA `2.21` vs `2.19` |
| Account totals | ours `19,024 / 9,451 / 9,573` · reference `19,026 / 9,452 / 9,574` (**−2 / −1 / −1**) |
| Aggregate KDA | `1.87` vs `1.87` — exact |
| Per-match K/D/A | `8.2 / 7.2 / 10.5` vs `8.2 / 7.2 / 10.5` — exact |

Both deltas are one game on one champion in the same direction (the reference holds one more), which is capture-time drift
between two independently accumulated datasets, not a mapping error: every derived formula this path owns reproduces the
reference exactly. No capture, mapper or served number was changed on this account as a result.

Match `1283676580` also agrees player by player on gold, objective assists, damage, damage taken, shielding, healing and
K/D/A — no divergence found there either.

### The KDA formula is settled

The reference's own arithmetic on match `1283468576` — `14/12/10 → 1.58`, `9/6/15 → 2.75`, `8/6/18 → 2.83` — is
`(kills + assists/2) / max(deaths,1)`, i.e. **half assists**: exactly `privateKda` (`:500`), and **not** the backend route's
full-assist KDA (`mcts_profile.rs:106`). The career body therefore keeps serving no `kda` field, and the rendered number stays
the renderer's own half-assist value.

### Party badges: the rule this reference corrected

A badge marks a **group**, never a party id. The rule now implemented is: a badge exists only for a
`(task_force, party_id)` group of **two or more** players, its ordinal is assigned across the whole match in
first-appearance order (team 1, then team 2), never restarting per team, and solo players carry no badge. That is also what
the wrapper itself does (`scoreboard.rs:274-282`: only a group with `parties[&key].len() > 1` consumes an ordinal) and what
the wrapper contract asserts (`scoreboard_contract.rs:94`: `party` is `0` for every row of the captured match).

Consequence: the captured match now renders **zero** badges, which is what the reference renders for it. For `1283468576`
the reference badges only its three two-member groups (`1,1 / 2,2 / 3,3`) and leaves the four solo players unbadged.

### Duration, map label and played timestamp: three verdicts

| Field | Ours | Reference | Verdict |
| --- | --- | --- | --- |
| Duration | `1026` (`17:06`) | `17:15` (`1,035`) | **(a) different source column.** Ours is the match-level `MATCH_DURATION` wire field copied verbatim (`scoreboard.rs:98`, contract `scoreboard_contract.rs:78`). `1,035` is the per-player `TIME_IN_MATCH_SEC` this same capture already carries (`scoreboard.rs:247`, contract `:93`; every roster row is `1035`), so the reference displays play time where we display match duration. No defect, nothing changed |
| Map label | `Ranked Serpent Beach` | `Serpent Beach (Classic)` | **(b) reference-side decoration.** The wrapper does not derive or decorate map names at all: it copies the caller-supplied string (`scoreboard.rs:133`, `text(input,"map")`), pinned for this match by `scoreboard_contract.rs:54` and `:75`. The reference strips the queue prefix and appends a classic-variant tag. No defect, nothing changed |
| Played timestamp | `2026-12-12T22:05:55Z` | `12/12/2026, 5:28:22 PM` | **(a) different source column.** Ours is `ENTRY_DATETIME` converted from FILETIME to UTC RFC3339 with no arithmetic (`scoreboard.rs:16-22`, applied at `:134`). Read in the account's UTC−5 rendering that is `5:05:55 PM`; the reference stamp is `1,347 s` later, which neither our duration (`1,026 s`) nor the play time (`1,035 s`) accounts for (entry `+ 1,026 s` → `5:23:01 PM`, `+ 1,035 s` → `5:23:10 PM`). The reference therefore renders a different timestamp field; which one it is stays **unknown** and is re-verifiable only against a reference-side column capture. No defect, nothing changed |

### Reference-only fields we deliberately do not map

| Reference field | Why it stays absent here |
| --- | --- |
| Per-player rank/tier + TP (`#178`, `107 TP`; profile `Platinum III`, `42/100 TP`, best `Diamond II`) | The capture carries no rank, tier, points or season column, so serving them would be invention |
| Cheater flag | A PaladinsCat moderation verdict, not an MCTS field |
| Dodge count (`Dodges 9`, `Dodged by a private profile`) | No dodge field exists in the capture or on the MCTS wire |

### Taxonomy divergence: four buckets there, five scopes here

The reference's queue filter offers exactly **All · Onslaught · Ranked · Siege** and has no TDM bucket, while this fixture
carries `469 Team Deathmatch` (`2,267` games, `11.92%`). Our five-scope presentation (`casual / onslaught / tdm / ranked /
special`, from the platform's 71-entry map) is finer than the reference **by design**, so this is a documented divergence,
not a verification failure. Because the reference exposes no per-mode champion aggregates, **no per-mode equality claim is
made anywhere**: the 57/59 agreement above is all-mode only. The reference's profile win rate (`Ranked 63.8%`) is a ranked
win rate, not a share of games; our ranked scope is `57` games (`0.30%`).

### `Queue #<id>` is a registry gap, not a renderer gap

A read-only probe of the production schema (11 candidate sources, artifact `mcts-queue-catalog.json`) found
`public.queue_types.queue_name` to be the only name-bearing queue column in the entire schema: 1,631 public tables carry
`queue_id`-style columns, `matches` and `mcts_player_match` carry no name column, and there is no queue view. It holds 30
rows and names 7 of our 19 queue ids — `424`, `452`, `458`, `469`, `486`, `10332`, `10362`. The other 12 carry no
`queue_types` row, no `player_match_history_entries.raw_data->>'Queue'` label (0 pmh rows for those ids), no
`special_matches.raw_match->>'Queue'` and no seed `INSERT` in `migrations/`. The database is not the authority on names, so
those 12 split:

- 5 of the 12 are named by the canonical registry and by its frontend copy `PRIVATE_QUEUES`: `423`
  `Custom_Siege_Stone_Keep`, `430` `Custom_Siege_Timber_Mill`, `431` `Custom_Siege_Fish_Market`, `433`
  `Custom_Siege_Frog_Isle`, `480` `Custom_Team_Deathmatch_Throne`. They render named under Special, as
  `Custom Siege — Stone Keep` and `Custom TDM — Throne`.
- 7 are absent from the registry itself — `481`, `10279`, `10307`, `10325`, `10336`, `10342`, `10343` — and therefore also
  from the frontend copy and from the database. Those 7, and only those, render `Queue #<id>`, exactly as the rendering
  contract requires (`mcts-private-player-history.md:224`). The claim is "absent from the canonical registry", never "no
  name anywhere".

One cosmetic naming divergence is recorded and left alone: `458` is stored as `Custom - Brightmarsh` while `PRIVATE_QUEUES`
reads `Custom Siege — Brightmarsh`.

### Registry versus frontend copy: a known 3-entry drift

The registry holds 74 queue ids; `PRIVATE_QUEUES` (`public/app/discovery-player-details.js:504`) holds 71. The difference is
exactly three registry-only ids: `435` `Perf_Capture_Map`, `436` `Tencent_Alpha_Test_Queue_Coop` and `445` `Live_Test_Maps`.
No `PRIVATE_QUEUES` entry is missing from the registry, verified in both directions. None of the three occurs in the fixture,
so nothing renders differently today. Syncing `PRIVATE_QUEUES` is outside this path's scope and stays with whoever owns the
map.

### Account level is curve-derived

The canonical curve is `level = 1 + floor((sqrt(9 + xp/2500) - 3)/2)`, cap 999
(`mcts-private-player-history.md:53`). The fixture's `xp_level` `1503414192` yields
`sqrt(9 + 1503414192/2500) = sqrt(601374.6768) = 775.4835…`, so `1 + floor((775.4835… - 3)/2) = 1 + 386 = 387`, which is
the level the page renders: the hero level comes from the curve, not from the raw `xp_level`.

### Match-history depth is a dataset property

The reference shows **6** match rows for a 19,026-game account and this capture holds **4**. Sparse match-level history beside
rich career aggregates is therefore a property of MCTS-only datasets, not of this capture, which corroborates keeping
account `1994750` with its 4 authentic matches.

## Dash inventory

Every remaining `—` on the two pages, with its documented absence reason (21 on the profile page, 24 on the match page).

| Page | Element | Count | Absence reason |
| --- | --- | --- | --- |
| Profile | activity strip `Observed public players`, `Matches played` | 2 | No captured activity or presence body exists |
| Profile | account panel `Created`, `Last Login`, `Playtime`, `Total XP`, `Achievements`, `Champion XP`, `Total Matches`, `Casual deserted`, `Total Wins`, `Total Losses`, `Win rate` | 11 | `api.rs:1004-1009` carries no such field |
| Profile | ranked panel `Rank` (x2), `Prev`, `Trend`, `Deserted`, `Wins`, `Losses`, `Win rate` | 8 | No captured competitive or rating rows |
| Match | per-row `div.level` (account level) | 10 | Capture has no `account_level` |
| Match | per-row `div.player-elo` | 10 | Capture has no Elo; a separately captured profile is never substituted into scoreboard rows |
| Match | `Average level`, `Average Elo` in both team summaries | 4 | No captured `profile_snapshot` exists for any roster row |

Match rows, talents, cards and items no longer dash: they render from the served `fact` projection. Party badges are drawn
only for a two-member group, so this match renders none — an absence by rule, not a missing cap.

History route serves only `player_id`, `source:"mcts"`, `stats_eligible:false`, `row_count:0`, `rows:[]`, `unavailable_reason`; no history body exists in the capture repo, so no row is fabricated.

## Proven

| Claim | Evidence |
| --- | --- |
| Unit test passes | `node --experimental-strip-types --test scripts/mcts-test-api.test.mjs` reports `tests 33`, `pass 33`, `fail 0` |
| Career capture is the served file | Unit test hashes the checked-in fixture: `287101` bytes, sha256 `1cd79e887f8b0f3e3fedd3fcd47d8ebd149976f77d24bfca71c88a3ae00b5518`, equal to `MCTS_PROFILE_CAPTURE_SHA256`, and 261 `champion_stats` rows |
| Career rows reconcile one-to-one | Unit test maps 261 served rows to the 261 captured rows by `(queue_id, champion_id)` (unique) and deep-equals every captured counter, so a rewritten or dropped counter fails |
| Genuine zeros survive | Unit test asserts Androxus/424 `wins 469`, `losses 462`, `kills 9733`, `deaths 8562`, `assists 6598`, `minion_kills 3131`, `games 931`, plus `building_kills === 0` present on the same row |
| No served rate | Unit test asserts every career row satisfies `games === wins + losses` and carries neither `win_rate` nor `kda`; the omitted map explains both as renderer-derived |
| Both KDA formulas pinned | Unit test sums the served Androxus counters (`19782` kills, `16524` deaths, `13134` assists) and asserts the renderer's half-assist formula yields `1.59` while the backend's full-assist formula yields `1.99`, and that no career row carries `kda` |
| Queue taxonomy | Unit test asserts 19 distinct queue ids, the named scopes (`424` 58 rows/12254 games, `452` 56/4348, `469` 55/2267, `486` 27/57), 56 multi-queue champions, and all 50 rows of the 7 registry-absent ids with no `queue_name` field on any row |
| Mastery stays unavailable | Unit test asserts each of the 59 `champions[]` rows has exactly `champion_id` and `champion_name`, that `mastery` reads `{status:"absent",rows:[],reason:"account is MCTS-only; no player_champions row"}`, and that `champions[].xp`/`level` are in the omitted map |
| Career provenance walker | Unit test walks every non-null leaf of the career body outside `metadata` (68 distinct paths), requires each to map to a `mcts_player`/`mcts_player_champion_stats`/`mcts_player_match`/`champions:`/`derived:`/`absent:` string, and asserts no path is both served and omitted |
| Private id routing | Unit test asserts `GET /players/1994750` → `404` and `GET /players/1994750/mcts-profile` → `200` with identity at the root, while `GET /players/16706730` stays `200` |
| Profile body decodes through presence-based boundary | Unit test calls `decodePlayerProfileResponse` and asserts `ok:true`, player `16706730`, `SkyeNo1`, level `33`, avatar `25021` |
| Absent fields stay absent | Unit test asserts `kbm_tier`, `kbm_points`, `mastery_level`, `wins`, `losses`, `queueRatings` keys are absent; every `healing_self` equals `null`; browser screenshot shows dashes, not zero values |
| Fixture values match capture | Unit test asserts match `1026`, Kinessa `28` kills and `192018` damage, full roster length `10`, bans length `8`; rows transcribed from `scoreboard_1283676580.json` |
| Provenance coverage | Unit test walks every non-null leaf of the three data bodies and requires its source to be either a real `.rs`/`.json` `file:line` or an explicit `derived:` string (`/^(derived:|.*\.(rs|json):\d)/`) |
| Provenance agrees both ways | Unit test asserts `GET /_mcts/provenance` returns the same served and omitted maps that `GET /matches/:id` and `GET /players/:id` embed, and that `fact` is served while `facts`/`loadouts` stay omitted |
| Browser profile page renders | Playwright test passes: heading `SkyeNo1`, hero visible, profile URL and player link present; screenshot visually inspected, omitted stats render as dashes |
| Browser match page renders | Playwright test passes: `Match 1283676580`, map `Serpent Beach`, match id, Kinessa and Jenos champion titles, `TEAM 1 WIN`, `TEAM 2 DEFEAT`, score `4` / `3`, ten rows, eight bans, `Ranked` tag |
| Rendered metrics match the capture | Playwright asserts, per row located by champion identity, no party badge anywhere on the scoreboard, talent name/icon and `/stats/loadouts/<champion>?talentId=` href, KDA, credits, objective time, damage, damage taken, shielding and healing against the captured values (e.g. Vora `107,879` damage, `64,259` taken, `3,971` credits) |
| Party badge rule | Unit test asserts the ten captured rows render no badge at all (`party` on no row) and, on synthetic ten-row rosters, that a match with no repeated `party_id` yields zero badges, that only two-member groups are badged (`1,1,2,2,-,3,3,-,-,-`, team 2 continuing at `3`), and that the same id on opposing teams is two separate badges |
| Loadout projection resolves names and icons | Unit test asserts talent `25572` resolves to `Unyielding Pressure` with `/images/champions/Talent Vora Unyielding Pressure.avif`, card `25573` to `A Broken Path`, item `12010` to `Life Rip`, and item `13229` to `Haven` at a genuine level `0` |
| Join and fallbacks are explicit | Unit test asserts the fact rows follow `player_id` when the roster order is reversed, that unknown and champion-inconsistent ids keep the id with no label, and that a missing captured talent id yields no talent entry |
| 404 behavior | `curl -s -o /dev/null -w '%{http_code} %{size_download}\\n' http://127.0.0.1:3310/matches/999999999` prints `404 0` |
| Browser career page renders | Playwright test passes (`3 passed (25.7s)` for the whole spec, exit `0`): `/players/1994750` shows `Barø`, the `Private Account` tag, `Level 387`, and exactly the tabs `Stats` / `Matches` / `Champion Stats`; `/players/1994750/champions` shows `59` champions / `19,024` matches / `49.68%`, the six scope buttons, Androxus `1,853` / `895` / `958` / `48.30%` / `19,782 / 16,524 / 13,134` / `1.59`, `Queue #10279` with `26` / `13` / `13` / `50.00%` / `2.24`, the same champion at casual `931`/`469`/`462`/`50.38%`/`1.52` and onslaught `641`/`288`/`353`/`44.93%`/`1.68`, special `30` champions / `98` matches / `45.92%`, and a champion table whose 7 headers contain no `Level` column; `/players/1994750/matches` shows 4 rows, `#1283283871` as `Terminus` / `Ranked Siege` / `WIN`, and exactly 2 `Zhin` rows |
| Standalone Playwright config | `npx playwright test --config=test/mcts-test-path.config.ts` starts both servers itself (`reuseExistingServer: true`) and exits `0`; a cold compile of a route can exceed the 30s default, so the spec sets a 120s timeout. Both servers' health was checked after the run |
| Production API untouched | All tests target `127.0.0.1:3310` and `127.0.0.1:3110`; `NEXT_SERVER_API_URL` overrides the production default only in the test server process |

## Unproven

| Claim | Status |
| --- | --- |
| Live wrapper mode against `MCTS_TEST_API_UPSTREAM` | Not run; live wrapper reads are `502` while the fleet holds all accounts; same mapper path is unit-tested only through fixture envelopes |
| History rows from MCTS | No captured history body exists; route is typed empty by design |
| Loadout card and item stat panels | The MCTS shell path renders through `public/app/discovery-scoreboard.js`, which joins `matches[].fact.players[]` by `player_id` and renders the captured talent, card and item names; the React `components/match-result/items-loadouts-section.tsx` surface is not part of this path, so its champion card/talent/item stat panels are neither rendered nor asserted |
| Champion names as visible text | Scoreboard renders champion names as icon `title` and `alt` attributes; tests assert those accessible labels, not body text |
| Full map string in visible text | Scoreboard strips the `Ranked ` prefix and renders `Serpent Beach`; API body asserts `Ranked Serpent Beach` |
| Visual screenshot review | The run rewrote `test/screenshots/mcts-profile.png`, `test/screenshots/mcts-match.png` and `test/screenshots/mcts-career-champions.png`; this pass verified the DOM text and metrics (dash inventory, per-row assertions), not the rendered pixels |
| Career route in live wrapper mode | `GET /players/:id/mcts-profile` against `MCTS_TEST_API_UPSTREAM` passes the upstream body through `mapMctsProfileEnvelope`, whose presence-based field copying also accepts an already-flattened body; that live path was not exercised, only the captured one |
| A second private account | Only `1994750` is captured; `mapMctsProfileEnvelope` is account-agnostic but every served key was reconciled against that one account |

## Register

Test API: `scripts/mcts-test-api.mjs`; unit test: `scripts/mcts-test-api.test.mjs`; fixtures: `test/fixtures/mcts-captures.mjs`
and the career capture `test/fixtures/mcts-champstats-1994750.json` (287101 bytes, sha256
`1cd79e887f8b0f3e3fedd3fcd47d8ebd149976f77d24bfca71c88a3ae00b5518`, read-only, never hand-edited); spec:
`test/mcts-test-path.spec.ts`; config: `test/mcts-test-path.config.ts`.
Capture repo: `Z:/NABI/Project/PaladinsCat-WatchCat`.
No new dependencies; no package manifest changes; no production endpoint calls.
