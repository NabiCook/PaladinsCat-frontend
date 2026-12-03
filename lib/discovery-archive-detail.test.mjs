// Local VM exercises the active discovery renderer with synthetic API responses; not browser E2E.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';

class Element {
  constructor(tag) { this.tag=tag; this.children=[]; this.dataset={}; this.attributes={}; this.events={}; this.className=''; this.isConnected=true; this.classList={add(){},remove(){},toggle(){}}; }
  get lastChild() { return this.children.at(-1); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children=[...nodes]; }
  setAttribute(k,v) { this.attributes[k]=String(v); }
  addEventListener(k,fn) { this.events[k]=fn; }
  insertAdjacentHTML() {}
  querySelector(s) { return this.all().find(n => s==='h1' ? n.tag==='h1' : false) || null; }
  querySelectorAll() { return []; }
  all() { return [this,...this.children.flatMap(n=>n.all?.()||[])]; }
  click() { return this.events.click?.(); }
}
function fixture(path, response) {
  const routes=[], requests=[], host=new Element('main'); let clipboard='';
  const document={createElement:tag=>new Element(tag),querySelector:()=>null,addEventListener(){},removeEventListener(){}};
  const app={registerRoute:(pattern,fn)=>routes.push([pattern,fn]),message:(_key,_values,fallback)=>fallback,setText:(node,text)=>{node.textContent=text;},createPage:()=>host,open(){},currentPath:()=>path,getUser:async()=>null,request:async p=>{requests.push(p); if(response instanceof Error) throw response; return response;},formatNumber:String};
  const window={DiscoveryApp:app,DiscoveryArchive:{match:(id,old)=>(old?'/archive':'')+'/matches/'+id},DiscoveryScoreboard:{destroy(){},withCurrentStoredModeration:async d=>d,mount(){}},DiscoveryMatchFeatures:{prepare:async raw=>({match:{},players:raw.matches}),access:()=>({})}};
  const source=readFileSync(new URL('../public/app/discovery-browse.js',import.meta.url),'utf8').replace("import('./discovery-scoreboard.js?v=13')",'Promise.resolve()');
  runInNewContext(source,{window,document,location:{origin:'https://example.test'},navigator:{clipboard:{writeText:async text=>{clipboard=text;}}},AbortController,AbortSignal,URL,setTimeout:()=>0,clearTimeout,Node:Element});
  const route=routes.find(([p])=>p instanceof RegExp && p.test('/matches/123'));
  // RegExp objects from a VM have another realm's prototype.
  const entry=route || routes.find(([p])=>String(p).includes('matches\\/'));
  assert.ok(entry,'active match detail route registered');
  entry[1](path,['/matches/123','123']);
  return {host,requests,clipboard:()=>clipboard,byText:text=>host.all().find(n=>n.textContent===text)};
}
const flush=()=>setImmediate();
test('archive detail first request and share retain source',async()=>{
  const p=fixture('/matches/123?source=archive',{matches:[{player_id:1}]}); await flush();
  assert.deepEqual(p.requests,['/archive/matches/123']);
  await p.byText('Copy link').click(); assert.equal(p.clipboard(),'https://example.test/matches/123?source=archive');
});
test('permanent archive errors do not offer retry; transient retry keeps archive',async()=>{
  for(const code of ['COLD_ARCHIVE_INCOMPLETE','COLD_ARCHIVE_INVALID']) {
    const p=fixture('/matches/123?source=archive',Object.assign(new Error('temporary failure'),{code})); await flush();
    assert.equal(p.byText('Try again'),undefined);
    assert.equal(p.byText('Load older match'),undefined);
    assert.match(p.host.all().map(n=>n.textContent||'').join(' '),code.endsWith('INCOMPLETE')?/stored.*(?:missing|incomplete)|(?:missing|incomplete).*stored/i:/validat/i);
  }
  const p=fixture('/matches/123?source=archive',Object.assign(new Error('unavailable'),{code:'COLD_ARCHIVE_UNAVAILABLE'})); await flush();
  assert.ok(p.byText('Try again')); p.byText('Try again').click(); await flush(); assert.deepEqual(p.requests,['/archive/matches/123','/archive/matches/123']);
});
test('partial stored roster is rendered with warning',async()=>{
 const p=fixture('/matches/123?source=archive',{matches:[{player_id:1}],quality:'partial',stats_eligible:false}); await flush();
 assert.match(p.host.all().map(n=>n.textContent||'').join(' '),/partial|incomplete/i);
});

test('recent detail stays recent by default',async()=>{
 const p=fixture('/matches/123',{matches:[{player_id:1}]}); await flush();
 assert.deepEqual(p.requests,['/matches/123']);
 await p.byText('Copy link').click(); assert.equal(p.clipboard(),'https://example.test/matches/123');
});

test('ten-player unverified archive still warns',async()=>{
 const p=fixture('/matches/123?source=archive',{matches:Array.from({length:10},(_,i)=>({player_id:i+1})),dataStatus:{status:'unverified'},stats_eligible:false}); await flush();
 assert.match(p.host.all().map(n=>n.textContent||'').join(' '),/unverified/i);
});

test('history archive links and null-name portraits use source and champion ID',async()=>{
  const n=(tag,cls='',text='')=>Object.assign(new Element(tag),{className:cls,textContent:text});
  const button=(text,fn)=>{const e=n('button','',text);e.addEventListener('click',fn);return e;};
  const link=(text,href,cls='')=>Object.assign(n('a',cls,text),{href});
  const list=Array.from({length:25},(_,i)=>({match_id:i===24?1:i+1,champion_id:2372,champion_name:null,win_status:'Winner'}));
  const U={App:{registerRoute(){},request(){}},t:(_k,_v,f)=>f,ui:(_k,f)=>f,n,num:v=>v==null?null:Number(v),fmt:v=>String(v??'—'),date:()=>'',rows:x=>x,button,link,paragraph:text=>n('p','',text),table:(host,_cols,rows)=>rows.forEach(row=>host.append(...row.filter(x=>x instanceof Element))),state(){},failure(){}};
  const window={DiscoveryPlayers:U,DiscoveryArchive:{playerMatches:(_id,older)=>older?'archive':'recent',createLoader:({changed})=>{let state;return {snapshot:()=>state,run(path,meta){state={status:'ready',data:list,meta};changed(state);},retry(){}};}}};
  const document={createElement:tag=>n(tag),addEventListener(){}};
  const source=readFileSync(new URL('../public/app/discovery-player-details.js',import.meta.url),'utf8').replace(/\}\)\(\);\s*$/,'window.testProfileRecentMatches=profileRecentMatches;})();');
  runInNewContext(source,{window,document,URL,URLSearchParams,AbortSignal,fetch:async path=>({ok:true,json:async()=>path.includes('champion-titles')?{championIds:{seris:2372}}:{seris:{name:'Seris'}}})});
  const host=window.testProfileRecentMatches({current:()=>true,main:{isConnected:true,inert:false}},'717481897'); await flush();
  host.all().find(e=>e.textContent==='Load older matches').click(); await flush(); await flush();
  const links=host.all().filter(e=>e.tag==='a'&&e.href?.startsWith('/matches/'));
  assert.ok(links.length>1); assert.ok(links.every(e=>e.href.endsWith('?source=archive')));
  const image=host.all().find(e=>e.tag==='img'); assert.match(image.src,/Seris/); image.onerror(); assert.match(image.src,/Generic/); assert.equal(image.onerror,null);
  assert.equal(host.all().find(e=>e.textContent==='Next ›').disabled,false);
});
