/* Adapters for existing views and real homepage summaries. */
(() => {
  'use strict';
  const A=window.DiscoveryApp;if(!A)return;
  const native=(kind,name,section,detailId)=>document.dispatchEvent(new CustomEvent('discovery:native-route',{detail:{kind,name,section,detailId}}));
  A.registerRoute('/champions',()=>native('champions'));
  A.registerRoute(/^\/champions\/([a-z0-9-]+)(?:\/(cards|talents)\/([1-9]\d*))?$/,(path,m)=>native('champions',m[1],m[2],m[3]));
  for(const path of ['/game/maps','/stats/maps'])A.registerRoute(path,()=>native('maps'));
  A.registerRoute(/^\/(?:game|stats)\/maps\/([^/]+)$/,(path,m)=>native('maps',decodeURIComponent(m[1])));
  for(const path of ['/game/items','/stats/items'])A.registerRoute(path,()=>native('items'));
  A.registerRoute(/^\/(?:game|stats)\/items\/([1-9]\d*)$/,(path,m)=>native('items',null,null,m[1]));
  A.registerRoute('/game/compositions',()=>A.navigate('/stats/compositions'));
  const n=(tag,cls='',text='')=>{const el=document.createElement(tag);el.className=cls;A.setText(el,text);return el;};
  const text=(key,fallback,values)=>A.message(key,values,fallback);
  const fmt=value=>value!=null&&value!==''&&Number.isFinite(Number(value))?A.formatNumber(Number(value)):'—';
  const attribute=(element,name,value)=>value?.discoveryMessage?window.DiscoveryLocale.bind(element,value.key,value.fallback,name,value.values,true):element.setAttribute(name,value);
  const numberText=(element,value)=>{if(!element)return;delete element.dataset.loading;element.dataset.nativeNumber=value==null?"":String(value);A.setText(element,fmt(value));};
  // A single rolling observation supplies both metrics on Home and Realm.
  // The overview fallback keeps the strip usable with older API revisions.
  const panels = new Set();
  let observation, flight, checked = 0;
  function labelTime(panel) {
    if (!observation?.observed_at) return;
    const label=panel.querySelector(".activity-title > div > span");
    if (!label) return;
    const stamp=text("moderation.lastObserved","Observed at {value1}",{value1:A.formatDate(observation.observed_at)});
    A.setText(label,panel.classList.contains("realm-counts") ? stamp :
      text("discovery.home.window","{hours}-hour observation window",{hours:fmt(observation.window_hours)}));
    attribute(label,"title",stamp);
  }
  function display(panel) {
    const metrics=panel.querySelectorAll(".activity-metric");
    for (const [index,key] of ["public_players","total_matches"].entries()) {
      if (metrics[index] && observation && Object.hasOwn(observation,key))
        numberText(metrics[index].querySelector("strong"),observation[key]);
    }
    labelTime(panel);
  }
  function refresh(force=false) {
    if (flight || (!force && Date.now()-checked < 60000)) return;
    checked=Date.now();
    flight=(async()=>{
      try {
        const counts=await A.request('/stats/presence?view=activity-counts');
        observation={...counts,public_players:counts.public_players??null};
      } catch {
        observation={public_players:null};
      }
      panels.forEach(display);
      if (observation.total_matches == null) {
        try {
          const result=await A.request('/matches/overview?view=activity-v3');
          observation.total_matches=result.hourly?.allQueuesTotal24h??null;
        } catch { observation.total_matches=null; }
        panels.forEach(display);
      }
    })().finally(()=>{flight=null;});
  }
  function setup(panel,realm) {
    panels.add(panel);
    const metrics=panel.querySelectorAll('.activity-metric');
    const title=panel.querySelector('.activity-title h2');
    const windowLabel=panel.querySelector('.activity-title > div > span');
    const chart=panel.querySelector('.activity-chart');
    const windowText=text('discovery.home.last24Hours','Last 24 hours');
    if(realm){
      panel.classList.add('realm-counts');
      title.id='realm-counts-title';
      panel.setAttribute('aria-labelledby',title.id);
      A.setText(title,windowText);
    }
    if(windowLabel) A.setText(windowLabel,realm?'':windowText);
    panel.querySelectorAll('.change').forEach(el=>el.remove());
    metrics.forEach((el,i)=>{
      A.setText(el.querySelector('.metric-label'),i===0 ?
        text('discovery.home.publicPlayers','Observed public players') :
        text('discovery.home.matchesPlayed','Matches played'));
      const value=el.querySelector('strong');
      if (value) {
        value.textContent='…';
        value.dataset.loading='true';
      }
    });
    if(chart){
      chart.removeAttribute('role');chart.removeAttribute('aria-label');
      const action=n('a','reference-filter',text("discovery.home.activity","View activity"));
      action.href=realm?'/stats/activity':'/realm-activity';
      chart.replaceChildren(action);
    }
    display(panel);
    return panel;
  }
  document.addEventListener('discovery:locale-changed',()=>panels.forEach(display));
  window.addEventListener('paladinscat:time-zone-change',()=>panels.forEach(labelTime));
  const home=document.querySelector('.activity-strip');
  if(!home)return;
  setup(home,false);
  window.DiscoveryActivityCounts={create:()=>setup(home.cloneNode(true),true),refresh};
  const visibleHome=()=>{
    if(!document.hidden && home.getClientRects().length && getComputedStyle(home).visibility!=='hidden') refresh();
  };
  if(!window.location||window.location.pathname==='/')refresh();
  document.addEventListener('discovery:view-changed',visibleHome);
  document.addEventListener('visibilitychange',visibleHome);
  if(window.setInterval)window.setInterval(visibleHome,60000);
})();
