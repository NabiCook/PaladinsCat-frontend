// rust-exception: rung 4. This browser module selects fields consumed by the existing JavaScript scoreboard.
// Shared by the website and the local relay preview. Only game reference tables
// enter this factory. No Node dependencies, sessions, captures or network I/O.
export const DATA_STATUS = Object.freeze({
  source: "mcts",
  stats_eligible: false,
  authoritative: false,
  provisional: true,
});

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

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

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

// Use the same current store IDs as lib/build-reference.ts. Retired
// entries only supply names for IDs absent from the active roster.
export function matchItemReferences(historical, active) {
  const items = new Map(historical.map(row => [Number(row.id), row]));
  for (const entry of active?.items ?? []) {
    const id = positiveInteger(entry.fallbackId);
    if (id && label(entry.name)) items.set(id, { id, name: entry.name });
  }
  return items;
}

export function createMctsProjection({champions, cards, talents, items, buildIds}) {
  // The game item ID owns the fact. Some reference IDs name a different
  // card in the same champion's catalog. The website reference also owns
  // the ranked stats and links. Keep the captured ID in the match fact.
  // refs: public/data/paladins-mcts-build-ids.json, docs/mcts-coverage.md
  function equipmentReference(kind, table, id, championId) {
    const binding = buildIds?.[kind]?.[id];
    if (!binding) return referenceEntry(table, id, championId);
    const [owner, referenceId] = binding;
    if (owner !== championId) return null;
    const entry = referenceEntry(table, referenceId, championId);
    return entry?.championId === owner ? entry : null;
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
    const entry = equipmentReference("talents", talents, talentId, championId);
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
      const entry = cardId ? equipmentReference("cards", cards, cardId, championId) : null;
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
      const entry = itemId ? items.get(itemId) : null;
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
  function factPlayerFor(player, row) {
    const championId = positiveInteger(row.champion_id);
    const talent = factTalent(row, championId);
    return {
      player_id: player.player_id,
      talents: talent ? [talent] : [],
      cards: factCards(row, championId),
      items: factItems(row),
    };
  }

  function championName(id, fallback) { return champions.get(id)?.name || label(fallback); }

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

  function normalizeCareer(body, source) {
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
      for (const field of MCTS_CAREER_ROW_FIELDS) {
        if (field === "champion_name") continue;
        const value = nullable(row[field]);
        stat[field] = value === 0xffffffff ? null : value;
      }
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
        ...(event.champion_id != null && {champion_id: integer(event.champion_id, 1)}),
        // An instance identifies one run of a map. It cannot name the arena.
        ...(event.map_instance_id != null && {map_instance_id: integer(event.map_instance_id)}),
        entry_datetime: utc(event.entry_datetime) };
    });
    if (new Set(matches.map(row => row.match_id)).size !== matches.length) throw new Error("Repeated career event");
    // The website may attach the mastery rows from the verified profile.
    const mastery = {};
    const progress = source.career.mastery;
    if (progress?.available === true && Array.isArray(progress.champions)) {
      checkOwner(progress, playerId);
      const unique = new Set();
      mastery.champions = progress.champions.map(row => {
        checkOwner(row, playerId);
        const champion_id = integer(row.champion_id, 1);
        if (unique.has(champion_id)) throw new Error("Repeated champion progress");
        unique.add(champion_id);
        return { champion_id, xp: integer(row.xp), level: integer(row.level),
          ...(row.played_seconds!=null && {played_seconds:integer(row.played_seconds)}),
          ...(row.skin_id!=null && {skin_id:integer(row.skin_id,1)}) };
      });
    }
    if (label(body.mastery?.status)) mastery.status = body.mastery.status;
    if (label(body.mastery?.reason)) mastery.reason = body.mastery.reason;
    return { ...DATA_STATUS, player_id: playerId, ...(label(body.name) && { name: label(body.name) }),
      ...(body.unavailable && { unavailable: body.unavailable }), mastery, champion_stats: stats, champions: identities, queues, matches };
  }

  function normalizeLoadouts(result, id) {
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
        champion_id: nullable(champion), champion_name: championName(champion), cards: deck,
        ...(row.type_value_id!=null && {type_value_id:integer(row.type_value_id)}),
        ...(row.sort_order!=null && {sort_order:integer(row.sort_order)}) };
    });
    return { ...DATA_STATUS, player: { id }, loadouts };
  }

  const counters = ["kills", "deaths", "assists", "damage_done_physical", "damage_taken", "damage_mitigated",
    "healing", "gold_earned", "objective_assists", "healing_self", "time_in_match", "skin_id", "kills_bot",
    "damage_structure", "killing_spree_max", "multi_kill_max"];
  function publicSnapshot(row) {
    const raw = row.profile_snapshot;
    checkOwner(raw, row.player_id);
    if (raw.source !== 'mcts' || !positiveInteger(row.player_id) || raw.player_id !== row.player_id ||
        (raw.champion_id != null && raw.champion_id !== row.champion_id)) throw new Error("Mismatched public snapshot");
    const out = {source:'mcts', player_id:row.player_id};
    for (const key of ['level','kbm_rank','kbm_tier','kbm_peak_tier','kbm_wins','kbm_losses','kbm_points','kbm_dodges']) {
      if (raw[key] == null) continue;
      const number = integer(raw[key]);
      if (key.endsWith('tier') && number > 27) throw new Error("Invalid snapshot tier");
      out[key] = number;
    }
    for (const key of ['platform','region','avatar']) if (label(raw[key])) out[key] = label(raw[key]);
    if (raw.champion_id != null) {
      out.champion_id = integer(raw.champion_id,1);
      out.mastery_level = nullable(raw.mastery_level);
      out.mastery_xp = nullable(raw.mastery_xp);
    }
    return out;
  }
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
        const id = integer(item[type + "_id"], 1);
        const slot = row[key]?.[i]?.slot;
        if (key === "cards" && slot != null) item.slot = integer(slot, 1);
        // Only the live detail view needs a website join key. The captured
        // fact projection above stays identical to the MCTS wire contract.
        if (buildIds?.[key]?.[id]) {
          const ref = equipmentReference(key, key === "cards" ? cards : talents, id, row.champion_id);
          if (ref?.id && ref.id !== id) item.reference_id = ref.id;
        }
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
  function normalizeDetail(envelope, matchId, { pendingNames = false } = {}) {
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
      is_ranked: h.queue_id === 486 ? true : [424,428,452,469].includes(h.queue_id) ? false : null,
      surrendered: typeof h.surrendered === "boolean" ? h.surrendered : null };
    if (typeof h.stats_kept === 'boolean') match.stats_kept = h.stats_kept;
    if (match.duration_seconds && h.duration_source === 'unanimous_participant_time') match.duration_source = h.duration_source;
    if (match.region && h.region_source === 'participant_majority') match.region_source = h.region_source;
    const parties = new Map();
    const players = envelope.players.map((row, index) => {
      checkMarkers(row);
      const slot = index + 1;
      if ((row.roster_slot ?? slot) !== slot || (row.match_id ?? matchId) !== matchId) throw new Error("Mixed roster");
      const masked = row.player_id === 0;
      const status = row.identity_status;
      const display = label(row.private_account_display_name);
      if ((status != null && (!masked || !["private", "unresolved"].includes(status))) ||
          (row.private_account_display_name != null && (status !== "private" || !display ||
           display.length > 128 || Array.from(display).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)))) {
        throw new Error("Invalid roster display identity");
      }
      const unnamed = status === "unresolved" && row.player_name === null;
      if (masked ? row.private_slot !== slot || (!unnamed && row.player_name !== "Private")
        : (!(native && pendingNames && row.player_name === null) && !label(row.player_name)) || row.private_slot != null || restricted(row)) throw new Error("Invalid identity");
      const champion = nullable(row.champion_id);
      const player = { ...DATA_STATUS, ...builds(row, matchId), match_id: matchId, roster_slot: slot,
        private_slot: masked ? slot : null, player_id: integer(row.player_id), player_name: row.player_name,
        ...(status && {identity_status: status}),
        ...(display && {private_account_display_name: display}),
        champion_id: champion, champion_name: championName(champion, row.champion_name),
        task_force: row.task_force, party_id: masked ? null : nullable(row.party_id), party: 0,
        win_status: winner == null ? null : winner === row.task_force ? "Winner" : "Loser" };
      for (const field of counters) player[field] = nullable(row[field]);
      if (row.profile_snapshot != null) player.profile_snapshot = publicSnapshot(row);
      for (const key of ['kills_player','damage_bot','magical_damage','physical_damage','physical_damage_taken','magical_damage_taken']) {
        if (row[key] != null) player[key] = integer(row[key]);
      }
      const weapon = nullable(row.in_hand_damage ?? row.damage_done_in_hand);
      if (weapon != null) player.in_hand_damage = weapon;
      if (weapon != null && player.damage_done_physical != null && weapon <= player.damage_done_physical) {
        player.damage_done_in_hand = weapon;
        player.damage_breakdown_available = true;
      }
      // These public columns are optional on the original native detail.
      for (const field of ["level","mastery_level","kills_first_blood","kills_double","kills_triple","kills_quadra","kills_penta"]) {
        if (row[field] != null && !(masked && (field === "level" || field === "mastery_level"))) player[field] = integer(row[field]);
      }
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

  return { championName, factPlayerFor, normalizeCareer, normalizeLoadouts, normalizeDetail };
}
