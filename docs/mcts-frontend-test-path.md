# MCTS-only frontend test path

## Start and run

Fixture API: `node scripts/mcts-test-api.mjs` binds `127.0.0.1:${MCTS_TEST_API_PORT:-3310}`.
Second dev server: `NEXT_SERVER_API_URL=http://127.0.0.1:3310 NEXT_DIST_DIR=.next-mcts` plus `npx next dev --hostname 127.0.0.1 --port 3110`.
Playwright config starts both servers; standalone run: `npx playwright test -c test/mcts-test-path.config.ts`.
Unit test: `node --experimental-strip-types --test scripts/mcts-test-api.test.mjs`.
The config clears `AI_AGENT` so Next does not stop for its agent upgrade nudge, and enables watcher polling because the repo sits on a network share.
The config uses `PLAYWRIGHT_CHANNEL` when set; otherwise it launches installed Chrome because no Playwright Chromium download exists on this host.
Next dev registers `.next-mcts` in `next-env.d.ts` and `tsconfig.json`; restore those two tracked files after a run to keep the worktree unchanged.
On Windows, check ports `3310` and `3110` after a Playwright run and terminate any surviving node child process.

## Captured data

Match: `1283676580`, `Ranked Serpent Beach`, `NA`, queue `486` `Ranked Siege`, duration `1026`, entry `2026-12-12T22:05:55Z`, winner team `1`, score `4` to `3`, ten players, eight bans.
Profile: `16706730`, `SkyeNo1`, level `33`, avatar item `25021`.
Sources: `Z:/NABI/Project/PaladinsCat-WatchCat/tools/mcts_wrapper/rust/tests/scoreboard_contract.rs:74-95,113-130`, `scoreboard_1283676580.json:3-22`, `tools/mcts_wrapper/rust/src/api.rs:626,701-705,1004-1009`.
The fixture values live in `test/fixtures/mcts-captures.mjs`; no synthetic values or defaults are present.
An uncaptured player or match id returns `404` with the captured id in `captured`.

## Routes

| Route | Response |
| --- | --- |
| `GET /health` | `{status:"ok", source:"mcts-fixture"}`; `mcts-live` when `MCTS_TEST_API_UPSTREAM` is set |
| `GET /players/:id` | Frontend `PlayerResponse` from one wrapper-envelope mapper; uncaptured id `404` |
| `GET /matches/:id` | `{matches:[detail], dataStatus, provenance}`; `detail` carries match, ten players, eight bans; uncaptured id `404` |
| `GET /players/:id/matches` | Typed empty history: `row_count:0`, `rows:[]`, `unavailable_reason` |
| `GET /auth/me` | `401 {error:"not authenticated"}`; the SPA match loader treats `401` as guest and fails the view on `404` |
| `GET /_mcts/provenance` | Full served and omitted field maps for the three data routes |

Live mode: `MCTS_TEST_API_UPSTREAM=http://172.16.7.2:8099` makes the same three data routes call upstream and pass the wrapper envelope through the same mappers; `/auth/me` stays guest.

## Field map: profile

Served: `player.id` (`api.rs:1004`), `player.name` (`:1005`), `player.level` (`:1007`), `player.avatar_id` (`:1008`), `dataStatus.source` (`:703`), `dataStatus.stats_eligible` (`:704`), `dataStatus.authoritative` (`:705`), `dataStatus.provisional` (`:701`).

Omitted fields and reasons; the endpoint returns every key verbatim.

| Omitted group | Fields | Reason |
| --- | --- | --- |
| Competitive / KBM | `kbm_name`, `kbm_points`, `kbm_tier`, `kbm_season`, `kbm_wins`, `kbm_losses`, `kbm_rank`, `kbm_leaves`, `kbm_trend`, `kbm_prev_rank` | Captured `PLAYER_INFO_UPDATE` row carries no competitive data; zero-filling would fabricate rank |
| Account totals | `wins`, `losses`, `leaves`, `mastery_level`, `minutes_played`, `hours_played`, `total_achievements`, `total_matches`, `total_wins`, `total_losses` | MCTS captures no account totals |
| Derived rates | `avg_egpm`, `avg_dpm`, `avg_hpm`, `avg_shpm`, `avg_spm` | Derived, not captured |
| PaladinsCat verdicts | `cheater`, `exploiter`, `dropper`, `afk_wintrade`, `alt_account`, `boosted`, `verified`, `sus_count`, `weirdo_count`, `hall_of_fame_count`, `custom_tag`, `custom_tag_color`, `name_anomaly_reason` | PaladinsCat moderation or quality data, not MCTS |
| Capture gates | `privacy_flag`, `xp_level` | Capture gates or provenance, not public profile fields |
| Row metadata | `region`, `platform`, `platform_name`, `avatar_url`, `title`, `loading_frame`, `created_datetime`, `last_login_datetime`, `personal_status_message`, `last_seen`, `first_seen`, `hirez_profile_refreshed_at` | Captured row carries no such field, or only avatar id |
| Backend state | `profileRefresh`, `statusRefresh`, `refreshQuota`, `presence`, `access` | Scheduler, presence or policy state, not MCTS data |
| Rating rows | `queueRatings`, `championRatings` | No captured rating rows |

## Field map: match

Served header: `match_id`, `map`, `region`, `queue_id`, `queue_name`, `duration_seconds`, `entry_datetime`, `winning_task_force`, `team1_score`, `team2_score` (`scoreboard_contract.rs:54,74-84`).
Served player: `player_id`, `source`, `stats_eligible`, `time_in_match`, `party`, `win_status` (`scoreboard_contract.rs:90-95`); `champion_id`, `champion_name`, `task_force`, `party_id`, `kills`, `deaths`, `assists`, `damage_done_physical`, `damage_taken`, `damage_mitigated`, `healing`, `gold_earned`, `objective_assists`, `kda` plus `cards`, `items`, `talent_id` (`scoreboard_1283676580.json:13-22`, shapes `scoreboard_contract.rs:114-130`); `healing_self` is `null` by contract (`:113`); `talents[].talent_id` mirrors `talent_id` (`:124`).
Served bans: `ban_slot`, `match_id`, `champion_id`, `champion_name` (`scoreboard_1283676580.json:3-10`).
Served status: `dataStatus.source`, `stats_eligible`, `authoritative`, `provisional` (`api.rs:701-705`).

Omitted fields and reasons; the endpoint returns every key verbatim.

| Omitted group | Fields | Reason |
| --- | --- | --- |
| Backend match verdicts | `match.is_ranked`, `match.recovered`, `match.broken`, `match.private`, `match.limited`, `match.limited_reason`, `match.stats_scope`, `match.participant_model`, `match.is_custom` | Storage, recovery, queue or visibility verdicts no MCTS field carries |
| Player identities | `players[].player_name`, `players[].profile_snapshot` | Capture fixture intentionally omits identities and snapshots |
| Player metadata | `account_level`, `mastery_level`, `platform`, `region`, `tier`, `league_tier`, `league_points`, `league_wins`, `league_losses` | Captured match row carries none |
| Damage detail | `damage_done_magical`, `damage_done_in_hand`, `damage_breakdown_available` | Fixture records physical damage only |
| Derived rates | `damage_per_minute`, `gold_per_minute`, `egpm`, `mitigation_per_minute`, `healing_per_minute`, `healing_self_per_minute`, `afk_rate` | Derived, not captured; client derives credits per minute |
| Absent counters | `healing_bot`, `healing_player_self`, `camps_cleared`, `structure_damage`, `wards_placed`, `towers_destroyed`, `distance_traveled`, `multi_kill_max`, `killing_spree`, `kills_first_blood`, `kills_double`, `kills_triple`, `kills_quadra`, `kills_penta`, `final_match_level` | Capture fixture carries none |
| Loadout and rating blocks | `fact`, `facts`, `loadouts`, `snapshots`, `rating_snapshots`, `ratingSnapshots`, `access` | No captured loadout, snapshot or access block |

History route serves only `player_id`, `source:"mcts"`, `stats_eligible:false`, `row_count:0`, `rows:[]`, `unavailable_reason`; no history body exists in the capture repo, so no row is fabricated.

## Proven

| Claim | Evidence |
| --- | --- |
| Unit test passes | `node --experimental-strip-types --test scripts/mcts-test-api.test.mjs` reports `tests 8`, `pass 8`, `fail 0` |
| Profile body decodes through presence-based boundary | Unit test calls `decodePlayerProfileResponse` and asserts `ok:true`, player `16706730`, `SkyeNo1`, level `33`, avatar `25021` |
| Absent fields stay absent | Unit test asserts `kbm_tier`, `kbm_points`, `mastery_level`, `wins`, `losses`, `queueRatings` keys are absent; every `healing_self` equals `null`; browser screenshot shows dashes, not zero values |
| Fixture values match capture | Unit test asserts match `1026`, Kinessa `28` kills and `192018` damage, full roster length `10`, bans length `8`; rows transcribed from `scoreboard_1283676580.json` |
| Provenance coverage | Unit test walks every non-null leaf of both data bodies and matches its source against `/(\\.rs|\\.json):\\d/` |
| Browser profile page renders | Playwright test passes: heading `SkyeNo1`, hero visible, profile URL and player link present; screenshot visually inspected, omitted stats render as dashes |
| Browser match page renders | Playwright test passes: `Match 1283676580`, map `Serpent Beach`, match id, Kinessa and Jenos champion titles, `TEAM 1 WIN`, `TEAM 2 DEFEAT`; screenshot visually inspected with ten rows and score `4 / 3` |
| 404 behavior | `curl -s -o /dev/null -w '%{http_code} %{size_download}\\n' http://127.0.0.1:3310/matches/999999999` prints `404 0` |
| Standalone Playwright config | With no servers running, `npx playwright test -c test/mcts-test-path.config.ts` starts both servers and reports `2 passed (22.9s)`; ports `3310` and `3110` were checked after the run and surviving processes were terminated |
| Production API untouched | All tests target `127.0.0.1:3310` and `127.0.0.1:3110`; `NEXT_SERVER_API_URL` overrides the production default only in the test server process |

## Unproven

| Claim | Status |
| --- | --- |
| Live wrapper mode against `MCTS_TEST_API_UPSTREAM` | Not run; live wrapper reads are `502` while the fleet holds all accounts; same mapper path is unit-tested only through fixture envelopes |
| History rows from MCTS | No captured history body exists; route is typed empty by design |
| Champion names as visible text | Scoreboard renders champion names as icon `title` and `alt` attributes; tests assert those accessible labels, not body text |
| Full map string in visible text | Scoreboard strips the `Ranked ` prefix and renders `Serpent Beach`; API body asserts `Ranked Serpent Beach` |
| Visual screenshot review | Screenshots saved at `test/screenshots/mcts-profile.png` and `test/screenshots/mcts-match.png`; both inspected, ad placeholder still `Loading` and overlays part of lower match rows |

## Register

Test API: `scripts/mcts-test-api.mjs`; unit test: `scripts/mcts-test-api.test.mjs`; fixtures: `test/fixtures/mcts-captures.mjs`; spec: `test/mcts-test-path.spec.ts`; config: `test/mcts-test-path.config.ts`.
Capture repo: `Z:/NABI/Project/PaladinsCat-WatchCat`.
No new dependencies; no package manifest changes; no production endpoint calls.
