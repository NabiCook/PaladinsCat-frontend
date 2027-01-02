// rust-exception: rung 4 browser script runs only in existing JavaScript host, Rust cannot execute the product DOM module natively per viking://resources/sop/sub/language.md
//
// Source-aware MCTS outage routing — routing/mapping/access tests for unit PC-MCTS-16706730-C.
// These tests load the REAL product modules (discovery-api.js, discovery-archive.js,
// discovery-players.js, discovery-player-details.js, discovery-browse.js) into an in-memory
// DOM double and exercise the real outage gate, source mapping, envelope validation, route
// resolution, recovery, deduplication and cancellation. DiscoveryApp is a faithful double of
// the production router contract (registerRoute / resolve / createPage / open / navigate /
// request / getUser / currentPath); every asserted behaviour runs through product code.
// The match-detail scoreboard mount requires a dynamic ESM import that only a browser host
// (or --experimental-vm-modules) can resolve; that boundary is documented, and the MCTS detail
// envelope validator is exercised directly. The match-detail downstream render (prepare,
// moderation-overlay skip and scoreboard mount) stays PENDING IN BROWSER for the same reason:
// the vm double cannot resolve the import, so those assertions are not faked here. The URL
// switch, request-level routing, validation and cancellation are fully exercised below.
// No network is used anywhere.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { websiteRead } from '../public/app/discovery-mcts-live.mjs';
import { MCTS_CAREER_ROW_FIELDS } from '../public/app/discovery-mcts-data.mjs';
import { getQueueLabel } from '../lib/queue-labels.ts';
import { TIER_NAMES, getRankIconPath, resolveEffectiveTier } from '../lib/tier-utils.ts';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isLimitedProfilePath,
  isAccountOnlyPath,
  isVerifiedOnlyPath,
  accountDestination,
  verifiedDestination,
  hasStatsAccess,
} from '../lib/verified-access.ts';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TEST_DIR, '..');
const APP_DIR = path.join(ROOT, 'public', 'app');
const ORIGIN = 'https://paladinscat.com';
const readApp = file => fs.readFileSync(path.join(APP_DIR, file), 'utf8');
const readRoot = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

const PID = '16706730';
const MID = '1283641600';
const PROFILE_LITERAL = '/players/' + PID + '?source=mcts';
const HISTORY_LITERAL = '/players/' + PID + '/matches?source=mcts&limit=25&offset=0';
const MATCH_LITERAL = '/matches/' + MID + '?source=mcts';

// ---- in-memory DOM double -------------------------------------------------
class Node {}
class FakeElement extends Node {
  constructor(tag = 'div') {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this.dataset = {};
    this.style = {};
    this.listeners = new Map();
    this.isConnected = true;
    this.inert = false;
    this.hidden = false;
    this._text = '';
    this._classes = null;
    this.className = '';
    this.disabled = false;
    this.href = '';
    this.type = '';
    this.id = '';
    this.innerHTML = '';
    this.readOnly = false;
    this.tabIndex = -1;
    this.value = '';
    this.scope = '';
    this.classList = {
      add: (...names) => { for (const name of names) this._set().add(name); this._sync(); },
      remove: (...names) => { for (const name of names) this._set().delete(name); this._sync(); },
      toggle: (name, force) => { const set = this._set(); const on = force === undefined ? !set.has(name) : Boolean(force); if (on) set.add(name); else set.delete(name); this._sync(); return on; },
      replace: (oldName, newName) => { const set = this._set(); if (!set.has(oldName)) return false; set.delete(oldName); set.add(newName); this._sync(); return true; },
      contains: name => this._set().has(name),
    };
  }
  _set() { if (!this._classes) this._classes = new Set(String(this.className || '').split(/\s+/).filter(Boolean)); return this._classes; }
  _sync() { this.className = [...this._set()].join(' '); }
  setAttribute(key, value) { this.attrs.set(key, String(value)); }
  getAttribute(key) { return this.attrs.has(key) ? this.attrs.get(key) : null; }
  removeAttribute(key) { this.attrs.delete(key); }
  append(...nodes) { for (const node of nodes) { if (node == null) continue; if (node instanceof FakeElement) { node.isConnected = true; node.parentElement = this; } this.children.push(node); } }
  appendChild(node) { this.append(node); return node; }
  prepend(...nodes) { const kept = nodes.filter(node => node != null); for (const node of kept) { if (node instanceof FakeElement) node.isConnected = true; } this.children.unshift(...kept); }
  replaceChildren(...nodes) { this.children = []; this._text = ''; this.append(...nodes); }
  insertBefore(node, ref) { const index = this.children.indexOf(ref); this.children.splice(index < 0 ? 0 : index, 0, node); }
  before(...nodes) { const parent = this._parent(); if (parent) parent.append(...nodes); }
  after(...nodes) { const parent = this._parent(); if (parent) { const index = parent.children.indexOf(this) + 1; parent.children.splice(index, 0, ...nodes); } }
  _parent() { return this.parentElement; }
  get childNodes() { return this.children; }
  replaceWith(node) {
    const parent = this._parent();
    if (parent) { node.parentElement = parent; parent.children.splice(parent.children.indexOf(this), 1, node); }
  }
  remove() { this.isConnected = false; }
  querySelector(selector) { return queryOne(this, selector); }
  querySelectorAll(selector) { return queryAll(this, selector); }
  addEventListener(type, fn) { (this.listeners.get(type) || this.listeners.set(type, []).get(type)).push(fn); }
  removeEventListener(type, fn) { const list = this.listeners.get(type); if (list) { const index = list.indexOf(fn); if (index >= 0) list.splice(index, 1); } }
  dispatchEvent(event) { for (const fn of [...(this.listeners.get(event && event.type) || [])]) fn(event); return true; }
  click() { this.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} }); }
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent({ type: 'close' }); }
  focus() {}
  scrollIntoView() {}
  insertAdjacentHTML(position, html) { this._adjacent = (this._adjacent || '') + html; }
  get textContent() { return this._text || this.children.map(child => (child && child.textContent) || '').join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
}
function attrKey(attribute) { return attribute.startsWith('data-') ? attribute.slice(5).replace(/-([a-z])/g, (_, char) => char.toUpperCase()) : attribute; }
function elementMatches(element, selector) {
  selector = selector.trim();
  if (selector.startsWith('[')) {
    const match = selector.match(/^\[([\w:-]+)(?:=["']?([^\]"']*)["']?)?\]$/);
    if (!match) return false;
    const [, attribute, value] = match;
    if (attribute.startsWith('data-')) { const key = attrKey(attribute); return value === undefined ? element.dataset[key] !== undefined : String(element.dataset[key]) === value; }
    return value === undefined ? element.attrs.has(attribute) : element.attrs.get(attribute) === value;
  }
  if (selector.startsWith('.')) return element.classList.contains(selector.slice(1));
  if (selector.startsWith('#')) return element.id === selector.slice(1);
  if (selector.includes(',')) return selector.split(',').some(part => elementMatches(element, part));
  return element.tagName === selector.toUpperCase();
}
function walkTree(element, fn) { for (const child of element.children) { if (child instanceof FakeElement) { fn(child); walkTree(child, fn); } } }
function queryOne(root, selector) { let found = null; walkTree(root, element => { if (!found && elementMatches(element, selector)) found = element; }); return found; }
function queryAll(root, selector) { const out = []; walkTree(root, element => { if (elementMatches(element, selector)) out.push(element); }); return out; }

function makeDoc() {
  const listeners = new Map();
  const cache = new Map();
  const doc = {
    title: '',
    readyState: 'complete',
    createDocumentFragment: () => new FakeElement('fragment'),
    createElement: tag => new FakeElement(tag),
    createElementNS: (ns, tag) => new FakeElement(tag),
    createTextNode: text => ({ textContent: String(text) }),
    body: new FakeElement('body'),
    head: new FakeElement('head'),
    documentElement: new FakeElement('html'),
    querySelector(selector) { if (!cache.has(selector)) cache.set(selector, new FakeElement('div')); return cache.get(selector); },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (listeners.get(type) || listeners.set(type, []).get(type)).push(fn); },
    removeEventListener(type, fn) { const list = listeners.get(type); if (list) { const index = list.indexOf(fn); if (index >= 0) list.splice(index, 1); } },
    dispatchEvent(event) { for (const fn of [...(listeners.get(event && event.type) || [])]) fn(event); return true; },
    execCommand() { return true; },
    fonts: { ready: Promise.resolve() },
    _listeners: listeners,
  };
  return doc;
}

// Faithful double of the production DiscoveryApp router contract.
function makeApp(doc) {
  const routes = [], pages = new Map(), navigations = [], requests = [];
  let currentPath = '/', responder = null, getUserCalls = 0;
  const stack = new FakeElement('div');
  const app = {
    routes, navigations, requests,
    registerRoute(pattern, handler) { routes.push({ pattern, handler }); },
    resolve(input) {
      const url = new URL(input, ORIGIN);
      for (const route of routes) {
        if (typeof route.pattern === 'string') { if (route.pattern === url.pathname) return { route, match: [] }; }
        else { route.pattern.lastIndex = 0; const match = route.pattern.exec(url.pathname); if (match) return { route, match }; }
      }
      return null;
    },
    createPage(view, title, navGroup) {
      if (!pages.has(view)) { const element = new FakeElement('main'); element.id = view + '-page'; element.dataset.navGroup = navGroup || ''; stack.append(element); pages.set(view, element); }
      return pages.get(view);
    },
    page: view => pages.get(view) || null,
    open(view) { for (const [key, element] of pages) { const shown = key === view; element.hidden = !shown; element.inert = !shown; } doc.dispatchEvent({ type: 'discovery:view-changed', detail: { view } }); },
    navigate(input) {
      const url = new URL(input, ORIGIN);
      const resolved = url.pathname + url.search + url.hash;
      navigations.push(resolved);
      currentPath = resolved;
      const found = app.resolve(resolved);
      if (found) { try { const result = found.route.handler(resolved, found.match); if (result && result.catch) result.catch(() => {}); } catch (error) { /* route-error */ } }
      return Boolean(found);
    },
    currentPath: () => currentPath,
    message(key, values, fallback) { return String(fallback == null ? key : fallback).replace(/\{(\w+)\}/g, (whole, name) => (values && values[name] != null ? values[name] : whole)); },
    t: (key, values, fallback) => app.message(key, values, fallback),
    locale: () => 'en-US',
    timeZone: () => 'UTC',
    setText(element, text) { element.textContent = String(text == null ? '' : text); },
    formatNumber: value => String(value),
    formatDate: value => String(value),
    async getUser() { getUserCalls++; return { id: 7, name: 'Tester', verified: true, linkedPlayerId: 7 }; },
    getUserCalls: () => getUserCalls,
    request(input, options) {
      requests.push({ input: String(input), options: options || {} });
      if (!responder) return Promise.reject(new Error('Unexpected request: ' + input));
      return responder(String(input), options || {});
    },
    scopedPath: value => value,
    hasRoute: value => Boolean(app.resolve(value)),
    setResponder(fn) { responder = fn; },
    createNavigationArrow: () => () => {},
    record(view, input, options = {}) {
      // Faithful router sync: the source lanes call record() after a temporary
      // replaceState so currentPath/shell track the committed MCTS URL. Without
      // this the match-lane path guards (A.currentPath()!==path) would diverge.
      const url = new URL(input, ORIGIN);
      const path = url.pathname + url.search + url.hash;
      if (options && options.current === false) return;
      currentPath = path;
    },
    scopedFetch: (input, options) => app.request(input, options),
    readPublicDocument: async () => ({}),
    snapshot: () => ({}),
    restore() {},
    isRestoring: () => false,
    hasView: () => true,
    setLobbyTier() {},
    setLocale() {},
  };
  return app;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const settle = async (rounds = 30) => { for (let i = 0; i < rounds; i++) await tick(); };

const ALL_MODULES = ['discovery-api.js', 'discovery-archive.js', 'discovery-players.js', 'discovery-player-details.js', 'discovery-browse.js'];
const CORE_MODULES = ['discovery-api.js', 'discovery-archive.js'];

function loadSpa(files = ALL_MODULES) {
  const doc = makeDoc();
  const app = makeApp(doc);
  const ctl = { fetch: null, statusCalls: 0, historyCalls: [], fetchCalls: [] };
  const sandbox = {
    console, Node, URL, URLSearchParams, Headers, AbortSignal, AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
    Intl, CustomEvent: globalThis.CustomEvent || class { constructor(type, options) { this.type = type; this.detail = options && options.detail; } },
    document: doc,
    location: { href: ORIGIN + '/', origin: ORIGIN, pathname: '/', search: '', hash: '' },
    navigator: { clipboard: { writeText: async () => {} }, userAgent: 'mcts-outage-test' },
    requestAnimationFrame: fn => setTimeout(fn, 0),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    IntersectionObserver: class {
      constructor(cb) { this.cb = cb; }
      observe(node) {
        if (node.classList.contains('players-profile-trends')) {
          ctl.revealTrends = () => this.cb([{ isIntersecting:true, target:node }]);
        }
      }
      unobserve() {}
      disconnect() { delete ctl.revealTrends; }
    },
    MutationObserver: class { constructor(fn) { this.fn = fn; } observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } },
    ResizeObserver: class { constructor(fn) { this.fn = fn; } observe() {} unobserve() {} disconnect() {} },
    fetch: async (target, options) => {
      const targetPath = new URL(String(target), ORIGIN).pathname;
      ctl.fetchCalls.push(targetPath);
      if (ctl.fetch) { if (targetPath === '/api/system/hirez-status') ctl.statusCalls++; return ctl.fetch(String(target), options); }
      return { ok: true, status: 200, json: async () => ({}) };
    },
    scrollTo() {},
    DiscoveryLocale: { bind() {}, t: (key, values, fallback) => fallback, message: (key, values, fallback) => fallback, setText(element, text) { element.textContent = String(text); }, locale: () => 'en-US', formatNumber: value => String(value), formatDate: value => String(value), timeZone: () => 'UTC', setLocale() {} },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.history = {
    state: null,
    replaceState(state, title, url) { ctl.historyCalls.push(String(url)); },
    pushState(state, title, url) { ctl.historyCalls.push(String(url)); },
  };
  vm.createContext(sandbox);
  sandbox.DiscoveryApp = app;
  const loaded = [];
  for (const file of files) {
    try {
      let script=readApp(file);
      if (file==='discovery-player-details.js') {
        const end=script.lastIndexOf('})();');
        assert.ok(end>0);
        script=script.slice(0,end)+'window.testData={careerRows,previewTotals,recentRows,mctsDecks,championReferences};'+script.slice(end);
      }
      vm.runInContext(script, sandbox, { filename: file }); loaded.push(file);
    }
    catch (error) { loaded.push(file + ':FAIL ' + error.message); break; }
  }
  return { sandbox, doc, app, ctl, loaded };
}

// ---- fixtures (contract-faithful: marked, provisional, 5v5, bare history array) ----
const AVATAR_ID = '1234567';
const AVATAR_URL = 'https://hirez-api.onrender.com/paladins/avatar/' + AVATAR_ID;
const sessionUser = { id: 7, name: 'Tester', verified: true, linkedPlayerId: 7 };
const markedProfile = (name = 'NabiCookTV') => ({
  source: 'mcts', authoritative: false, stats_eligible: false, provisional: true,
  access: { fullAccess: false, remaining: null },
  player: { id: Number(PID), name, level: 228, avatar: AVATAR_URL },
});
const historyEntry = (matchId, overrides = {}) => ({
  source: 'mcts', authoritative: false, stats_eligible: false,
  player_id: Number(PID), match_id: Number(matchId),
  entry_datetime: '2026-12-12T20:00:00Z', queue_id: 486, duration_seconds: 943,
  champion_name: 'Cassie', champion_id: 622, win_status: 'Winner', dodged: false,
  kills: 22, deaths: 14, assists: 17, ...overrides,
});
const historyArray = [
  historyEntry(MID),
  // The second row keeps genuinely nullable unknowns as null (never zero-filled);
  // queue_id, entry_datetime and dodged stay contract-valid.
  historyEntry('1283641599', { champion_name: 'Vivian', champion_id: 1, win_status: 'Loser', kills: null, deaths: null, assists: null, duration_seconds: null }),
];
const rosterPlayer = (slot, force, playerId, name, overrides = {}) => ({
  source: 'mcts', authoritative: false, stats_eligible: false,
  player_id: playerId, player_name: name, match_id: Number(MID),
  roster_slot: slot, task_force: force,
  kills: 0, deaths: 0, assists: 0, damage_done_physical: 0, damage_taken: 0,
  damage_mitigated: 0, healing: 0, gold_earned: 0, objective_assists: 0,
  healing_self: null, item_level: 0, ...overrides,
});
const matchEnvelope = mutate => {
  const players = [
    rosterPlayer(1, 1, Number(PID), 'NabiCookTV', { champion_name: 'Cassie', kills: 22, deaths: 14, assists: 17 }),
    rosterPlayer(2, 1, 16706731, 'TeammateOne'),
    rosterPlayer(3, 1, 16706732, 'TeammateTwo'),
    rosterPlayer(4, 1, 16706733, 'TeammateThree'),
    rosterPlayer(5, 1, 16706734, 'TeammateFour'),
    rosterPlayer(6, 2, 0, 'Private', { private_slot: 6 }), // the only tolerated zero id: a safely masked slot
    rosterPlayer(7, 2, 16706735, 'EnemyOne'),
    rosterPlayer(8, 2, 16706736, 'EnemyTwo'),
    rosterPlayer(9, 2, 16706737, 'EnemyThree'),
    rosterPlayer(10, 2, 16706738, 'EnemyFour'),
  ];
  const header = { source: 'mcts', authoritative: false, stats_eligible: false, match_id: Number(MID), queue_id: 486, map: 'Splitstone Quarry', game_type: 'Ranked Siege', entry_datetime: '2026-12-12T20:00:00Z', duration_seconds: 943, region: 'NA' };
  const bans = [{ match_id: Number(MID), ban_slot: 1, champion_id: 622, champion_name: 'Cassie' }];
  const item = {
    source: 'mcts', authoritative: false, stats_eligible: false,
    match: header,
    players,
    bans,
    fact: null,
  };
  // The fact mirror is a structural deep copy of the header/roster/bans; the
  // backend compares serialized values, so JSON key order carries no meaning.
  item.fact = {
    source: 'mcts', authoritative: false, stats_eligible: false,
    match: JSON.parse(JSON.stringify(header)),
    players: JSON.parse(JSON.stringify(players)),
    bans: JSON.parse(JSON.stringify(bans)),
  };
  const raw = { count: 1, source: 'mcts', authoritative: false, stats_eligible: false, access: { fullAccess: false, remaining: null }, matches: [item] };
  if (mutate) mutate(raw, item, players);
  return raw;
};
const statusOutageProfile = { status: 'outage', outage: true, degraded: false, activeOutages: [{ serviceKey: 'hirez_api_service_unavailable', status: 'active', severity: 'critical' }] };
const statusOutageMatch = { status: 'outage', outage: true, degraded: false, activeOutages: [{ serviceKey: 'match_detail_server_regions', status: 'active', severity: 'critical' }] };
const statusHealthy = { status: 'ok', outage: false, degraded: false, activeOutages: [] };
const statusResponse = payload => ({ ok: true, status: 200, json: async () => payload });
function statusFetch(payload) {
  return async target => {
    if (new URL(String(target), ORIGIN).pathname === '/api/system/hirez-status') return statusResponse(payload);
    return { ok: true, status: 200, json: async () => ({}) };
  };
}
function dataResponder(map) {
  return async input => {
    if (Object.prototype.hasOwnProperty.call(map, input)) return map[input];
    throw Object.assign(new Error('Unexpected data request: ' + input), { status: 404 });
  };
}

// ---- 1. route resolution (real handler modules) ----------------------------
test('MCTS outage routes reuse the SAME canonical handlers; canonical routes are not shadowed', async () => {
  const { sandbox, app, loaded } = loadSpa();
  assert.deepEqual(loaded, ALL_MODULES, 'all product modules must load: ' + loaded.join(', '));
  assert.ok(sandbox.DiscoveryApi && sandbox.DiscoveryArchive && sandbox.DiscoveryPlayers);

  const playerCanonical = app.resolve('/players/' + PID);
  const playerRoute = app.resolve('/mcts/players/' + PID);
  assert.ok(playerRoute, '/mcts/players/<id> must resolve');
  assert.equal(playerRoute.route.pattern.source, '^\\/mcts\\/players\\/([1-9]\\d*)$');
  assert.equal(playerRoute.match[1], PID);
  assert.equal(playerRoute.route.handler, playerCanonical.route.handler, 'the fallback reuses the canonical showProfile handler — no duplicate layout');
  assert.equal(playerCanonical.route.handler.name, 'showProfile');

  // Canonical routes still resolve to their own handlers (no shadowing by the fallback).
  assert.equal(app.resolve('/players/' + PID).route.handler.name, 'showProfile');
  assert.equal(app.resolve('/matches/' + MID).route.handler.name, 'matchDetail');

  // Private / malformed / non-public ids never match the MCTS routes.
  assert.equal(app.resolve('/mcts/players/0167'), null, 'leading-zero player id rejected');
  assert.equal(app.resolve('/mcts/players/private-1'), null, 'private player id rejected');
  assert.equal(app.resolve('/mcts/players/'), null, 'empty player id rejected');
  // The private /mcts-profile fallback is not captured by the numeric outage route.
  assert.equal(app.resolve('/mcts-profile'), null);
});

// ---- 2. outage gate: pure decision (real outageDecision) -------------------
test('outageDecision qualifies only a current outage with an active critical applicable serviceKey', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const { outageDecision } = sandbox.DiscoveryApi;
  const critical = key => ({ status: 'outage', outage: true, activeOutages: [{ serviceKey: key, status: 'active', severity: 'critical' }] });

  // healthy / non-outage states never qualify.
  assert.equal(outageDecision(statusHealthy, 'profile'), false);
  assert.equal(outageDecision(statusHealthy, 'match'), false);
  assert.equal(outageDecision({ status: 'degraded', outage: true, activeOutages: [{ serviceKey: 'hirez_api_service_unavailable', status: 'active', severity: 'critical' }] }, 'profile'), false, 'degraded status never qualifies');
  assert.equal(outageDecision({ status: 'outage', outage: false, activeOutages: [{ serviceKey: 'hirez_api_service_unavailable', status: 'active', severity: 'critical' }] }, 'profile'), false, 'outage flag must be true');
  assert.equal(outageDecision({ status: 'recent', outage: true, activeOutages: [{ serviceKey: 'hirez_api_service_unavailable', status: 'active', severity: 'critical' }] }, 'profile'), false, 'recent signal never qualifies');
  assert.equal(outageDecision(null, 'profile'), false);
  assert.equal(outageDecision(undefined), false);
  assert.equal(outageDecision({ status: 'outage', outage: true, activeOutages: [] }, 'profile'), false, 'no active outage rows');

  // severity / row-state gating.
  assert.equal(outageDecision({ status: 'outage', outage: true, activeOutages: [{ serviceKey: 'hirez_api_service_unavailable', status: 'active', severity: 'warning' }] }, 'profile'), false, 'warning severity never qualifies');
  assert.equal(outageDecision({ status: 'outage', outage: true, activeOutages: [{ serviceKey: 'hirez_api_service_unavailable', status: 'resolved', severity: 'critical' }] }, 'profile'), false, 'resolved row never qualifies');

  // applicable serviceKey per surface.
  assert.equal(outageDecision(critical('hirez_api_service_unavailable'), 'profile'), true);
  assert.equal(outageDecision(critical('hirez_api_service_unavailable'), 'match'), true);
  assert.equal(outageDecision(critical('match_detail_server_regions'), 'profile'), false, 'match_detail key does not open the profile surface');
  assert.equal(outageDecision(critical('match_detail_server_regions'), 'match'), true);
  // default surface is profile.
  assert.equal(outageDecision(critical('hirez_api_service_unavailable')), true);
});

// ---- 3. outage gate: transport (real outageStatus / hirezOutage) -----------
test('concurrent gate calls deduplicate to a single status fetch', async () => {
  const { sandbox, ctl } = loadSpa(CORE_MODULES);
  ctl.fetch = statusFetch(statusOutageProfile);
  const gate = sandbox.DiscoveryApi.hirezOutage;
  const results = await Promise.all([gate('profile'), gate('profile'), gate('match')]);
  assert.deepEqual(results, [true, true, true]);
  assert.equal(ctl.statusCalls, 1, 'concurrent gate calls share one in-flight status fetch');
});

test('a failed status endpoint retries a bounded number of times then rejects (no infinite loop)', async () => {
  const { sandbox, ctl } = loadSpa(CORE_MODULES);
  let calls = 0;
  ctl.fetch = async () => { calls++; throw new Error('status endpoint unavailable'); };
  await assert.rejects(() => sandbox.DiscoveryApi.hirezOutage('profile', { attempts: 3, delay: 1 }), /status endpoint unavailable/);
  assert.equal(calls, 3, 'bounded retry: exactly attempts fetches, then reject');
});

test('the gate result is cleared on settle so a later visit re-checks and recovers', async () => {
  const { sandbox, ctl } = loadSpa(CORE_MODULES);
  ctl.fetch = statusFetch(statusOutageProfile);
  assert.equal(await sandbox.DiscoveryApi.hirezOutage('profile'), true);
  await settle();
  // Source recovered: a fresh visit must re-fetch and now see healthy.
  ctl.fetch = statusFetch(statusHealthy);
  assert.equal(await sandbox.DiscoveryApi.hirezOutage('profile'), false, 'later visit re-checks the authoritative status');
  assert.equal(ctl.statusCalls, 2, 'the cleared gate issues a new fetch rather than serving a stale decision');
});

// ---- 4. source mapping literals (real DiscoveryArchive) --------------------
test('MCTS mapping literals pin the source=mcts contract with generic positive ids', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const archive = sandbox.DiscoveryArchive;
  assert.equal(archive.mctsPlayer(PID), PROFILE_LITERAL);
  assert.equal(archive.mctsPlayerMatches(PID), HISTORY_LITERAL);
  assert.equal(archive.mctsPlayerMatches(PID, 50, 25), '/players/' + PID + '/matches?source=mcts&limit=50&offset=25');
  assert.equal(archive.mctsMatch(MID), MATCH_LITERAL);
  // generic ids work identically.
  assert.equal(archive.mctsPlayer('1'), '/players/1?source=mcts');
  assert.equal(archive.mctsMatch('9'), '/matches/9?source=mcts');
});

test('MCTS mapping rejects private, empty and non-public ids', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const archive = sandbox.DiscoveryArchive;
  for (const bad of ['0167', 'private-1', '', '0', 'abc']) {
    assert.throws(() => archive.mctsPlayer(bad), /Invalid resource ID/, 'mctsPlayer rejects ' + JSON.stringify(bad));
    assert.throws(() => archive.mctsMatch(bad), /Invalid resource ID/, 'mctsMatch rejects ' + JSON.stringify(bad));
  }
  // 13-digit public ids are accepted; longer ids are rejected.
  assert.equal(archive.mctsPlayer('1234567890123'), '/players/1234567890123?source=mcts');
  assert.throws(() => archive.mctsPlayer('12345678901234'), /Invalid resource ID/);
});

test('older/archive mapping is preserved untouched by the outage fallback', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const archive = sandbox.DiscoveryArchive;
  assert.equal(archive.playerMatches(PID, true), '/archive/players/' + PID + '/matches?limit=25&offset=0');
  assert.equal(archive.playerMatches(PID, false), '/players/' + PID + '/matches?limit=25&offset=0');
  assert.equal(archive.match(MID, true), '/archive/matches/' + MID);
  assert.equal(archive.match(MID, false), '/matches/' + MID);
  assert.equal(archive.searchMatch(MID), '/archive/search/matches/' + MID);
  assert.equal(archive.playerCharts(PID, true), '/archive/players/' + PID + '/charts?limit=50&offset=0');
});

// ---- 5. envelope validation (real validators) ------------------------------
test('mctsProfile accepts the contract envelope, normalises optional fields and keeps unknowns null', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const profile = sandbox.DiscoveryArchive.mctsProfile(markedProfile(), PID);
  // field-wise: the validator builds its object inside the module realm, so cross-realm
  // deepStrictEqual would compare prototypes rather than data.
  assert.equal(profile.id, PID);
  assert.equal(profile.name, 'NabiCookTV');
  assert.equal(profile.level, 228);
  assert.equal(profile.avatar, AVATAR_URL);
  const minimal = sandbox.DiscoveryArchive.mctsProfile({ source: 'mcts', stats_eligible: false, authoritative: false, provisional: true, player: { id: Number(PID), name: '  Spaced  ' } }, PID);
  assert.equal(minimal.id, PID);
  assert.equal(minimal.name, 'Spaced');
  assert.equal(minimal.level, null, 'missing level stays unknown (null), never zero');
  assert.equal(minimal.avatar, null, 'missing avatar stays unknown (null), never fabricated');
});

test('mctsProfile rejects unmarked, non-provisional, nameless and identity-mismatched data', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const validate = sandbox.DiscoveryArchive.mctsProfile;
  const marked = markedProfile();
  assert.throws(() => validate(Object.assign({}, marked, { source: 'hirez' }), PID), /failed source validation/);
  assert.throws(() => validate(Object.assign({}, marked, { stats_eligible: true }), PID), /failed source validation/, 'stats_eligible must be false');
  assert.throws(() => validate(Object.assign({}, marked, { authoritative: true }), PID), /failed source validation/, 'authoritative must be false');
  assert.throws(() => validate(Object.assign({}, marked, { provisional: false }), PID), /not provisional/, 'the contract profile is provisional');
  assert.throws(() => validate((() => { const copy = Object.assign({}, marked); delete copy.provisional; return copy; })(), PID), /not provisional/, 'a missing provisional flag is rejected');
  assert.throws(() => validate(Object.assign({}, marked, { player: Object.assign({}, marked.player, { name: '' }) }), PID), /no player name/, 'nameless profiles are rejected');
  assert.throws(() => validate(Object.assign({}, marked, { player: Object.assign({}, marked.player, { name: '   ' }) }), PID), /no player name/);
  assert.throws(() => validate(Object.assign({}, marked, { player: Object.assign({}, marked.player, { id: 999 }) }), PID), /identity mismatch/);
  assert.throws(() => validate(Object.assign({}, marked, { player: Object.assign({}, marked.player, { id: 'private-1' }) }), PID), /identity mismatch/, 'private player id is not a public decimal');
  assert.throws(() => validate(Object.assign({}, marked, { player: { name: 'X' } }), PID), /identity mismatch/, 'missing player id');
  assert.throws(() => validate(markedProfile(), '999'), /identity mismatch/, 'the requested id must own the envelope');
});

test('mctsHistory accepts ONLY the bare marked array; data/items envelopes and bad entries are rejected', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const validate = sandbox.DiscoveryArchive.mctsHistory;
  assert.equal(validate(historyArray, PID), historyArray, 'the bare marked array passes through unchanged');
  assert.throws(() => validate({ data: historyArray }, PID), /Invalid MCTS history response/, 'the contract has no data envelope');
  assert.throws(() => validate({ items: historyArray }, PID), /Invalid MCTS history response/, 'the contract has no items envelope');
  assert.throws(() => validate(null, PID), /Invalid MCTS history response/);
  assert.throws(() => validate([Object.assign({}, historyArray[0], { source: 'hirez' })], PID), /failed source validation/);
  assert.throws(() => validate([Object.assign({}, historyArray[0], { stats_eligible: true })], PID), /failed source validation/);
  assert.throws(() => validate([Object.assign({}, historyArray[0], { player_id: 999 })], PID), /ownership mismatch/);
  assert.throws(() => validate([Object.assign({}, historyArray[0], { player_id: 'private-1' })], PID), /ownership mismatch/, 'private player id fails public decimal');
  assert.throws(() => validate([Object.assign({}, historyArray[0], { match_id: '0' })], PID), /match identity missing/);
  assert.throws(() => validate([Object.assign({}, historyArray[0], { match_id: null })], PID), /match identity missing/);
  // unknowns stay unknown: genuinely nullable contract fields still validate as
  // null (never zero-filled); queue_id/entry_datetime/dodged stay contract-valid.
  const unknowns = [Object.assign({}, historyArray[0], { kills: null, deaths: null, assists: null, win_status: null, duration_seconds: null })];
  assert.equal(validate(unknowns, PID), unknowns);
});

test('mctsMatchDetail enforces the strict 5v5 roster contract, provenance and the safe zero-id mask', () => {
  const { sandbox } = loadSpa(CORE_MODULES);
  const validate = sandbox.DiscoveryArchive.mctsMatchDetail;
  const valid = matchEnvelope();
  const item = validate(valid, MID);
  assert.equal(item, valid.matches[0], 'returns the single marked match item');
  // envelope + item provenance.
  assert.throws(() => validate(Object.assign({}, valid, { source: 'hirez' }), MID), /failed source validation/);
  assert.throws(() => validate(Object.assign({}, valid, { matches: [] }), MID), /single marked match/);
  assert.throws(() => validate(matchEnvelope((raw, i) => raw.matches.push(Object.assign({}, i))), MID), /single marked match/, 'more than one match is rejected');
  assert.throws(() => validate(matchEnvelope((raw, i) => Object.assign(i, { source: 'hirez' })), MID), /item failed source validation/);
  assert.throws(() => validate(matchEnvelope((raw, i) => Object.assign(i, { authoritative: true })), MID), /item failed source validation/);
  // match ownership.
  assert.throws(() => validate(matchEnvelope((raw, i) => Object.assign(i.match, { match_id: 999 })), MID), /ownership mismatch/);
  assert.throws(() => validate(matchEnvelope((raw, i) => Object.assign(i.match, { match_id: 'private-1' })), MID), /ownership mismatch/, 'private match id fails public decimal');
  // match id fallback to match.id is honoured (the header stays marked and the
  // fact mirror is updated in lockstep so the structural mirror still holds).
  assert.ok(validate(matchEnvelope((raw, i) => { const header = { source: 'mcts', authoritative: false, stats_eligible: false, id: Number(MID) }; i.match = header; i.fact.match = header; }), MID));
  // fact provenance.
  assert.throws(() => validate(matchEnvelope((raw, i) => Object.assign(i.fact, { source: 'hirez' })), MID), /fact failed source validation/);
  // roster shape: ten unique slots, balanced 5v5.
  assert.throws(() => validate(matchEnvelope((raw, i) => { i.players = i.players.slice(0, 9); }), MID), /roster must hold ten slots/);
  assert.throws(() => validate(matchEnvelope((raw, i) => { i.players = i.players.concat(rosterPlayer(11, 2, 16706739, 'EnemyFive')); }), MID), /roster must hold ten slots/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[3].roster_slot = players[2].roster_slot; }), MID), /roster slot invalid/, 'duplicate roster slots');
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[0].roster_slot = 0; }), MID), /roster slot invalid/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { delete players[0].roster_slot; }), MID), /roster slot invalid/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[0].task_force = 3; }), MID), /roster task_force invalid/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[5].task_force = 1; }), MID), /is not a balanced 5v5/, 'force balance must be 5/5');
  // duplicate participants.
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[1].player_id = players[0].player_id; }), MID), /duplicate participant/);
  // zero id only as a safe mask: player_id 0 + 'Private' + private_slot === roster_slot.
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[0].player_id = 0; }), MID), /zero id is not a safe mask/, 'zero id without the Private mask is rejected');
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[5].player_name = 'Anonymous'; }), MID), /zero id is not a safe mask/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { players[5].private_slot = 7; }), MID), /zero id is not a safe mask/, 'private_slot must equal roster_slot');
  assert.throws(() => validate(matchEnvelope((raw, i, players) => { delete players[5].private_slot; }), MID), /zero id is not a safe mask/);
  // the valid fixture's masked slot passes:
  assert.ok(validate(matchEnvelope(), MID));
  // roster entry provenance + match identity.
  assert.throws(() => validate(matchEnvelope((raw, i, players) => Object.assign(players[1], { source: 'hirez' })), MID), /roster entry failed source validation/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => Object.assign(players[1], { authoritative: true })), MID), /roster entry failed source validation/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => Object.assign(players[1], { match_id: 999 })), MID), /roster match identity mismatch/);
  assert.throws(() => validate(matchEnvelope((raw, i, players) => Object.assign(players[1], { player_id: 'private-1' })), MID), /roster identity invalid/, 'private roster entry is invalid data');
  assert.throws(() => validate(matchEnvelope((raw, i, players) => Object.assign(players[1], { player_id: undefined })), MID), /roster identity invalid/);
});

// ---- 6. player handler end-to-end (real showProfile outage mapping) ---------
test('canonical profile visit during an outage maps to the validated MCTS source, switches the URL only after validation and reuses the existing profile shell', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  app.setResponder(dataResponder({ [PROFILE_LITERAL]: markedProfile(), '/auth/me': sessionUser, [HISTORY_LITERAL]: historyArray }));
  app.navigate('/players/' + PID);
  await settle();
  assert.deepEqual(ctl.historyCalls, ['/mcts/players/' + PID], 'the temporary URL switch commits only after the raw MCTS profile passes source validation');
  const inputs = app.requests.map(request => request.input);
  assert.equal(inputs.filter(input => input === PROFILE_LITERAL).length, 1, 'the MCTS profile literal is requested exactly once');
  assert.equal(inputs.filter(input => input === HISTORY_LITERAL).length, 1, 'the MCTS history literal is requested exactly once');
  assert.ok(!inputs.includes('/players/' + PID), 'no canonical profile request on the MCTS surface');
  assert.ok(!inputs.includes('/players/' + PID + '/evidence'), 'no evidence side fetch on the MCTS surface');
  assert.ok(!ctl.fetchCalls.includes('/data/champion-data.json'), 'no champion-reference side fetch when the MCTS history already carries champion names');
  const page = app.page('player-' + PID + '-overview');
  assert.ok(page, 'the existing profile shell view is created');
  assert.equal(queryOne(page, 'h1').textContent, 'NabiCookTV', 'the real profile shell renders the validated MCTS player name');
  assert.ok(queryAll(page, 'p').some(node => node.textContent === 'Level 228'), 'the real level line renders from the MCTS envelope');
  assert.ok(queryAll(page, 'img').some(image => image.src === '/player-avatars/' + AVATAR_ID + '.png'), 'the real hero avatar renders from the MCTS avatar URL');
  const links = queryAll(page, 'a').map(anchor => anchor.href);
  assert.ok(links.includes('/matches/' + MID), 'recent match links use the existing canonical match links');
  assert.ok(links.includes('/matches/1283641599'));
  assert.ok(queryAll(page, 'table').length >= 1, 'the real history table renders');
  assert.deepEqual(app.navigations, ['/players/' + PID], 'an active outage does not recover to the canonical route');
});

test('direct /mcts/players/<id> visit during an outage renders the same shell without a URL switch or recovery', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  app.setResponder(dataResponder({ [PROFILE_LITERAL]: markedProfile(), '/auth/me': sessionUser, [HISTORY_LITERAL]: historyArray }));
  app.navigate('/mcts/players/' + PID);
  await settle();
  assert.deepEqual(ctl.historyCalls, [], 'a direct /mcts visit needs no temporary URL switch');
  assert.deepEqual(app.navigations, ['/mcts/players/' + PID], 'a direct /mcts visit during an outage never recovers');
  const page = app.page('player-' + PID + '-overview');
  assert.equal(queryOne(page, 'h1').textContent, 'NabiCookTV');
  const inputs = app.requests.map(request => request.input);
  assert.ok(inputs.includes(PROFILE_LITERAL) && inputs.includes(HISTORY_LITERAL), 'the same MCTS literals drive the direct visit');
});

test('the outage URL switch preserves the supported search and hash', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  app.setResponder(dataResponder({ [PROFILE_LITERAL]: markedProfile(), '/auth/me': sessionUser, [HISTORY_LITERAL]: historyArray }));
  app.navigate('/players/' + PID + '?tab=matches#recent');
  await settle();
  assert.deepEqual(ctl.historyCalls, ['/mcts/players/' + PID + '?tab=matches#recent'], 'the temporary switch keeps the supported search and hash');
});

test('a healthy server status keeps the canonical profile visit canonical (no MCTS request, no switch)', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusHealthy);
  app.setResponder(dataResponder({ ['/players/' + PID]: { player: { id: Number(PID), name: 'NabiCookTV' } }, '/auth/me': sessionUser, ['/players/' + PID + '/evidence']: {} }));
  app.navigate('/players/' + PID);
  await settle();
  assert.deepEqual(ctl.historyCalls, [], 'a healthy status never switches the URL');
  assert.deepEqual(app.navigations, ['/players/' + PID], 'no recovery navigation is needed');
  const inputs = app.requests.map(request => request.input);
  assert.ok(inputs.includes('/players/' + PID), 'the canonical profile request runs');
  assert.ok(!inputs.includes(PROFILE_LITERAL), 'the MCTS literal is never requested while healthy');
  const page = app.page('player-' + PID + '-overview');
  assert.equal(queryOne(page, 'h1').textContent, 'NabiCookTV');
});

test('direct /mcts/players/<id> visit recovers to the canonical route exactly once when healthy (no loop)', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusHealthy);
  app.setResponder(dataResponder({ ['/players/' + PID]: { player: { id: Number(PID), name: 'NabiCookTV' } }, '/auth/me': sessionUser, ['/players/' + PID + '/evidence']: {} }));
  app.navigate('/mcts/players/' + PID);
  await settle();
  assert.deepEqual(app.navigations, ['/mcts/players/' + PID, '/players/' + PID], 'exactly one recovery navigation');
  assert.deepEqual(ctl.historyCalls, [], 'recovery never performs a temporary switch');
  const inputs = app.requests.map(request => request.input);
  assert.ok(!inputs.includes(PROFILE_LITERAL), 'the MCTS literal is never requested after recovery');
  assert.ok(inputs.includes('/players/' + PID), 'the canonical profile renders after recovery');
});

test('a failing status endpoint never blocks the canonical profile (unavailable provider stays canonical)', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = async target => new URL(String(target), ORIGIN).pathname === '/api/system/hirez-status'
    ? { ok: false, status: 500, json: async () => ({}) }
    : { ok: true, status: 200, json: async () => ({}) };
  app.setResponder(dataResponder({ ['/players/' + PID]: { player: { id: Number(PID), name: 'NabiCookTV' } }, '/auth/me': sessionUser, ['/players/' + PID + '/evidence']: {} }));
  app.navigate('/players/' + PID);
  // bounded status retries (3 attempts, 750ms backoff) must expire before the canonical flow resumes.
  await new Promise(resolve => setTimeout(resolve, 1800));
  await settle();
  assert.deepEqual(ctl.historyCalls, [], 'no URL switch while the outage status is unknown');
  assert.deepEqual(app.navigations, ['/players/' + PID], 'canonical visits are never redirected on a status error');
  const inputs = app.requests.map(request => request.input);
  assert.ok(inputs.includes('/players/' + PID), 'the canonical profile still loads');
  assert.ok(!inputs.includes(PROFILE_LITERAL), 'the MCTS literal is never requested on an unknown status');
});

test('an invalid (unmarked) MCTS profile never switches the URL and falls back to the canonical attempt', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  app.setResponder(dataResponder({ [PROFILE_LITERAL]: { source: 'hirez', stats_eligible: true, authoritative: true, player: { id: Number(PID), name: 'X' } } }));
  app.navigate('/players/' + PID);
  await settle();
  assert.deepEqual(ctl.historyCalls, [], 'an invalid envelope never commits the temporary URL switch');
  assert.deepEqual(app.requests.map(request => request.input), [PROFILE_LITERAL, '/players/' + PID, '/players/' + PID + '/mcts-profile'], 'the fallback attempts the canonical profile sources exactly');
  const page = app.page('player-' + PID + '-overview');
  assert.equal(queryAll(page, 'table').length, 0, 'an invalid envelope never renders a table');
  assert.ok(queryAll(page, 'button').length >= 1, 'the failure state offers a bounded retry control');
  assert.ok(queryAll(page, '[role=status]').length >= 1, 'the failure state is announced');
});

test('a stale late generation is discarded and only the validated newer generation switches the URL', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  const stale = deferred();
  let profileCalls = 0;
  app.setResponder(async input => {
    if (input === PROFILE_LITERAL) { profileCalls++; if (profileCalls === 1) return stale.promise; return markedProfile('SecondLoad'); }
    if (input === '/auth/me') return sessionUser;
    if (input === HISTORY_LITERAL) return historyArray;
    throw Object.assign(new Error('Unexpected data request: ' + input), { status: 404 });
  });
  app.navigate('/players/' + PID); // generation 1: profile request pends on `stale`
  await settle(6);
  app.navigate('/players/' + PID); // generation 2: validates, renders and switches the URL
  await settle();
  const page = app.page('player-' + PID + '-overview');
  assert.equal(queryOne(page, 'h1').textContent, 'SecondLoad', 'the newer generation renders');
  // Resolve the stale first generation late; it must be discarded, not overwrite the view.
  stale.resolve(markedProfile('StaleFirstLoad'));
  await settle();
  assert.equal(queryOne(page, 'h1').textContent, 'SecondLoad', 'the stale late render is skipped');
  assert.deepEqual(ctl.historyCalls, ['/mcts/players/' + PID], 'only the validated newer generation commits the URL switch');
});

// ---- 7b. joint-readiness / strict-detail / router-sync regressions ---------
test('joint readiness: the temporary URL and currentPath commit only after the initial history page validates (deferred history)', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  const historyGate = deferred();
  let historyFetches = 0;
  app.setResponder(async input => {
    if (input === PROFILE_LITERAL) return markedProfile();
    if (input === '/auth/me') return sessionUser;
    if (input === HISTORY_LITERAL) { historyFetches++; return historyGate.promise; }
    throw Object.assign(new Error('Unexpected data request: ' + input), { status: 404 });
  });
  app.navigate('/players/' + PID);
  await settle();
  // The provisional profile validated but the initial history page still pends:
  // nothing may commit — no temporary switch, currentPath stays canonical.
  assert.deepEqual(ctl.historyCalls, [], 'no temporary URL switch while the initial history page is unresolved');
  assert.equal(app.currentPath(), '/players/' + PID, 'currentPath stays canonical while joint readiness is incomplete');
  assert.equal(historyFetches, 1, 'the initial history page is fetched exactly once for joint readiness');
  // Resolve the history page: both payloads are now validated and the URL commits.
  historyGate.resolve(historyArray);
  await settle();
  assert.deepEqual(ctl.historyCalls, ['/mcts/players/' + PID], 'the temporary URL commits only after the history page validates');
  assert.equal(app.currentPath(), '/mcts/players/' + PID, 'currentPath tracks the committed temporary route (router sync)');
  assert.equal(historyFetches, 1, 'the preloaded page is reused on first render: no second history fetch (single fetch)');
});

test('joint readiness: a history row owned by another player never commits the temporary switch', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  const wrongOwner = [Object.assign({}, historyArray[0], { player_id: 23 })];
  app.setResponder(dataResponder({ [PROFILE_LITERAL]: markedProfile(), '/auth/me': sessionUser, [HISTORY_LITERAL]: wrongOwner }));
  app.navigate('/players/' + PID);
  await settle();
  assert.deepEqual(ctl.historyCalls, [], 'a wrong-owner history page never commits the temporary URL switch');
  assert.equal(app.currentPath(), '/players/' + PID, 'currentPath stays canonical when the initial history page is rejected');
});

test('joint readiness: an empty unproven initial page never switches and never loops a canonical entry', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusOutageProfile);
  app.setResponder(dataResponder({ [PROFILE_LITERAL]: markedProfile(), '/auth/me': sessionUser, [HISTORY_LITERAL]: [] }));
  app.navigate('/players/' + PID);
  await settle();
  assert.deepEqual(ctl.historyCalls, [], 'an empty unproven initial page never commits the temporary switch');
  assert.equal(app.currentPath(), '/players/' + PID, 'a canonical entry stays canonical when joint readiness fails');
  assert.deepEqual(app.navigations, ['/players/' + PID], 'no recovery loop is started from a canonical entry');
});

test('archive selection: an explicit ?source=archive visit uses the archive endpoint only, never recent MCTS', async () => {
  const { app, ctl } = loadSpa();
  ctl.fetch = statusFetch(statusHealthy);
  app.setResponder(dataResponder({ ['/archive/matches/' + MID]: {} }));
  app.navigate('/matches/' + MID + '?source=archive');
  await settle();
  const inputs = app.requests.map(request => request.input);
  assert.ok(inputs.includes('/archive/matches/' + MID), 'the explicit archive selection requests the archive endpoint');
  assert.ok(!inputs.includes(MATCH_LITERAL), 'the archive selection never requests the recent MCTS literal');
  assert.ok(!inputs.includes('/matches/' + MID), 'the archive selection never requests the recent canonical match');
  assert.deepEqual(ctl.historyCalls, [], 'a healthy archive visit performs no temporary switch');
});

// ---- 8. access parity (real verified-access.ts) ----------------------------
test('/mcts/players/<id> mirrors the canonical profile access gate exactly', () => {
  const canonical = '/players/' + PID;
  const fallback = '/mcts/players/' + PID;
  assert.equal(isLimitedProfilePath(fallback), true);
  assert.equal(isLimitedProfilePath(canonical), true);
  assert.equal(isLimitedProfilePath(fallback), isLimitedProfilePath(canonical));
  assert.equal(isLimitedProfilePath('/mcts/players/private-1'), false, 'private ids are not profile paths');
  assert.equal(isAccountOnlyPath(fallback), isAccountOnlyPath(canonical));
  assert.equal(isAccountOnlyPath(fallback), true);
  assert.equal(isVerifiedOnlyPath(fallback), isVerifiedOnlyPath(canonical));
  assert.equal(isVerifiedOnlyPath(fallback), true);
  // query/hash variants are treated identically.
  assert.equal(isVerifiedOnlyPath(fallback + '?page=2'), isVerifiedOnlyPath(canonical + '?page=2'));
  assert.equal(isVerifiedOnlyPath(fallback + '#x'), isVerifiedOnlyPath(canonical + '#x'));
});

test('verified/account destinations apply identical entitlement to the fallback and canonical profile', () => {
  const canonical = '/players/' + PID;
  const fallback = '/mcts/players/' + PID;
  const guest = null;
  const unverified = { linkedPlayerId: null, invitationRequired: true };
  const uninvited = { linkedPlayerId: 7, invitationRequired: true, invitationActive: false };
  const verified = { linkedPlayerId: 7, invitationRequired: true, invitationActive: true, invitationExpiresAt: null };
  const invitedOptOut = { linkedPlayerId: 7, invitationRequired: false };
  // guest -> login redirect carrying the requested path (return-path preserved for both).
  assert.equal(verifiedDestination(fallback, guest, false), '/auth/login?redirect=' + encodeURIComponent(fallback));
  assert.equal(verifiedDestination(canonical, guest, false), '/auth/login?redirect=' + encodeURIComponent(canonical));
  assert.equal(accountDestination(fallback, guest, false), '/auth/login?redirect=' + encodeURIComponent(fallback));
  // path-independent gate destinations are identical between fallback and canonical.
  assert.equal(verifiedDestination(fallback, unverified, false), '/link-account');
  assert.equal(verifiedDestination(canonical, unverified, false), '/link-account');
  assert.equal(verifiedDestination(fallback, uninvited, false), '/account#invitation');
  assert.equal(verifiedDestination(canonical, uninvited, false), '/account#invitation');
  // entitled users are admitted on both: each keeps its own requested path (no redirect).
  assert.equal(verifiedDestination(fallback, verified, false), fallback, 'a fully entitled verified user keeps the fallback path');
  assert.equal(verifiedDestination(canonical, verified, false), canonical, 'the canonical profile is admitted identically');
  assert.equal(verifiedDestination(fallback, invitedOptOut, false), fallback, 'invitation-opt-out account users keep the fallback path');
  assert.equal(verifiedDestination(canonical, invitedOptOut, false), canonical, 'invitation-opt-out parity on the canonical profile');
  // loading state defers the decision (no premature redirect / loop).
  assert.equal(verifiedDestination(fallback, guest, true), null);
  assert.equal(accountDestination(fallback, guest, true), null);
  assert.equal(hasStatsAccess(verified), true);
  assert.equal(hasStatsAccess(uninvited), false);
});

// ---- 10. direct-URL provenance (stage E: PC-MCTS-16706730-E-PROVENANCE) -----
// A direct /mcts visit whose provisional MCTS render fails must restore the
// canonical player URL in place before the canonical fallback read, so the
// frontend can always tell MCTS data from HiRez API data by its URL. One
// replacement, one canonical fetch, no second visit and no retry loop.
test('direct outage provenance restores the canonical URL in place when the initial MCTS history page is empty', async () => {
  const DIRECT = '/mcts/players/' + PID + '?tab=matches#recent';
  const CANONICAL = '/players/' + PID + '?tab=matches#recent';
  const { sandbox, app, ctl } = loadSpa();
  sandbox.location.pathname = '/mcts/players/' + PID; // the browser address bar on a direct visit
  ctl.fetch = statusFetch(statusOutageProfile);
  let currentPathAtCanonicalRequest = null;
  const base = dataResponder({
    [PROFILE_LITERAL]: markedProfile(),
    '/auth/me': sessionUser,
    [HISTORY_LITERAL]: [], // an empty bare page is unproven and never switches
    ['/players/' + PID]: { player: { id: Number(PID), name: 'CanonicalOnly' } },
    ['/players/' + PID + '/evidence']: {},
  });
  app.setResponder(async input => {
    if (input === '/players/' + PID && currentPathAtCanonicalRequest === null) currentPathAtCanonicalRequest = app.currentPath();
    return base(input);
  });
  app.navigate(DIRECT);
  await settle();
  assert.deepEqual(ctl.historyCalls, [CANONICAL], 'one canonical replacement restores the player URL with search and hash before the canonical read');
  assert.equal(currentPathAtCanonicalRequest, CANONICAL, 'app.currentPath is canonical before the canonical profile request');
  const inputs = app.requests.map(request => request.input);
  assert.equal(inputs.filter(input => input === '/players/' + PID).length, 1, 'exactly one canonical profile fetch after the restoration');
  assert.equal(inputs.filter(input => input === PROFILE_LITERAL).length, 1, 'the MCTS profile is attempted exactly once (no retry loop)');
  assert.equal(inputs.filter(input => input === HISTORY_LITERAL).length, 1, 'the MCTS history is attempted exactly once (no retry loop)');
  assert.deepEqual(app.navigations, [DIRECT], 'the restoration is in place: no second visit and no App.navigate during the outage');
  assert.equal(queryOne(app.page('player-' + PID + '-overview'), 'h1').textContent, 'CanonicalOnly', 'the canonical (HiRez) player renders under the restored canonical URL');
});

test('direct outage provenance restores the canonical URL in place when the MCTS profile envelope is invalid', async () => {
  const DIRECT = '/mcts/players/' + PID + '?tab=matches#recent';
  const CANONICAL = '/players/' + PID + '?tab=matches#recent';
  const { sandbox, app, ctl } = loadSpa();
  sandbox.location.pathname = '/mcts/players/' + PID;
  ctl.fetch = statusFetch(statusOutageProfile);
  let currentPathAtCanonicalRequest = null;
  const base = dataResponder({
    [PROFILE_LITERAL]: { source: 'hirez', stats_eligible: true, authoritative: true, player: { id: Number(PID), name: 'X' } },
    '/auth/me': sessionUser,
    [HISTORY_LITERAL]: historyArray,
    ['/players/' + PID]: { player: { id: Number(PID), name: 'CanonicalOnly' } },
    ['/players/' + PID + '/evidence']: {},
  });
  app.setResponder(async input => {
    if (input === '/players/' + PID && currentPathAtCanonicalRequest === null) currentPathAtCanonicalRequest = app.currentPath();
    return base(input);
  });
  app.navigate(DIRECT);
  await settle();
  assert.deepEqual(ctl.historyCalls, [CANONICAL], 'one canonical replacement restores the player URL with search and hash before the canonical read');
  assert.equal(currentPathAtCanonicalRequest, CANONICAL, 'app.currentPath is canonical before the canonical profile request');
  const inputs = app.requests.map(request => request.input);
  assert.equal(inputs.filter(input => input === '/players/' + PID).length, 1, 'exactly one canonical profile fetch after the restoration');
  assert.equal(inputs.filter(input => input === PROFILE_LITERAL).length, 1, 'the invalid MCTS profile is attempted exactly once (no retry loop)');
  assert.deepEqual(app.navigations, [DIRECT], 'the restoration is in place: no second visit and no App.navigate during the outage');
  assert.equal(queryOne(app.page('player-' + PID + '-overview'), 'h1').textContent, 'CanonicalOnly', 'the canonical (HiRez) player renders under the restored canonical URL');
});

// ---- 11. archive precedence (stage E correction: PC-MCTS-16706730-E-ARCHIVE) --
// An explicitly requested archived match (?source=archive) must read the archive
// even while a recent-data outage or the temporary MCTS mode is active: outage
// substitution must never replace archived data. Mirrors parent controls 5-7.
test('archive precedence: canonical archive route reads the archive under a critical match outage', async () => {
  const A = '/archive/matches/' + MID, C = '/matches/' + MID;
  const list = [...CORE_MODULES, 'discovery-browse.js'];
  const { app, ctl, loaded } = loadSpa(list);
  assert.deepEqual(loaded, list);
  ctl.fetch = statusFetch(statusOutageMatch);
  let currentPathAtArchiveRequest = null;
  const base = dataResponder({ [MATCH_LITERAL]: matchEnvelope(), [A]: { matches: [] }, [C]: { matches: [] } });
  app.setResponder(async input => {
    if (input === A && currentPathAtArchiveRequest === null) currentPathAtArchiveRequest = app.currentPath();
    return base(input);
  });
  app.navigate(C + '?source=archive');
  await settle();
  assert.deepEqual(app.requests.map(request => request.input), [A], 'the explicit archive request is the only data source: no MCTS or recent substitution');
  assert.equal(currentPathAtArchiveRequest, C + '?source=archive', 'app.currentPath is the canonical archive URL before the archive request');
  assert.deepEqual(app.navigations, [C + '?source=archive'], 'the visit is the only navigation: no recovery or MCTS navigation');
  assert.deepEqual(ctl.historyCalls, [], 'the canonical archive URL needs no in-place replacement');
});

// Local MCTS-first preview. These tests exercise the normal player routes, with
// real bundled name/role/card catalogues and a healthy Hi-Rez status endpoint.
const previewBase = '/players/' + PID;
const previewHistory = previewBase + '/matches?limit=50&offset=0';
function previewSpa(data = {}) {
  const spa = loadSpa();
  const { app, sandbox, ctl } = spa;
  sandbox.DiscoveryApi = { ...sandbox.DiscoveryApi, mctsPreview: true };
  // Use a fixed UTC window for the calendar-day trend controls.
  sandbox.Date = class extends Date { static now() { return Date.parse('2026-12-13T12:00:00Z'); } };
  ctl.fetch = async target => {
    const resource = new URL(String(target), ORIGIN).pathname;
    if (/^\/(data|app)\/[\w-]+\.json$/.test(resource)) return statusResponse(JSON.parse(readRoot('public' + resource)));
    return statusResponse({});
  };
  app.setResponder(dataResponder({ [previewBase]: markedProfile(), ...data }));
  return spa;
}
function previewChange(page, index, value) {
  const control = queryAll(page, 'select')[index];
  assert.ok(control, 'Missing preview filter ' + index);
  assert.ok(queryAll(control, 'option').some(item => item.value === value));
  control.value = value;
  control.dispatchEvent({ type: 'change' });
}
const previewRows = [
  historyEntry('1283641599', { queue_id: 480, champion_id: 2205, champion_name: null, entry_datetime: '2026-12-10T12:00:00Z', win_status: 'Loser', kills: 1, deaths: 26, assists: 0, duration_seconds: 626 }),
  historyEntry(MID, { queue_id: 424, champion_id: 2479, champion_name: null, kills: 8, deaths: 2, assists: 4, duration_seconds: 794 }),
];

const previewCareer = previewBase + '/mcts-profile';
const previewMatches = previewBase + '/matches?limit=25&offset=0';
const valuesOf = (host, selector = 'dd') => queryAll(host, selector).map(cell => cell.textContent);

// The real website mapper accepts the current document's archive validator.
// Pass the VM's validator explicitly so the ESM sees the same document.
const liveProfile = previewBase + '?source=mcts&live=1';
const liveMatches = previewBase + '/matches?source=mcts&live=1&limit=50&offset=0&labels=1';
const siteEvidence = previewBase + '/evidence';
function liveSite(data = {}) {
  const spa = previewSpa({
    [liveProfile]: markedProfile(),
    [liveMatches]: previewRows,
    '/auth/me': sessionUser,
    [siteEvidence]: { flags: [] },
    ...data,
  });
  const { sandbox } = spa;
  sandbox.DiscoveryApi = {
    ...sandbox.DiscoveryApi,
    mctsRead: (get, path, deferArena) => websiteRead(get, path, sandbox.DiscoveryArchive, deferArena),
  };
  return spa;
}

test('linked calculator decks use the validated profile owner, card builds and observed points', async () => {
  const path=previewBase+'/loadouts';
  const deck={loadout_id:41, name:'Sprint deck', champion_id:2056, legendary_item_id:16376,
    cards:[{id:11302,points:4},{id:70001,level:null,points:null}]};
  const {sandbox,app}=previewSpa({[path]:{player:{id:PID},loadouts:[deck,{...deck,type_value_id:17001}]}});
  const result=await sandbox.DiscoveryPlayers.linkedDecks(Number(PID));
  assert.deepEqual(app.requests.map(row=>row.input),[path]);
  assert.equal(result.loadouts.length,1);
  const [imported]=result.loadouts;
  assert.equal(imported.loadout_name,deck.name);
  assert.equal(imported.talent_id,16376);
  assert.deepEqual([...imported.card_levels],[4,null]);
  assert.deepEqual([...imported.card_ids],[11302,70001]);
  const other=previewSpa({[path]:{player:{id:'1'},loadouts:[deck]}});
  await assert.rejects(other.sandbox.DiscoveryPlayers.linkedDecks(PID),{status:403});
});

test('MCTS live site keeps name history, account actions and the Current presence read', async () => {
  const nameHistory = '/player-ext/name-history/' + PID + '?page=1&perPage=20';
  const currentPath = '/live/players/' + PID + '?source=mcts';
  const { app } = liveSite({
    [nameHistory]: [{ name: 'PriorName', used_from: '2026-10-03T00:00:00Z', used_to: null }],
    [currentPath]: { source: 'mcts', player_id: Number(PID), presence: { status: 4, status_string: 'Online' } },
  });
  app.navigate(previewBase + '/matches');
  await settle(8);
  const page = app.page('player-' + PID + '-matches');
  assert.ok(app.requests.some(r => r.input === '/auth/me'));
  assert.ok(queryAll(page, 'button').some(button => button.textContent === 'Account relationships'));
  const history = queryAll(page, 'details').find(item => item.textContent.includes('Name history'));
  assert.ok(history);
  assert.ok(!app.requests.some(r => r.input === nameHistory));
  history.open = true;
  history.dispatchEvent({ type: 'toggle' });
  await settle(5);
  assert.match(history.textContent, /PriorName/);
  const current = queryOne(page, '[data-profile-current]');
  assert.equal(current.disabled, false);
  current.click();
  await settle(5);
  assert.equal(current.disabled, false);
  assert.match(queryOne(page, '.players-profile-toolbar').textContent, /Online/);
  assert.match(queryOne(page, '.players-profile-dialog-body').textContent, /Online/);
  assert.deepEqual(app.requests.filter(r => r.input.startsWith('/live/')).map(r => r.input), [currentPath]);
  assert.ok(!app.requests.some(r => r.input.includes('refresh=true')));
});

test('MCTS live site reads stored friends, blocked players and scoped relationships', async () => {
  const friendsPath = previewBase + '/friends';
  const summary = '/coplay/summary/' + PID + '?limit=50&contract=metrics-v3&scope=casual';
  const { app } = liveSite({
    [friendsPath]: { status: 'ready', friends: [
      { id: 42, name: 'SavedFriend', status: 'Friend' },
      { id: 43, name: 'SavedBlock', status: 'Blocked' },
    ] },
    [summary]: { scope: 'casual', totals: { unique_teammates: 1 }, teammates: [
      { other_player_id: 44, other_player_name: 'ObservedPartner', match_count: 3, win_rate: 67 },
    ] },
  });
  app.navigate(friendsPath);
  await settle(8);
  const friends = app.page('player-' + PID + '-friends');
  assert.match(friends.textContent, /SavedFriend/);
  assert.doesNotMatch(friends.textContent, /SavedBlock/);
  queryAll(friends, 'button').find(button => button.textContent === 'Blocked').click();
  await settle(8);
  assert.match(friends.textContent, /SavedBlock/);
  assert.doesNotMatch(friends.textContent, /SavedFriend/);
  assert.deepEqual(app.requests.filter(r => r.input.startsWith(friendsPath)).map(r => r.input), [friendsPath, friendsPath]);
  app.navigate(previewBase + '/relationships?scope=casual');
  await settle(8);
  const relationships = app.page('player-' + PID + '-relationships');
  assert.ok(app.requests.some(r => r.input === summary));
  assert.match(relationships.textContent, /ObservedPartner/);
  assert.ok(queryAll(relationships, 'a').some(a => a.href === '/players/44'));
});

test('MCTS live site exposes the evidence tab only for existing records and renders its real route', async () => {
  const evidence = { flags: [{ reason: 'StoredReason', createdAt: '2026-11-12T12:00:00Z' }] };
  const { app } = liveSite({ [siteEvidence]: evidence });
  app.navigate(previewBase + '/matches');
  await settle(8);
  const tabs = queryOne(app.page('player-' + PID + '-matches'), '.players-profile-tabs');
  assert.ok(queryAll(tabs, 'a').some(a => a.href === siteEvidence));
  app.navigate(siteEvidence);
  await settle(8);
  const content = app.page('player-' + PID + '-evidence');
  assert.match(content.textContent, /StoredReason/);
  const empty = liveSite().app;
  empty.navigate(previewBase + '/matches');
  await settle(8);
  assert.ok(!queryAll(empty.page('player-' + PID + '-matches'), 'a').some(a => a.href === siteEvidence));
});

test('the UTC retention day is inclusive and expired live events stay available only on expansion', async () => {
  const { sandbox } = liveSite();
  const boundary = Date.parse('2026-11-13T00:00:00Z');
  const event = (n,ms) => historyEntry(n,{ entry_datetime:new Date(ms).toISOString() });
  const read = sandbox.DiscoveryArchive.matchWindow(PID,async path=>path.startsWith('/archive')
    ? [{match_id:'12',entry_datetime:new Date(boundary-1).toISOString()}] : [],
    async path=>path.includes('retained=1') ? [] : [event(13,boundary),event(12,boundary-1),event(11,boundary-2)],
    Date.parse('2026-12-13T23:59:59Z'));
  const options={signal:new AbortController().signal};
  const ids=async older=>Array.from((await read({older,page:1,limit:25},options)).entries,r=>Number(r.match_id));
  assert.deepEqual(await ids(false),[13]);
  assert.deepEqual(await ids(true),[12,11]);
});

test('older history pages cross the live window, retained rosters and archive without losing the boundary', async () => {
  const { sandbox } = liveSite();
  const now = Date.parse('2026-12-13T12:00:00Z');
  const event = n => historyEntry(n, {entry_datetime:new Date(now - (200-n)*60000).toISOString()});
  const live = Array.from({length:50}, (_,i)=>event(200-i));
  const retained = Array.from({length:101}, (_,i)=>event(200-i));
  let fail = true, historyCalls = 0;
  const calls=[];
  const get = async path => {
    calls.push(path);
    const offset=Number(new URL(path,ORIGIN).searchParams.get('offset'));
    if (path.includes('retained=1')) {
      if (offset===50 && fail) { fail=false; throw new Error('retry'); }
      return retained.slice(offset,offset+50);
    }
    if (path.startsWith('/archive')) return [{match_id:'80',entry_datetime:'2026-10-02T00:00:00Z'}];
    return [{match_id:'100',entry_datetime:event(100).entry_datetime},{match_id:'90',entry_datetime:'2026-11-13T00:00:00Z'}];
  };
  const load = sandbox.DiscoveryArchive.matchWindow(PID,get,async path=>{
    if(path.includes('retained=1'))return get(path);
    historyCalls++;return live;
  },now);
  const fetchPage=(older,page)=>load({older,page,limit:25},{signal:new AbortController().signal});
  assert.equal((await fetchPage(false,1)).more,true);
  assert.equal((await fetchPage(false,2)).more,false);
  assert.deepEqual(calls,[]);
  await assert.rejects(fetchPage(true,1),/retry/);
  const first=await fetchPage(true,1);
  assert.equal(first.entries[0].match_id,150);
  assert.equal(first.entries.length,25);
  assert.ok(!calls.some(path=>path.startsWith('/archive')));
  const second=await fetchPage(true,2), last=await fetchPage(true,3);
  assert.equal(second.more,true);
  assert.deepEqual(Array.from(last.entries,r=>Number(r.match_id)),[100,90,80]);
  assert.equal(last.more,false);
  assert.equal(new Set([...live,...first.entries,...second.entries,...last.entries].map(r=>String(r.match_id))).size,103);
  const loaded=calls.length;
  await fetchPage(false,1);await fetchPage(true,2);
  assert.equal(calls.length,loaded);
  assert.equal(historyCalls,1);
});

test('MCTS live site keeps archive opt-in, provenance links and current history separate', async () => {
  const archive = '/archive' + previewHistory;
  const { app } = liveSite({
    [previewHistory]: [{ match_id: '71', champion_name: 'Cassie', queue_id: 486, map: 'Ranked Serpent Beach', entry_datetime: '2026-11-20T10:00:00Z' }],
    [previewBase+'/matches?source=mcts&live=1&limit=50&offset=0&retained=1&labels=1']: [
      ...previewRows, historyEntry(72,{map:'Dawnforge',entry_datetime:'2026-12-05T11:00:00Z'})
    ],
    [archive]: [{ match_id: 70, player_id: Number(PID), champion_name: 'Cassie', queue_id: 486, entry_datetime: '2026-05-02T10:00:00Z', win_status: 'Winner' }],
  });
  app.navigate(previewBase + '/matches');
  await settle(8);
  const page = app.page('player-' + PID + '-matches');
  assert.ok(app.requests.some(r => r.input === liveMatches));
  assert.ok(!app.requests.some(r => r.input.startsWith('/archive/')));
  const button = label => queryAll(page, 'button').find(b => b.textContent === label);
  button('Load older matches').click();
  await settle(8);
  assert.deepEqual(app.requests.filter(r => r.input.startsWith('/archive/')).map(r => r.input), [archive]);
  assert.deepEqual(queryAll(page, 'a').filter(a => a.href.startsWith('/matches/70')).map(a => a.href),
    ['/matches/70?source=archive', '/matches/70?source=archive']);
  assert.deepEqual(queryAll(page,'.players-profile-mobile-match').map(a=>a.href),[
    '/matches/72?player='+PID,'/matches/71?source=stored','/matches/70?source=archive'
  ]);
  assert.match(page.textContent, /Dawnforge/);
  assert.match(page.textContent, /Serpent Beach/);
  button('Recent matches').click();
  await settle(8);
  assert.equal(app.requests.filter(r => r.input === liveMatches).length, 1);
  assert.deepEqual(queryAll(page, '.players-profile-mobile-match').map(a => a.href).sort(),
    previewRows.map(row => '/matches/' + row.match_id + '?player=' + PID).sort());
  assert.ok(!queryAll(page, 'a').some(a => a.href.includes('source=archive')));
});

test('MCTS isolated preview never requests site-only profile controls or stored social data', async () => {
  const { app } = previewSpa({ [previewMatches]: previewRows });
  app.navigate(previewBase + '/matches');
  await settle(8);
  const page = app.page('player-' + PID + '-matches');
  const current = queryOne(page, '[data-profile-current]');
  assert.equal(current.disabled, true);
  current.click();
  const history = queryAll(page, 'details').find(item => item.textContent.includes('Name history'));
  history.open = true;
  history.dispatchEvent({ type: 'toggle' });
  assert.match(page.textContent, /Actions · Unavailable on this relay/);
  for (const child of ['friends', 'relationships', 'evidence']) {
    app.navigate(previewBase + '/' + child);
    await settle(8);
    assert.match(queryOne(app.page('player-' + PID + '-' + child), '.players-profile-tab-content').textContent, /Unavailable on this relay/);
  }
  assert.deepEqual(app.requests.map(r => r.input), [previewBase, previewMatches, previewBase, previewBase, previewBase]);
});

test('the initial overview starts profile and career, and loads history only for a visible chart or Matches', async () => {
  const career = { player_id: Number(PID), champion_stats: [] };
  const { app } = previewSpa({ [previewCareer]: career, [previewHistory]: previewRows, [previewMatches]: previewRows });
  app.navigate(previewBase);
  await settle(8);
  const overview = app.requests.map(request => request.input);
  app.navigate(previewBase + '/matches');
  await settle(8);
  assert.deepEqual([overview, app.requests.slice(overview.length).map(request => request.input)],
    [[previewBase, previewCareer], [previewBase, previewMatches]]);
});

test('original account, rank and trend components keep history out of the overview and the Glicko slot', async () => {
  const { app, ctl } = previewSpa({ [previewHistory]: previewRows, [previewMatches]: previewRows, [previewCareer]: { player_id: Number(PID), champion_stats: [] } });
  app.navigate(previewBase);
  await settle(8);
  assert.deepEqual(app.requests.map(r=>r.input),[previewBase,previewCareer]);
  ctl.revealTrends();
  await settle(8);
  const page = app.page('player-' + PID + '-overview');
  assert.equal(queryOne(page, 'h1').textContent, 'NabiCookTV');
  for (const cls of ['hero', 'toolbar', 'tabs', 'grid', 'left', 'right', 'account', 'ranked', 'trends-pro']) {
    assert.ok(queryOne(page, '.players-profile-' + cls), cls);
  }
  assert.equal(queryAll(page, '.players-profile-tabs')[0].children.length, 6);
  assert.equal(queryOne(page,'.players-profile-recent'),null);
  assert.equal(queryOne(page,'.players-profile-rank'),null);
  assert.equal(queryAll(page,'.players-ranked-identity').length,1);
  assert.equal(queryAll(page,'.players-profile-account-columns').length,1);
  assert.doesNotMatch(queryOne(page,'.players-profile-hero').textContent,/Player #|Level 228/);
  const card = queryOne(page, '.players-profile-account');
  assert.match(card.textContent, /Lv 228/);
  assert.match(card.textContent,/Overall/);
  assert.deepEqual(valuesOf(card),Array(11).fill('—'));
  assert.deepEqual(valuesOf(card,'dt'),['Created','Last login','Playtime','Total XP','Achievements','Champion XP','Matches','Deserted','Wins','Losses','Win rate']);
  assert.deepEqual(valuesOf(queryOne(page,'.players-ranked-details'),'dt'),['Rank','Prev','Trend','Deserted']);
  assert.deepEqual(valuesOf(queryOne(page, '.players-ranked-record')), ['—', '—', '—']);
  assert.equal(queryAll(page, '.players-metrics').length, 0);
  assert.ok(valuesOf(page, 'option').includes('Custom TDM — Throne'));
  const trend = queryOne(page, '.players-profile-trends');
  previewChange(trend, 0, 'kda');
  assert.deepEqual(valuesOf(trend,'td'),['5','—','—','1']);
  previewChange(trend, 1, '480');
  assert.deepEqual(valuesOf(trend,'td'),[String(1/26),'—','—','1']);
  assert.equal(queryAll(trend, 'circle').length, 1);
  assert.equal(ctl.statusCalls, 0);
  assert.deepEqual(app.requests.map(request=>request.input),[previewBase,previewCareer,previewHistory]);
});

test('current standing uses only the production ranked panel and distinct optional provider fields stay mapped', async () => {
  const profile = markedProfile();
  Object.assign(profile.player, { region: 'North America', platform: 'Steam · Epic Games',
    total_xp: 204414585, profile_points:0, map_name_msg_id:101, kbm_tier: 19, kbm_peak_tier: 25, kbm_points: 92,
    kbm_wins: 453, kbm_losses: 443, kbm_rank: 141, kbm_dodges: 4,
    kbm_prev_rank: 137, kbm_trend: -12, kbm_matches_in_tier: 28, kbm_region_id: 2,
    kbm_last_played: '2025-02-02T18:00:00Z', kbm_recommended_tier: 21 });
  const history = [{...previewRows[0], map: 'Throne', stats_kept: false}, previewRows[1]];
  const {app,sandbox} = previewSpa({[previewBase]:profile,[previewHistory]:history,[previewMatches]:history});
  app.navigate(previewBase);
  await settle(8);
  app.navigate(previewBase + '/matches');
  await settle(8);
  app.navigate(previewBase);
  await settle(8);
  const page = app.page('player-' + PID + '-overview');
  const card = queryOne(page,'.players-profile-account');
  assert.match(card.textContent,/North America/);
  assert.doesNotMatch(card.textContent,/Platinum II|92 TP|Profile points|Map message ID/);
  assert.match(card.textContent,/Steam · Epic Games/);
  const identity=sandbox.DiscoveryArchive.mctsProfile(profile,PID);
  assert.equal(identity.profile_points,0);
  assert.equal(identity.map_name_msg_id,101);
  assert.equal(identity.kbm_peak_tier,25);
  assert.equal(identity.kbm_dodges,4);
  assert.equal(identity.kbm_matches_in_tier,28);
  assert.equal(identity.kbm_recommended_tier,21);
  assert.equal(identity.kbm_last_played,profile.player.kbm_last_played);
  assert.deepEqual(valuesOf(card).slice(-5),Array(5).fill('—'));
  const rank=queryOne(page,'.players-profile-ranked');
  for(const token of ['Platinum II','92 TP','#141','453','443','#137'])assert.ok(rank.textContent.includes(token),token);
  assert.deepEqual(valuesOf(queryOne(rank,'.players-ranked-details')),['#141','#137','-12','—']);
  app.navigate(previewBase+'/matches');
  await settle(8);
  const matches = app.page('player-' + PID + '-matches');
  assert.match(matches.textContent,/Throne/);
  assert.ok(queryAll(matches,'.players-match-queue').some(node=>node.textContent.includes('Unknown map')));
  assert.ok(queryAll(matches,'.players-profile-mobile-copy').some(node=>node.textContent.includes('Unknown map')));
});

test('MCTS uses the same Master and Grandmaster leaderboard boundaries as tier-utils',async()=>{
  for(const [position,expected,rank] of [[1,'Grandmaster','#1'],[100,'Grandmaster','#100'],[101,'Master','#1'],[0,'Master','—']]){
    const profile=markedProfile();
    Object.assign(profile.player,{kbm_tier:26,kbm_rank:position,champion_xp:32456,battle_pass_xp:31,streaming:true,dnd:true,clan_name:"Team",clan_tag:"TAG",clan_points:67000});
    const {app,sandbox}=previewSpa({[previewBase]:profile,[previewHistory]:previewRows,[previewMatches]:previewRows});
    app.navigate(previewBase);
    await settle(8);
    app.navigate(previewBase + '/matches');
    await settle(8);
    app.navigate(previewBase);
    await settle(8);
    const page=app.page('player-'+PID+'-overview'),heading=queryOne(page,'.players-profile-ranked');
    assert.ok(heading.textContent.includes(expected));
    assert.equal(valuesOf(queryOne(heading,'.players-ranked-details'))[0],rank);
    assert.equal(queryOne(queryOne(heading,'.players-ranked-identity'),'img').src,getRankIconPath(26,position));
    const card=queryOne(page,'.players-profile-account');
    assert.equal(valuesOf(card)[5],'32456');
    const mapped=sandbox.DiscoveryArchive.mctsProfile(profile,PID);
    assert.equal(mapped.streaming,true);
    assert.equal(mapped.dnd,true);
    assert.equal(mapped.clan_tag,'TAG');
    assert.equal(mapped.clan_points,67000);
    assert.equal(mapped.battle_pass_xp,31);
    assert.deepEqual(valuesOf(queryOne(page,'.players-profile-glicko')),[]);
  }
});

test('only a verified login fills Last login, latest activity stays on the matching champion and queue',async()=>{
  const p=markedProfile();
  p.player.verified=true;
  p.player.kbm_last_played='2025-01-01T00:00:00Z';
  const at='2026-11-23T00:00:00Z';
  const career={player_id:Number(PID),champion_stats:[{champion_id:2479,queue_id:424,wins:0,losses:1,kills:0,deaths:1,assists:0}],
    matches:[{champion_id:2479,queue_id:424,entry_datetime:at},
      {champion_id:2479,queue_id:424,entry_datetime:'2026-02-01T00:00:00Z'},
      {champion_id:2479,queue_id:999,entry_datetime:'2026-12-01T00:00:00Z'}]};
  const {app,sandbox}=previewSpa({[previewBase]:p,[previewCareer]:career});
  app.navigate(previewBase);
  await settle(8);
  const page=app.page('player-'+PID+'-overview');
  assert.equal(valuesOf(queryOne(page,'.players-profile-account'))[1],'—');
  assert.equal(sandbox.testData.careerRows(career,PID,null)[0].last_played,at);
  assert.equal(sandbox.DiscoveryArchive.mctsProfile(p,PID).game_verified,true);
  assert.deepEqual(app.requests.map(r=>r.input),[previewBase,previewCareer]);
});

test('champion last observed and mastery use the corresponding queue without summing XP twice',async()=>{
  const career={player_id:Number(PID),mastery:{champions:[{champion_id:2479,xp:12345,level:3}]},
    champion_stats:[424,486].map(queue_id=>({queue_id,champion_id:2479,wins:1,losses:2,kills:3,deaths:2,assists:2})),
    matches:[{queue_id:424,champion_id:2479,entry_datetime:'2026-10-22T11:00:00Z'},
      {queue_id:486,champion_id:2479,entry_datetime:'2026-11-20T15:00:00Z'}]};
  const {app}=previewSpa({[previewCareer]:career});
  app.navigate(previewBase+'/champions?sort=queue');
  await settle(8);
  const page=app.page('player-'+PID+'-champions');
  const rows=queryAll(queryOne(page,'.players-champion-table'),'tr').filter(r=>queryOne(r,'.players-champion-expand'));
  assert.equal(rows.length,2);
  for(const row of rows){
    const ranked=row.textContent.includes('Ranked Siege');
    assert.ok(row.textContent.includes(String(new Date(career.matches[Number(ranked)].entry_datetime))));
    assert.ok(row.textContent.includes('12345'));
  }
  assert.ok(!page.textContent.includes('24690'));
});

test('an incomplete standing cannot use a career record as current season wins or losses',async()=>{
  const career={player_id:Number(PID),champion_stats:[
    {champion_id:2479,queue_id:424,wins:50,losses:60,kills:12,deaths:13,assists:5},
    {champion_id:2479,queue_id:486,wins:9,losses:1,kills:7,deaths:3,assists:4}
  ]};
  for(const tier of Object.keys(TIER_NAMES).map(Number)){
    const expected=resolveEffectiveTier(tier,0).displayName;
    const profile=markedProfile();
    Object.assign(profile.player,{kbm_tier:tier,kbm_losses:55});
    const {app}=previewSpa({[previewBase]:profile,[previewHistory]:previewRows,[previewCareer]:career});
    app.navigate(previewBase);
    await settle(8);
    const page=app.page('player-'+PID+'-overview'),rank=queryOne(page,'.players-profile-ranked');
  assert.equal(queryOne(page,'.players-profile-rank'),null);
    assert.equal(queryOne(queryOne(rank,'.players-ranked-identity'),'img').src,getRankIconPath(tier,0));
    assert.ok(rank.textContent.includes(expected));
    assert.doesNotMatch(rank.textContent,/Career| TP/);
    assert.deepEqual(valuesOf(queryOne(rank,'.players-ranked-record')),['—','55','—']);
    assert.deepEqual(valuesOf(queryOne(rank,'.players-ranked-details')),['—','—','—','—']);
  }
});

test('the website keeps zero TP distinct from an absent tier and limits the mastery label only', async () => {
  const profile = markedProfile();
  Object.assign(profile.player,{kbm_tier:25,kbm_points:0});
  profile.champion_mastery=[{champion_id:2479,level:1117,xp:1093075772}];
  const career={player_id:Number(PID),champion_stats:[
    {champion_id:2479,queue_id:424,wins:1,losses:0,kills:8,deaths:2,assists:4}
  ]};
  const {app}=previewSpa({[previewBase]:profile,[previewHistory]:previewRows,[previewCareer]:career});
  app.navigate(previewBase);
  await settle(8);
  const rank=queryOne(app.page('player-'+PID+'-overview'),'.players-profile-ranked');
  assert.match(rank.textContent,/Diamond I/);
  assert.match(rank.textContent,/0 TP/);
  app.navigate(previewBase+'/champions');
  await settle(8);
  const table=queryOne(app.page('player-'+PID+'-champions'),'.players-champion-table');
  assert.match(table.textContent,/999/);
  assert.ok(table.textContent.replaceAll(',','').includes('1093075772'));
});

test('pooled KDA includes deathless contributions, ignores dodges and never divides by an invented death', async () => {
  const history = [
    historyEntry(1, { kills: 5, deaths: 0, assists: 8 }),
    historyEntry(2, { kills: 3, deaths: 3, assists: 2, win_status: null }),
    historyEntry(3, { dodged: true, kills: 888, deaths: 1 }),
  ];
  const { app,ctl,sandbox } = previewSpa({ [previewHistory]: history, [previewMatches]: history });
  app.navigate(previewBase);
  await settle(8);
  ctl.revealTrends();
  await settle(8);
  const page = app.page('player-' + PID + '-overview');
  const card = queryOne(page, '.players-profile-account');
  const totals=sandbox.testData.previewTotals(sandbox.testData.recentRows(history,PID,null).filter(row=>!row.dodged));
  assert.deepEqual([totals.kills,totals.deaths,totals.assists,totals.kda],[8,3,10,13/3]);
  assert.deepEqual(valuesOf(card).slice(-5),Array(5).fill('—'));
  const trend = queryOne(page, '.players-profile-trends');
  previewChange(trend, 0, 'kda');
  assert.deepEqual(valuesOf(trend,'td'),[String(13/3),'—','—','2']);
  app.navigate(previewBase + '/matches');
  await settle(8);
  const matches = app.page('player-' + PID + '-matches');
  const deathless = queryAll(matches, '.players-profile-mobile-match').find(node => node.href === '/matches/1?player=' + PID);
  assert.match(deathless.textContent, /5 \/ 0 \/ 8— KDA/);
});

test('preview explains an unconfigured relay and recovers on the same player after retry', async () => {
  const { app } = previewSpa();
  app.setResponder(async () => {
    throw Object.assign(new Error('Unavailable'), { status: 503, data: {
      errorCode: 'MCTS_PUBLIC_ENDPOINT_REQUIRED', error: 'raw configuration text',
    } });
  });
  app.navigate(previewBase);
  await settle(7);
  const page = app.page('player-' + PID + '-overview');
  assert.match(page.textContent, /public PaladinsCat API.*live MCTS/);
  assert.doesNotMatch(page.textContent, /raw configuration text|NabiCookTV/);
  assert.deepEqual(app.requests.map(request => request.input), [previewBase]);
  app.setResponder(dataResponder({ [previewBase]: markedProfile(), [previewHistory]: [], [previewCareer]: { player_id: Number(PID), champion_stats: [] } }));
  queryAll(page, 'button').find(button => button.textContent === 'Try again').click();
  await settle(8);
  assert.match(app.page('player-' + PID + '-overview').textContent, /NabiCookTV/);
  assert.equal(app.requests.filter(request => request.input === previewBase).length, 2);
});

test('only a transient identity refusal is retried once and the returned identity must still match', async () => {
  const failure = Object.assign(new Error('Relay refused profile'), { status: 502, data: {
    error: 'player mismatch', errorCode: 'RELAY_OPERATION_FAILED', operation: 'mcts.player.profile',
  } });
  for (const [kind, count] of [['recover', 2], ['persistent', 2], ['private', 1], ['wrongId', 1]]) {
    const { app } = previewSpa();
    let reads = 0;
    app.setResponder(async input => {
      if (input !== previewBase) return [];
      reads++;
      if (kind === 'wrongId') return { ...markedProfile(), player: { id: 42, name: 'wrong' } };
      if (kind === 'private') throw Object.assign(new Error('Private'), { status: 403 });
      if (reads === 1 || kind === 'persistent') throw failure;
      return markedProfile();
    });
    app.navigate(previewBase);
    await settle(7);
    assert.equal(reads, count);
    const page = app.page('player-' + PID + '-overview');
    assert.equal(page.textContent.includes('NabiCookTV'), kind === 'recover');
    assert.equal(app.requests.some(request => request.input === previewCareer), kind === 'recover');
  }
});

test('overall is career-wide and does not fill the missing season with queue 486 lifetime data', async () => {
  const career = { player_id: Number(PID), champion_stats: [
    { champion_id: 2479, queue_id: 424, wins: 8, losses: 1, kills: 40, deaths: 30, assists: 60 },
    { champion_id: 2479, queue_id: 486, wins: 0, losses: 1, kills: 0, deaths: 10, assists: 20 },
  ] };
  const { app,ctl } = previewSpa({ [previewHistory]: [], [previewCareer]: career });
  app.navigate(previewBase);
  await settle(8);
  ctl.revealTrends();
  await settle(8);
  const page = app.page('player-' + PID + '-overview');
  const card = queryOne(page, '.players-profile-account');
  assert.match(card.textContent,/Overall/);
  assert.deepEqual(valuesOf(card),['—','—','—','—','—','—','10','—','8','2','80%']);
  assert.deepEqual(valuesOf(queryOne(page,'.players-profile-ranked')),Array(7).fill('—'));
  assert.match(page.textContent, /No trend data available/);
});

test('detail metrics require matching owner, match, team, champion, queue and duration and show coverage', async () => {
  const rows = previewRows.map(row => ({ ...row, task_force: 1 }));
  const player = { ...markedProfile(), match_metrics: [
    { ...rows[0], damage: 20000, healing: 0, shielding: 6260, healing_self: 313, time_in_match: 500 },
    { ...rows[1], damage: 30000, shielding: 9900, champion_id: 9999 },
  ] };
  const { app,ctl } = previewSpa({ [previewBase]: player, [previewHistory]: rows, [previewMatches]: rows });
  app.navigate(previewBase);
  await settle(8);
  ctl.revealTrends();
  await settle(8);
  const page = app.page('player-' + PID + '-overview');
  assert.ok(!queryAll(page, 'option').some(item => item.value === 'shielding'));
  assert.deepEqual(valuesOf(queryOne(page,'.players-profile-glicko')),[]);
  const trend = queryOne(page, '.players-profile-trends');
  previewChange(trend, 1, '480');
  previewChange(trend, 0, 'dpm');
  assert.deepEqual(valuesOf(trend, 'td'), [String(20000 * 60 / 626), '—','—','1']);
  assert.equal(queryAll(trend, 'circle').length, 1);
  previewChange(trend, 0, 'hpm');
  assert.deepEqual(valuesOf(trend, 'td'), ['0', '—','—','1']);
});

test('the event preference is limited to live history and preserves request count and headers',async()=>{
  const {sandbox,ctl}=loadSpa();
  const seen=[];
  ctl.fetch=async (url,options)=>{seen.push([url,new Headers(options.headers)]);return statusResponse({});};
  const history='/api'+previewBase+'/matches?source=mcts&live=1&labels=1';
  for(const url of [history,'/api'+previewBase+'/matches?source=mcts','/api'+previewBase+'?source=mcts&live=1','https://example.com'+history]){
    await sandbox.fetch(url,{headers:{Accept:'application/json'}});
  }
  assert.equal(seen.length,4);
  assert.equal(seen[0][1].get('accept'),'application/json');
  assert.deepEqual(seen.map(([,h])=>h.get('prefer')),['include-event-stats',null,null,null]);
  const check=fields=>sandbox.DiscoveryArchive.mctsHistory([historyEntry(1,fields)],PID);
  for(const event_stats of [{},{level:-1},{level:4294967295},{level:'2'},{player_id:9},{kills_gold_fury:1.2}]){
    assert.throws(()=>check({event_stats}),/event stats/);
  }
  assert.throws(()=>check({event_stats:{level:1},dodged:true}),/event stats/);
});

test('native charts and history keep real links, missing stats and explicit older paging', async () => {
  const rows = [...previewRows, historyEntry(77, { queue_id: 9898, dodged: true, duration_seconds: null, assists: null }), historyEntry(78, { win_status: null, region: 'Australia',
    event_stats:{level:12,kills_gold_fury:0,kills_fire_giant:1,kills_wild_juggernaut:2,kills_bull_king:3} })];
  const { app,sandbox } = previewSpa({ [previewHistory]: rows, [previewMatches]: rows, ['/archive' + previewMatches]: [historyEntry(70, { queue_id: 480 })] });
  app.navigate('/stats/player/' + PID + '/charts');
  await settle(8);
  const charts = app.page('player-' + PID + '-charts');
  const points = queryAll(queryOne(charts, 'svg'), 'a');
  assert.equal(points.length, 9);
  assert.equal(points[0].getAttribute('href'), '/matches/1283641599?player=' + PID);
  assert.ok(points.some(node => node.getAttribute('href') === '/matches/' + MID + '?player=' + PID));
  assert.doesNotMatch(charts.textContent, /Glicko|Damage per minute/);
  assert.equal(queryOne(charts,'.players-profile-hero'),null);
  assert.equal(queryOne(charts,'.players-profile-tabs'),null);
  assert.equal(queryOne(charts,'h1').textContent,'Player charts');
  app.navigate('/stats/player/'+PID+'/charts?queue=424');
  await settle(8);
  assert.equal(queryAll(app.page('player-'+PID+'-charts'),'circle').length,3);
  app.navigate(previewBase + '/matches');
  await settle(8);
  const history = app.page('player-' + PID + '-matches');
  assert.match(history.textContent, /Dodged/);
  assert.match(history.textContent, /Queue #9898/);
  assert.match(history.textContent, / · Australia/);
  const event=sandbox.testData.recentRows(rows,PID,null).find(row=>row.match_id===78);
  assert.deepEqual({...event.event_stats},rows[3].event_stats);
  assert.doesNotMatch(history.textContent,/Match level|kills_gold_fury|kills_wild_juggernaut/);
  assert.equal(queryAll(history,'.players-profile-match-flags').length,8);
  assert.match(history.textContent, /Khan/);
  assert.equal(queryAll(history, '.players-profile-mobile-match').length, 4);
  assert.deepEqual(app.requests.map(request => request.input), [previewBase, previewHistory, previewBase, previewHistory, previewBase, previewMatches]);
  queryAll(history, 'button').find(button => button.textContent === 'Load older matches').click();
  await settle(8);
  assert.equal(app.requests.at(-1).input, '/archive' + previewMatches);
  assert.deepEqual(queryAll(history, '.players-profile-mobile-match').map(node => node.href), ['/matches/70?player=' + PID]);
});

test('public career uses the production queue labels and retains unknown queue identifiers', async () => {
  const ids = [1,2,4,8,16,32,424,428,437,451,452,469,474,475,476,486,887766];
  const career = {player_id:Number(PID),champion_stats:ids.map(queue_id=>({
    queue_id,champion_id:2479,wins:1,losses:1,kills:3,deaths:2,assists:4
  }))};
  const {app}=previewSpa({[previewCareer]:career});
  app.navigate(previewBase+'/champions?sort=queue&direction=asc');
  await settle(8);
  const page=app.page('player-'+PID+'-champions');
  const table=queryOne(page,'.players-champion-table');
  const queues=queryAll(table,'tr').filter(row=>queryOne(row,'.players-champion-expand'))
    .map(row=>row.children[1].textContent).sort();
  assert.deepEqual(queues,ids.map(id=>getQueueLabel(id)).sort());
});

test('every career counter and queue descriptor survives the exact champion and queue join',async()=>{
  const fields=MCTS_CAREER_ROW_FIELDS.filter(k=>!['champion_id','champion_resolved_id','queue_id','champion_name'].includes(k));
  assert.equal(fields.length,33);
  const extras=fields.filter(k=>!['wins','losses','kills','deaths','assists'].includes(k));
  const descriptors=['name_msg_id','desc_msg_id','queue_type_value_id','ranking_type_id','sort_order','ui_hint_value_id'];
  const zeros=names=>Object.fromEntries(names.map(k=>[k,0]));
  const career={player_id:Number(PID),champion_stats:[{...zeros(fields),wins:1,champion_id:2479,queue_id:424}],
    queues:[{...zeros(descriptors),queue_id:424},{queue_id:486,sort_order:9}],
    matches:[{champion_id:2479,queue_id:424,match_id:321,map_instance_id:765,entry_datetime:'2026-01-01T00:00:00Z'},
      {champion_id:2479,queue_id:486,match_id:322,map_instance_id:888,entry_datetime:'2026-02-01T00:00:00Z'}]};
  const {app,sandbox}=previewSpa({[previewCareer]:career});
  app.navigate(previewBase+'/champions');
  await settle(8);
  const page=app.page('player-'+PID+'-champions');
  const detail=queryOne(queryOne(page,'.players-champion-table'),'details');
  detail.open=true;
  detail.dispatchEvent({type:'toggle'});
  const shown=queryAll(page,'.players-champion-detail-row').find(row=>!row.hidden);
  const [mapped]=sandbox.testData.careerRows(career,PID,null);
  for(const key of extras)assert.equal(mapped[key],0,key);
  for(const key of descriptors)assert.equal(mapped.queue_info[key],0,key);
  assert.equal(mapped.last_event.map_instance_id,765);
  assert.equal(mapped.last_event.match_id,321);
  assert.equal(queryAll(shown,'.players-champion-metric-grid').length,2);
  assert.doesNotMatch(shown.textContent,/map_instance_id|sort_order|kills_double|MCTS/);
});

test('career sorts filtered champion totals from raw counters and splits individual queues on request', async () => {
  const career = { player_id: Number(PID), champion_stats: [
    { champion_id: 2479, queue_id: 424, wins: 7, losses: 3, kills: 40, deaths: 30, assists: 60, kills_double: 4, spree_godlike:0, kills_first_blood: 0, kills_fire_giant: 17, kills_wild_juggernaut: 4294967295, kda: 99, win_rate: 0.01 },
    { champion_id: 2479, queue_id: 486, wins: 0, losses: 2, kills: 0, deaths: 10, assists: 20, kills_double: 0, kills_first_blood: 0 },
    { champion_id: 2056, queue_id: 428, wins: 5, losses: 0, kills: null, deaths: 0, assists: 12, kills_double: null, kills_first_blood: 0 },
  ] };
  const { app,sandbox } = previewSpa({ [previewBase + '/mcts-profile']: career });
  app.navigate(previewBase + '/champions?scope=all&sort=winRate&direction=desc');
  await settle(8);
  const page = app.page('player-' + PID + '-champions');
  const controls = () => queryAll(page, '.players-controls').find(node => queryOne(node, '.players-profile-segment'));
  const change = (index, value) => previewChange(controls(), index, value);
  const tableRows = () => queryAll(queryOne(page, '.players-champion-table'), 'tr')
    .filter(row => row.children.length > 1 && queryOne(row, '.players-champion-expand'))
    .map(row => [row.children[0]._text, ...row.children.slice(1).map(cell => cell.textContent)]);
  assert.deepEqual(tableRows().map(row => row.slice(0, 9)), [
    ['Pip', '—', '—', '5', '5', '0', '100%', '— / 0 / 12', '—'],
    ['Khan', '—', '—', '12', '7', '5', String(700 / 12) + '%', '40 / 40 / 80', '2.00'],
  ]);
  assert.deepEqual(valuesOf(queryOne(page, '.players-champion-summary')), ['2', '17', String(1200/17) + '%']);
  const detail = queryAll(queryOne(page, '.players-champion-table'), 'details')[1];
  detail.open = true;
  detail.dispatchEvent({ type: 'toggle' });
  const expanded = () => queryAll(page, '.players-champion-detail-row').find(row => !row.hidden);
  const entries=sandbox.testData.careerRows(career,PID,null);
  const siege=entries.find(row=>row.queue_id===424);
  assert.equal(siege.kills_double,4);
  assert.equal(siege.kills_fire_giant,17);
  assert.equal(siege.kills_first_blood,0);
  assert.equal(siege.spree_godlike,0);
  assert.equal(queryAll(controls(),'select').length,2);
  assert.equal(queryAll(expanded(),'.players-champion-metric-grid').length,2);
  assert.doesNotMatch(expanded().textContent,/MCTS|kills_|spree_|4294967295/);
  assert.doesNotMatch(page.textContent, /Private account/);
  change(1, 'queue');
  assert.equal(tableRows().length, 3);
  queryAll(controls(), 'button').find(node => /Descending/.test(node.textContent)).click();
  assert.equal(tableRows()[0][1], 'Casual Siege');
  change(0, 'ranked');
  assert.deepEqual(tableRows().map(row => row.slice(0, 2)), [['Khan', getQueueLabel(486)]]);
  change(0, '486');
  assert.deepEqual(tableRows()[0].slice(4,10), ['2','0','2','0%','0 / 10 / 20','1.00']);
  const single = queryOne(queryOne(page, '.players-champion-table'), 'details');
  single.open = true;
  single.dispatchEvent({ type: 'toggle' });
  assert.doesNotMatch(expanded().textContent,/kills_fire_giant|MCTS/);
  change(0,'all');
  change(0,'428');
  assert.deepEqual(tableRows()[0].slice(0,2),['Pip',getQueueLabel(428)]);
  assert.match(app.currentPath(),/sort=queue&direction=asc.*queue=428/);
  assert.deepEqual(app.requests.map(request => request.input), [previewBase, previewCareer]);
});

test('unsupported career uses a clearly scoped recent champion table, while privacy refusals clear the view', async () => {
  const { app } = previewSpa();
  let denied = false;
  app.setResponder(async input => {
    if (input === previewBase) return markedProfile();
    if (input === previewHistory) return previewRows;
    assert.equal(input, previewCareer);
    throw Object.assign(new Error('Unavailable'), denied ? { status: 502, data: { reason: 'source_private_profile' } }
      : { status: 400, data: { operation: 'mcts.player.champions', error: 'Unsupported HirezRelay operation: mcts.player.champions' } });
  });
  app.navigate(previewBase + '/champions?queue=424');
  await settle(8);
  const page = app.page('player-' + PID + '-champions');
  assert.match(queryOne(page,'.players-tab-heading').textContent,/Recent matches/);
  assert.deepEqual(valuesOf(queryOne(page, '.players-champion-summary')), ['1', '1', '100%']);
  assert.match(queryOne(page, '.players-champion-table').textContent, /8 \/ 2 \/ 45.00/);
  denied = true;
  app.navigate(previewBase + '/champions');
  await settle(8);
  assert.doesNotMatch(page.textContent, /NabiCookTV|Khan/);
  assert.equal(app.requests.filter(req => req.input === previewHistory).length, 1);
});

test('MCTS card builds count once and other item sets retain source identifiers',async()=>{
  const data={player:{id:PID},loadouts:[
    {loadout_id:70,champion_id:2404,type_value_id:17000,cards:[{id:70001,points:5}]},
    {loadout_id:71,champion_id:2404,type_value_id:17017,cards:[{id:80001}]},
    {loadout_id:72,champion_id:2592,type_value_id:17000,cards:[{id:33304,points:4}]},
    {loadout_id:73,type_value_id:17006,cards:[]}
  ]};
  const {app,sandbox}=previewSpa({[previewBase+'/loadouts']:data});
  app.navigate(previewBase+'/loadouts');
  await settle(8);
  const page=app.page('player-'+PID+'-loadouts');
  assert.match(queryAll(page,'.players-loadout-roster-card').find(el=>el.href.endsWith('/2404')).textContent,/Ash1 saved deck/);
  const model=await sandbox.testData.mctsDecks(PID,await sandbox.testData.championReferences());
  assert.equal(model.loadouts.length,1);
  assert.deepEqual(Array.from(model.other,x=>x.type_value_id),[17017,17000,17006]);
  assert.equal(model.other[0].card_ids[0],80001);
  assert.equal(model.other[1].champion_id,2592);
  assert.equal(model.other[1].card_ids[0],33304);
  assert.equal(model.other[1].card_levels[0],4);
  assert.doesNotMatch(page.textContent,/type_value_id|sort_order|17017|17006/);
});

test('unassigned MCTS loadout identifiers do not imply empty champion collections', async () => {
  const data = { player: { id: PID }, loadouts: [{ loadout_id: 42, cards: [] }] };
  const { app } = previewSpa({ [previewBase + '/loadouts']: data });
  app.navigate(previewBase + '/loadouts');
  await settle(8);
  const page = app.page('player-' + PID + '-loadouts');
  assert.doesNotMatch(page.textContent,/MCTS returned loadout IDs|type_value_id/);
  assert.doesNotMatch(page.textContent, /No saved deck/);
  assert.ok(queryAll(page, '.players-loadout-roster-card').length > 50);
});

test('public preview loadouts resolve catalogue assets, skip missing levels and retain actual zeroes', async () => {
  const loadouts = { player: { id: PID }, loadouts: [{ loadout_id: 41, name: 'Sprint deck', champion_id: 2056, legendary_item_id: 16376,
    cards: [{ id: 11302, level: 4 }, { id: 70001, name: 'Unknown level', level: null, points: null }, { id: 70002, name: 'Zero', points: 0 }] }] };
  const { app, sandbox, doc } = previewSpa({ [previewBase + '/loadouts']: loadouts });
  const cards = [];
  sandbox.DiscoveryChampionCards = { render(items, slug) {
    assert.equal(slug, 'pip');
    cards.push(...items);
    const panel = doc.createElement('div'), grid = doc.createElement('div');
    grid.className = 'champion-loadout-card-grid';
    panel.append(grid);
    for (const item of items) {
      const card = doc.createElement('div'), label = doc.createElement('span');
      card.className = 'champion-loadout-card';
      card.dataset.cardId = String(item.id);
      label.className = 'champion-loadout-level';
      label.textContent = String(item.level || 1);
      card.append(label);
      grid.append(card);
    }
    return panel;
  } };
  app.navigate(previewBase + '/loadouts/2056/41');
  await settle(8);
  const page = app.page('player-' + PID + '-loadout-41');
  const deck = queryOne(page, '.players-saved-deck');
  assert.match(deck.textContent, /Sprint deck/);
  assert.match(deck.textContent, /Mega Potion/);
  assert.match(deck.textContent, /Pip/);
  assert.deepEqual(cards.map(c => [c.name, c.level]), [['Sprint', 4], ['Unknown level', null], ['Zero', 0]]);
  assert.deepEqual(valuesOf(deck, '.champion-loadout-level'), ['4', '—', '0']);
  assert.deepEqual(app.requests.map(request => request.input), [previewBase, previewBase + '/loadouts']);
});

test('capture control requests only the chosen player career and retains its provenance across local filters', async () => {
  const player = markedProfile();
  player.player.avatar = null;
  player.player.avatar_id = 25021;
  const captured = { player_id: PID, previewReference: 'MCTS capture', champion_stats: [
    { champion_id: 2479, queue_id: 424, wins: 2, losses: 0, kills: 6, deaths: 0, assists: 4 },
  ] };
  const path = previewBase + '/mcts-profile?reference=capture';
  const { app } = previewSpa({ [previewBase]: player, [path]: captured, [previewBase + '/mcts-profile']: captured });
  app.navigate(previewBase + '/champions?reference=capture');
  await settle(8);
  const page = app.page('player-' + PID + '-champions');
  assert.match(page.textContent, new RegExp('MCTS · Captured · ' + PID));
  assert.equal(queryOne(page, '.search-result-avatar').src, '/player-avatars/25021.png');
  previewChange(queryAll(page, '.players-controls').find(node => queryOne(node, '.players-profile-segment')), 0, '424');
  assert.equal(app.currentPath(), previewBase + '/champions?reference=capture&scope=all&queue=424');
  assert.deepEqual(app.requests.map(entry => entry.input), [previewBase, path]);
  app.navigate(previewBase + '/champions');
  await settle(8);
  assert.equal(app.requests.at(-1).input, previewBase + '/mcts-profile');
  assert.equal(queryAll(page, 'table').length, 0, 'a capture must never display as live');
});

test('the local hero mounts ahead of a slow section, shares pending reads, and clears on a later access denial', async () => {
  const { app } = previewSpa();
  let reject;
  const pending = new Promise((resolve, fail) => { reject = fail; });
  app.setResponder(async input => input === previewBase ? markedProfile() : pending);
  app.navigate(previewBase);
  await settle(5);
  const page = app.page('player-' + PID + '-overview');
  assert.match(page.textContent, /NabiCookTV/);
  assert.equal(queryAll(page, 'table').length, 0);
  app.navigate(previewBase);
  await settle(5);
  assert.deepEqual(app.requests.map(entry => entry.input), [previewBase, previewCareer, previewBase]);
  reject(Object.assign(new Error('Access denied'), { status: 403 }));
  await settle(5);
  assert.doesNotMatch(page.textContent, /NabiCookTV/);
  assert.match(page.textContent, /appropriate access/);
});

test('empty and unavailable sections preserve identity, failed revalidation drops old results and suppresses dependent reads', async () => {
  const emptyCareer = { player_id: Number(PID), champion_stats: [] };
  const { app,ctl } = previewSpa({ [previewCareer]: emptyCareer, [previewMatches]: [],[previewHistory]:[] });
  app.navigate(previewBase);
  await settle(8);
  ctl.revealTrends();
  await settle(8);
  const page = app.page('player-' + PID + '-overview');
  assert.match(page.textContent, /NabiCookTV/);
  assert.match(page.textContent, /No trend data available/);
  app.navigate(previewBase + '/matches');
  await settle(8);
  app.setResponder(dataResponder({ [previewBase]: markedProfile(), [previewHistory]: [historyEntry(87, { player_id: 99 })], [previewCareer]: emptyCareer }));
  app.navigate(previewBase);
  await settle(8);
  ctl.revealTrends();
  await settle(8);
  assert.match(page.textContent, /NabiCookTV/);
  assert.match(page.textContent, /could not be loaded/);
  assert.equal(queryAll(page, 'table').length, 0);
  app.setResponder(dataResponder({ [previewBase]: { ...markedProfile('Suppressed'), is_private: true } }));
  app.navigate(previewBase);
  await settle(8);
  assert.doesNotMatch(page.textContent, /Suppressed|NabiCookTV/);
  assert.match(page.textContent, /appropriate access/);
  assert.deepEqual(app.requests.map(request => request.input), [previewBase,previewCareer,previewHistory,previewBase,previewMatches,previewBase,previewCareer,previewHistory,previewBase]);
});

test('archive precedence: canonical archive route reads the archive under a global profile outage', async () => {
  const A = '/archive/matches/' + MID, C = '/matches/' + MID;
  const list = [...CORE_MODULES, 'discovery-browse.js'];
  const { app, ctl, loaded } = loadSpa(list);
  assert.deepEqual(loaded, list);
  ctl.fetch = statusFetch(statusOutageProfile);
  let currentPathAtArchiveRequest = null;
  const base = dataResponder({ [MATCH_LITERAL]: matchEnvelope(), [A]: { matches: [] }, [C]: { matches: [] } });
  app.setResponder(async input => {
    if (input === A && currentPathAtArchiveRequest === null) currentPathAtArchiveRequest = app.currentPath();
    return base(input);
  });
  app.navigate(C + '?source=archive');
  await settle();
  assert.deepEqual(app.requests.map(request => request.input), [A], 'the explicit archive request is the only data source under a global outage');
  assert.equal(currentPathAtArchiveRequest, C + '?source=archive', 'app.currentPath is the canonical archive URL before the archive request');
  assert.deepEqual(app.navigations, [C + '?source=archive'], 'the visit is the only navigation: no recovery or MCTS navigation');
  assert.deepEqual(ctl.historyCalls, [], 'the canonical archive URL needs no in-place replacement');
});
