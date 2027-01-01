// rust-exception: browser-only rendering in the existing Discovery dashboard.
// Live frames and saved observations share one clock. No per-player or per-queue reads.
const countKeys = ["players_in_queues_count", "instance_count", "players_in_matches_count"];
const hasActivity = row => countKeys.some(key => row[key] > 0);
const validCount = value => value === null || (Number.isSafeInteger(value) && value >= 0);

export function checkTicket(data) {
  const latest = data?.trend?.at(-1);
  if (data?.source !== "mcts" || !latest || latest.at !== data.observed_ms ||
      !Number.isSafeInteger(data.observed_ms) || !Number.isSafeInteger(data.age_ms) || data.age_ms < 0 ||
      !Number.isSafeInteger(data.refresh_ms) || data.refresh_ms < 1000 ||
      !Number.isSafeInteger(data.period_ms) || data.period_ms < 1 || data.period_ms > data.refresh_ms ||
      !Array.isArray(data.queues) || data.queues.length !== data.queue_count ||
      !Array.isArray(data.map_games) || data.map_games.length !== data.map_game_count ||
      new Set(data.queues.map(q => q.queue_id)).size !== data.queue_count ||
      data.queues.some(q => !Number.isSafeInteger(q.queue_id) ||
        !countKeys.every(key => validCount(q[key])) || !Array.isArray(q.rotation_lists))) {
    throw Error("Incomplete realm activity");
  }
  return data;
}

// Keep exact provider zeros. Do not interpret a missing value as an empty queue.
export function selectQueues(rows, label, { search, scope, sort }) {
  const query = search.trim().toLowerCase();
  return rows.filter(row => (scope !== "busy" || hasActivity(row)) &&
    (!query || (label(row) + " " + row.queue_id).toLowerCase().includes(query)))
    .sort((a, b) => {
      if (sort === "name") return label(a).localeCompare(label(b)) || a.queue_id - b.queue_id;
      if (sort === "id") return a.queue_id - b.queue_id;
      const columns = countKeys.includes(sort) || sort === "queue_avg_wait_secs" ? [sort] : countKeys;
      for (const key of columns) {
        const diff = (b[key] ?? -1) - (a[key] ?? -1);
        if (diff) return diff;
      }
      return a.queue_id - b.queue_id;
    });
}

export function changes(data) {
  return data.trend.filter((point, i, series) => !i ||
    ["queued", "instances", "players"].some(key => point[key] !== series[i - 1][key]) ||
    point.at - series[i - 1].at > data.period_ms * 2).reverse();
}

// Use the last actual counter transition as the phase reference. The initial
// baseline is not a transition. Leave one capture period for the next sample.
export function nextDelay(data) {
  const { trend, period_ms: tick, refresh_ms: period, observed_ms: time, age_ms: age } = data;
  for (let i = trend.length - 1; i > 0; --i) {
    const cur = trend[i], last = trend[i - 1];
    if (cur.at - last.at > tick * 2) break;
    if (cur.queued === last.queued && cur.instances === last.instances && cur.players === last.players) continue;
    const phase = (time + age - cur.at) % period;
    return Math.min(period, period - phase + tick);
  }
  return period;
}

// The live feed and database use the same compact columns. Keep missing
// counters distinct from measured zeroes and refuse partial roster updates.
const ranges = ["live","1h","24h","7d","30d"];
const metricKeys = ["queued","instances","players","wait"];
const viewPath = view => "/stats/presence?view=realm-" + view;
function validPoint(p) {
  return Number.isSafeInteger(p?.at) && p.at > 0 && Array.isArray(p.rows) && p.rows.length > 0 &&
    metricKeys.slice(0,3).every(key => validCount(p[key])) &&
    p.rows.every(row => Array.isArray(row) && row.length === 7 && Number.isSafeInteger(row[0]) && row[0] > 0 &&
      row.slice(1,6).every(validCount) && (row[6] === null || (Number.isFinite(row[6]) && row[6] >= 0))) &&
    new Set(p.rows.map(row => row[0])).size === p.rows.length;
}
export function checkSeries(value, range) {
  if (value?.source !== "mcts" || value.view !== "realm-" + range ||
      !Number.isSafeInteger(value.step_ms) || value.step_ms < 60_000 ||
      !Array.isArray(value.points) || value.points.length > 168 ||
      !value.points.every((p,i) => validPoint(p) && (!i || p.at > value.points[i-1].at))) {
    throw Error("Invalid activity history");
  }
  return value;
}

export function mergePulse(ticket, frame) {
  const p = frame?.point;
  if (frame?.source !== "mcts" || !validPoint(p) || frame.period_ms !== ticket.period_ms ||
      !Number.isSafeInteger(frame.age_ms) || frame.age_ms < 0 || p.at < ticket.observed_ms ||
      p.rows.length !== ticket.queue_count) return null;
  const byId = new Map(p.rows.map(row => [row[0],row]));
  if (ticket.queues.some(q => byId.get(q.queue_id)?.[1] !== q.sys_site_id)) return null;
  let changed = false;
  const queues = ticket.queues.map(q => {
    const row = byId.get(q.queue_id);
    if (countKeys.every((k,i) => row[i+2] === q[k]) && row[5] === q.queue_avg_wait_secs_raw) return q;
    changed = true;
    return {...q, players_in_queues_count:row[2], instance_count:row[3], players_in_matches_count:row[4],
      queue_avg_wait_secs_raw:row[5], queue_avg_wait_secs:row[6]};
  });
  const {at,queued,instances,players} = p;
  const trend = ticket.trend.filter(point => point.at < at && point.at > at - 600_000);
  trend.push({at,queued,instances,players});
  return {...ticket, queues:changed ? queues : ticket.queues, trend, observed_ms:at, age_ms:frame.age_ms};
}

// Draw a gap across missing checkpoints. Only observations with a matching
// site are eligible for a queue series. Never sum queue wait times.
export function chartValues(observations, index, selected, step) {
  const key = metricKeys[index];
  const values = [];
  for (const point of observations) {
    const row = selected && point.rows?.find(r => r[0] === selected.queue_id && r[1] === selected.sys_site_id);
    let value = selected ? row?.[index === 3 ? 6 : index+2] : point[key];
    const sessions = selected ? row?.[3] : point.instances;
    if (index === 2 && value === 0 && sessions > 0) value = null;
    const previous = values.at(-1);
    if (previous && point.at - previous.at > step * 1.5) values.push({at:previous.at+step,value:null});
    values.push({at:point.at,value:value ?? null});
  }
  return values;
}

// Region selection belongs to recorded observations. A configured site in
// SITE_COMBINE_MAP carries no measurement for that site.
export function regionIds(points) {
  const ids = new Set();
  for (const point of points) for (const [,id] of point.rows) {
    if (Number.isSafeInteger(id) && id > 0) ids.add(id);
  }
  return [...ids].sort((a,b) => a-b);
}

export function regionPoints(points, site) {
  if (!site) return points;
  return points.map(point => {
    const rows = point.rows.filter(row => row[1] === site);
    // Do not turn absent rows or partial counters into a measured zero.
    const total = i => rows.length && rows.every(row => row[i] != null)
      ? rows.reduce((sum,row) => sum + row[i], 0) : null;
    return {at:point.at, rows, queued:total(2), instances:total(3), players:total(4)};
  });
}

export function mount(host, ui) {
  const { A, el, heading, field, search, btn, panel, table, state, fmt } = ui;
  const t = (key, fallback, values) => A.t("realm." + key, values, fallback);
  const time = ms => A.formatDate(ms, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const filters = { scope: "all", search: "", sort: "activity" };
  const expanded = new Set(), openFields = new Set();
  let data, received = 0, timer, controller, failed = false, due = 0, names = {};
  let selectedMap, openMaps = false, openHistory = false;
  const visible = () => !host.hidden && !document.hidden && host.isConnected;
  const game = id => names[A.locale()]?.[id] || names.en?.[id];
  const label = q => game(q.queue_name_msg_id) || t("queue", "Queue") + " #" + q.queue_id;
  const mapLabel = m => game(m.map_name_msg_id) || m.map_name;
  const series = () => [t("queued","Queue entries"), t("instances","Match instances"), t("players","In-match players")];
  const duration = seconds => seconds == null ? "—" : A.formatNumber(seconds, {
    style:"unit", unit:"second", unitDisplay:"short", maximumFractionDigits:1,
  });
  let held = false, sampler, historyRequest, nextPulse = 0;
  const graph = {site:0,sites:[],range:"live",frames:[],series:null,error:false,next:0};
  const endpoint = viewPath("activity");
  const header = heading("realm", t("title", "Realm activity"));
  const tools = el("div", "realm-tools");
  const status = el("span", "stats-meta");
  // The timer updates every sample. Reserve announcements for failures.
  status.setAttribute("role", "timer");
  const play = btn("", () => {
    held = !held;
    if (held) { pause(); stamp(); }
    else { nextPulse = 0; activate(); }
  });
  const totals = window.DiscoveryActivityCounts;
  const counts = totals.create();
  const refresh = btn("", () => { graph.next = 0; totals.refresh(true); void load(); });
  tools.append(status, play, refresh);
  header.append(tools);
  const body = el("div", "stats-body");
  const summary = el("div", "activity-source");
  const renderSummary = overview(summary, {A, t, fmt, label, series, graph, chooseRange, duration, regionName});
  const controls = el("div", "stats-controls");
  const queues = el("div", "realm-queues");
  const extras = el("div", "realm-extras");
  host.replaceChildren(header, counts, body);
  window.DiscoveryLoading.show(body, "dashboard");

  // Source for the two named sites is hirez-relay-rust/src/mcts_overview.rs::region.
  function regionName(id) {
    if (!id) return A.t("discovery.leaderboard.allRegions", undefined, "All regions");
    if (id === 1) return A.t("discovery.region.northAmerica", undefined, "North America");
    if (id === 2) return A.t("discovery.region.europe", undefined, "Europe");
    return t("site","Site") + " #" + id;
  }
  const drawSummary = () => renderSummary(data);

  const details = title => {
    const item = el("details");
    item.append(el("summary", "", title));
    return item;
  };
  function diagnostic(item, key) {
    const fold = details(t("fields", "Source fields"));
    fold.dataset.source = key;
    fold.open = openFields.has(key);
    function update() {
      if (fold.open && !fold.querySelector("pre")) fold.append(el("pre", "", JSON.stringify(item, null, 2)));
      if (fold.open) openFields.add(key);
      else openFields.delete(key);
    }
    if (fold.open) update();
    fold.addEventListener("toggle", () => { if (fold.isConnected) update(); });
    return fold;
  }
  function pairs(values) {
    const list = el("dl", "realm-pairs");
    for (const [title, value] of values) {
      const pair = el("div");
      pair.append(el("dt", "stats-meta", title), el("dd", "", value));
      list.append(pair);
    }
    return list;
  }
  const flag = v => v == null ? "—" : v ? t("yes","Yes") : t("no","No");
  const bounds = (lo, hi) => [fmt(lo), fmt(hi)].join(" – ");
  function queueInfo(row) {
    const content = el("div", "realm-detail");
    const desc = game(row.queue_desc_msg_id) || game(row.short_desc_msg_id);
    if (desc) content.append(el("p", "stats-copy", desc));
    content.append(pairs([
      [t("wait","Average wait"), duration(row.queue_avg_wait_secs)],
      [t("delay","Queue delay"), duration(row.queue_delay_seconds)],
      [t("trade","Trade time"), duration(row.lobby_draft_trade_in_secs)],
      [t("publicSlots","Public slots"), fmt(row.public_slots)],
      [t("friendSlots","Friend slots"), fmt(row.friend_slots)],
      [t("duplicates","Duplicate champions"), flag(row.allow_duplicate_characters)],
      [t("spectate","Spectating allowed"), flag(row.allow_live_spectate)],
      [t("private","Private queue"), flag(row.private_flag)],
      [t("site","Site"), fmt(row.sys_site_id)],
      [t("capacity","Player limit"), fmt(row.max_player_count)],
      [t("team","Players per team"), bounds(row.min_players_per_team, row.max_players_per_team)],
      [t("side","Players per side"), bounds(row.min_players_per_side, row.max_players_per_side)],
      [t("level","Level"), bounds(row.level_min, row.level_max)],
      [t("recommended","Recommended level"), bounds(row.recommended_level_min, row.recommended_level_max)],
      [t("draft","Draft"), flag(row.is_draft_mode_flag)],
      [t("official","Official"), flag(row.official_flag)],
      [t("enabled","Enabled"), flag(row.active_flag)],
      [t("groups","Partitions"), fmt(row.partitions.length)],
      [t("bans","Banned items"), row.banned_items.map(item => "#" + item.item_id).join(", ") || fmt(0)],
      [t("maps","Maps"), fmt(row.rotation_lists.reduce((n,r) => n + r.selection_items.length,0))],
    ]));
    const byId = new Map(data.map_games.map(m => [m.map_game_id, m]));
    for (const rotation of row.rotation_lists) {
      const title = rotation.maps.map(m => m.name).filter(Boolean).join(" · ");
      content.append(el("h3", "", title || t("maps","Maps")));
      const list = el("ul", "realm-map-list");
      for (const item of rotation.selection_items) {
        const m = byId.get(item.map_game_id);
        const name = m ? mapLabel(m) : item.map_name;
        const li = el("li", "", name || "—");
        li.append(el("span", "stats-meta", " #" + item.map_game_id));
        list.append(li);
      }
      content.append(list);
    }
    content.append(diagnostic(row, "queue-" + row.queue_id));
    return content;
  }

  function drawQueues() {
    const matches = selectQueues(data.queues, label, filters);
    const title = t("queues","Queues") + " · " + (matches.length === data.queue_count ? fmt(data.queue_count) : fmt(matches.length) + " / " + fmt(data.queue_count));
    const left = queues.querySelector(".stats-table-wrap")?.scrollLeft ?? 0;
    queues.replaceChildren();
    const rows = matches.map(row => {
      const toggle = btn("", () => {
        if (expanded.has(row.queue_id)) expanded.delete(row.queue_id);
        else expanded.add(row.queue_id);
        disclose(toggle, row);
      }, "realm-toggle");
      toggle.dataset.queue = String(row.queue_id);
      toggle.append(el("span","",label(row)), el("span","stats-meta","#" + row.queue_id));
      return [toggle, ...countKeys.map(k => fmt(row[k])), duration(row.queue_avg_wait_secs), fmt(row.max_player_count), fmt(row.sys_site_id)];
    });
    table(queues, title, [t("queue","Queue"), ...series().slice(0,2), t("reported","Reported in matches"), t("wait","Average wait"), t("capacity","Player limit"), t("site","Site")], rows);
    const wrap = queues.querySelector(".stats-table-wrap");
    if (wrap) wrap.scrollLeft = left;
    for (const [index, row] of matches.entries()) disclose(rows[index][0], row);
  }
  function disclose(toggle, row) {
    const tr = toggle.closest("tr");
    const open = expanded.has(row.queue_id);
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      const detail = el("tr","realm-expanded"), cell = el("td");
      cell.colSpan = tr.cells.length;
      cell.append(queueInfo(row));
      detail.append(cell);
      tr.after(detail);
    } else if (tr.nextElementSibling?.classList.contains("realm-expanded")) {
      tr.nextElementSibling.remove();
    }
  }
  function drawFilters() {
    const input = search(t("find","Queue name or ID"), value => { filters.search = value; drawQueues(); });
    input.querySelector("input").value = filters.search;
    const byName = [["name", t("queue","Queue")], ["id","ID"]];
    const sortBy = value => { filters.sort = value; drawQueues(); };
    controls.replaceChildren(input,
      field(t("queues","Queues"), [["all", t("all","All queues")], ["busy", t("busy","With activity")]],
        filters.scope, value => { filters.scope = value; drawQueues(); }),
      field(t("sort","Sort by"), [["activity", t("activity","Activity")], ...series().map((s,i) => [countKeys[i], s]),
        ["queue_avg_wait_secs", t("wait","Average wait")], ...byName], filters.sort, sortBy));
  }

  function snapshotMetadata() {
    return Object.fromEntries(Object.entries(data).filter(([, value]) => !Array.isArray(value)));
  }
  function drawExtras() {
    const history = details(t("changes","Recent changes"));
    history.open = openHistory;
    history.ontoggle = () => { openHistory = history.open; };
    const past = el("div");
    const points = changes(data);
    table(past, t("history","Recent activity"), [t("time","Time"), ...series().slice(0,2), t("reported","Reported in matches")],
      points.map(p => [time(p.at), fmt(p.queued), fmt(p.instances), fmt(p.players)]));
    if (points.length) history.append(past.querySelector(".stats-table-wrap"));
    const maps = details(t("catalog","Map catalog") + " · " + fmt(data.map_game_count));
    maps.open = openMaps;
    maps.ontoggle = () => { openMaps = maps.open; };
    const games = [...data.map_games].sort((a,b) => mapLabel(a).localeCompare(mapLabel(b)));
    if (games.length) {
      const detail = el("div", "realm-map-data");
      const showMap = value => {
        const game = games.find(m => String(m.map_game_id) === value) || games[0];
        selectedMap = String(game.map_game_id);
        detail.replaceChildren(diagnostic(game, "map"));
      };
      showMap(selectedMap);
      const select = field(t("maps","Maps"), games.map(m => [String(m.map_game_id), mapLabel(m) + " · #" + m.map_game_id]),
        selectedMap, showMap);
      maps.append(select, detail);
    }
    const group = panel();
    if (points.length) group.append(history);
    if (games.length) group.append(maps);
    group.append(diagnostic(snapshotMetadata(), "metadata"));
    extras.replaceChildren(...(group.childElementCount ? [group] : []));
  }

  function paint() {
    const focus = document.activeElement;
    const focusedQueue = focus?.closest("[data-queue]")?.dataset.queue;
    const focusedSource = focus?.closest("[data-source]")?.dataset.source;
    const positions = Array.from(body.querySelectorAll("details[open][data-source] pre"),
      pre => [pre.parentElement.dataset.source, pre.scrollTop, pre.scrollLeft]);
    if (!body.contains(summary)) {
      body.replaceChildren(summary, controls, queues, extras);
      drawFilters();
    }
    drawSummary();
    drawQueues();
    // Keep the selected map, keyboard focus and scroll while the visitor reads.
    if (!extras.contains(focus)) drawExtras();
    else extras.addEventListener("focusout", resumeExtras);
    for (const [key, top, left] of positions) {
      body.querySelector('[data-source="' + key + '"] pre')?.scrollTo(left, top);
    }
    if (focusedQueue) queues.querySelector('[data-queue="' + focusedQueue + '"]')?.focus({preventScroll:true});
    if (focusedSource && !focus.isConnected) {
      body.querySelector('[data-source="' + focusedSource + '"] summary')?.focus({preventScroll:true});
    }
  }
  function resumeExtras(event) {
    if (extras.contains(event.relatedTarget)) return;
    extras.removeEventListener("focusout", resumeExtras);
    if (visible() && data) drawExtras();
  }
  function stamp() {
    body.setAttribute("aria-busy", String(Boolean(controller)));
    refresh.disabled = Boolean(controller);
    refresh.textContent = controller ? t("refreshing","Updating…") : A.t("generated.players.refresh", undefined, "Refresh");
    play.disabled = !data;
    play.textContent = held ? t("resume","Resume") : t("pause","Pause");
    const stale = failed || (data && data.age_ms + Date.now() - received >= 3 * data.period_ms);
    const copy = held ? t("paused","Paused") : stale ? t("stale","Last known data") : t("live","Live");
    status.textContent = data ? copy + " · " + time(data.observed_ms) : "";
    status.classList.toggle("realm-stale", Boolean(stale && !held));
    status.classList.toggle("realm-live", Boolean(data && !held && !stale));
  }
  function chooseRange(range) {
    if (!ranges.includes(range)) return;
    historyRequest?.abort();
    historyRequest = null;
    Object.assign(graph, {range, series:null, error:false, next:0});
    graph.sites = [];
    if (range !== "live") void readHistory();
    else drawSummary();
  }
  async function readHistory() {
    if (historyRequest || !visible() || graph.range === "live") return;
    const task = historyRequest = new AbortController();
    const range = graph.range;
    graph.error = false;
    drawSummary();
    try {
      const value = await A.request(viewPath(range), {signal:task.signal, retries:0});
      if (task === historyRequest) {
        graph.series = checkSeries(value,range);
        graph.sites = regionIds(graph.series.points);
        if (!graph.sites.includes(graph.site)) graph.site = 0;
      }
    } catch {
      if (task === historyRequest) graph.error = true;
    } finally {
      if (task === historyRequest) {
        graph.next = Date.now() + data.refresh_ms;
        historyRequest = null;
        drawSummary();
      }
    }
  }
  function schedule() {
    clearTimeout(timer);
    if (!visible() || held || controller || sampler) return;
    timer = setTimeout(() => {
      if (!visible() || held) return;
      if (!data || Date.now() >= due) void load();
      else void pulse();
    }, Math.max(0, Math.min(due,nextPulse) - Date.now()));
  }
  function remember(p) {
    graph.frames = graph.frames.filter(v => v.at < p.at && v.at > p.at - 600_000);
    graph.frames.push(p);
  }
  async function pulse() {
    if (controller || sampler || !visible() || held || !data) return;
    const active = sampler = new AbortController();
    const start = Date.now();
    totals.refresh();
    if (graph.range !== "live" && start >= graph.next) void readHistory();
    try {
      const frame = await A.request(viewPath("pulse"), {signal:active.signal, retries:0});
      if (sampler !== active) return;
      const updated = mergePulse(data,frame);
      if (!updated) {
        // A roster change needs the full catalog. Other invalid reads back off.
        if (validPoint(frame?.point) && frame.point.at >= data.observed_ms) due = 0;
        else failed = true;
        return;
      }
      const changed = data.queues !== updated.queues;
      received = Date.now();
      failed = false;
      data = updated;
      remember(frame.point);
      if (changed) paint();
      else if (graph.range === "live") drawSummary();
      const metadata = extras.querySelector('[data-source="metadata"] pre');
      if (metadata) metadata.textContent = JSON.stringify(snapshotMetadata(),null,2);
    } catch {
      if (sampler === active) failed = true;
    } finally {
      if (sampler === active) {
        sampler = null;
        nextPulse = failed ? Date.now() + 3 * data.period_ms : Math.max(start + data.period_ms, Date.now() + 100);
        stamp();
        schedule();
      }
    }
  }
  async function load() {
    if (controller || !visible()) return;
    sampler?.abort();
    sampler = null;
    const active = controller = new AbortController();
    stamp();
    if (!held) totals.refresh();
    try {
      const ticket = checkTicket(await A.request(endpoint, { signal: active.signal, retries:0 }));
      if (active !== controller) return;
      data = ticket;
      received = Date.now();
      failed = false;
      nextPulse = received + data.period_ms;
      due = received + nextDelay(data);
      const point = data.trend.at(-1);
      remember({...point,rows:data.queues.map(q=>[q.queue_id,q.sys_site_id,...countKeys.map(k=>q[k]),q.queue_avg_wait_secs_raw,q.queue_avg_wait_secs])});
      paint();
      if (graph.range !== "live" && received >= graph.next) void readHistory();
    } catch {
      if (active !== controller) return;
      failed = true;
      due = Date.now() + (data?.refresh_ms ?? 60_000);
      nextPulse = data ? Date.now()+data.period_ms : due;
      if (!data) state(body, A.t("async.error", undefined,"This section could not be loaded."), load);
    } finally {
      if (active === controller) {
        controller = null;
        stamp();
        schedule();
      }
    }
  }
  function pause() {
    clearTimeout(timer);
    controller?.abort();
    sampler?.abort();
    historyRequest?.abort();
    controller = sampler = historyRequest = null;
  }
  function activate() {
    if (!visible()) return;
    if (!held) totals.refresh();
    header.querySelector("h1").textContent = t("title","Realm activity");
    if (data) { drawFilters(); paint(); }
    if (!data || (!held && Date.now() >= due)) void load();
    else { stamp(); schedule(); }
  }
  document.addEventListener("discovery:view-changed", event => {
    if (event.detail.view !== "stats-realm") pause();
  });
  document.addEventListener("discovery:locale-changed", () => {
    if (visible()) activate();
  });
  document.addEventListener("visibilitychange", () => document.hidden ? pause() : activate());
  window.addEventListener("pagehide", pause);
  window.addEventListener("pageshow", activate);
  window.addEventListener("paladinscat:time-zone-change", () => { if (visible() && data) { stamp(); drawSummary(); drawExtras(); } });
  // Only the selected queue and map message IDs from the pinned game-client CSVs.
  // A missing translation falls back to English, then the provider identifier.
  fetch("/app/discovery-realm-names.json").then(r => r.ok ? r.json() : {}).then(value => {
    names = value;
    if (visible() && data) paint();
  }).catch(() => {});
  return {activate};
}

// Share the live Player activity components, scoped utilities and chart palette.
// Site-specific charts use observed queue rows, never the global trend totals.
function overview(host, ui) {
  const { createRoot, createElement: h, HourlyCardHeader, ActivityBar, LineChartComponent, stationaryChartSeries } =
    window.DiscoveryActivity.charts;
  const root = createRoot(host);
  const selected = ["all", "all"];
  let reported = false, wait = false;
  const { A, t, fmt, label, series, graph, chooseRange, duration, regionName } = ui;
  const card = "pc-card min-w-0 p-3 sm:p-4";
  const headerRow = "grid realm-bar-row gap-2 border-b border-pc-border/30 px-1 pb-1 text-center text-xs uppercase text-pc-text-muted";
  const rowClass = "grid realm-bar-row items-center gap-2 rounded px-1 py-1 hover:bg-pc-bg-secondary/50";
  const allQueues = () => A.t("playerActivity.allQueues", undefined, "All queues");
  const queueLabel = () => A.t("playerActivity.queue", undefined, "Queue");

  function panel(data, column, redraw) {
    const index = column === 0 ? 1 : (reported ? 2 : 0);
    const key = countKeys[index];
    const color = column ? stationaryChartSeries.violet : stationaryChartSeries.sky;
    const labels = series();
    const queues = data.queues.map(q => ({ queueId:q.queue_id, queueName:label(q) }))
      .sort((a,b) => a.queueName.localeCompare(b.queueName));
    const ordered = selectQueues(data.queues, label, { scope:"all", search:"", sort:"activity" });
    const selection = ordered.find(q => q.queue_id === selected[column]);
    const rows = selection ? [selection] : ordered.filter(hasActivity);
    const total = selection ? selection[key] : data.trend.at(-1)[metricKeys[index]];
    const unavailable = total == null || (index === 2 && total === 0 && rows.some(q => q.instance_count > 0));
    const maximum = Math.max(1, ...rows.map(q => q[key] ?? 0));
    const title = column ? t("byQueue","Players by queue") : t("matches","Matches by queue");
    const help = column ? t("note","Players can join multiple queues. The game can report zero players while matches are running.")
      : t("matchHelp","Each instance represents one session reported for this queue.");
    const modes = column ? h("span", {role:"group", "aria-label":title, className:"inline-flex items-center gap-1 tracking-tight realm-modes"},
      ...[0, 2].map(k => h("button", {type:"button", key:k, "aria-pressed":index === k,
        className:index === k ? "font-semibold text-pc-accent" : "hover:text-pc-text",
        onClick:() => { reported = k === 2; wait = false; redraw(); }}, labels[k]))) : null;
    return h("section", {className:card},
      h(HourlyCardHeader, { title, helpText:help, subtitle:modes, queueLabel:queueLabel(),
        allQueuesLabel:allQueues(), queues, selectedQueue:selection?.queue_id ?? "all",
        onQueueChange:value => { selected[column] = value; if (column) wait = false; redraw(); }, total:unavailable ? null : total, formatNumber:fmt }),
      unavailable ? h("p",{className:"text-xs text-pc-text-secondary mb-3"},
        t("unavailable","Unavailable") + (total === 0 ? " · " + t("zero","Providers may report zero players even when there are match instances.") : "")) : null,
      h("div", {className:headerRow}, h("span",null,queueLabel()),h("span",null,labels[index]),h("span",null,"Σ")),
      rows.length ? rows.map(q => {
        const value = index === 2 && q[key] === 0 && q.instance_count > 0 ? null : q[key];
        const name = label(q);
        return h("button", {key:q.queue_id, type:"button", className:rowClass, "data-realm-row":q.queue_id,
          "aria-pressed":selection?.queue_id===q.queue_id,
          onClick:()=>{selected[column]=selection ? "all" : q.queue_id; if (column) wait=false; redraw();}},
          h("span", {className:"text-xs text-pc-text-secondary",title:name + " #" + q.queue_id},name),
          value == null ? h("span",{className:"text-xs text-pc-text-muted text-center"},"—") :
            h(ActivityBar, {entry:{total:value,regions:{[name]:value}},max:maximum,formatNumber:fmt,colors:{[name]:color}}),
          h("span",{className:"text-right font-mono text-xs font-semibold " + (value ? "text-pc-text" : "text-pc-text-muted")},fmt(value)));
      }) : unavailable ? null : h("p",{className:"text-xs text-pc-text-muted mt-2"},t("empty","No queue activity reported.")));
  }

  function trendSeries(data, column, observations) {
    const labels = series();
    const selection = data.queues.find(q => q.queue_id === selected[column]);
    const index = column === 0 ? 1 : selection && wait ? 3 : (reported ? 2 : 0);
    const live = graph.range === "live";
    const samples = live && selection ? graph.frames : observations;
    const step = live ? data.period_ms : graph.series?.step_ms;
    const target = !live && selection && graph.site ? {queue_id:selection.queue_id,sys_site_id:graph.site} : selection;
    const points = chartValues(samples,index,target,step);
    const title = index === 3 ? t("wait","Average wait") : labels[index];
    const tone = column ? "violet" : "sky";
    const format = index === 3 ? duration : fmt;
    const hasValues = points.some(p => p.value != null);
    const showDate = !live && graph.range !== "1h";
    const clock = at => A.formatDate(at, {
      ...(showDate ? {month:"short",day:"numeric"} : {}),hour:"2-digit",minute:"2-digit",
      ...(live ? {second:"2-digit"} : {}),hour12:false,
    });
    const context = selection ? label(selection) + " #" + selection.queue_id : allQueues();
    const last = points.at(-1);
    const caption = last ? context + " · " + clock(last.at) : context;
    return h("div", {className:"flex min-h-0 flex-1 flex-col pt-4 realm-series"},
      h("div", {className:"realm-series-head"},
        h("div", {className:"inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pc-text-muted"},
          h("span",{className:"h-2 w-2 rounded-full " + (column ? "bg-violet-400" : "bg-pc-accent")}), title),
        h("span", {className:"font-mono text-xs font-semibold text-pc-text"},format(last?.value))),
      h("div",{className:"text-xs text-pc-text-secondary mt-1"},caption),
      hasValues ? h(LineChartComponent,{
        data:points.map(p => ({clock:clock(p.at),reading:p.value})),xKey:"clock",yKeys:["reading"],height:190,
        colors:[stationaryChartSeries[tone]],showLegend:false,showTooltip:true,
        showDots:points.length<=24 || points.filter(p=>p.value!=null).length<3,
        showValueLabels:points.length<=10, valueLabelFormatter:v=>v==null ? "" : format(v),
        tooltipValueFormatter:v=>[format(v),title],
      }) : h("p",{className:"stats-meta realm-series-empty"},t("unavailable","Unavailable")));
  }

  return function draw(data) {
    const redraw = () => draw(data);
    const live = graph.range === "live";
    const date = at => A.formatDate(at, { month:"short",day:"numeric",hour:"numeric",minute:"2-digit" });
    const observations = live ? (selected.every(id=>id!=="all") ? graph.frames : data.trend)
      : regionPoints(graph.series?.points || [],graph.site);
    const selectedQueue = selected[1] !== "all" && data.queues.some(q => q.queue_id === selected[1]);
    const span = observations.length ? date(observations[0].at) + " – " + date(observations.at(-1).at) : "";
    const rangeName = value => value === "live" ? t("live","Live") :
      A.formatNumber(parseInt(value,10), {style:"unit",unit:value.endsWith("h")?"hour":"day",unitDisplay:"narrow"});
    const labelTime = t("range","Time range");
    const trendControls = h("div", {className:"realm-trend-tools"},
      h("div", { className:"realm-modes realm-ranges", role:"group", "aria-label":labelTime },
        ...ranges.map(range=>h("button", {key:range,type:"button","data-range":range,
          "aria-pressed":range===graph.range,onClick:()=>chooseRange(range)}, rangeName(range)))),
      !live && graph.sites.length ? h("select",{
        "aria-label":t("region","Region"),className:"reference-filter",value:graph.site,
        onChange:event=>{graph.site=Number(event.target.value);redraw();}},
        [0,...graph.sites].map(id=>h("option",{key:id,value:id},regionName(id)))) : null,
      selectedQueue ? h("div",{className:"realm-modes",role:"group","aria-label":t("byQueue","Players by queue")},
        ...[false,true].map(isWait=>h("button",{type:"button",key:String(isWait),"aria-pressed":wait===isWait,
          onClick:()=>{wait=isWait;redraw();}}, isWait ? t("wait","Average wait") : series()[reported ? 2 : 0]))) : null);
    const message = graph.error ? t("stale","Last known data") : span;
    root.render(h("div", {className:"w-full min-w-0 space-y-6"},
      h("div", {className:"grid grid-cols-1 gap-4 lg:grid-cols-2"},
        panel(data, 0, redraw), panel(data, 1, redraw)),
      h("section", {className:card+" realm-trend"},
        h("div",{className:"border-b border-pc-border/50 pb-3 realm-trend-head"},
          h("div",null,h("h2",{className:"text-sm font-bold text-pc-text"}, t("trend","Recent trend")),
            h("p",{className:"mt-0.5 text-xs text-pc-text-muted"},message)),
          trendControls),
        graph.error ? h("button",{type:"button",className:"reference-filter",onClick:()=>chooseRange(graph.range)},
          A.t("generated.players.refresh",undefined,"Refresh")) : null,
        !live && !graph.series ? h("p",{className:"stats-meta realm-series-empty",role:"status"},
          graph.error ? t("unavailable","Unavailable") : t("refreshing","Updating…")) :
        h("div", {className:"flex min-h-[30rem] flex-col lg:min-h-0 lg:flex-row lg:gap-6"},
          trendSeries(data,0,observations),
          h("div",{className:"my-4 border-t border-pc-border/60 lg:my-0 lg:border-l lg:border-t-0"}),
          trendSeries(data,1,observations)))));
  };
}
