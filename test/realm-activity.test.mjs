// rust-exception: the native Node test runner exercises the browser adapter directly.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { regionIds, regionPoints, chartValues, checkSeries, mergePulse, changes, checkTicket, nextDelay, selectQueues } from "../public/app/discovery-realm.mjs";

const siege = { queue_id:424, queue_name_msg_id:195700, instance_count:18,
  players_in_queues_count:16, players_in_matches_count:0, rotation_lists:[] };
const ticket = { source:"mcts", observed_ms:123000, age_ms:500, period_ms:2000, refresh_ms:60000,
  queue_count:1, queues:[siege], map_game_count:0, map_games:[],
  trend:[{at:119000,queued:17,instances:17,players:0},
    {at:121000,queued:16,instances:18,players:0},{at:123000,queued:16,instances:18,players:0}] };

test("returns the provider's missing and zero values and rejects a partial catalog", () => {
  assert.equal(checkTicket(ticket).queues[0].players_in_matches_count, 0);
  const absent = { ...siege,players_in_matches_count:null };
  assert.equal(checkTicket({...ticket,queues:[absent]}).queues[0].players_in_matches_count, null);
  for (const patch of [{source:"hirez"}, {queue_count:2}, {trend:[]}, {queues:[siege,siege],queue_count:2},
    {period_ms:0}, {period_ms:null}, {age_ms:-1}, {queues:[{...siege, instance_count:-1}]}, {map_game_count:1}]) {
    assert.throws(() => checkTicket({...ticket,...patch}));
  }
});

test("polls once per change cycle, with a capture tick of allowance, and falls back on discontinuity", () => {
  assert.equal(nextDelay(ticket), 59500);
  assert.equal(nextDelay({...ticket,trend:ticket.trend.slice(1)}),60000);
  assert.equal(nextDelay({...ticket,trend:[ticket.trend[0],{...ticket.trend[2],at:130000}]}),60000);
  assert.deepEqual(changes(ticket).map(p=>p.at),[121000,119000]);
  const interrupted = chartValues([...ticket.trend,{...ticket.trend[2],at:240000}],0,null,ticket.period_ms);
  assert.deepEqual(interrupted.map(point => point.value), [17,16,16,null,16]);
  assert.equal(interrupted[1].at, ticket.trend[1].at);
});

test("filters by name, id and activity while keeping double registrations visible", () => {
  const messages = JSON.parse(readFileSync(new URL("../public/app/discovery-realm-names.json",import.meta.url),"utf8"));
  const label = row => messages.en[row.queue_name_msg_id];
  const multi = { ...siege, queue_id:999, queue_name_msg_id:163853, players_in_queues_count:17, instance_count:0 };
  const ranked = { ...siege, queue_id:486, queue_name_msg_id:163624, players_in_queues_count:0, instance_count:null };
  const rows = [siege,multi,ranked];
  const ids = (search="", scope="all", sort="activity") => selectQueues(rows,label,{search,scope,sort}).map(q=>q.queue_id);
  assert.deepEqual(ids(),[999,424,486]);
  assert.deepEqual(ids("siege"),[424]);
  assert.deepEqual(ids("486"),[486]);
  assert.deepEqual(ids("","busy"),[999,424]);
  assert.deepEqual(ids("","all","instance_count"),[424,999,486]);
  assert.equal(rows[0],siege);
});


test("sorts average waits numerically and keeps a reported zero ahead of missing data", () => {
  const waits = [null, 0, 1.25, 11.5, 1.75].map((queue_avg_wait_secs, queue_id) =>
    ({...siege, queue_id, queue_avg_wait_secs}));
  const sorted = selectQueues(waits, () => "", {scope:"all", search:"", sort:"queue_avg_wait_secs"});
  assert.deepEqual(sorted.map(row => row.queue_avg_wait_secs), [11.5, 1.75, 1.25, 0, null]);
});


const observation = {at:125000,queued:15,instances:19,players:0, rows:[[424,0,15,19,0,1095499776,12.75]]};
const compact = {source:"mcts",period_ms:2000,age_ms:450,point:observation};
const initial = {...ticket,queues:[{...siege,sys_site_id:0}]};

test("live readings update counters and exact wait without losing catalog details", () => {
  const merged = mergePulse(initial,compact);
  assert.equal(merged.observed_ms,125000);
  assert.equal(merged.queues[0].queue_avg_wait_secs,12.75);
  assert.equal(merged.queues[0].players_in_queues_count,15);
  assert.equal(merged.queues[0].rotation_lists,initial.queues[0].rotation_lists);
  assert.equal(merged.trend.at(-1).instances,19);
  assert.equal(mergePulse(merged,compact).trend.length,merged.trend.length);
  assert.equal(mergePulse(merged,compact).queues,merged.queues);
  assert.equal(mergePulse(initial,{...compact,point:{...observation,at:122000}}),null);
  for(const rows of [[],[[425,0,15,19,0,null,null]],[[424,1,15,19,0,null,null]],[[424,0,-2,19,0,null,null]],[[424,0,15,19,0,null,-1]]]) {
    assert.equal(mergePulse(initial,{...compact,point:{...observation,rows}}),null);
  }
});

test("historical samples follow the selected queue, preserve nulls and break across gaps", () => {
  const sample = {...observation,at:305000,rows:[[424,0,0,0,0,null,null]]};
  const set = {source:"mcts",view:"realm-1h",step_ms:60000,points:[observation,sample]};
  assert.equal(checkSeries(set,"1h"),set);
  assert.throws(()=>checkSeries(set,"30d"));
  assert.throws(()=>checkSeries({...set,points:[observation,observation]},"1h"));
  assert.throws(()=>checkSeries({...set,points:Array(169).fill(observation)},"1h"));
  const values = (i,q=initial.queues[0]) => chartValues(set.points,i,q,set.step_ms).map(p=>p.value);
  assert.deepEqual(values(0), [15,null,0]);
  assert.deepEqual(values(2), [null,null,0]);
  assert.deepEqual(values(3), [12.75,null,null]);
  assert.deepEqual(values(3,null), [null,null,null]);
  assert.deepEqual(values(1,{queue_id:424,sys_site_id:1}),[null,null,null]);
});

test("regional controls use only measured historical sites and ignore combined or missing readings", () => {
  assert.deepEqual(regionIds([observation]),[]);
  assert.deepEqual(regionIds([{rows:[[424,7],[430,null],[425,0],[440,2],[444,7]]}]),[2,7]);
  assert.equal(regionPoints([observation],0)[0], observation);
});

test("live and history isolate exact sites at each checkpoint, with gaps for missing or partial values", () => {
  const na = {...siege,sys_site_id:1}, eu = {...siege,queue_id:486,sys_site_id:2};
  const sample = {...observation, rows:[[424,1,0,8,0,0,0],[486,2,9,3,10,null,12],[430,1,4,2,0,null,20],[450,0,27,5,42,null,5]]};
  const partial = {...sample,at:127000,rows:[[424,2,4,2,1,null,21],[430,1,null,0,0,null,null]]};
  const frames = [sample,partial,{...observation,at:129000}];
  const north=regionPoints(frames,1);
  const values = (points,i,q) => chartValues(points,i,q,2000).map(p=>p.value);
  assert.deepEqual(values(north,0),[4,null,null]);
  assert.deepEqual(values(north,1),[10,0,null]);
  assert.deepEqual(values(north,2),[null,0,null]);
  assert.deepEqual(values(north,3,na),[0,null,null]);
  const europe = regionPoints(frames,2);
  assert.deepEqual(values(europe,0),[9,4,null]);
  assert.deepEqual(values(europe,3,eu),[12,null,null]);
  assert.deepEqual(values(europe,3),[null,null,null]);
  assert.equal(frames[0].rows.length,4);
});


test("the home and realm strips share a single rolling observation, including measured zero", async () => {
  const values = () => [{dataset:{}},{dataset:{}}];
  const home = values(), realm = values();
  const wrap = nodes => ({
    querySelector: () => ({}),
    querySelectorAll: key => key === ".activity-metric" ?
      nodes.map(value=>({querySelector:sel=>sel==="strong"?value:{}})) : [],
    cloneNode: () => wrap(realm),
    classList: {add() {}, contains:()=>nodes===realm},
    setAttribute() {},
  });
  const strip = wrap(home);
  strip.querySelector = () => null;
  strip.cloneNode = () => ({...wrap(realm),querySelector: s => s === ".activity-chart" ? null : {}});
  const calls=[];
  const document={querySelector:()=>strip,addEventListener(){}};
  const app = {
    registerRoute(){}, setText:(el,t)=>{el.textContent=t;}, formatNumber:String,
    message:(_k,t)=>t, request:async path=>{
      calls.push(path);
      return {window_hours:24,public_players:0,total_matches:17};
    },
  };
  const window={DiscoveryApp:app,addEventListener(){}};
  runInNewContext(readFileSync(new URL("../public/app/discovery-native.js",import.meta.url),"utf8"), {window,document});
  window.DiscoveryActivityCounts.create();
  window.DiscoveryActivityCounts.refresh();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,["/stats/presence?view=activity-counts"]);
  for (const nodes of [home,realm]) assert.deepEqual(nodes.map(n=>n.textContent),["0","17"]);
});
