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
Render path: the two pages are the shell views rendered by `public/app/discovery-player-details.js` (profile) and `public/app/discovery-scoreboard.js` (match, which joins `matches[].fact.players[]` by stringified `player_id` and draws the party badge and talent link); the React match-detail surface is not on this path.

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
| `GET /auth/me` | `401 {error:"not authenticated"}`; the SPA match loader treats `401` as guest and fails the view on `404` |
| `GET /_mcts/provenance` | Full served and omitted field maps for the three data routes |

Live mode: `MCTS_TEST_API_UPSTREAM=http://172.16.7.2:8099` makes the same three data routes call upstream and pass the wrapper envelope through the same mappers; `/auth/me` stays guest.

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
| `players[].party` | derived | `derivePartyOrdinals` (`scripts/mcts-test-api.mjs:288`, applied at `:519-525`): first-seen 1-based ordinal of each distinct positive `party_id` within one `task_force` (`scoreboard_contract.rs:94`, roster `scoreboard_1283676580.json:13-22`). A repeated id on one team shares its ordinal, the same id on opposing teams is independent, and `null`/`0`/missing yields no field. `party_id` stays verbatim and the roster order is untouched |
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

Match rows, talents, party badges, cards and items no longer dash: they render from the served `fact` projection and the derived party ordinals.

History route serves only `player_id`, `source:"mcts"`, `stats_eligible:false`, `row_count:0`, `rows:[]`, `unavailable_reason`; no history body exists in the capture repo, so no row is fabricated.

## Proven

| Claim | Evidence |
| --- | --- |
| Unit test passes | `node --experimental-strip-types --test scripts/mcts-test-api.test.mjs` reports `tests 17`, `pass 17`, `fail 0` |
| Profile body decodes through presence-based boundary | Unit test calls `decodePlayerProfileResponse` and asserts `ok:true`, player `16706730`, `SkyeNo1`, level `33`, avatar `25021` |
| Absent fields stay absent | Unit test asserts `kbm_tier`, `kbm_points`, `mastery_level`, `wins`, `losses`, `queueRatings` keys are absent; every `healing_self` equals `null`; browser screenshot shows dashes, not zero values |
| Fixture values match capture | Unit test asserts match `1026`, Kinessa `28` kills and `192018` damage, full roster length `10`, bans length `8`; rows transcribed from `scoreboard_1283676580.json` |
| Provenance coverage | Unit test walks every non-null leaf of the three data bodies and requires its source to be either a real `.rs`/`.json` `file:line` or an explicit `derived:` string (`/^(derived:|.*\.(rs|json):\d)/`) |
| Provenance agrees both ways | Unit test asserts `GET /_mcts/provenance` returns the same served and omitted maps that `GET /matches/:id` and `GET /players/:id` embed, and that `fact` is served while `facts`/`loadouts` stay omitted |
| Browser profile page renders | Playwright test passes: heading `SkyeNo1`, hero visible, profile URL and player link present; screenshot visually inspected, omitted stats render as dashes |
| Browser match page renders | Playwright test passes: `Match 1283676580`, map `Serpent Beach`, match id, Kinessa and Jenos champion titles, `TEAM 1 WIN`, `TEAM 2 DEFEAT`, score `4` / `3`, ten rows, eight bans, `Ranked` tag |
| Rendered metrics match the capture | Playwright asserts, per row located by champion identity, party badge, talent name/icon and `/stats/loadouts/<champion>?talentId=` href, KDA, credits, objective time, damage, damage taken, shielding and healing against the captured values (e.g. Vora `107,879` damage, `64,259` taken, `3,971` credits, party `1`) |
| Party ordinals derived per team | Unit test asserts the ten captured rows map to `1,2,-,-,3` / `1,2,-,3,4`, that a repeated id shares an ordinal, and that the same id on opposing teams stays independent |
| Loadout projection resolves names and icons | Unit test asserts talent `25572` resolves to `Unyielding Pressure` with `/images/champions/Talent Vora Unyielding Pressure.avif`, card `25573` to `A Broken Path`, item `12010` to `Life Rip`, and item `13229` to `Haven` at a genuine level `0` |
| Join and fallbacks are explicit | Unit test asserts the fact rows follow `player_id` when the roster order is reversed, that unknown and champion-inconsistent ids keep the id with no label, and that a missing captured talent id yields no talent entry |
| 404 behavior | `curl -s -o /dev/null -w '%{http_code} %{size_download}\\n' http://127.0.0.1:3310/matches/999999999` prints `404 0` |
| Standalone Playwright config | The verified run reused the already-running `3310`/`3110` servers (`reuseExistingServer: true`) and reported `2 passed (54.2s)`; a cold compile of a route can exceed the 30s default, so the spec sets a 120s timeout. Both servers' health was checked after the run |
| Production API untouched | All tests target `127.0.0.1:3310` and `127.0.0.1:3110`; `NEXT_SERVER_API_URL` overrides the production default only in the test server process |

## Unproven

| Claim | Status |
| --- | --- |
| Live wrapper mode against `MCTS_TEST_API_UPSTREAM` | Not run; live wrapper reads are `502` while the fleet holds all accounts; same mapper path is unit-tested only through fixture envelopes |
| History rows from MCTS | No captured history body exists; route is typed empty by design |
| Loadout card and item stat panels | The MCTS shell path renders through `public/app/discovery-scoreboard.js`, which joins `matches[].fact.players[]` by `player_id` and renders the captured talent, card and item names; the React `components/match-result/items-loadouts-section.tsx` surface is not part of this path, so its champion card/talent/item stat panels are neither rendered nor asserted |
| Champion names as visible text | Scoreboard renders champion names as icon `title` and `alt` attributes; tests assert those accessible labels, not body text |
| Full map string in visible text | Scoreboard strips the `Ranked ` prefix and renders `Serpent Beach`; API body asserts `Ranked Serpent Beach` |
| Visual screenshot review | The run rewrote `test/screenshots/mcts-profile.png` and `test/screenshots/mcts-match.png`; this pass verified the DOM text and metrics (dash inventory, per-row assertions), not the rendered pixels |

## Register

Test API: `scripts/mcts-test-api.mjs`; unit test: `scripts/mcts-test-api.test.mjs`; fixtures: `test/fixtures/mcts-captures.mjs`; spec: `test/mcts-test-path.spec.ts`; config: `test/mcts-test-path.config.ts`.
Capture repo: `Z:/NABI/Project/PaladinsCat-WatchCat`.
No new dependencies; no package manifest changes; no production endpoint calls.
