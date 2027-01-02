// rust-exception: rung 4. The existing browser DOM module runs in JavaScript and cannot import Rust directly.
/* Explicit older-data requests. Constructing or resetting a loader performs no I/O. */
(() => {
  'use strict';
  const id = value => {
    if (!/^[1-9]\d{0,12}$/.test(String(value))) throw new Error('Invalid resource ID');
    return String(value);
  };
  const page = (limit, offset) => new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const playerMatches = (value, older = false, limit = 25, offset = 0) =>
    (older ? '/archive' : '') + '/players/' + id(value) + '/matches?' + page(limit, offset);
  const playerCharts = (value, older = false, limit = 50, offset = 0) =>
    (older ? '/archive' : '') + '/players/' + id(value) + '/charts?' + page(limit, offset);
  const match = (value, older = false) => (older ? '/archive' : '') + '/matches/' + id(value);
  const searchMatch = value => '/archive/search/matches/' + id(value);
  // Source-aware outage fallback endpoints. The server owns the source choice;
  // these literals only pin the confirmed-outage MCTS requests and their marks.
  const mctsPlayer = value => '/players/' + id(value) + '?source=mcts';
  const mctsPlayerMatches = (value, limit = 25, offset = 0) =>
    '/players/' + id(value) + '/matches?source=mcts&' + page(limit, offset);
  const mctsMatch = value => '/matches/' + id(value) + '?source=mcts';
  const marked = value => Boolean(value) && value.source === 'mcts'
    && value.stats_eligible === false && value.authoritative === false;
  const publicDecimal = value => /^[1-9]\d*$/.test(String(value ?? ''));
  /** Validate the outage profile envelope: marked provisional source, public id
   *  ownership and a real player name (nameless profiles are rejected). */
  function mctsProfile(raw, playerId) {
    if (!marked(raw)) throw new Error('MCTS profile failed source validation');
    if (raw.provisional !== true) throw new Error('MCTS profile is not provisional');
    const player = raw.player;
    if (!player || !publicDecimal(player.id) || String(player.id) !== String(playerId)) {
      throw new Error('MCTS profile identity mismatch');
    }
    const name = typeof player.name === 'string' && player.name.trim() ? player.name.trim() : null;
    if (!name) throw new Error('MCTS profile has no player name');
    const level = player.level != null && Number.isFinite(Number(player.level)) && Number(player.level) >= 0
      ? Number(player.level) : null;
    const avatar = typeof player.avatar === 'string' && player.avatar.trim() ? player.avatar.trim() : null;
    const identity = { id: String(player.id), name, level, avatar };
    for (const key of ['region','platform','created_datetime','clan_name','clan_tag','kbm_last_played']) {
      if (typeof player[key] === 'string' && player[key].trim()) identity[key] = player[key].trim();
    }
    for (const key of ['total_xp','champion_xp','battle_pass_xp','champion_played_seconds','clan_points','clan_level','played_seconds','kbm_tier','kbm_peak_tier','kbm_rank','kbm_points','kbm_wins','kbm_losses','kbm_dodges','kbm_recommended_tier','kbm_region_id','kbm_prev_rank','kbm_matches_in_tier']) {
      if (nonNegativeInteger(player[key]) && (!['kbm_tier','kbm_peak_tier','kbm_recommended_tier'].includes(key) || player[key] <= 27)) identity[key] = player[key];
    }
    if (nonNegativeInteger(player.profile_points) && player.profile_points < 0xffffffff) identity.profile_points = player.profile_points;
    if (nonNegativeInteger(player.map_name_msg_id) && player.map_name_msg_id > 0 && player.map_name_msg_id < 0xffffffff) identity.map_name_msg_id = player.map_name_msg_id;
    if (Number.isSafeInteger(player.kbm_trend) && player.kbm_trend >= -2147483648 && player.kbm_trend <= 2147483647) identity.kbm_trend = player.kbm_trend;
    if (typeof player.dnd === 'boolean') identity.dnd = player.dnd;
    if (typeof player.streaming === 'boolean') identity.streaming = player.streaming;
    if (typeof player.verified === 'boolean') identity.game_verified = player.verified;
    // Bind only semantically equivalent fields to the existing player cards.
    // Ranked dodges are not leaves. An event time is not a login time.
    if (identity.champion_xp != null) identity.total_worshippers = identity.champion_xp;
    const played = identity.played_seconds ?? identity.champion_played_seconds;
    if (played != null) identity.minutes_played = Math.floor(played / 60);
    return identity;
  }
  /** The wrapper history column allowlist (backend validate_history_rows):
   *  any key outside this set is a suspect extra field and is rejected. */
  const HISTORY_ROW_COLUMNS = new Set([
    'source', 'authoritative', 'stats_eligible', 'player_id', 'match_id',
    'entry_datetime', 'queue_id', 'duration_seconds', 'champion_id',
    'champion_name', 'task_force', 'win_status', 'dodged', 'kills', 'deaths',
    'assists', 'damage_done', 'healing', 'gold_earned', 'map', 'region', 'stats_kept', 'event_stats',
  ]);
  const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
  /** Structural JSON equality that ignores object key order (the backend
   *  compares serialized values, where key order carries no meaning). */
  function sameStructure(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      return a.every((value, index) => sameStructure(value, b[index]));
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const keys = Object.keys(a);
      if (keys.length !== Object.keys(b).length) return false;
      return keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameStructure(a[key], b[key]));
    }
    return false;
  }
  /** The provider payload never carries an access grant or a conflicting
   *  source / stats-eligibility / authority marker at any depth; only the
   *  trusted outer response (depth 0) may carry the access grant. */
  function scanProviderMarks(value, depth) {
    if (Array.isArray(value)) { for (const entry of value) scanProviderMarks(entry, depth + 1); return; }
    if (!value || typeof value !== 'object') return;
    if (depth >= 1) {
      if (Object.prototype.hasOwnProperty.call(value, 'access')) throw new Error('MCTS match nested access grant rejected');
      if ('source' in value && value.source !== 'mcts') throw new Error('MCTS match nested source conflict');
      if ('stats_eligible' in value && value.stats_eligible !== false) throw new Error('MCTS match nested authority conflict');
      if ('authoritative' in value && value.authoritative !== false) throw new Error('MCTS match nested authority conflict');
    }
    for (const key of Object.keys(value)) scanProviderMarks(value[key], depth + 1);
  }
  /** Validate the outage history payload against the backend history-row
   *  contract: a BARE marked array only (the contract has no data/items
   *  envelope), allowlisted columns only, every entry owned and identified by
   *  a unique positive match id, a non-empty entry time, a numeric queue id
   *  and a boolean dodged flag. Wrapper nulls stay null and are never
   *  zero-filled; win status is Winner, Loser or null. */
  function mctsHistory(raw, playerId) {
    if (!Array.isArray(raw)) throw new Error('Invalid MCTS history response');
    const entries = raw;
    const seen = new Set();
    for (const item of entries) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid MCTS history response');
      for (const key of Object.keys(item)) if (!HISTORY_ROW_COLUMNS.has(key)) throw new Error('MCTS history entry has an unexpected column');
      if (!marked(item)) throw new Error('MCTS history entry failed source validation');
      if (!publicDecimal(item.player_id) || String(item.player_id) !== String(playerId)) {
        throw new Error('MCTS history ownership mismatch');
      }
      if (!publicDecimal(item.match_id)) throw new Error('MCTS history match identity missing');
      if (seen.has(String(item.match_id))) throw new Error('MCTS history match identity duplicate');
      seen.add(String(item.match_id));
      if (typeof item.entry_datetime !== 'string' || !item.entry_datetime.trim()) throw new Error('MCTS history entry time missing');
      if (!nonNegativeInteger(item.queue_id)) throw new Error('MCTS history queue invalid');
      if (typeof item.dodged !== 'boolean') throw new Error('MCTS history dodged flag missing');
      for (const field of ['duration_seconds', 'champion_id', 'kills', 'deaths', 'assists', 'damage_done', 'healing', 'gold_earned']) {
        if (item[field] != null && !nonNegativeInteger(item[field])) throw new Error('MCTS history stat invalid');
      }
      if (item.event_stats !== undefined) {
        const stats = item.event_stats;
        if (item.dodged || !stats || typeof stats !== 'object' || Array.isArray(stats) ||
            !Object.keys(stats).length || Object.entries(stats).some(([key, value]) =>
              !['level','kills_gold_fury','kills_fire_giant','kills_wild_juggernaut','kills_bull_king'].includes(key) ||
              !nonNegativeInteger(value) || value >= 0xffffffff)) throw new Error('Invalid MCTS event stats');
      }
      if (item.stats_kept != null && typeof item.stats_kept !== 'boolean') throw new Error('Invalid stats flag');
      for (const field of ['map','region']) {
        if (item[field] != null && (typeof item[field] !== 'string' || !item[field].trim() || item[field].length > 100)) throw new Error('Invalid match label');
      }
      if (item.task_force != null && item.task_force !== 1 && item.task_force !== 2) throw new Error('MCTS history task_force invalid');
      if (item.champion_name != null && (typeof item.champion_name !== 'string' || !item.champion_name.trim())) throw new Error('MCTS history champion name invalid');
      if (item.win_status != null && item.win_status !== 'Winner' && item.win_status !== 'Loser') throw new Error('MCTS history win status invalid');
    }
    return entries;
  }
  /** Validate the outage detail envelope against the backend detail contract:
   *  marked envelope, item, header, every roster entry and a mandatory marked
   *  fact; count exactly 1 and exactly one marked item; the header match id
   *  (or its id fallback) owns the response; ten ordered roster slots 1..10
   *  with task_force 1/2 balanced 5v5; unique positive public ids with
   *  non-empty names and no private slot; the only tolerated zero id is a
   *  safely masked slot (player_id 0 + validated name + private_slot equal to
   *  roster_slot); explicit null or non-negative integer stats; a real bans
   *  array with matching match ids, unique ban slots and bounded champion
   *  pairs; a fact mirror structurally identical to match/players/bans
   *  regardless of JSON object key order; and no nested provider access
   *  grant or conflicting source marker. */
  const DETAIL_STATS = ['kills', 'deaths', 'assists', 'damage_done_physical', 'damage_taken', 'damage_mitigated', 'healing', 'gold_earned', 'objective_assists'];
  function mctsMatchDetail(raw, matchId) {
    if (!marked(raw)) throw new Error('MCTS match failed source validation');
    if (raw.count !== 1) throw new Error('MCTS match payload count invalid');
    if (!Array.isArray(raw.matches) || raw.matches.length !== 1) {
      throw new Error('MCTS match payload must contain a single marked match');
    }
    const item = raw.matches[0];
    if (!marked(item)) throw new Error('MCTS match item failed source validation');
    const match = item.match;
    if (!marked(match)) throw new Error('MCTS match header failed source validation');
    const matchIdValue = match.match_id ?? match.id;
    if (!publicDecimal(matchIdValue) || String(matchIdValue) !== String(matchId)) {
      throw new Error('MCTS match ownership mismatch');
    }
    if (match.winning_task_force != null && ![1, 2].includes(match.winning_task_force)) throw new Error('MCTS match winner invalid');
    for (const key of ['map', 'region', 'queue_name', 'entry_datetime']) {
      if (match[key] != null && typeof match[key] !== 'string') throw new Error('MCTS match header invalid');
    }
    for (const key of ['queue_id', 'duration_seconds', 'team1_score', 'team2_score']) {
      if (match[key] != null && !nonNegativeInteger(match[key])) throw new Error('MCTS match header stat invalid');
    }
    const fact = item.fact;
    if (!fact || typeof fact !== 'object' || Array.isArray(fact)) throw new Error('MCTS match fact missing');
    if (!marked(fact)) throw new Error('MCTS match fact failed source validation');
    if (!Array.isArray(item.players) || item.players.length !== 10) throw new Error('MCTS match roster must hold ten slots');
    const ids = new Set(), forces = { 1: 0, 2: 0 };
    item.players.forEach((player, index) => {
      if (!player || typeof player !== 'object' || !Number.isInteger(player.roster_slot) || player.roster_slot !== index + 1) {
        throw new Error('MCTS match roster slot invalid');
      }
      if (player.task_force !== 1 && player.task_force !== 2) throw new Error('MCTS match roster task_force invalid');
      forces[player.task_force]++;
      for (const field of DETAIL_STATS) if (player[field] !== null && !nonNegativeInteger(player[field])) throw new Error('MCTS match roster stat invalid');
      for (const field of ['kills_bot', 'damage_structure', 'healing_self', 'time_in_match', 'multi_kill_max', 'killing_spree_max']) {
        if (player[field] != null && !nonNegativeInteger(player[field])) throw new Error('MCTS match roster stat invalid');
      }
      if (player.champion_name != null && typeof player.champion_name !== 'string') throw new Error('MCTS match champion invalid');
      if (player.damage_breakdown_available === true && (!nonNegativeInteger(player.damage_done_in_hand) ||
          player.damage_done_physical == null || player.damage_done_in_hand > player.damage_done_physical)) {
        throw new Error('MCTS match damage breakdown invalid');
      }
      for (const [group, field] of [['talents', 'talent'], ['cards', 'card'], ['items', 'item']]) {
        if (player[group] == null) continue;
        if (!Array.isArray(player[group]) || player[group].some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry) ||
            (entry[field + '_id'] != null && !nonNegativeInteger(entry[field + '_id'])) ||
            (entry[field + '_name'] != null && typeof entry[field + '_name'] !== 'string') ||
            (entry[field + '_level'] != null && !nonNegativeInteger(entry[field + '_level'])))) {
          throw new Error('MCTS match loadout invalid');
        }
      }
      if (!marked(player)) throw new Error('MCTS match roster entry failed source validation');
      if (player.player_id === 0) {
        // A confirmed game name is a match label, never a legacy account link.
        const label = player.private_account_display_name;
        if (player.identity_status != null && !['private','unresolved'].includes(player.identity_status)) {
          throw new Error('Invalid match identity status');
        }
        if (label != null && (player.identity_status !== 'private' || typeof label !== 'string' ||
            !label.trim() || label.length > 128 || Array.from(label).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))) {
          throw new Error('Invalid private match display name');
        }
        const unnamed = player.identity_status === 'unresolved' && player.player_name === null;
        if ((!unnamed && player.player_name !== 'Private') || player.private_slot !== player.roster_slot ||
            player.private_player_id != null || player.party_id != null ||
            player.private_account_alias != null || player.profile_snapshot != null) {
          throw new Error('MCTS match roster zero id is not a safe mask');
        }
      } else {
        if (player.private_slot != null || player.private_account_display_name != null || player.identity_status != null) {
          throw new Error('MCTS match roster private slot invalid');
        }
        if (!publicDecimal(player.player_id)) throw new Error('MCTS match roster identity invalid');
        if (player.profile_snapshot != null) {
          const snapshot = player.profile_snapshot;
          if (snapshot.source !== 'mcts' || snapshot.player_id !== player.player_id ||
              (snapshot.champion_id != null && snapshot.champion_id !== player.champion_id) ||
              snapshot.private || snapshot.is_private || snapshot.private_profile || snapshot.privacy_flag ||
              snapshot.status === 'private') throw new Error('MCTS snapshot mismatch');
        }
        if (ids.has(String(player.player_id))) throw new Error('MCTS match roster duplicate participant');
        ids.add(String(player.player_id));
        if (typeof player.player_name !== 'string' || !player.player_name.trim()) throw new Error('MCTS match roster name invalid');
      }
      if (!publicDecimal(player.match_id) || String(player.match_id) !== String(matchId)) {
        throw new Error('MCTS match roster match identity mismatch');
      }
    });
    if (forces[1] !== 5 || forces[2] !== 5) throw new Error('MCTS match roster is not a balanced 5v5');
    const unavailable = raw.dataStatus?.reason === 'native_match_rows' && raw.dataStatus.status === 'partial' && item.bans === null;
    if (!unavailable && !Array.isArray(item.bans)) throw new Error('MCTS match bans array missing');
    const banSlots = new Set();
    for (const ban of item.bans ?? []) {
      if (!ban || typeof ban !== 'object' || Array.isArray(ban)) throw new Error('MCTS match ban invalid');
      if (!publicDecimal(ban.match_id) || String(ban.match_id) !== String(matchId)) throw new Error('MCTS match ban match identity mismatch');
      if (!Number.isInteger(ban.ban_slot) || ban.ban_slot < 1 || banSlots.has(ban.ban_slot)) throw new Error('MCTS match ban slot invalid');
      banSlots.add(ban.ban_slot);
      if (!nonNegativeInteger(ban.champion_id)) throw new Error('MCTS match ban champion invalid');
      if (typeof ban.champion_name !== 'string' || !ban.champion_name.trim()) throw new Error('MCTS match ban champion name invalid');
    }
    if (!sameStructure(fact.match, item.match) || !sameStructure(fact.players, item.players) || !sameStructure(fact.bans, item.bans)) {
      throw new Error('MCTS match fact mirror mismatch');
    }
    scanProviderMarks(raw, 0);
    return item;
  }

  // The relay supplies at most 50 events. A separate, explicit request walks
  // the two retained sources before the archive. Keep each cursor independent
  // so overlap, a failed request or a page of duplicates cannot skip a match.
  function matchWindow(player, request, live, now = Date.now()) {
    const owner = id(player), size = 50;
    const cutoff = Math.floor(now / 86400000) * 86400000 - 30 * 86400000;
    const byTime = (a, b) => Date.parse(b.entry_datetime) - Date.parse(a.entry_datetime) ||
      Number(b.match_id) - Number(a.match_id);
    const seen = new Set(), older = [];
    let recent;
    const streams = ['retained', 'stored', 'archive'].map(source => ({ source, offset: 0, buffer: [], end: false }));
    async function fill(stream, options) {
      if (stream.end || stream.buffer.length) return;
      const { source, offset } = stream;
      const retained = source === 'retained';
      const url = retained
        ? playerMatches(owner, false, size, offset) + '&retained=1'
        : playerMatches(owner, source === 'archive', size, offset);
      let raw;
      try { raw = await (retained ? live : request)(url, options); }
      catch (error) {
        // An MCTS-only player may never have had a legacy catalog entry.
        if (source !== 'stored' || error.status !== 404 || error.code !== 'NOT_FOUND') throw error;
        raw = [];
      }
      if (!Array.isArray(raw) || raw.length > size) throw new Error('Invalid stored match page');
      const rows = retained ? mctsHistory(raw, owner) : raw;
      const batch = rows.map(row => {
        if (!positiveMatch(row)) throw new Error('Invalid stored match identity');
        return retained ? row : { ...row, historyOrigin: source };
      }).sort(byTime);
      stream.buffer = batch;
      stream.offset += raw.length;
      stream.end = raw.length < size;
    }
    function positiveMatch(row) {
      return row && /^[1-9]\d*$/.test(String(row.match_id)) && Number.isSafeInteger(Number(row.match_id)) &&
        Number.isFinite(Date.parse(row.entry_datetime));
    }
    return async ({ older: past, page, limit }, options) => {
      if (!recent) {
        const events = mctsHistory(await live(playerMatches(owner, false, size, 0)), owner);
        if (!events.every(positiveMatch)) throw new Error('Invalid live match identity');
        recent = events.filter(row => Date.parse(row.entry_datetime) >= cutoff).sort(byTime);
        for (const event of recent) seen.add(String(event.match_id));
        // Retain valid older provider events even when the cold store lacks them.
        streams.push({ source: 'event', end: true, buffer: events
          .filter(row => Date.parse(row.entry_datetime) < cutoff).sort(byTime) });
      }
      const end = page * limit;
      if (past) {
        while (older.length <= end) {
          options.signal.throwIfAborted();
          const hot = streams.slice(0, 2);
          const filled = await Promise.allSettled(hot.map(stream => fill(stream, options)));
          for (const result of filled) if (result.status === 'rejected') throw result.reason;
          const active = hot.some(stream => stream.buffer.length) ? hot : streams.slice(2);
          if (active !== hot) await fill(streams[2], options);
          const next = active.filter(stream => stream.buffer.length)
            .sort((a,b) => byTime(a.buffer[0],b.buffer[0]))[0];
          if (!next) break;
          const row = next.buffer.shift();
          const key = String(row.match_id);
          if (seen.has(key)) continue;
          seen.add(key);
          older.push(row);
        }
      }
      const source = past ? older : recent;
      return { entries: source.slice(end - limit, end), more: source.length > end };
    };
  }

  function createLoader({ request, current = () => true, changed = () => {} }) {
    let generation = 0, controller, last, state = { status: 'idle', data: null, error: null, meta: null };
    const dispose = () => { generation++; controller?.abort(); last = null; document.removeEventListener('discovery:view-changed', deactivate); };
    const deactivate = () => { if (!current()) dispose(); };
    document.addEventListener('discovery:view-changed', deactivate);
    const publish = value => { state = value; if (current()) changed(state); };
    async function run(path, meta = {}, timeoutMs = 30_000) {
      if (!current()) return;
      controller?.abort();
      const token = ++generation;
      controller = new AbortController();
      last = { path, meta, timeoutMs };
      publish({ status: 'loading', data: null, error: null, meta });
      try {
        const data = await request(path, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]), timeoutMs,
        });
        if (token !== generation || !current()) return;
        publish({ status: 'ready', data, error: null, meta });
        return data;
      } catch (error) {
        if (token !== generation || !current()) return;
        publish({ status: 'error', data: null, error, meta });
      }
    }
    return {
      run,
      // Seed a already-validated page (the outage joint-readiness preload) through
      // the same publish path so the render's snapshot guard still holds. Performs
      // no I/O; paging and retry keep using run().
      seed(data, meta = {}) { publish({ status: 'ready', data, error: null, meta }); },
      retry: () => last && run(last.path, last.meta, last.timeoutMs),
      reset() { generation++; controller?.abort(); last = null; publish({ status: 'idle', data: null, error: null, meta: null }); },
      dispose,
      snapshot: () => state,
    };
  }
  window.DiscoveryArchive = Object.freeze({ playerMatches, playerCharts, match, searchMatch, matchWindow, createLoader, mctsPlayer, mctsPlayerMatches, mctsMatch, mctsProfile, mctsHistory, mctsMatchDetail });
})();
