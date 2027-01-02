// rust-exception: rung 4. The existing browser DOM module runs in JavaScript and cannot import Rust directly.
/* Match and leaderboard views reuse app/matches, app/players and lib/api-client.ts contracts. */
(() => {
  'use strict';
  const A = window.DiscoveryApp; if (!A) return;
  const message = (key, fallback, values) => A.message(key, values, fallback);
  function attribute(node, name, value) { if (value?.discoveryMessage) window.DiscoveryLocale.bind(node, value.key, value.fallback, name, value.values, true); else node.setAttribute(name, value); }
  const roleLabel=role=>['Global','Frontline','Damage','Flank','Support'].includes(role)?message('common.roles.'+role.toLowerCase(),role):role;
  const reads = new Map(), sequences = new WeakMap();
  let rosterRequest;
  const el = (tag, cls = '', text = '') => { const n = document.createElement(tag); n.className = cls; A.setText(n, text); return n; };
  // Share the champion directory's class buttons with the migrated filters.
  A.roleFilter = (label, entries, value, change, fieldClass = 'discovery-field') => {
    const wrapper = el('div', fieldClass), caption = el('span', '', label), group = el('div', 'champion-role-filter');
    group.setAttribute('role', 'group'); attribute(group, 'aria-label', label);
    const buttons = entries.map(([key, text]) => {
      const control = el('button', 'champion-role-button'); control.type = 'button';
      if (['Frontline', 'Damage', 'Flank', 'Support'].includes(key)) {
        const image = el('img'); image.src = '/images/icons/Class_' + (key === 'Frontline' ? 'Front_Line' : key) + '_Icon.avif';
        image.alt = ''; image.setAttribute('aria-hidden', 'true'); image.width = 20; image.height = 20; control.append(image);
      }
      control.append(el('span', '', text));
      control.addEventListener('click', () => { setValue(key); change(key); });
      group.append(control); return [key, control];
    });
    function setValue(selected) { for (const [key, control] of buttons) { const active = key === selected; control.classList.toggle('is-active', active); control.setAttribute('aria-pressed', String(active)); } }
    setValue(value); wrapper.append(caption, group); return wrapper;
  };
  const numeric = value => value != null && value !== '' && Number.isFinite(Number(value));
  const fmt = (v, digits = 0) => numeric(v) ? A.formatNumber(Number(v), { maximumFractionDigits: digits }) : '—';
  const pct = v => numeric(v) ? A.formatNumber(Number(v), {minimumFractionDigits:2,maximumFractionDigits:2}) + '%' : '—';
  const duration = value => numeric(value) ? message('common.format.durationShort','{minutes}m {seconds}s',{minutes:fmt(Math.floor(Number(value)/60)),seconds:fmt(Math.round(Number(value)%60))}) : '—';
  function button(label, action, cls = 'reference-filter') { const n = el('button', cls, label); n.type = 'button'; n.addEventListener('click', action); return n; }
  function link(label, path) { const n = el('a', 'browse-link', label); n.href = path; return n; }
  function playerLink(row, name, path) { const node=link(name,path);if(window.DiscoveryPlayerName)window.DiscoveryPlayerName.prepare(node,String(name),{player_id:row.player_id??row.playerId??row.id});return node; }
  function field(label, type, value = '') { const n = el('label', 'discovery-field', label), input = el('input'); input.type = type; input.value = value; attribute(input, 'aria-label', label); n.append(input); return { n, input }; }
  function select(label, entries, value, change) { const n = el('label', 'discovery-field', label), input = el('select'); attribute(input, 'aria-label', label); for (const [v, text] of entries) { const option = el('option', '', text); option.value = v; input.append(option); } input.value = value; if (change) input.addEventListener('change', () => change(input.value)); n.append(input); return { n, input }; }
  function heading(host, title) { host.replaceChildren(el('h1', '', title)); attribute(host, 'aria-label', title); }
  function state(host, copyValue, retry) { host.replaceChildren(el('p', 'discovery-copy', copyValue)); if (retry) host.append(button(message("async.tryAgain","Try again"), retry)); host.classList.add('discovery-state'); }
  function table(host, columns, rows, sorting) { const wrap = el('div', 'discovery-table-wrap'); wrap.tabIndex = 0; const t = el('table', 'discovery-table'), head = el('thead'), tr = el('tr'); columns.forEach((col, index) => { const th = el('th', '', col); th.scope = 'col'; if (sorting?.index === index) th.setAttribute('aria-sort', sorting.direction === 'asc' ? 'ascending' : 'descending'); tr.append(th); }); head.append(tr); const body = el('tbody'); for (const values of rows) { const row = el('tr'); values.forEach(value => { const td = el('td'); if (value instanceof Node) td.append(value); else A.setText(td, value ?? '—'); row.append(td); }); body.append(row); } t.append(head, body); wrap.append(t); host.append(wrap); }
  async function read(path, refresh = false) { path=A.scopedPath(path); if (refresh) reads.delete(path); const old = reads.get(path); if (old && Date.now() - old.time < 60000) return old.promise; if (reads.size > 64) reads.delete(reads.keys().next().value); const promise = A.request(path).catch(error => { reads.delete(path); throw error; }); reads.set(path, { time: Date.now(), promise }); return promise; }
  async function roster() { if (!rosterRequest) rosterRequest = Promise.all(['/data/champion-data.json', '/app/champion-titles.json?v=card-ids-1'].map(async path => { const r = await fetch(path, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw Error('Champion reference unavailable'); return r.json(); })).then(([data, ids]) => Object.entries(data).map(([slug, champion]) => ({ ...champion, slug, id: Number(ids.championIds[slug]) })).sort((a,b) => a.name.localeCompare(b.name))).catch(error => { rosterRequest = null; throw error; }); return rosterRequest; }
  function rows(raw) { if (Array.isArray(raw)) return raw; if (Array.isArray(raw?.data)) return raw.data; throw Error('Invalid directory response'); }
  function date(value) { if (!value) return '—'; const d = new Date(value); return Number.isFinite(d.getTime()) ? A.formatDate(d, {dateStyle:"medium",timeStyle:"short"}) : '—'; }
  function pager(host, page, total, change) { const n = el('div', 'discovery-toolbar browse-pagination'); const prev = button(message("skins.previous","Previous"), () => change(page - 1)); prev.disabled = page <= 1; const next = button(message("skins.next","Next"), () => change(page + 1)); next.disabled = page >= total; n.append(prev, el('span', 'discovery-copy', message('skins.pageStatus','Page {page} of {total}',{page:fmt(page),total:fmt(Math.max(1,total))})), next); host.append(n); }
  function begin(host, message) { const seq = (sequences.get(host) || 0) + 1; sequences.set(host, seq); host.setAttribute('aria-busy', 'true'); state(host, message); return seq; }
  const latest = (host, seq) => sequences.get(host) === seq;

  // Match snapshots use the same persisted/display aliases as lib/api-client.ts.
  function normalizeRatingSnapshot(row) {
    const numberOrNull = value => numeric(value) ? Number(value) : null;
    const before = numberOrNull(row.mu_before) ?? numberOrNull(row.queue_mu_pre);
    const after = numberOrNull(row.mu_after) ?? numberOrNull(row.queue_mu_post);
    return { ...row, mu_before: before, mu_after: after,
      phi_before: numberOrNull(row.phi_before) ?? numberOrNull(row.queue_phi_pre),
      phi_after: numberOrNull(row.phi_after) ?? numberOrNull(row.queue_phi_post),
      mu_change: numberOrNull(row.mu_change) ?? (before != null && after != null ? Math.round((after - before) * 100) / 100 : null) };
  }

  const matchNav = el('button', 'rail-button'); matchNav.type = 'button'; attribute(matchNav,'aria-label',message("nav.matches",'Matches')); matchNav.setAttribute('aria-controls', 'matches-directory-page'); matchNav.dataset.discoveryGroup = 'Matches'; matchNav.dataset.navigationKey='Matches';
  matchNav.insertAdjacentHTML('afterbegin', '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-swords" aria-hidden="true" focusable="false"><path d="m13 19 6-6"></path><path d="M14.5 17.5 3.586 6.586A2 2 0 013 5.172V3h2.172a2 2 0 011.414.586L17.5 14.5"></path><path d="m14.828 6.172 2.586-2.586A2 2 0 0118.828 3H21v2.172a2 2 0 01-.586 1.414l-2.586 2.586"></path><path d="m16 16 4 4"></path><path d="m19 21 2-2"></path><path d="m5 14 4 4"></path><path d="m5 21-2-2"></path><path d="M7.5 16.5 4 20"></path></svg>'); const navText = el('span', 'rail-label', message("nav.matches","Matches")); navText.setAttribute('aria-hidden', 'true'); matchNav.append(navText);
  const matchAnchor=document.querySelector('.rail-main [aria-label="Players"]')||document.querySelector('.rail-main [aria-label="Leaderboard"]');
  if(matchAnchor)matchAnchor.after(matchNav);else document.querySelector('.rail-main')?.append(matchNav);
  matchNav.addEventListener('click', () => A.navigate('/matches'));

  let matchState;
  function matches() {
    const host = A.createPage('matches-directory', message("nav.matches","Matches"), 'Matches');
    if (!matchState) {
      heading(host, message("nav.matches","Matches")); const form = el('form', 'discovery-toolbar browse-match-filters');
      const id = field(message("generated.matches.matchId","Match ID"), 'text'), champion = select(message("generated.matches.champion","Champion"), [['',message("generated.stats.allChampions","All champions")]], ''), region = select(message("generated.matches.region","Region"), [['',message("generated.matches.all","All regions")],['NA',message('discovery.region.northAmerica','North America')],['EU',message('discovery.region.europe','Europe')]], ''), day = field(message("generated.matches.date.eb9a4bc","Date"), 'date'), hour = select(message("generated.matches.localTime","Hour"), [['',message("generated.matches.allHours","All hours")], ...Array.from({ length:24 },(_,v) => [String(v),String(v).padStart(2,'0') + ':00'])], '');
      id.input.inputMode = 'numeric'; hour.input.disabled = true; day.input.addEventListener('change', () => { hour.input.disabled = !day.input.value; if (!day.input.value) hour.input.value = ''; });
      const search = el('button', 'reference-filter is-active', message("generated.search.search","Search")); search.type = 'submit'; const error = el('p', 'discovery-copy'); error.setAttribute('role','status'); const output = el('div');
      const reset = button(message("generated.matches.reset","Reset"), () => { form.reset(); hour.input.disabled = true; error.textContent = ''; matchState.filtered = false; matchState.page = 1; void loadMatches(); });
      form.append(id.n,champion.n,region.n,day.n,hour.n,search,reset); host.append(form,error,output);
      matchState = { host, form, id:id.input,champion:champion.input,region:region.input,day:day.input,hour:hour.input,error,output,page:1,filtered:false };
      form.addEventListener('submit', event => { event.preventDefault(); const value = id.input.value.trim(); if (value) { if (!/^[1-9]\d{0,11}$/.test(value)) { A.setText(error,message('matches.invalidMatchId','Enter a valid positive match ID.')); return; } A.navigate('/matches/' + value); return; } error.textContent = ''; matchState.filtered = true; matchState.page = 1; void loadMatches(); });
      void roster().then(data => data.forEach(c => { const option = el('option','',c.name); option.value = String(c.id); champion.input.append(option); })).catch(() => { champion.input.disabled = true; });
      void loadMatches();
    }
    A.open('matches-directory');
  }
  async function loadMatches(refresh = false) {
    const s = matchState; s.result=null; const seq = begin(s.output, message("async.loading","Loading matches…")); window.DiscoveryLoading?.show(s.output,"table");
    let path = '/matches/overview';
    if (s.filtered) { const q = new URLSearchParams({ queueId:'486',page:String(s.page),perPage:'20',timeZone:A.timeZone() }); for (const [key,value] of [['championId',s.champion.value],['region',s.region.value],['date',s.day.value],['hour',s.hour.value]]) if(value) q.set(key,value); path = '/matches/search?' + q; }
    try { const raw = await read(path,refresh); if (!latest(s.output,seq)) return; const entries = s.filtered ? rows(raw) : raw.recent; if(!Array.isArray(entries)) throw Error('Invalid match list'); s.result={raw,entries}; renderMatches(s); }
    catch(error) { if(latest(s.output,seq)) state(s.output,message('async.couldNotLoad',error.message),()=>void loadMatches(true)); }
    finally { if(latest(s.output,seq)) s.output.setAttribute('aria-busy','false'); }
  }

  function renderMatches(s) {
    if(!s.result)return;const {raw,entries}=s.result;
    s.output.replaceChildren();s.output.classList.remove('discovery-state');
    if(!entries.length)s.output.append(el('p','discovery-copy',message('generated.matches.noMatchingGames','No matches meet these filters.')));
    else {
      if(s.filtered)s.output.append(el('p','discovery-copy',message('common.summary.valueMetric','{value} matching Ranked Siege matches',{value:fmt(raw.total),metric:String(message('generated.matches.ranked','Ranked Siege'))+' '+String(message('generated.matches.matches','matches'))})));
      const labels = [message('generated.players.match.0335207','Match'),message('generated.matches.map','Map'),message('generated.players.time','Started'),message('generated.matches.duration','Duration'),message('generated.matches.region','Region')];
      const desktop = el('div','matches-desktop-list');
      table(desktop,labels,entries.map(m=>[link(String(m.match_id),'/matches/'+m.match_id),m.map,date(m.entry_datetime),duration(m.duration_seconds),m.region]));
      const mobile = el('ul','matches-mobile-list');
      for (const m of entries) {
        const item = el('li'), target = link('', '/matches/'+m.match_id);
        target.className = 'matches-mobile-summary';
        const title = el('div','matches-mobile-title');
        title.append(el('strong','',m.map || '—'),el('span','',String(labels[0])+' '+String(m.match_id)));
        const details = el('dl','matches-mobile-details');
        for (const [label,value] of [[labels[2],date(m.entry_datetime)],[labels[3],duration(m.duration_seconds)],[labels[4],m.region]]) {
          const pair = el('div'); pair.append(el('dt','',label),el('dd','',value ?? '—')); details.append(pair);
        }
        target.append(title,details); item.append(target); mobile.append(item);
      }
      s.output.append(desktop,mobile);
    }
    if(s.filtered)pager(s.output,s.page,Number(raw.page?.totalPages)||1,page=>{s.page=page;void loadMatches();});
  }

  let scoreboardModule;
  function loadScoreboard() {
    return scoreboardModule ||= (window.DiscoveryApi?.mctsPreview === true
      ? import('./discovery-scoreboard.js?v=15')
      : import('./discovery-scoreboard.js?v=13')).catch(error => { scoreboardModule = null; throw error; });
  }

  function mountScoreboard(output, detail, identity) {
    if (!window.DiscoveryScoreboard) throw Error('Scoreboard unavailable.');
    const scoreboard = el('div', 'dashboard-match-scoreboard');
    scoreboard.dataset.scoreboardRoot = '';
    output.append(scoreboard);
    window.DiscoveryScoreboard.mount(scoreboard, detail, identity);
    return scoreboard;
  }

  // A history observation is deliberately separate from the full match contract.
  // It can populate the native board, never a team total, build or access grant.
  async function matchSummary(output, data, requested, id, identity, current, retry) {
    const player = requested ?? String(data.observedPlayer ?? '');
    if (!/^[1-9]\d*$/.test(player) || !Number.isSafeInteger(Number(player)) ||
        (!requested && !data.summaryProfile) || (data.observedPlayer != null && String(data.observedPlayer) !== player)) return false;
    const [row] = window.DiscoveryArchive.mctsHistory([data.summary], player);
    if (String(row.match_id) !== id || !Number.isFinite(Date.parse(row.entry_datetime))) return false;
    const profile = data.summaryProfile;
    let owner;
    if (profile) {
      for (const item of [profile,profile.player]) {
        if (!item || (item.player_id != null && String(item.player_id) !== player) ||
            ['private','is_private','private_profile','privacy_flag'].some(key=>item[key]!=null && ![false,0,'0'].includes(item[key])) ||
            String(item.status).toLowerCase()==='private') return false;
      }
      owner = window.DiscoveryArchive.mctsProfile(profile, player);
    }
    const champion = row.champion_name || (row.champion_id && (await roster().catch(() => [])).find(c => c.id === row.champion_id)?.name);
    if (!current()) return true;
    const playerLabel = message('mctsProfile.playerId','Player #{value1}',{value1:player});
    const label = owner?.name || String(playerLabel);
    const notice = el('div','discovery-toolbar');
    notice.setAttribute('role','status');
    notice.append(link(owner?.name || playerLabel, '/players/'+player+'/matches'),
      el('span','discovery-copy','MCTS'),
      el('span','discovery-copy',message('generated.players.recentMatches','Recent matches')));
    const {kills,deaths,assists} = row;
    if (row.task_force && !row.dodged && [424,428,437,452,469,486].includes(row.queue_id)) {
      const coverage = el('span','discovery-copy','1 / 10 ');
      coverage.append(el('span','',message('generated.stats.players','players')));
      notice.append(coverage);
    } else {
      notice.append(el('span','discovery-copy',message('generated.matches.matchDetailsUnavailable','Match details unavailable')));
    }
    if (!row.dodged && deaths > 0 && kills != null && assists != null) {
      notice.append(el('strong','', 'KDA '+((kills + assists / 2) / deaths).toFixed(2)));
    }
    notice.append(button(message('async.tryAgain','Try again'), retry));
    output.classList.remove('discovery-state');
    output.replaceChildren();
    const team = row.task_force;
    if (team && !row.dodged) {
      const marks = {source:'mcts', authoritative:false, stats_eligible:false, provisional:true};
      const match = {
        ...marks, match_id:row.match_id, queue_id:row.queue_id, entry_datetime:row.entry_datetime,
        map:row.map ?? null,
        duration_seconds:row.duration_seconds, limited:true,
        is_ranked:[486,428].includes(row.queue_id) ? true : [424,437,452,469].includes(row.queue_id) ? false : null,
        winning_task_force:row.win_status === 'Winner' ? team : row.win_status === 'Loser' ? 3-team : null,
      };
      const participant = {
        ...row, player_name:label, champion_name:champion || null, damage_done_physical:row.damage_done ?? null,
        profile_snapshot:owner?.level != null ? {level:owner.level} : null,
      };
      mountScoreboard(output, {...marks, coverage:'player-history', match, players:[participant]}, identity);
    } else {
      // Unassigned players and dodges do not belong in either team's rows.
      const queue = ({486:['generated.matches.ranked','Ranked'],424:['stats.performance.siege','Siege'],
        437:['discovery.mode.payload','Payload'],452:['stats.performance.onslaught','Onslaught'],
        469:['stats.scope.teamDeathmatch','Team Deathmatch']})[row.queue_id];
      table(output, [message('generated.matches.champion','Champion'), message('generated.players.queue','Queue'),
        message('generated.matches.date.eb9a4bc','Date'),message('generated.matches.duration','Duration'),
        message('generated.players.result','Result'),message('common.playerChampions.kdaShort','K / D / A')],
        [[champion||'—',queue?message(...queue):'#'+row.queue_id,date(row.entry_datetime),duration(row.duration_seconds),
          row.dodged?message('generated.players.dodged','Dodged'):row.win_status||'—',[kills,deaths,assists].map(value=>fmt(value)).join(' / ')]]);
    }
    output.append(notice);
    return true;
  }

  async function matchDetail(path, match) {
    const id = match[1], view = 'match-detail-' + id;
    const params = new URL(path,location.origin).searchParams, older = params.get('source') === 'archive';
    const stored = !older && params.get('source') === 'stored';
    const preview = !older && !stored && window.DiscoveryApi?.mctsPreview === true;
    const candidate = params.get('player');
    const player = preview && /^[1-9]\d*$/.test(candidate) && Number.isSafeInteger(Number(candidate)) ? candidate : null;
    const reference = preview && params.get('reference') === 'tempest';
    const context = [player && 'player=' + player, reference && 'reference=tempest'].filter(Boolean).join('&');
    const host = A.createPage(view,message('generated.players.matchValue1','Match {value1}',{value1:id}),'Matches');
    window.DiscoveryScoreboard?.destroy(host.querySelector('[data-scoreboard-root]'));
    heading(host,message('generated.players.matchValue1','Match {value1}',{value1:id}));
    host.querySelector('h1').classList.add('dashboard-match-heading');
    const output = el('div'), actions = el('div','dashboard-match-actions');
    const share = el('button','dashboard-share-link',message('discovery.match.share','Copy link'));
    share.type='button'; share.setAttribute('aria-live','polite');
    share.addEventListener('click', async () => {
      const url = location.origin + '/matches/' + id + (older ? '?source=archive' : stored ? '?source=stored' : context ? '?' + context : '');
      try { await navigator.clipboard.writeText(url); }
      catch { const box = el('input','dashboard-share-fallback'); box.value = url; box.readOnly = true; host.append(box); box.select(); try { document.execCommand('copy'); } catch {} box.remove(); }
      share.textContent = message('discovery.match.share.copied','Link copied');
      setTimeout(() => { share.textContent = message('discovery.match.share','Copy link'); }, 2000);
    });
    let requestController;
    const olderAction=el('button','reference-filter',message('history.loadOlderMatch','Load older match'));
    olderAction.type='button';
    olderAction.addEventListener('click',()=>{if(older)void load(true);else A.navigate('/matches/'+id+'?source=archive');});
    actions.append(share);
    if(!older && !preview && !stored) actions.append(olderAction);
    host.append(actions, output);
    A.open(view);
    const leave=()=>{if(A.currentPath()!==path){requestController?.abort();document.removeEventListener('discovery:view-changed',leave);}};
    document.addEventListener('discovery:view-changed',leave);
    const load = async () => {
      requestController?.abort();
      const controller=new AbortController();
      requestController=controller;
      olderAction.disabled=true;
      olderAction.setAttribute('aria-pressed',String(older));
      window.DiscoveryScoreboard?.destroy(output.querySelector('[data-scoreboard-root]'));
      const seq=begin(output,message("async.loading","Loading match…"));
        window.DiscoveryLoading?.show(output,'match');
      const current=()=>latest(output,seq)&&output.isConnected&&!controller.signal.aborted&&A.currentPath()===path;
      try {
        const endpoint = preview ? window.DiscoveryArchive.mctsMatch(id) + (context ? '&' + context : '') : window.DiscoveryArchive.match(id,older);
        // An upstream 502 can arrive before the lazy scoreboard module. Wait
        // for its import and the viewer identity before choosing a renderer.
        const get = (route, timeoutMs=130000) => A.request(route,{timeoutMs,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(timeoutMs)])});
        let pendingArena;
        const [response,identity] = await Promise.all([
          (preview && window.DiscoveryApi?.mctsRead ? window.DiscoveryApi.mctsRead(get,endpoint, pending => { pendingArena = pending; }) : get(endpoint))
            .then(raw=>({raw}),error=>({error})),
          A.getUser(true),loadScoreboard()
        ]);
        if(!current())return;
        const {raw,error}=response;
        if(error){
          // Some custom games have fewer than ten participants. The public API
          // declines that roster, but can still serve the owner's exact event.
          const live = window.DiscoveryApi?.mctsRead;
          if (preview && live && player && !params.has('reference') && params.getAll('player').length === 1 &&
              error.status === 503 && error.code === 'MCTS_RELAY_UNAVAILABLE' && !error.data?.reason) {
            const { mctsPlayer, mctsPlayerMatches, mctsHistory } = window.DiscoveryArchive;
            const [summaryProfile, rows] = await Promise.all([
              live(get, mctsPlayer(player)),
              live(get, mctsPlayerMatches(player, 50, 0)),
            ]);
            if (!current()) return;
            const summary = mctsHistory(rows, player).find(row => String(row.match_id) === id);
            if (summaryProfile && summary?.task_force && !summary.dodged &&
                await matchSummary(output, {summary, summaryProfile}, player, id, identity, current, () => void load())) return;
          }
          if(preview && !reference && (player || !params.has('player')) && error.status===502 &&
             error.data?.summary && error.data.reason!=='source_private_profile' &&
             await matchSummary(output,error.data,player,id,identity,current,()=>void load()))return;
          throw error;
        }
        if(preview) {
          window.DiscoveryArchive.mctsMatchDetail(raw,id);
          const source = raw.previewReference, nestedSource = raw.dataStatus?.reference;
          if (reference ? source !== 'Tempest Stats' || (nestedSource != null && nestedSource !== source)
              : source != null || nestedSource != null) throw Error('Unexpected match source');
        }
        if(!Array.isArray(raw.matches)||!raw.matches.length){state(output,message(older?'history.noOlderMatches':'generated.search.matchNotFound',older?'No older matches found.':'Match not found.'));return;}
        let detail = await window.DiscoveryMatchFeatures.prepare(raw);
        if(!current())return;
        if(!detail?.match||!Array.isArray(detail.players)) throw Error('Match data is unavailable.');
        if(!preview) detail = await window.DiscoveryScoreboard.withCurrentStoredModeration(detail).catch(()=>detail);
        if(!current())return;
        const access=window.DiscoveryMatchFeatures.access(detail,identity);
        output.replaceChildren();
        output.classList.remove('discovery-state');
        if(reference) output.append(el('p','discovery-copy',raw.previewReference));
        const board = mountScoreboard(output,detail,identity);
        if (pendingArena) {
          void pendingArena.then(name => {
            if (!name || !current() || !board.isConnected || detail.match.map != null) return;
            const match = {...detail.match, map:name};
            const updated = {...detail, match, fact:{...detail.fact, match}};
            window.DiscoveryScoreboard.mount(board, updated, identity);
          });
        }
        if (older && (['partial','unverified'].includes(raw.quality ?? raw.dataStatus?.status) || raw.stats_eligible === false || detail.players.length < 10)) {
          const warning=el('p','discovery-copy',message('history.archiveUnverified','Archived match data may be incomplete or unverified; its statistics may not be eligible for aggregation.'));
          warning.setAttribute('role','status');
          output.append(warning);
        }
        if(access.loadouts) await window.DiscoveryMatchFeatures.renderLoadouts(output,detail,current);
        if(!current())return;
        if(access.fullDetails) await window.DiscoveryMatchFeatures.render(output,detail,current);
        if(!current())return;
        const snapshots=access.fullDetails ? detail.snapshots||detail.rating_snapshots||detail.ratingSnapshots||[] : [];
        if(snapshots.length){
          const section=el('section','discovery-panel match-detail-section match-ratings'),ratingFmt=value=>value==null?'—':A.formatNumber(value,{minimumFractionDigits:2,maximumFractionDigits:2});
          const change=value=>value==null?'—':(Number(value)>=0?'+':'')+ratingFmt(value);
          const ratingPlayer=row=>Number(row.player_id)>0?playerLink(row,row.player_name||String(row.player_id),'/players/'+row.player_id):el('span','',row.player_name||'—');
          section.append(el('h2','',message('generated.matches.ratingChangesGlicko2','Rating changes (Glicko-2)')));
          const normalized=snapshots.map(normalizeRatingSnapshot),desktop=el('div','match-ratings-table');
          table(desktop,[message('generated.players.player','Player'),message('generated.matches.before','Before (μ)'),message('generated.matches.after','After (μ)'),'Δμ',message('generated.matches.before.a76e1e6','Before (φ)'),message('generated.matches.after.fb704e3','After (φ)')],normalized.map(r=>[ratingPlayer(r),ratingFmt(r.mu_before),ratingFmt(r.mu_after),change(r.mu_change),ratingFmt(r.phi_before),ratingFmt(r.phi_after)]));section.append(desktop);
          const mobile=el('div','match-ratings-mobile');for(const row of normalized){const card=el('article','match-rating-card'),header=el('div','match-rating-header');header.append(ratingPlayer(row),el('strong','',change(row.mu_change)));card.append(header);const list=el('dl','match-rating-grid');for(const [key,fallback,before,after] of [['generated.matches.rating','Rating',row.mu_before,row.mu_after],['generated.matches.deviation','Deviation',row.phi_before,row.phi_after]]){const item=el('div');item.append(el('dt','',message(key,fallback)),el('dd','',ratingFmt(before)+' → '+ratingFmt(after)));list.append(item);}card.append(list);mobile.append(card);}section.append(mobile);output.append(section);
        }
        if(detail.access?.remaining != null){const remaining=el('p','discovery-copy');remaining.setAttribute('role','status');A.setText(remaining,message('matches.freeLookupsRemaining','{count} free match lookups remaining',{count:detail.access.remaining}));output.append(remaining);}
        A.setText(host.querySelector('h1'),message('generated.players.matchValue1','Match {value1}',{value1:id}));
      } catch(error) {
        if(!current())return;
        const retry = () => void load();
        const permanent=error.code==='COLD_ARCHIVE_INCOMPLETE'||error.code==='COLD_ARCHIVE_INVALID';
        const copy=error.code==='COLD_ARCHIVE_INCOMPLETE'?message('history.archiveIncomplete','Stored match data is incomplete: the player roster is missing.')
          : error.code==='COLD_ARCHIVE_INVALID'?message('history.archiveInvalid','Stored match data failed validation and cannot be displayed.')
          : preview && error.status===503 && error.data?.errorCode==='MCTS_PUBLIC_ENDPOINT_REQUIRED'
            ? message('discovery.players.mctsPreviewDisconnected','The public PaladinsCat API isn’t serving live MCTS data yet.')
          : preview && !error.status ? message('generated.matches.matchDetailsUnavailable','Match details unavailable')
          : message('async.couldNotLoad',error.message);
        if(current()) state(output,copy,permanent?undefined:retry);
      } finally {
        if(current()){output.setAttribute('aria-busy','false');olderAction.disabled=false;}
      }
    };
    void load();
  }

  A.registerRoute('/matches', matches);
  A.registerRoute(/^\/matches\/([1-9]\d{0,11})$/, matchDetail);

  const leaderboardDefinitions = [
    ['/players/leaderboard',message("generated.players.ranked","Ranked"),'ranked'],['/players/elo/account',message("generated.players.accountElo","Account ELO"),'elo-account'],['/players/elo/champion',message("generated.players.championElo","Champion ELO"),'elo-champion'],['/players/performance',message("generated.players.performanceStats","Match performance"),'performance-match'],['/players/performance/account',message("generated.players.performanceStats","Account performance"),'performance-account'],['/players/performance/champion',message("stats.portal.performance","Champion performance"),'performance-champion'],['/players/levels/account',message("generated.players.account","Account level"),'levels-account'],['/players/levels/champion',message("generated.players.champion","Champion level"),'levels-champion'],
  ];
  let leaderboardProPending;
  function openProLeaderboard(path) {
    const pathname=new URL(path,location.origin).pathname,definition=leaderboardDefinitions.find(d=>d[0]===pathname);if(!definition)return;
    const [,title,key]=definition;
    if(window.DiscoveryLeaderboardPro){window.DiscoveryLeaderboardPro.open(key,path);return;}
    const view='leaderboard-'+key,host=A.createPage(view,title,'Leaderboard');host.setAttribute('aria-busy','true');
    const loading=el('p','discovery-copy',message('async.loading','Loading…'));loading.setAttribute('role','status');host.replaceChildren(loading);window.DiscoveryLoading?.show(host,'table');A.open(view);
    leaderboardProPending ||= import('./discovery-leaderboard-pro.js?v=4').catch(error=>{leaderboardProPending=null;throw error;});
    leaderboardProPending.then(()=>{if(A.currentPath()===path){host.removeAttribute('aria-busy');window.DiscoveryLeaderboardPro.open(key,path);}}).catch(()=>{if(A.currentPath()!==path)return;host.removeAttribute('aria-busy');state(host,message('async.couldNotLoad','This section could not be loaded.'),()=>openProLeaderboard(path));});
  }
  leaderboardDefinitions.forEach(([path])=>A.registerRoute(path,openProLeaderboard));
  // The native hub keeps its saved four-column preview and current ranked data.
  function previewRankTier(value,rank){
    if(!numeric(value)||!Number.isInteger(Number(value))||Number(value)<0||Number(value)>27)return{name:'—',icon:null};
    const tier=Number(value),effective=tier===26&&Number(rank)>0&&Number(rank)<=100?27:tier;
    if(effective===0)return{name:'Unranked',icon:'/images/rank-tiers/qualifying/RankIcon_Qualifying.avif'};
    if(effective>=26){const name=effective===27?'Grandmaster':'Master';return{name,icon:'/images/rank-tiers/'+name.toLowerCase()+'/RankIcon_'+name+'.avif'};}
    const group=Math.floor((effective-1)/5),name=['Bronze','Silver','Gold','Platinum','Diamond'][group],sub=5-(effective-1)%5;
    return{name:name+' '+['','I','II','III','IV','V'][sub],icon:'/images/rank-tiers/'+name.toLowerCase()+'/RankIcon_'+name+'_'+sub+'.avif'};
  }
  function previewRankedRows(raw){
    return rows(raw).map(row=>{
      const id=String(row.player_id??''),name=String(row.name??row.player_name??'').trim();
      if(!/^[1-9]\d{0,11}$/.test(id)||!name)throw Error('Invalid ranked player identity.');
      return{id,name,rank:numeric(row.rank)&&Number(row.rank)>0?Number(row.rank):null,tier:row.tier,points:row.points};
    }).sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity)).slice(0,10);
  }
  function previewMessage(body,copyValue,retry){
    const row=el('tr'),cell=el('td');cell.colSpan=4;cell.append(el('span','',copyValue));if(retry)cell.append(document.createTextNode(' '),button(message("async.tryAgain","Try again"),retry));row.append(cell);body.replaceChildren(row);
  }
  const nativeLeaderboardHub=document.querySelector('#leaderboard-page'),nativeLeaderboardShell=document.querySelector('.dashboard-shell');
  if(nativeLeaderboardHub && window.DiscoveryLocale){
    const bindings=[
      ['#leaderboard-page-title','menu.leaderboards','Leaderboards'],
      ['.leaderboard-directory','discovery.leaderboard.categories','Leaderboard categories','aria-label'],
      ['.leaderboard-category[href="/players/leaderboard"] .leaderboard-category-title','generated.players.ranked','Ranked'],
      ['.leaderboard-category[href="/players/elo/account"] .leaderboard-category-title','generated.players.accountElo','Account ELO'],
      ['.leaderboard-category[href="/players/elo/champion"] .leaderboard-category-title','generated.players.championElo','Champion ELO'],
      ['.leaderboard-category[href="/players/performance/account"] .leaderboard-category-title','discovery.leaderboard.accountPerformance','Account performance'],
      ['.leaderboard-category[href="/players/performance/champion"] .leaderboard-category-title','stats.portal.performance','Champion performance'],
      ['.leaderboard-category[href="/players/levels/account"] .leaderboard-category-title','discovery.leaderboard.accountLevel','Account Lv.'],
      ['.leaderboard-category[href="/players/levels/champion"] .leaderboard-category-title','discovery.leaderboard.championLevel','Champion Lv.'],
      ['#leaderboard-preview-title','discovery.leaderboard.topPlayers','Top players'],
      ['.leaderboard-view-all','discovery.leaderboard.viewFull','View full leaderboard '],
    ];
    for(const [selector,key,fallback,attribute] of bindings)nativeLeaderboardHub.querySelectorAll(selector).forEach(element=>window.DiscoveryLocale.bind(element,key,fallback,attribute,undefined,true));
    const headings=[['generated.players.rank','Rank'],['generated.players.player','Player'],['generated.players.tier','Tier'],['generated.players.points.4b2a6a3','Points']];
    nativeLeaderboardHub.querySelectorAll('.leaderboard-table').forEach(table=>table.querySelectorAll('thead th').forEach((th,index)=>{if(headings[index])window.DiscoveryLocale.bind(th,...headings[index],undefined,undefined,true);}));
    const eyebrow=nativeLeaderboardHub.querySelector('.leaderboard-preview-eyebrow'),parts=eyebrow&&[...eyebrow.childNodes].filter(child=>child.nodeType===3);
    const updateEyebrow=()=>{if(parts?.length>=2){parts[0].nodeValue=String(message('generated.players.ranked','RANKED')).trimEnd()+' ';parts[parts.length-1].nodeValue=' '+String(message('discovery.leaderboard.allRegions','ALL REGIONS')).trimStart();}};
    updateEyebrow();document.addEventListener('discovery:locale-changed',updateEyebrow);
  }
  let previewLoading=false,previewLoadedAt=0,previewEntries=null;
  async function loadNativeLeaderboardPreview(refresh=false){
    if(nativeLeaderboardShell?.dataset.view==='leaderboard')window.DiscoveryStatsProLoader?.mountLeaderboardTiers();
    if(nativeLeaderboardShell?.dataset.view!=='leaderboard'||previewLoading||(!refresh&&previewLoadedAt&&Date.now()-previewLoadedAt<60000))return;
    const body=nativeLeaderboardHub?.querySelector('[data-leaderboard-preview-rows]');if(!body)return;
    previewLoading=true;body.setAttribute('aria-busy','true');body.setAttribute('aria-live','polite');previewMessage(body,message("async.loading","Loading rankings…"));
    try{
      const entries=previewRankedRows(await read('/stats/ranked-leaderboard?tier=26&top=100',refresh));
      if(body!==nativeLeaderboardHub.querySelector('[data-leaderboard-preview-rows]'))return;
      previewEntries=entries;renderNativeLeaderboardPreview(body,entries);
      previewLoadedAt=Date.now();
    }catch(error){if(body===nativeLeaderboardHub.querySelector('[data-leaderboard-preview-rows]'))previewMessage(body,message("async.couldNotLoad","Rankings could not be loaded."),()=>loadNativeLeaderboardPreview(true));}
    finally{previewLoading=false;body.setAttribute('aria-busy','false');}
  }
  function renderNativeLeaderboardPreview(body,entries){
      body.replaceChildren();
      const secondary=nativeLeaderboardHub.querySelector('[data-leaderboard-preview-rows-secondary]');
      secondary?.replaceChildren();
      const headings=[['generated.players.rank','Rank'],['generated.players.player','Player'],['generated.players.tier','Tier'],['generated.players.points.4b2a6a3','Points']];
      nativeLeaderboardHub.querySelectorAll('.leaderboard-table').forEach(table=>table.querySelectorAll('thead th').forEach((th,index)=>{if(headings[index])A.setText(th,message(...headings[index]));}));
      if(!entries.length)previewMessage(body,message("generated.players.noRankedPlayersFoundForThisTier","No ranked players are available."));
      for(const [index,entry] of entries.entries()){
        const row=el('tr'),place=el('td'),player=el('td'),tier=el('td'),points=el('td','numeric',fmt(entry.points));
        place.append(el('span','leaderboard-place'+({1:' leaderboard-place-gold',2:' leaderboard-place-silver',3:' leaderboard-place-bronze'}[entry.rank]||''),entry.rank==null?'—':A.formatNumber(entry.rank,{minimumIntegerDigits:2,useGrouping:false})));
        const identity=link('','/players/'+entry.id);identity.className='leaderboard-player';identity.style.textDecoration='none';const name=el('strong','',entry.name);if(window.DiscoveryPlayerName)window.DiscoveryPlayerName.prepare(name,entry.name,entry);identity.append(name);player.append(identity);
        const rank=previewRankTier(entry.tier,entry.rank),label=el('span','leaderboard-tier');
        if(rank.icon){const image=el('img');image.src=rank.icon;image.alt='';image.width=22;image.height=22;label.append(image);}
        label.append(document.createTextNode(''));A.setText(label,rankMessage(entry.tier,entry.rank,rank.name));tier.append(label);row.append(place,player,tier,points);(index<5||!secondary?body:secondary).append(row);
      }
  }
  function rankMessage(tier,rank,fallback){const effective=Number(tier)===26&&Number(rank)>0&&Number(rank)<=100?27:Number(tier);if(!Number.isInteger(effective)||effective<0||effective>27)return fallback;const keys=['unranked',...['bronze','silver','gold','platinum','diamond'].flatMap(name=>[5,4,3,2,1].map(sub=>name+sub)),'master','grandmaster'];return message(effective===0?'generated.players.unranked':'common.tiers.'+keys[effective],fallback);}
  document.addEventListener('discovery:locale-changed',()=>{if(matchState?.result)renderMatches(matchState);if(previewEntries){const body=nativeLeaderboardHub?.querySelector('[data-leaderboard-preview-rows]');if(body)renderNativeLeaderboardPreview(body,previewEntries);}});
  if(nativeLeaderboardShell)new MutationObserver(()=>{void loadNativeLeaderboardPreview();}).observe(nativeLeaderboardShell,{attributes:true,attributeFilter:['data-view']});
  if(nativeLeaderboardShell?.dataset.view==='leaderboard')void loadNativeLeaderboardPreview();
})();
