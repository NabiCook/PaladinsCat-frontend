// rust-exception: rung 4. These tests exercise the shipped JavaScript dashboard and React renderer using Node's VM.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { tempestCapture } from '../scripts/mcts-captures.mjs';
import { matchMapImageSources } from '../lib/map-images.ts';
import { normalizeDetail, normalizeCareer, normalizeLoadouts } from '../scripts/mcts-live-data.mjs';

const read = name => readFileSync(new URL('../public/app/discovery-' + name + '.js', import.meta.url), 'utf8');
const marks = { source: 'mcts', authoritative: false, stats_eligible: false };
const id = '1283468576';
const url = '/matches/' + id;
const entry_datetime = '2026-12-10T11:22:00Z';
const summary = { ...marks, match_id: id, player_id: 42, queue_id: 486, entry_datetime,
  champion_name: 'Cassie', dodged: false, win_status: null, kills: 1, deaths: 0, assists: null };

function matchData() {
  const match = { ...marks, match_id: id, map: 'Frog Isle', queue_id: 486, is_ranked: true, entry_datetime,
    winning_task_force: null, team1_score: null, team2_score: null, duration_seconds: null };
  const players = Array.from({ length: 10 }, (_, i) => {
    const slot = i + 1, masked = [1, 6].includes(slot);
    return { ...marks, match_id: id, roster_slot: slot, task_force: slot <= 5 ? 1 : 2,
      player_id: masked ? 0 : 40 + slot, player_name: masked ? 'Private' : 'Player ' + slot,
      private_slot: masked ? slot : null, champion_id: 2092, champion_name: 'Cassie',
      kills: slot === 1 ? null : 2, deaths: 0, assists: 5, damage_done_physical: 100,
      damage_mitigated: 0, damage_taken: 400, healing: slot === 1 ? null : 0, gold_earned: 2300,
      objective_assists: 2, talents: [{ talent_id: slot, talent_name: 'Talent ' + slot }],
      cards: [{ card_id: slot, card_name: 'Card ' + slot, card_level: 2 }],
      items: [{ item_id: slot, item_name: 'Item ' + slot, item_level: 0, slot: 1 }] };
  });
  const fact = { ...marks, match, players, bans: [] };
  return { ...marks, count: 1, matches: [{ ...fact, fact: structuredClone(fact) }] };
}

class Element {
  constructor(tag) { this.tag = tag; }
  className = '';
  classList = {
    add: (...names) => { this.className += ' ' + names.join(' '); },
    remove: name => { this.className = this.className.replace(name, ''); },
  };
  children = [];
  style = {};
  dataset = {};
  events = {};
  attributes = {};
  isConnected = true;
  setAttribute(key, value) { this.attributes[key] = value; }
  getAttribute(key) { return this.attributes[key] ?? null; }
  addEventListener(type, action) { this.events[type] = action; }
  insertAdjacentHTML() {}
  append(...nodes) {
    for (const value of nodes) {
      const node = typeof value === 'string' ? Object.assign(new Element('#text'),{textContent:value}) : value;
      this.children.push(node);
      node.parent = this;
    }
  }
  replaceWith(node) { node.parent = this.parent; this.parent.children[this.parent.children.indexOf(this)] = node; }
  set src(value) { this.setAttribute('src', value); }
  replaceChildren(...nodes) { this.children = nodes; }
  get firstElementChild() { return this.children[0]; }
  all() { return [this, ...this.children.flatMap(child => child.all?.() ?? [])]; }
  querySelectorAll(selector) {
    return this.all().filter(n => n.tag === selector || (selector.startsWith('.') && n.className.split(' ').includes(selector.slice(1))));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  byText(text) { return this.all().find(n => n.textContent === text); }
}

// Use the dashboard's actual mount, team rows and totals. Replace the browser
// root with React static rendering and keep image fetching outside this VM.
function installScoreboard(context, rendered) {
  const source = read('scoreboard');
  const start = source.indexOf('function Bn(e){const t=Number(e.private_player_id');
  assert.ok(start > 0);
  Object.assign(context, {
    a: React, r: jsx, l: { createRoot: () => ({ render: tree => rendered.push(renderToStaticMarkup(tree)), unmount() {} }) },
    Xe: () => context.window.DiscoveryApp, En: () => ({ user: null, isLoading: false }),
    Nn: ({ children }) => children, o: 'a', We: raw => new Date(raw), Re: matchMapImageSources,
    ln: () => null, an: context.matchFormat.computeDamageStats, $e: displayTier => ({ displayTier }),
    Me: name => name.toLowerCase(), Ve: () => '/rank', u: () => '/champion', rn: () => null,
    Je: ({ talentName }) => talentName, On: ({ children }) => children,
  });
  runInNewContext(source.slice(start, source.lastIndexOf('})();')), context);
}

async function visit({ matchId = id, response = matchData(), query = '?player=42', identity = null, preview = true, mctsRead, stats, lobby = 'all' } = {}) {
  const host = new Element('main'), requests = [], rendered = [], clipboard = [], routes = [];
  const matchPath = '/matches/' + matchId;
  const path = matchPath + query;
  const document = Object.assign(new EventTarget(), {
    createTextNode:textContent=>Object.assign(new Element('#text'),{textContent}),
    createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag), querySelector: () => null,
  });
  const message = (key, values, fallback) => (fallback || key).replace(/\{(\w+)\}/g, (_, key) => String(values?.[key]));
  const app = {
    registerRoute: (pattern, fn) => routes.push([pattern, fn]), createPage: () => host, open() {},
    currentPath: () => path, getUser: async () => identity, t: message, message, locale: 'en-US',
    setText: (element, text) => { element.textContent = text; }, formatDate: d => d.toISOString(),
    scopedPath: path => window.DiscoveryLobbyTier.withStoredLobbyTier(path),
    formatNumber: (n, options) => n == null ? '—' : options?.style === 'percent' ? new Intl.NumberFormat('en-US', options).format(n) : String(n),
    async request(endpoint, options) {
      requests.push({ endpoint, options });
      if (endpoint.startsWith('/stats/')) return stats(endpoint);
      const result = typeof response === 'function' ? response() : response;
      if (result instanceof Error) throw result;
      return result;
    },
  };
  const window = { DiscoveryApp: app, DiscoveryApi: { mctsPreview: preview, mctsRead } };
  const context = { window, document, Node: Element, navigator: { clipboard: { writeText: text => clipboard.push(text) } },
    location: { origin: 'http://localhost' }, URL, URLSearchParams, AbortController, AbortSignal,
    setTimeout: () => 0, clearTimeout, fetch: async () => ({ ok: true, json: async () => ({}) }) };
  window.localStorage = { getItem: key => key === 'pc_lobby_tier_filter' ? lobby : null };
  runInNewContext(read('lobby-tier'), context);
  runInNewContext(read('archive'), context);
  context.matchFormat = runInNewContext(read('match-format').replace(/^export /gm, '') +
    '\n({deriveMissingMatchCreditRates,computeDamageStats,computeTeamAverages,storedProfileForMatch})', context);
  runInNewContext(read('match-features').replace("import('./discovery-match-format.js')", 'Promise.resolve(matchFormat)'), context);
  installScoreboard(context, rendered);
  let moderation = 0;
  window.DiscoveryScoreboard.withCurrentStoredModeration = async detail => { moderation++; return detail; };
  runInNewContext(read('browse').replace(/import\('\.\/discovery-scoreboard\.js\?v=\d+'\)/g, 'Promise.resolve()'), context);
  const [, show] = routes.find(([pattern]) => pattern.test?.(matchPath));
  await show(path, [matchPath, matchId]);
  await setImmediate();
  return { features:window.DiscoveryMatchFeatures,host, requests, rendered, clipboard, moderation, app, document };
}

test('MCTS full detail keeps both private slots, unknown metrics, zero and team totals distinct', async () => {
  const { host, requests, rendered, moderation, clipboard } = await visit();
  assert.deepEqual(requests.map(r => r.endpoint), [url + '?source=mcts&player=42']);
  assert.equal(moderation, 0);
  assert.equal(rendered.length, 1, host.all().map(n => n.textContent).join(' '));
  const [left, right] = rendered[0].split('id="team-two"');
  assert.match(left, /Talent 1<\/a>/); assert.doesNotMatch(left, /Talent 6<\/a>/);
  assert.match(right, /Talent 6<\/a>/);
  assert.doesNotMatch(rendered[0], /private-accounts|generated\.matches\.(win|defeat)|\/rank/);
  assert.match(left, /— \/ 0 \/ 5/); assert.match(left, /— \/ 0 \/ 25/);
  assert.match(left, /totalHealing">—/); assert.match(right, /totalHealing">0/);
  assert.equal(host.querySelectorAll('.match-build-row').length, 10);
  assert.equal(host.querySelector('.match-statistics'), undefined);
  assert.equal(host.byText('Tempest Stats'), undefined);
  assert.equal(host.byText('Load older match'), undefined);
  await host.byText('Copy link').events.click();
  assert.equal(clipboard[0], 'http://localhost' + url + '?player=42');
});

test('native 5v5 keeps both teams and totals without guessing map artwork or bans', async () => {
  const response = matchData();
  response.dataStatus = { ...marks, reason: 'native_match_rows', status: 'partial' };
  const item = response.matches[0];
  item.match.map = item.fact.match.map = null;
  item.bans = item.fact.bans = null;
  const { rendered } = await visit({ response });
  assert.equal(rendered.length, 1);
  assert.equal((rendered[0].match(/class="player-row grid-row"/g) || []).length, 10);
  assert.match(rendered[0], /team-total/);
  assert.match(rendered[0], /unknownMap/);
  assert.doesNotMatch(rendered[0], /scoreboard-map|score-bans/);
  delete response.dataStatus;
  assert.equal((await visit({ response })).rendered.length, 0);
});

test('ranked bans keep their original team and order for every subset of the eight draft slots', async () => {
  const ids = [2071,2288,2092,2509,2431,2491,2512,2393];
  const names = ['Fernando','Makoa','Cassie','Imani','Jenos','Furia','Atlas','Willo'];
  const picks = ids.map((champion_id,i) => ({match_id:id, ban_slot:i+1, champion_id, champion_name:names[i]}));
  for (let mask=1; mask<256; mask++) {
    const response = matchData(), item = response.matches[0];
    const subset = picks.filter((_,i) => mask & (1 << i));
    item.bans = item.fact.bans = subset.slice().reverse();
    const {rendered:[html]} = await visit({response});
    assert.ok(html);
    const left = html.split('class="score-bans left"')[1].split('class="score-number')[0];
    const right = html.split('class="score-bans right"')[1];
    for (const [side,parity] of [[left,1],[right,0]]) {
      assert.deepEqual([...side.matchAll(/data-ban-slot="(\d+)"/g)].map(m=>Number(m[1])),
        subset.map(b=>b.ban_slot).filter(slot=>slot%2===parity));
    }
  }
  const response = matchData(), item = response.matches[0];
  for (const part of [item,item.fact]) {
    Object.assign(part.match,{queue_id:424,is_ranked:false});
    part.bans = picks;
  }
  assert.doesNotMatch((await visit({response})).rendered[0],/score-bans/);
});

test('recorded MCTS builds use scoped ranked metrics independently of the verified match grant', async () => {
  for (const [identity, verified] of [[{ id: 3 }, false], [{ user: { id: 3, linked_player_id: 42 } }, true]]) {
    const scope = '&tierMin=21&tierMax=26';
    const stats = path => {
      if (path.startsWith('/stats/talents/')) return { totalMatches: 20, talents: [{ talentId: 6, totalPlays: 10, winRate: 60 }] };
      if (path.startsWith('/stats/cards/')) return { talentId: 6, totalMatches: 10, cards: [{
        cardId: 6, cardName: 'Card 6', levels: [{ level: 1, plays: 1, winRate: 0 }, { level: 2, plays: 8, winRate: 75 }],
      }] };
      if (path.startsWith('/stats/items?')) return [{ item_id: 6, breakdown: [
        { slot: 2, item_level: 0, win_rate: 100, pick_rate: 10, total_uses: 2 },
        { slot: 1, item_level: 0, win_rate: 50, pick_rate: 20, total_uses: 4 },
      ] }];
      throw Error('unexpected metric path');
    };
    const { host, requests, rendered } = await visit({ identity, lobby: 'diamond-plus', stats });
    assert.equal(rendered.length, 1);
    const rows = host.querySelectorAll('.match-build-row');
    assert.equal(rows.length, 10);
    assert.ok(rows[0].byText('Card 1')); assert.ok(rows[5].byText('Card 6'));
    assert.equal(rows[0].querySelectorAll('.match-asset-level').map(n => n.textContent).join(), '2,1');
    assert.equal(Boolean(host.querySelector('.match-statistics')), verified);
    const disclosure = rows[5].querySelector('details');
    disclosure.open = true;
    await disclosure.discoveryRefresh();
    assert.ok(disclosure.querySelector('.match-build-details').byText('Item 6'));
    assert.ok(disclosure.byText('Ranked performance'));
    assert.ok(disclosure.byText('account.lobbyTier.diamondPlus.label'));
    assert.deepEqual(disclosure.querySelectorAll('.match-entry-metrics').map(el => el.all().map(n => n.textContent).join('')), [
      'WR 60% · PR 50% · 10 plays', 'WR 75% · PR 80% · 8 picks', 'WR 50% · PR 20% · 4 uses',
    ]);
    assert.deepEqual(requests.slice(1).map(r => r.endpoint).sort(), [
      '/stats/cards/2092?mode=ranked&talentId=6' + scope,
      '/stats/items?mode=ranked&limit=200&championId=2092' + scope,
      '/stats/talents/2092?mode=ranked' + scope,
    ]);
  }
  const response = matchData();
  response.access = { tier: 'guest' };
  const { host } = await visit({ response, identity: { id: 3, linked_player_id: 42 } });
  assert.equal(host.querySelectorAll('.match-build-row').length, 10);
  assert.equal(host.querySelector('.match-statistics'), undefined);
  assert.equal(host.querySelector('.match-matchup-card'), undefined);
});

test('mapped stats use website IDs without overwriting MCTS talent and card IDs or guessing an item level', async () => {
  const source = matchData().matches[0];
  source.match.match_id = Number(id);
  for (const row of source.players) row.match_id = Number(id);
  Object.assign(source.players[0], {
    champion_id: 2566, champion_name: 'Omen', talents: [{talent_id: 32761}],
    cards: [{card_id: 32747, card_level: 5}], items: [{item_id: 13071, slot: 1}],
  });
  const response = normalizeDetail(source, Number(id));
  const recorded = response.matches[0].fact.players[0];
  assert.equal(recorded.cards[0].card_id, 32747);
  assert.equal(recorded.talents[0].talent_id, 32761);
  const stats = path => {
    if (path.startsWith('/stats/talents/')) return {totalMatches: 20, talents: [{talentId: 33052, totalPlays: 10, winRate: 50}]};
    if (path.startsWith('/stats/items?')) return [{item_id: 13071, breakdown: [{slot: 1, item_level: 0, win_rate: 25, pick_rate: 20, total_uses: 4}]}];
    return {talentId: 33052, totalMatches: 10, cards: [
      {cardId: 32747, cardName: 'Engulfing Mire', levels: [{level: 5, plays: 1, winRate: 0}]},
      {cardId: 32757, cardName: 'Everlasting Power', levels: [{level: 5, plays: 5, winRate: 60}]},
    ]};
  };
  const {host, requests} = await visit({response, stats});
  const panel = host.querySelector('.match-build-disclosure');
  panel.open = true;
  await panel.discoveryRefresh();
  assert.ok(requests.some(r => r.endpoint === '/stats/cards/2566?mode=ranked&talentId=33052'));
  const details = panel.querySelector('.match-build-details');
  assert.ok(details.querySelector('.match-build-details-header').byText('All'));
  assert.match(details.byText('Everlasting Power').href, /cards\/32757\?talentId=33052&/);
  assert.match(details.byText('Umbral Lance').href, /\?talentId=33052&/);
  assert.deepEqual(panel.querySelectorAll('.match-entry-metrics').map(el => el.all().map(n => n.textContent).join('')), [
    'WR 50% · PR 50% · 10 plays', 'WR 60% · PR 50% · 5 picks', 'No ranked sample in this lobby scope.',
  ]);
});

test('a wrong card filter or unavailable stats retain the recorded build and original unavailable labels', async () => {
  const {host} = await visit({stats: path => {
    if (path.startsWith('/stats/cards/')) return {talentId: 6, cards: []};
    throw Error('Unavailable');
  }});
  const panel = host.querySelector('.match-build-disclosure');
  panel.open = true;
  await panel.discoveryRefresh();
  assert.ok(panel.byText('Card 1'));
  assert.ok(panel.byText('Item 1'));
  assert.ok(panel.byText('Talent statistics unavailable'));
  assert.ok(panel.byText('Card statistics unavailable'));
  assert.ok(panel.byText('Item stats unavailable.'));
});

test('MCTS verified private names stay match-only, tagged and distinct from unresolved identities', async () => {
  const source = matchData().matches[0];
  source.match.match_id = Number(id);
  for (const row of source.players) row.match_id = Number(id);
  Object.assign(source.players[0], { identity_status: 'private', private_account_display_name: 'Name <3' });
  source.players[5].identity_status = 'unresolved';
  const response = JSON.parse(JSON.stringify(normalizeDetail(source, Number(id))));
  const item = response.matches[0];
  assert.equal(item.fact.players[0].private_account_display_name, 'Name <3');
  assert.equal(item.fact.players[5].identity_status, 'unresolved');
  const { host, rendered, requests } = await visit({ response, identity: { user: { id: 3, linked_player_id: 42 } } });
  assert.equal(rendered.length, 1);
  assert.match(rendered[0], /Name &lt;3/);
  assert.match(rendered[0], /status-tag private[^>]*>generated\.matches\.private</);
  assert.match(rendered[0], /generated\.matches\.unknown/);
  assert.doesNotMatch(rendered[0], /P-\?+|private-accounts\/|href="\/players\/0"/);
  const rows = host.querySelectorAll('.match-build-row');
  assert.ok(rows[0].byText('Name <3 '));
  assert.equal(rows[0].querySelectorAll('.status-tag').length, 1);
  const links = rows[0].querySelectorAll('a');
  assert.equal(links.length, 1);
  assert.match(links[0].href, /^\/champions\//);
  assert.equal(rows[5].querySelectorAll('.status-tag').length, 0);
  assert.equal(requests.length, 1);
  source.players[0].identity_status = 'unresolved';
  assert.throws(() => normalizeDetail(source, Number(id)), /Invalid roster display identity/);
});

test('a verified public game identity keeps the normal name and link without a portal tag or profile snapshot', async () => {
  const source = matchData().matches[0];
  source.match.match_id = Number(id);
  for (const row of source.players) row.match_id = Number(id);
  Object.assign(source.players[0], { player_id:41, private_slot:null, player_name:'Name <3' });
  Object.assign(source.players[5], { identity_status:'unresolved', player_name:null });
  const response = JSON.parse(JSON.stringify(normalizeDetail(source, Number(id))));
  assert.equal(response.matches[0].fact.players[0].player_name, 'Name <3');
  const { host, rendered, requests } = await visit({ response, identity:{ user:{ id:3, linked_player_id:42 } } });
  assert.equal(rendered.length, 1);
  assert.match(rendered[0], /Name &lt;3/);
  assert.match(rendered[0], /href="\/players\/41"/);
  assert.match(rendered[0], /generated\.matches\.unknown/);
  assert.doesNotMatch(rendered[0], /status-tag private|generated\.matches\.private|private-accounts\/|href="\/players\/0"/);
  const rows = host.querySelectorAll('.match-build-row');
  assert.equal(rows[0].byText('Name <3').href, '/players/41');
  assert.equal(host.querySelectorAll('.status-tag').length, 0);
  assert.equal(requests.length, 1);
});

test('local adapter resolves catalog IDs, normalizes fact slots, and renders winners and loadouts', async () => {
  const source = matchData().matches[0];
  source.match.match_id = Number(id);
  source.match.winning_task_force = 1;
  for (const row of source.players) {
    row.match_id = Number(id);
    delete row.talents; delete row.cards; delete row.items;
  }
  Object.assign(source.players[0], { champion_id: 2205, champion_name: null, talents: [{ talent_id: 19292 }],
    cards: [[13316, 5]], items: [[13229, 0]] });
  for (const [queue_id, ranked] of [[486,true],[428,false],[424,false],[452,false],[469,false],[999999,null]]) {
    const projected = normalizeDetail({...source,match:{...source.match,queue_id}},Number(id));
    assert.equal(projected.matches[0].match.is_ranked,ranked);
  }
  const response = JSON.parse(JSON.stringify(normalizeDetail(source, Number(id))));
  const { host, rendered } = await visit({ response, identity: { id: 3 } });
  assert.equal(rendered.length, 1);
  assert.match(rendered[0], /generated\.matches\.win/);
  assert.match(rendered[0], /generated\.matches\.defeat/);
  const row = host.querySelector('.match-build-row');
  assert.ok(row.byText('Androxus'));
  assert.ok(row.byText('Featherweight'));
  assert.ok(row.byText('Haven'));
  assert.ok(row.all().some(node => node.alt === 'Dark Stalker'));
  assert.equal(row.querySelectorAll('.match-asset-level').map(n => n.textContent).join(), '5,1');
});

test('website progress and deck count projections preserve owner, champion and slot provenance',()=>{
  const career={player_id:42,champion_stats:[{champion_id:2205,queue_id:486,wins:7,losses:3,kills:24,deaths:10,assists:12,kills_wild_juggernaut:4294967295}],
    champions:[{champion_id:2205}],matches:[{match_id:109,queue_id:486,champion_id:2205,map_instance_id:31348670715,entry_datetime}],
    mastery:{available:true,status:'available',champions:[{player_id:42,champion_id:2205,level:65,xp:40726000,played_seconds:76800,skin_id:4432}]}};
  const source={...marks,player_id:42,row_count:1,career};
  const mapped=normalizeCareer(career,source);
  assert.equal(mapped.matches[0].champion_id,2205);
  assert.equal(mapped.matches[0].map_instance_id,31348670715);
  assert.equal(mapped.champion_stats[0].kills_wild_juggernaut,null);
  assert.equal(mapped.mastery.champions[0].played_seconds,76800);
  assert.equal(mapped.mastery.champions[0].skin_id,4432);
  assert.equal(mapped.champion_stats[0].kda,3);
  career.mastery.champions[0].player_id=48;
  assert.throws(()=>normalizeCareer(career,source),/owner/);
  const decks={...marks,player:{id:42},loadout_count:1,loadouts:[{loadout_id:76,name:'Deck',champion_id:2056,sort_order:3,type_value_id:999,
    cards:[{id:11302,points:4,player_id:42},{id:11302,points:null}]}]};
  const deck=normalizeLoadouts(decks,42).loadouts[0];
  assert.deepEqual(deck.cards.map(c=>c.points),[4,null]);
  assert.equal(deck.legendary_item_id,null);
  assert.equal(deck.sort_order,3);
  decks.loadouts[0].cards[0].player_id=41;
  assert.throws(()=>normalizeLoadouts(decks,42),/owner/);
});

test('live snapshots restore native levels, platform and mastery only for the matching public player',async()=>{
  const src=matchData().matches[0];
  src.match.match_id=Number(id);
  for(const row of src.players){
    row.match_id=Number(id);
    row.talents=[];row.cards=[];row.items=[];
  }
  const player=src.players[1];
  player.profile_snapshot={source:'mcts',player_id:player.player_id,champion_id:player.champion_id,
    level:338,region:'Europe',platform:'Steam',avatar:'24177',mastery_level:72,mastery_xp:47512345,
    kbm_tier:26,kbm_rank:87,kbm_points:0,kbm_peak_tier:27,kbm_dodges:3,cheater:true,verified:true,extra:'excluded'};
  player.damage_bot=7;player.in_hand_damage=60;
  player.kills_player=player.kills;
  player.cards=[{slot:4,card_id:32747,card_level:1}];
  src.match.duration_seconds=420;
  src.match.duration_source='unanimous_participant_time';
  src.match.stats_kept=false;
  const response=normalizeDetail(src,Number(id)),row=response.matches[0].players[1];
  assert.equal(row.profile_snapshot.level,338);
  assert.equal(row.profile_snapshot.platform,'Steam');
  assert.equal(row.profile_snapshot.cheater,undefined);
  assert.equal(row.profile_snapshot.verified,undefined);
  assert.equal(row.damage_breakdown_available,true);
  assert.equal(row.damage_done_in_hand,60);
  assert.equal(row.in_hand_damage,60);
  assert.equal(row.cards[0].slot,4);
  assert.equal(row.kills_player,player.kills);
  assert.equal(response.matches[0].match.duration_source,'unanimous_participant_time');
  assert.equal(response.matches[0].match.stats_kept,false);
  const {host,rendered,requests}=await visit({response,identity:{user:{id:3,linked_player_id:42}}});
  assert.equal(requests.length,1);
  assert.match(rendered[0],/338/);
  assert.match(rendered[0],/Platform_Steam/);
  const matchup=host.querySelector('.match-matchup');
  assert.ok(matchup);
  assert.equal(matchup.querySelectorAll('.match-matchup-card').length,10);
  assert.equal(matchup.querySelectorAll('.match-record').length,20);
  assert.equal(row.profile_snapshot.mastery_xp,47512345);
  assert.equal(row.profile_snapshot.kbm_peak_tier,27);
  assert.equal(row.profile_snapshot.kbm_dodges,3);
  assert.equal(row.profile_snapshot.avatar,'24177');
  assert.equal(row.damage_bot,7);
  assert.equal(host.byText('Bot damage'),undefined);
  player.profile_snapshot.champion_id+=1;
  assert.throws(()=>normalizeDetail(src,Number(id)),/snapshot/);
  player.profile_snapshot.champion_id=player.champion_id;
  player.profile_snapshot.player_id+=1;
  assert.throws(()=>normalizeDetail(src,Number(id)),/owner/);
  delete player.profile_snapshot;
  src.players[0].profile_snapshot={source:'mcts',player_id:0};
  assert.throws(()=>normalizeDetail(src,Number(id)),/snapshot/);
});

test('verified rates use match duration for every player and preserve missing counters', async () => {
  const response = matchData(), item = response.matches[0];
  item.match.duration_seconds = 120;
  item.fact.match = structuredClone(item.match);
  Object.assign(item.players[0], { time_in_match: 60, kills_bot: 2, killing_spree_max: 7, multi_kill_max: 3, level:12,mastery_level:21,healing_self:84 });
  item.players[1].time_in_match = 0;
  item.players[1].healing_self = 0;
  Object.assign(item.players[2], { kills: 8, deaths: 2, assists: 5, kda: 99 });
  item.fact.players = structuredClone(item.players);
  const { host,features } = await visit({ response, identity: { id: 3, linked_player_id: 42 } });
  const {players}=await features.prepare(response);
  assert.equal(players[0].kills_bot,2);
  assert.equal(players[0].killing_spree_max,7);
  assert.equal(players[0].multi_kill_max,3);
  assert.equal(host.byText('Bot kills'),undefined);
  assert.equal(host.byText('Structure damage'),undefined);
  assert.ok(host.byText('WPM'));
  const cards = host.querySelectorAll('.match-stat-card');
  const stat = (idx, name) => cards[idx].all().find(n => n.children[0]?.textContent === name)?.children[1].textContent;
  assert.equal(stat(1, 'KDA'), '—');
  assert.equal(stat(2, 'KDA'), '5.25');
  assert.equal(players[0].level,12);
  assert.equal(players[0].mastery_level,21);
  assert.equal(players[0].self_healing_per_minute,42);
  assert.equal(players[1].self_healing_per_minute,0);
  assert.equal(players[2].self_healing_per_minute,null);
  assert.equal(item.fact.players[2].kda, 99);
  assert.equal(stat(0, 'DPM'), '50');
  assert.equal(stat(1, 'DPM'), '50');
  assert.equal(stat(2, 'DPM'), '50');
  assert.equal(stat(0, 'HPM'), '—');
  assert.equal(stat(2, 'HPM'), '0');
  assert.equal(stat(0, 'Longest killing spree'),undefined);
  assert.equal(stat(2, 'Longest killing spree'),undefined);
  assert.equal(item.fact.players[0].damage_per_minute, undefined);
});

test('mismatched facts, unsafe masks, provider grants or malformed statistics cannot mount', async () => {
  for (const mutate of [
    item => { item.fact.match.queue_id = 424; },
    item => { item.players[0].private_player_id = 10; },
    item => { item.players[0].private_account_display_name = 'leak'; },
    item => { Object.assign(item.players[0], { identity_status: 'unresolved', private_account_display_name: 'leak' }); },
    item => { Object.assign(item.players[0], { identity_status: 'private', private_account_display_name: 'bad\nname' }); },
    item => { Object.assign(item.players[1], { identity_status: 'private', private_account_display_name: 'leak' }); },
    item => { item.players[1].access = { tier: 'verified' }; },
    item => { item.players[3].healing = -2; },
    item => { item.players[0].kills_bot = '3'; },
    item => { delete item.players[4].assists; },
    item => { item.players[5].items = {}; },
    item => { item.players[1].damage_breakdown_available = true; },
  ]) {
    const response = matchData(), item = response.matches[0];
    mutate(item);
    item.fact.players = structuredClone(item.players);
    const { rendered, host } = await visit({ response });
    assert.equal(rendered.length, 0);
    assert.ok(host.byText('Match details unavailable'));
  }
});

test('missing preview source explains the connection issue and keeps the same match on retry', async () => {
  const error = Object.assign(new Error('Unavailable'), { status: 503, data: { errorCode: 'MCTS_PUBLIC_ENDPOINT_REQUIRED' } });
  let count = 0;
  const { host, requests, rendered } = await visit({ response: () => count++ ? matchData() : error });
  assert.equal(rendered.length, 0);
  assert.ok(host.byText('The public PaladinsCat API isn’t serving live MCTS data yet.'));
  host.byText('Try again').events.click();
  await setImmediate();
  assert.equal(rendered.length, 1);
  assert.deepEqual(requests.map(r => r.endpoint), [url + '?source=mcts&player=42', url + '?source=mcts&player=42']);
});

test('502 summary requires marked history matching both requested IDs and can retry the same full endpoint', async () => {
  const unavailable = row => Object.assign(new Error('Unavailable'), { status: 502, data: { summary: row } });
  let count = 0;
  const { host, requests, rendered } = await visit({ response: () => count++ ? matchData() : unavailable(summary) });
  assert.equal(rendered.length, 0);
  assert.equal(host.byText('Player #42').href, '/players/42/matches');
  assert.ok(host.byText('1 / 0 / —'));
  assert.ok(host.byText('Ranked'));
  host.byText('Try again').events.click();
  await setImmediate();
  assert.equal(rendered.length, 1);
  assert.equal(requests[1].endpoint, requests[0].endpoint);
  for (const row of [{ ...summary, player_id: 8 }, { ...summary, match_id: '123' }, { ...summary, source: 'other' }]) {
    const { host } = await visit({ response: unavailable(row) });
    assert.equal(host.byText('1 / 0 / —'), undefined);
  }
  for (const query of ['', '?player=0', '?player=9007199254740992', '?player=42x']) {
    const { host, requests } = await visit({ response: unavailable(summary), query });
    assert.equal(requests[0].endpoint, url + '?source=mcts');
    assert.equal(host.byText('1 / 0 / —'), undefined);
  }
});

function observedResult(row, player = { id: 42, name: 'StupidKnife' }, extra = {}) {
  return Object.assign(new Error('expected ten participants'), { status: 502, data: {
    summary: { ...summary, task_force: 1, champion_name: 'Makoa', champion_id: 2288,
      duration_seconds: 1162, kills: 20, deaths: 10, assists: 20, win_status: 'Winner', ...row },
    summaryProfile: { ...marks, provisional: true, player }, ...extra,
  } });
}

test('public MCTS roster failure uses only a current public owner and the matching played history event', async () => {
  const error = Object.assign(new Error('MCTS unavailable'), {status:503, code:'MCTS_RELAY_UNAVAILABLE'});
  const profile = { ...marks, provisional:true, player:{ id:42, name:'Public Owner' } };
  const event = { ...summary, queue_id:480, task_force:1, map:'Throne', duration_seconds:632,
    champion_id:2554, win_status:'Loser', kills:10, deaths:17, assists:8 };
  const calls = [];
  const adapter = (rows, owner = profile, failure = error) => async (_get, path) => {
    calls.push(path);
    if (path.startsWith('/matches/')) throw failure;
    if (path === '/players/42?source=mcts') return owner;
    if (path === '/players/42/matches?source=mcts&limit=50&offset=0') return rows;
    throw Error('unexpected request ' + path);
  };
  const { rendered } = await visit({ mctsRead:adapter([{ ...event, match_id:123, map:'Ice Mines' },event]) });
  assert.equal(rendered.length,1);
  assert.match(rendered[0], /Throne/);
  assert.match(rendered[0], /Public Owner/);
  assert.match(rendered[0], /status-tag limited/);
  assert.doesNotMatch(rendered[0], /Ice Mines|team-total|score-bans/);
  assert.equal(calls.length,3);
  for (const rows of [[], [event,event], [{...event,match_id:3}], [{...event,player_id:99}],
      [{...event,source:'archive'}], [{...event,dodged:true}], [{...event,task_force:null}]]) {
    assert.equal((await visit({mctsRead:adapter(rows)})).rendered.length,0);
  }
  for (const owner of [null,{...profile,player:{...profile.player,privacy_flag:1}},
      {...profile,player:{...profile.player,id:99}}, {...profile,provisional:false}]) {
    assert.equal((await visit({mctsRead:adapter([event],owner)})).rendered.length,0);
  }
  for (const query of ['', '?player=42&player=7','?player=0','?player=42&reference=tempest']) {
    calls.length=0;
    assert.equal((await visit({query,mctsRead:adapter([event])})).rendered.length,0);
    assert.equal(calls.length,1);
  }
  for (const failure of [{status:401},{status:403},{status:429},{status:503,code:'MCTS_RESULT_UNAVAILABLE'},
       {status:503,code:error.code,data:{reason:'source_private_profile'}}]) {
    calls.length=0;
    assert.equal((await visit({mctsRead:adapter([event],profile,failure)})).rendered.length,0);
    assert.equal(calls.length,1);
  }
});

test('a verified history-only board keeps its map without inventing a team total or bans', async () => {
  const { rendered } = await visit({response: observedResult({map:'Stone Keep (Night)'})});
  assert.equal(rendered.length, 1);
  assert.ok(rendered[0].includes('Stone Keep (Night)'));
  assert.match(rendered[0], /class="scoreboard-map"/);
  assert.doesNotMatch(rendered[0], /team-total|score-bans/);
});

test('a late map updates only the active MCTS scoreboard and preserves the match response', async () => {
  for (const leave of [false,true]) {
    const pending = Promise.withResolvers();
    const response = matchData();
    for (const part of [response.matches[0],response.matches[0].fact]) part.match.map = null;
    const {rendered,app,document} = await visit({response, mctsRead(get,route,deferArena) {
      deferArena(pending.promise);
      return get(route);
    }});
    assert.equal(rendered.length,1);
    assert.doesNotMatch(rendered[0], /class="scoreboard-map"/);
    if (leave) {
      app.currentPath = () => '/players/42';
      document.dispatchEvent(new Event('discovery:view-changed'));
    }
    pending.resolve('Stone Keep (Night)');
    await setImmediate();
    assert.equal(rendered.length,leave ? 1 : 2);
    if (!leave) {
      assert.ok(rendered[1].includes('Stone Keep (Night)'));
      assert.match(rendered[1], /class="scoreboard-map"/);
      assert.equal((rendered[1].match(/class="player-row grid-row"/g) || []).length,10);
    }
    assert.equal(response.matches[0].match.map,null);
  }
});

test('verified MCTS history mounts the native board with the real row only, then upgrades on retry', async () => {
  let pending = true;
  const { host, rendered, requests, moderation } = await visit({
    response: () => pending ? observedResult({}) : matchData(), identity: { id: 3, linked_player_id: 42 },
  });
  assert.equal(rendered.length, 1);
  const html = rendered[0];
  assert.match(html, /id="browser-scoreboard"/);
  assert.match(html, /class="scoreboard"/);
  assert.equal((html.match(/class="player-row grid-row"/g) || []).length, 1);
  const [first, second] = html.split('id="team-two"');
  assert.match(first, /StupidKnife/);
  assert.doesNotMatch(second, /StupidKnife/);
  assert.match(first, /\/champions\/makoa/);
  assert.match(first, /20 \/ 10 \/ 20/);
  assert.match(first, /generated\.matches\.win/);
  assert.match(first, /generated\.matches\.ranked/);
  assert.match(html, /status-tag limited/);
  assert.match(html, /grid-template-rows:26px 55px 29px 86px 0px 29px/);
  assert.match(html, /class="metric damage">—/);
  assert.doesNotMatch(html, /team-total|peak|score-bans|scoreboard-map|party-badge|\/rank/);
  assert.ok(host.byText('MCTS'));
  assert.ok(host.byText('1 / 10 '));
  assert.ok(host.byText('KDA 3.00'));
  assert.equal(host.byText('StupidKnife').href, '/players/42/matches');
  assert.equal(host.querySelector('.match-builds'), undefined);
  assert.equal(host.querySelector('.match-statistics'), undefined);
  assert.equal(moderation, 0);
  pending = false;
  host.byText('Try again').events.click();
  await setImmediate();
  assert.equal(requests[0].endpoint, requests[1].endpoint);
  assert.equal((rendered[1].match(/class="player-row grid-row"/g) || []).length, 10);
  assert.match(rendered[1], /team-total/);
  assert.doesNotMatch(rendered[1], /status-tag limited/);
  assert.ok(host.querySelector('.match-statistics'));
  assert.ok(host.querySelector('.match-builds'));
});

test('observations preserve team two, loss, missing outcomes, deathless KDA and canonical links', async () => {
  const { host, rendered } = await visit({ query: '', response: observedResult({
    task_force: 2, deaths: 0, win_status: 'Loser', queue_id: 424, healing: 0,
  }, undefined, { observedPlayer: 42 }) });
  const [first, second] = rendered[0].split('id="team-two"');
  assert.doesNotMatch(first, /StupidKnife/);
  assert.match(second, /StupidKnife/);
  assert.match(second, /generated\.matches\.defeat/);
  assert.match(second, /20 \/ 0 \/ 20/);
  assert.match(second, /class="metric heal">0/);
  assert.equal(host.all().some(node=>/^KDA /.test(node.textContent)), false);
  const unknown = await visit({ response: observedResult({ win_status: null }) });
  assert.doesNotMatch(unknown.rendered[0], /generated\.matches\.(win|defeat)/);
  const dodge = await visit({ response: observedResult({ dodged: true }) });
  assert.equal(dodge.rendered.length, 0);
  assert.ok(dodge.host.byText('Dodged'));
});

test('a limited result cannot mix owners, disclose a refused identity or fill a reference or archive', async () => {
  for (const response of [
    observedResult({ player_id: 41 }), observedResult({ match_id: '999' }),
    observedResult({ source: 'other' }), observedResult({ entry_datetime: 'invalid' }),
    observedResult({}, { id: 42, name: 'private', privacy_flag: 1 }),
    observedResult({}, { id: 99, name: 'wrong' }), observedResult({}, undefined, { observedPlayer: 99 }),
    observedResult({}, undefined, { reason: 'source_private_profile' }),
  ]) {
    const { rendered, host } = await visit({ response });
    assert.equal(rendered.length, 0);
    assert.equal(host.querySelector('.dashboard-match-scoreboard'), undefined);
  }
  for (const query of ['?player=42&reference=tempest','?source=archive&player=42','?player=0','']) {
    assert.equal((await visit({query,response:observedResult({})})).rendered.length, 0);
  }
});

// Reference files exercise presentation only. Only a complete, named PvP
// roster qualifies. A limited history board cannot satisfy this check.
test('captured full match renders its observed map and artwork for both teams', {
  skip: !process.env.MCTS_REFERENCE_MATCH_FILE,
}, async () => {
  const file = process.env.MCTS_REFERENCE_MATCH_FILE;
  const raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const mid = raw.matchId - 7 * 2 ** 32;
  const captured = tempestCapture(file, mid);
  const { match, players } = captured;
  assert.ok([424, 486].includes(match.queue_id), 'expected Siege or Ranked');
  assert.equal(raw.partial, false);
  assert.equal(raw.playersPerSide, 5);
  assert.equal(players.length, 10);
  assert.ok(players.every(p => p.player_id > 0 && p.champion_id > 0));
  assert.equal(new Set(players.map(p => p.player_id)).size, 10);
  for (const team of [1, 2]) assert.equal(players.filter(p => p.task_force === team).length, 5);
  assert.ok(Number.isInteger(raw.mapGameId) && raw.mapGameId > 0);
  assert.ok(raw.mapName?.trim() && !/^unknown(?: map)?$/i.test(raw.mapName.trim()));
  const { png, avif } = matchMapImageSources(raw.mapName);
  assert.doesNotMatch(png, /Match_Test_Maps/);

  const response = normalizeDetail(captured, mid);
  response.previewReference = response.dataStatus.reference = 'Tempest Stats';
  const { rendered, host } = await visit({ matchId: String(mid), response, query: '?reference=tempest' });
  assert.ok(host.byText('Tempest Stats'));
  assert.equal(rendered.length, 1);
  const html = rendered[0];
  assert.equal((html.match(/class="player-row grid-row"/g) || []).length, 10);
  assert.doesNotMatch(html, /status-tag limited/);
  assert.ok(html.includes(raw.mapName.replaceAll("'", '&#x27;')));
  assert.ok(html.includes('data-export-src="' + png + '"'));
  assert.ok(html.includes(avif));
  assert.equal((await visit({ matchId: String(mid), response })).rendered.length, 0);
});

// Opt-in comparison of two independent captures. Never merge fields from the
// reference into the public response, even when the public map is missing.
if (process.env.MCTS_PUBLIC_MATCH_FILE) {
  test('public MCTS map matches the same full 5v5 reference', async t => {
    const raw = JSON.parse(readFileSync(process.env.MCTS_PUBLIC_MATCH_FILE, 'utf8'));
    const game = raw.matches[0];
    const mid = game.match.match_id;
    const expected = tempestCapture(process.env.MCTS_REFERENCE_MATCH_FILE, mid);
    assert.equal(raw.source, 'mcts');
    assert.equal(game.match.queue_id, expected.match.queue_id);
    assert.ok([424, 486].includes(game.match.queue_id));
    assert.equal(game.players.length, 10);
    assert.equal(expected.players.length, 10);
    assert.equal(new Set(game.players.map(p => p.player_id)).size, 10);
    for (const team of [1, 2]) assert.equal(game.players.filter(p => p.task_force === team).length, 5);
    for (const player of game.players) {
      assert.ok(player.player_id > 0 && player.private_slot == null);
      const other = expected.players.find(p => p.player_id === player.player_id);
      assert.ok(other);
      for (const key of ['task_force', 'champion_id', 'kills', 'deaths', 'assists']) {
        assert.equal(player[key], other[key]);
      }
    }
    const { websiteRead } = await import('../public/app/discovery-mcts-live.mjs');
    t.mock.method(globalThis, 'fetch', async path => ({
      ok: true, json: () => JSON.parse(readFileSync(new URL('../public' + path, import.meta.url), 'utf8')),
    }));
    const history = process.env.MCTS_PUBLIC_HISTORY_FILE
      ? JSON.parse(readFileSync(process.env.MCTS_PUBLIC_HISTORY_FILE, 'utf8'))
      : null;
    const owner = history?.find(r => r.match_id === mid && !r.dodged)?.player_id;
    if (history) assert.ok(owner && game.players.some(p => p.player_id === owner));
    const context = { window: {}, URLSearchParams };
    runInNewContext(read('archive'), context);
    const get = async path => {
      if (path.startsWith('/matches/' + mid + '?')) return raw;
      assert.ok(history && path.startsWith('/players/' + owner + '/matches?'));
      return history;
    };
    const query = owner ? '?player=' + owner : '';
    const response = await websiteRead(get, '/matches/' + mid + query, context.window.DiscoveryArchive);
    const { rendered } = await visit({ matchId: String(mid), query, response });
    assert.equal(rendered.length, 1);
    assert.equal((rendered[0].match(/class="player-row grid-row"/g) || []).length, 10);
    assert.ok(expected.match.map);
    assert.equal(response.matches[0].match.map, expected.match.map, 'public full-match map');
    assert.ok(rendered[0].includes(matchMapImageSources(expected.match.map).png));
  });
}

test('only the explicit Tempest control displays reference data and preserves its shared link', async () => {
  const response = { ...matchData(), previewReference: 'Tempest Stats' };
  const query = '?reference=tempest';
  const { host, requests, rendered, clipboard } = await visit({ response, query });
  assert.equal(requests[0].endpoint, url + '?source=mcts&reference=tempest');
  assert.ok(host.byText('Tempest Stats'));
  assert.equal(rendered.length, 1);
  await host.byText('Copy link').events.click();
  assert.equal(clipboard[0], 'http://localhost' + url + query);
  assert.equal((await visit({ response })).rendered.length, 0);
  assert.equal((await visit({ query })).rendered.length, 0);
  response.dataStatus = { reference: 'Unexpected' };
  assert.equal((await visit({ response, query })).rendered.length, 0);
});

test('archive precedence and ordinary mode retain the original read and moderation path', async () => {
  const response = matchData();
  response.source = response.matches[0].source = 'normal';
  for (const [preview, query, endpoint] of [
    [true, '?source=archive&player=42&reference=tempest', '/archive' + url],
    [false, '?player=42&reference=tempest', url],
  ]) {
    const { requests, moderation, host } = await visit({ preview, query, response });
    assert.equal(requests[0].endpoint, endpoint);
    assert.equal(moderation, 1);
    assert.equal(host.byText('Tempest Stats'), undefined);
  }
});

test('navigation aborts pending match reads and suppresses late full data', async () => {
  const pending = Promise.withResolvers();
  const { app, document, requests, rendered } = await visit({ response: () => pending.promise });
  app.currentPath = () => '/players/42';
  document.dispatchEvent(new Event('discovery:view-changed'));
  assert.equal(requests[0].options.signal.aborted, true);
  pending.resolve(matchData());
  await setImmediate();
  assert.equal(rendered.length, 0);
});

test('the linked avatar uses the verified MCTS profile without ordinary recovery', async () => {
  const { websiteRead } = await import('../public/app/discovery-mcts-live.mjs');
  for (const returned of [42, 43]) {
    const calls = [], avatar = {addEventListener(){}};
    const trigger = {dataset:{},setAttribute(){},addEventListener(){},querySelector:key=>key==='img'?avatar:null};
    const document = {querySelector:()=>trigger,addEventListener(){},dispatchEvent(){}};
    const window = {addEventListener(){},DiscoveryApi:{mctsRead:(get,path)=>websiteRead(get,path,window.DiscoveryArchive)},
      DiscoveryPlayerAvatarPath:(player,id)=>id && '/player-avatars/'+id+'.png',
      DiscoveryApp:{t:()=>'',getUser:async()=>({user:{id:4,linked_player_id:42}}),
        request:async path=>{
          calls.push(path);
          return {...marks,provisional:true,player:{id:returned,name:'Member',avatar:'24177'}};
        }}};
    const context={window,document,CustomEvent:class {}};
    runInNewContext(read('archive'),context);
    runInNewContext(read('profile'),context);
    await setImmediate();
    assert.deepEqual(calls,['/players/42?source=mcts&live=1']);
    assert.equal(avatar.src,returned===42?'/player-avatars/24177.png':'/images/icons/Avatar_Default_Icon.avif');
  }
});
