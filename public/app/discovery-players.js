/* Players hub: app/players/players-page-client.tsx, without its leaderboard section. */
(() => {
  'use strict';
  const catalogue = [{"path":"/players/private-players","label":"Private Player DB","group":"directory_counts","field":"private_players","icon":"LockKeyhole","accent":"violet"},{"path":"/players/private-accounts","label":"Private Activity (Legacy)","group":"directory_counts","field":"private_accounts","icon":"LockKeyhole","accent":"slate"},{"path":"/players/parties","label":"Ranked Parties","group":"directory_counts","field":"parties","icon":"UsersRound","accent":"cyan"},{"path":"/players/cheaters","label":"Cheaters","group":"community_counts","field":"cheaters","icon":"ShieldAlert","accent":"red"},{"path":"/players/exploiters","label":"Exploiters","group":"community_counts","field":"exploiters","icon":"ShieldAlert","accent":"orange"},{"path":"/players/boosted","label":"Boosted Players","group":"community_counts","field":"boosted","icon":"Rocket","accent":"orange"},{"path":"/players/suspicious","label":"Suspicious Players","group":"community_counts","field":"suspicious","icon":"Search","accent":"amber"},{"path":"/players/weirdos","label":"Weirdo","group":"community_counts","field":"weirdos","icon":"VenetianMask","accent":"violet"},{"path":"/players/hall-of-fame","label":"Hall of Fame","group":"community_counts","field":"hall_of_fame","icon":"Crown","accent":"emerald"},{"path":"/players/droppers","label":"Droppers","group":"community_counts","field":"droppers","icon":"Unplug","accent":"rose"},{"path":"/players/afk-wintrade","label":"AFK / Wintrade","group":"community_counts","field":"afk_wintrade","icon":"Clock","accent":"sky"},{"path":"/players/wall-shooters","label":"Wall Shooter","group":"directory_counts","field":"wall_shooters","icon":"BrickWall","accent":"cyan"},{"path":"/players/master-feeding","label":"Master Feeding","group":"directory_counts","field":"master_feeding","icon":"Skull","accent":"rose"},{"path":"/players/tank-diff","label":"Tank Diff","group":"directory_counts","field":"tank_diff","icon":"Shield","accent":"sky"},{"path":"/players/support-diff","label":"Support Diff","group":"directory_counts","field":"support_diff","icon":"Cross","accent":"emerald"},{"path":"/players/dps-diff","label":"DPS Diff","group":"directory_counts","field":"dps_diff","icon":"Target","accent":"orange"},{"path":"/players/flank-diff","label":"Flank Diff","group":"directory_counts","field":"flank_diff","icon":"Sword","accent":"violet"},{"path":"/players/the-noob","label":"The Noob","group":"directory_counts","field":"noob","icon":"CircleHelp","accent":"amber"},{"path":"/players/hypercarry","label":"Hypercarry","group":"directory_counts","field":"hypercarry","icon":"Zap","accent":"cyan"},{"path":"/players/alt-accounts","label":"Alt Accounts","group":"community_counts","field":"alt_accounts","icon":"Copy","accent":"fuchsia"}];
  const icons = {"LockKeyhole":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-lock-keyhole\" aria-hidden=\"true\" focusable=\"false\"><circle cx=\"12\" cy=\"16\" r=\"1\"></circle><rect x=\"3\" y=\"10\" width=\"18\" height=\"12\" rx=\"2\"></rect><path d=\"M7 10V7a5 5 0 0 1 10 0v3\"></path></svg>","UsersRound":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-users-round lucide-users-2\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M18 21a8 8 0 0 0-16 0\"></path><circle cx=\"10\" cy=\"8\" r=\"5\"></circle><path d=\"M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3\"></path></svg>","ShieldAlert":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-shield-alert\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"></path><path d=\"M12 8v4\"></path><path d=\"M12 16h.01\"></path></svg>","Rocket":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-rocket\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5\"></path><path d=\"M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09\"></path><path d=\"M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z\"></path><path d=\"M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05\"></path></svg>","Search":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-search\" aria-hidden=\"true\" focusable=\"false\"><path d=\"m21 21-4.34-4.34\"></path><circle cx=\"11\" cy=\"11\" r=\"8\"></circle></svg>","VenetianMask":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-venetian-mask\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M18 11c-1.5 0-2.5.5-3 2\"></path><path d=\"M4 6a2 2 0 0 0-2 2v4a5 5 0 0 0 5 5 8 8 0 0 1 5 2 8 8 0 0 1 5-2 5 5 0 0 0 5-5V8a2 2 0 0 0-2-2h-3a8 8 0 0 0-5 2 8 8 0 0 0-5-2z\"></path><path d=\"M6 11c1.5 0 2.5.5 3 2\"></path></svg>","Crown":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-crown\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z\"></path><path d=\"M5 21h14\"></path></svg>","Unplug":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-unplug\" aria-hidden=\"true\" focusable=\"false\"><path d=\"m19 5 3-3\"></path><path d=\"m2 22 3-3\"></path><path d=\"M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z\"></path><path d=\"M7.5 13.5 10 11\"></path><path d=\"M10.5 16.5 13 14\"></path><path d=\"m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z\"></path></svg>","Clock":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-clock\" aria-hidden=\"true\" focusable=\"false\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M12 6v6l4 2\"></path></svg>","BrickWall":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-brick-wall\" aria-hidden=\"true\" focusable=\"false\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"></rect><path d=\"M12 9v6\"></path><path d=\"M16 15v6\"></path><path d=\"M16 3v6\"></path><path d=\"M3 15h18\"></path><path d=\"M3 9h18\"></path><path d=\"M8 15v6\"></path><path d=\"M8 3v6\"></path></svg>","Skull":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-skull\" aria-hidden=\"true\" focusable=\"false\"><path d=\"m12.5 17-.5-1-.5 1h1z\"></path><path d=\"M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z\"></path><circle cx=\"15\" cy=\"12\" r=\"1\"></circle><circle cx=\"9\" cy=\"12\" r=\"1\"></circle></svg>","Shield":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-shield\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"></path></svg>","Cross":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-cross\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M4 9a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h4a1 1 0 0 1 1 1v4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-4a1 1 0 0 1 1-1h4a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-4a1 1 0 0 1-1-1V4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4a1 1 0 0 1-1 1z\"></path></svg>","Target":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-target\" aria-hidden=\"true\" focusable=\"false\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><circle cx=\"12\" cy=\"12\" r=\"6\"></circle><circle cx=\"12\" cy=\"12\" r=\"2\"></circle></svg>","Sword":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-sword\" aria-hidden=\"true\" focusable=\"false\"><path d=\"m11 19-6-6\"></path><path d=\"m5 21-2-2\"></path><path d=\"m8 16-4 4\"></path><path d=\"M9.5 17.5 20.414 6.586A2 2 0 0021 5.172V3h-2.172a2 2 0 00-1.414.586L6.5 14.5\"></path></svg>","CircleHelp":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-circle-question-mark lucide-help-circle lucide-circle-help\" aria-hidden=\"true\" focusable=\"false\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3\"></path><path d=\"M12 17h.01\"></path></svg>","Zap":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-zap\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z\"></path></svg>","Copy":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-copy\" aria-hidden=\"true\" focusable=\"false\"><rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\"></rect><path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\"></path></svg>","Users":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-users\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"></path><path d=\"M16 3.128a4 4 0 0 1 0 7.744\"></path><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"></path><circle cx=\"9\" cy=\"7\" r=\"4\"></circle></svg>","ArrowRight":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-arrow-right\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M5 12h14\"></path><path d=\"m12 5 7 7-7 7\"></path></svg>"};

  icons.History = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>';
  icons.FileImage = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><circle cx="10" cy="13" r="1"/><path d="m20 17-3-3-5 5"/></svg>';
  const App = window.DiscoveryApp;
  if (!App) return;
  const shell = document.querySelector('.dashboard-shell'), rail = document.querySelector('.rail-main');
  if (!shell || !rail) return;
  const pages = new Map(), tokens = new Map();
  const n = (tag, className = '', text = '') => { const el = document.createElement(tag); el.className = className; el.textContent = text; return el; };
  const num = value => value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
  const t = (key, variables = {}, fallback = key) => App.t?.(key, variables, fallback) ?? String(fallback).replace(/\{(\w+)\}/g, (match, name) => variables[name] ?? match);
  // Explicit labels keep the original English copy and use published translations.
  const ui = (key, fallback, values = {}) => App.message ? String(App.message(key, values, fallback)) : t(key, values, fallback);
  const locale = () => App.locale?.() || undefined;
  const fmt = value => num(value) == null ? '—' : App.formatNumber?.(num(value), {maximumFractionDigits:2}) ?? new Intl.NumberFormat(locale(), {maximumFractionDigits:2}).format(num(value));
  const rate = value => num(value) == null ? '—' : (App.formatNumber?.(num(value), {minimumFractionDigits:2,maximumFractionDigits:2}) ?? new Intl.NumberFormat(locale(), {minimumFractionDigits:2,maximumFractionDigits:2}).format(num(value))) + '%';
  const date = value => { if (!value) return '—'; const valueDate = new Date(value); return Number.isNaN(valueDate.getTime()) ? '—' : App.formatDate?.(valueDate, {dateStyle:'medium',timeStyle:'short'}) ?? new Intl.DateTimeFormat(locale(), {dateStyle:'medium',timeStyle:'short'}).format(valueDate); };
  const rows = data => { if (Array.isArray(data)) return data; if (Array.isArray(data?.data)) return data.data; if (Array.isArray(data?.items)) return data.items; throw new Error('Invalid directory response'); };
  const button = (label, action, selected) => { const el = n('button','reference-filter',label); el.type='button'; if (selected != null) {el.setAttribute('aria-pressed',String(selected));el.classList.toggle('is-active',selected);} el.addEventListener('click',action); return el; };
  const link = (label,path,className='players-inline-link') => { const el=n('a',className,label);el.href=path;el.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();App.navigate(path);});return el; };
  const taggedLink = (name,path,row,className='players-inline-link') => { const el=link(name,path,className);if(window.DiscoveryPlayerName)window.DiscoveryPlayerName.prepare(el,String(name),row);return el; };
  const paragraph = text => n('p','players-copy',text);
  const icon = name => { const el=n('span','players-hub-icon');el.innerHTML=icons[name]||icons.Users;el.setAttribute('aria-hidden','true');return el; };
  function page(view,title,nav='Players') { if (!pages.has(view)) {const main=App.createPage(view,title,nav);main.classList.add('players-hub-page','players-view');if(view==='players-hub')main.classList.remove('discovery-page');pages.set(view,main);}return pages.get(view); }
  function header(main,title,parent='/players') {const h=n('header','players-hub-header');const heading=n('h1','',title);heading.id=main.id+'-title';main.setAttribute('aria-labelledby',heading.id);heading.tabIndex=-1;h.append(heading);main.replaceChildren(h);return h;}
  function panel(title) {const el=n('section','players-panel');if(title)el.append(n('h2','players-section-title',title));return el;}
  function state(host,text,retry) {host.replaceChildren();const el=n('div','players-state');el.setAttribute('role','status');el.append(paragraph(text));if(retry)el.append(button(ui('async.tryAgain','Try again'),retry));host.append(el);}
  function failure(host,error,retry) {const status=Number(error?.status||error?.statusCode);const restricted=status===401||status===403;state(host,restricted?ui('discovery.players.accessRequired','This view requires a signed-in account with the appropriate access.'):status===404?ui('discovery.players.recordUnavailable','This record is not available.'):ui('discovery.players.loadFailed','This section could not be loaded.'),retry);if(restricted)host.append(link(ui('seo.auth.title','Account access'),'/account','reference-filter'));}
  function table(host,columns,entries,label=ui('discovery.players.playerData','Player data')) {if(!entries.length){host.append(paragraph(ui('discovery.players.noObservations','No observations match this selection.')));return;}const wrap=n('div','players-table-wrap');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',label);const t=n('table','players-table'),head=n('thead'),hr=n('tr');for(const col of columns){const cell=n('th','',col);cell.scope='col';hr.append(cell);}head.append(hr);const body=n('tbody');for(const entry of entries){const row=n('tr');entry.forEach((value,index)=>{const cell=n(index?'td':'th');if(!index)cell.scope='row';if(value instanceof Node)cell.append(value);else cell.textContent=value==null?'—':String(value);row.append(cell);});body.append(row);}t.append(head,body);wrap.append(t);host.append(wrap);}
  function metrics(host,values){const grid=n('dl','players-metrics');for(const[label,value]of values){const pair=n('div');pair.append(n('dt','',label),n('dd','',value));grid.append(pair);}host.append(grid);}
  function field(label,value,onChange,type='search'){const lab=n('label','players-field',label),input=n('input');input.type=type;input.value=value||'';input.addEventListener('input',()=>onChange(input.value));lab.append(input);return{label:lab,input};}
  function select(label,values,value,onChange){const lab=n('label','players-field',label),input=n('select');for(const[key,text]of values){const option=n('option','',text);option.value=key;input.append(option);}input.value=value;input.addEventListener('change',()=>onChange(input.value));lab.append(input);return lab;}
  function pager(host,current,total,length,onChange,size=24){const totalPages=num(total)==null?null:Math.max(1,Math.ceil(num(total)/size));const nav=n('nav','players-pagination');nav.setAttribute('aria-label',ui('generated.players.directoryPages','Directory pages'));const prev=button(ui('generated.players.previous','Previous'),()=>onChange(current-1));prev.disabled=current<=1;const next=button(ui('generated.players.next','Next'),()=>onChange(current+1));next.disabled=totalPages!=null?current>=totalPages:length<size;nav.append(prev,n('span','players-meta',totalPages!=null?ui('skins.pageStatus','Page {page} of {total}',{page:current,total:totalPages}):ui('generated.players.page','Page')+' '+current),next);host.append(nav);}
  function privateName(account){const id=String(account.id),stored=String(account.alias??'').trim(),alias=!stored||/^private-\d+$/i.test(stored)?'P-'+id.padStart(6,'0'):stored;return account.verified_name??alias;}
  function displayPlayer(row){return row.name||row.player_name||row.display_name||row.alias||(row.id!=null?ui('generated.players.player','Player')+' '+row.id:ui('discovery.players.nameUnavailable','Name unavailable'));}
  function playerLink(row,path){return taggedLink(displayPlayer(row),path||'/players/'+String(row.id||row.player_id),row);}
  function matchRows(host,data){const entries=rows(data);table(host,[ui('generated.players.match.0335207','Match'),ui('generated.players.champion','Champion'),ui('generated.matches.map','Map'),ui('generated.players.result','Result'),ui('common.playerChampions.kdaShort','K / D / A'),ui('generated.matches.date.eb9a4bc','Date')],entries.map(row=>[link(String(row.match_id||row.matchId),'/matches/'+String(row.match_id||row.matchId)),row.champion_name||row.championName||'—',row.map||'—',row.win_status||'—',[row.kills,row.deaths,row.assists].map(fmt).join(' / '),date(row.entry_datetime||row.entryDatetime)]),ui('generated.players.matches','Match history'));}
  function begin(view,title,parent='/players',nav='Players'){const main=page(view,title,nav);header(main,title,parent);const body=n('div','players-body');main.append(body);const seq=(tokens.get(view)||0)+1;tokens.set(view,seq);body.setAttribute('aria-busy','true');state(body,ui('generated.players.loading','Loading…'));if(view.startsWith('players-directory-')||/^players-(cheaters|exploiters)-(active|inactive)$/.test(view))window.DiscoveryLoading?.show(body,view==='players-directory-alt-accounts'?'rows':'table',view==='players-directory-alt-accounts'?'players-panel':'');else window.DiscoveryLoading?.show(body,view.startsWith('player-')?'profile':'cards');App.open(view);return{main,body,seq,current:()=>tokens.get(view)===seq};}
  async function loadView(view,title,parent,loader,render,nav='Players'){const ctx=begin(view,title,parent,nav);const reload=()=>loadView(view,title,parent,loader,render,nav);try{const data=await loader();if(!ctx.current())return;ctx.body.replaceChildren();await render(ctx,data);}catch(error){if(ctx.current())failure(ctx.body,error,reload);}finally{if(ctx.current())ctx.body.setAttribute('aria-busy','false');}return ctx;}
  const publicApi={App,t,ui,locale,n,num,fmt,rate,date,rows,button,link,paragraph,page,header,panel,state,failure,table,metrics,field,select,pager,privateName,displayPlayer,playerLink,matchRows,begin,loadView};
  window.DiscoveryPlayers=publicApi;

  const directoryKeys = {"private_players": "generated.players.mctsPrivateAccounts", "private_accounts": "generated.players.privateAccounts", "parties": "generated.players.rankedParties", "cheaters": "generated.players.cheaters", "exploiters": "moderation.exploiterTitle", "boosted": "moderation.boostedPlayers", "suspicious": "generated.players.suspiciousPlayers", "weirdos": "moderation.weirdoTitle", "hall_of_fame": "moderation.hallOfFameTitle", "droppers": "moderation.droppersTitle", "afk_wintrade": "moderation.afkWintradeTitle", "wall_shooters": "moderation.wallShooterTitle", "master_feeding": "moderation.masterFeedingTitle", "tank_diff": "moderation.tankDiffTitle", "support_diff": "moderation.supportDiffTitle", "dps_diff": "moderation.dpsDiffTitle", "flank_diff": "moderation.flankDiffTitle", "noob": "moderation.noobTitle", "hypercarry": "moderation.hypercarryTitle", "alt_accounts": "moderation.altAccountsTitle"};
  const directoryTitle = card => ui(directoryKeys[card.field],card.label);
  const nav=rail.querySelector('[data-players-hub-trigger]')||n('button','rail-button');nav.type='button';nav.dataset.playersHubTrigger='';nav.dataset.navigationKey='Players';window.DiscoveryLocale.bind(nav,'nav.players','Players','aria-label',undefined,true);nav.setAttribute('aria-controls','players-hub-page');window.DiscoveryLocale.bind(nav,'nav.players','Players','title',undefined,true);nav.replaceChildren(icon('Users'));const navLabel=n('span','rail-label');window.DiscoveryLocale.bind(navLabel,'nav.players','Players',undefined,undefined,true);navLabel.setAttribute('aria-hidden','true');nav.append(navLabel);if(!nav.isConnected){const after=rail.querySelector('[aria-label="Search"]');if(after)after.after(nav);else rail.prepend(nav);}nav.addEventListener('click',()=>App.navigate('/players'));
  async function hub(){
    const view='players-hub',main=page(view,ui('nav.players','Players'));header(main,ui('nav.players','Players'),null);
    const sub=n('nav','players-subnav');sub.setAttribute('aria-label',ui('nav.players','Players sections'));sub.append(button(ui('generated.players.directoryPages','Directories'),()=>App.navigate('/players'),true),button(ui('moderation.evidence','Evidence'),()=>App.navigate('/evidence'),false));main.append(sub);
    const status=n('div','players-hub-status');status.setAttribute('role','status');const grid=n('div','players-hub-grid');grid.setAttribute('aria-label',ui('generated.players.directoryPages','Player directories'));const counts=new Map();
    for(const card of catalogue){const entry=link('',card.path,'players-hub-card');entry.dataset.playerDirectory=card.path;entry.dataset.cardAccent=card.accent;const count=n('span','players-hub-count','…');counts.set(card.path,count);entry.append(icon(card.icon),n('h2','',directoryTitle(card)),count,icon('ArrowRight'));grid.append(entry);}
    main.append(status,grid);App.open(view);const seq=(tokens.get(view)||0)+1;tokens.set(view,seq);
    const active=[['/players/cheaters','/cheaters/active?limit=1&offset=0'],['/players/exploiters','/players/exploiters/active?limit=1&offset=0']];
    const current = () => tokens.get(view) === seq;
    const overviewCards = catalogue.filter(card => !active.some(([path]) => path === card.path));
    let errorShown = false;
    const report = error => {
      if (!errorShown) failure(status,error,hub);
      errorShown = true;
    };
    void App.request('/players/overview').then(result => {
      if (!current()) return;
      const data = result?.data ?? result;
      if (!data?.community_counts || !data?.directory_counts) throw new Error('Invalid overview');
      for (const card of overviewCards) counts.get(card.path).textContent = fmt(data[card.group]?.[card.field]);
    }).catch(error => {
      if (!current()) return;
      for (const card of overviewCards) counts.get(card.path).textContent = '—';
      report(error);
    });
    for (const [path, endpoint] of active) {
      const count = counts.get(path);
      void App.request(endpoint).then(result => {
        if (!current()) return;
        const total = num((result?.data ?? result)?.total);
        if (!Number.isInteger(total) || total < 0) throw new Error('Invalid active total');
        count.textContent = fmt(total);
      }).catch(error => {
        if (!current()) return;
        count.textContent = '—';
        report(error);
      });
    }
  }
  App.registerRoute('/players',hub);

  const flagBySlug={suspicious:'susOnly',weirdos:'weirdoOnly','hall-of-fame':'hallOfFameOnly',droppers:'dropperOnly','afk-wintrade':'afkWintradeOnly'};
  const automatic=['wall-shooters','master-feeding'],diff=['tank-diff','support-diff','dps-diff','flank-diff','the-noob','hypercarry'];
  const descriptions={'wall-shooters':'Players outdamaged by tanks','master-feeding':'Players who die too much','tank-diff':'Outstanding performances over the enemy Front Line',hypercarry:'Players who carried the match'};
  function directoryRoute(slug,search,pageNumber=1,extras={}){const params=new URLSearchParams();if(search)params.set('q',search);if(pageNumber>1)params.set('page',String(pageNumber));for(const[key,value]of Object.entries(extras))if(value)params.set(key,String(value));return '/players/'+slug+(params.size?'?'+params:'');}
  // Directory cards follow the source route's compact and grouped layouts.
  function directoryGrid(host, entries, makeCard, kind='compact') {
    if (!entries.length) { host.append(paragraph(ui('discovery.players.noObservations','No observations match this selection.'))); return; }
    const grid=n('div','players-directory-grid players-directory-grid--'+kind); grid.append(...entries.map(makeCard)); host.append(grid);
    if(window.DiscoveryPlayerName)grid.querySelectorAll('.players-directory-identity').forEach(identity=>{const data=identity._playerNameData;if(data){identity.replaceChildren();window.DiscoveryPlayerName.mount(identity,data.name,data.props,data.privateAccount);}});
  }
  function directoryIdentity(row, name, slug='') {
    const identity=n('span','players-directory-identity'); const display=name || displayPlayer(row); identity.append(n('span','players-directory-name',display));
    const privateAccount=slug==='private-account';const props=window.DiscoveryPlayerName?.propsFromRow(row,slug);
    identity._playerNameData={name:display,props,privateAccount};return identity;
  }
  function privateCard(row) {
    const card=link('', '/players/private-accounts/'+encodeURIComponent(String(row.id)), 'players-directory-card players-directory-card--private');
    const top=n('div','players-directory-card-line'); const title=directoryIdentity(row,privateName(row),'private-account'); top.append(title,n('span','players-directory-count',fmt(row.match_count)+' '+ui('generated.players.matches.9f3e924','matches')));
    const badges=n('div','players-directory-badges'); badges.append(n('span','',ui('generated.players.level','Level')+' '+fmt(row.account_level)),n('span','',ui('generated.players.mastery','Mastery')+' '+fmt(row.mastery_level)));
    const tier=num(row.league_tier); if(tier!=null&&Number.isInteger(tier)&&tier>=0&&tier<=27){const names=['Unranked','Bronze V','Bronze IV','Bronze III','Bronze II','Bronze I','Silver V','Silver IV','Silver III','Silver II','Silver I','Gold V','Gold IV','Gold III','Gold II','Gold I','Platinum V','Platinum IV','Platinum III','Platinum II','Platinum I','Diamond V','Diamond IV','Diamond III','Diamond II','Diamond I','Master','Grandmaster'],keys=['unranked',...['bronze','silver','gold','platinum','diamond'].flatMap(name=>[5,4,3,2,1].map(sub=>name+sub)),'master','grandmaster'];let rankPath;if(tier===0)rankPath='/images/rank-tiers/qualifying/RankIcon_Qualifying.avif';else if(tier>=26){const name=tier===26?'Master':'Grandmaster';rankPath='/images/rank-tiers/'+name.toLowerCase()+'/RankIcon_'+name+'.avif';}else {const names=['Bronze','Silver','Gold','Platinum','Diamond'],group=Math.floor((tier-1)/5);rankPath='/images/rank-tiers/'+names[group].toLowerCase()+'/RankIcon_'+names[group]+'_'+(5-(tier-1)%5)+'.avif';} const rank=n('span','players-directory-rank');const img=n('img');img.src=rankPath;img.alt='';img.width=20;img.height=20;rank.append(img,document.createTextNode(ui(tier===0?'generated.players.unranked':'common.tiers.'+keys[tier],names[tier])+' · '+fmt(row.league_points)+' '+ui('generated.players.tp','TP')));badges.append(rank);}
    card.append(top,badges); return card;
  }
  function mctsPrivateCard(row) {
    const id=row.playerId??row.player_id; const card=link('', '/players/'+encodeURIComponent(String(id)), 'players-directory-card players-directory-card--private');
    const top=n('div','players-directory-card-line'); const name=row.name||row.gamerTag||ui('generated.players.player','Player')+' '+id;
    top.append(n('span','players-directory-name',name), n('span','players-directory-count',fmt(row.observations)+' '+ui('generated.players.observations','Observations')));
    const badges=n('div','players-directory-badges');
    badges.append(n('span','',ui('generated.players.portal','Portal')+' '+fmt(row.portalId)));
    if(row.firstSeenAt)badges.append(n('span','',ui('generated.players.firstObserved','First observed')+' '+date(row.firstSeenAt)));
    if(row.lastObservedAt)badges.append(n('span','',ui('generated.players.lastObserved','Last observed')+' '+date(row.lastObservedAt)));
    card.append(top,badges); return card;
  }
  function partyCard(row, kind) {
    const card=n('article','players-directory-card players-directory-card--party'); const top=n('div','players-directory-card-line'); const copy=n('div','players-directory-party-copy');
    const pair=kind==='pairs'; const ids=pair?[row.source_player_id,row.target_player_id]:(row.player_ids||[]); const names=pair?[row.source_player_name,row.target_player_name]:(row.player_names||[]);
    if(!pair)copy.append(n('span','players-meta',ui('discovery.players.playerStack','{count}-player stack',{count:fmt(row.stack_size)})));
    const people=n('div','players-directory-people'); ids.forEach((id,i)=>{if(i&&pair)people.append(n('span','players-meta','+'));people.append(taggedLink(names[i]||ui('generated.players.player','Player')+' '+id,'/players/'+encodeURIComponent(String(id)),{id}));}); copy.append(people);
    const key=pair?[String(ids[0]),String(ids[1])].sort((a,b)=>Number(a)-Number(b)).join('-'):row.group_key;
    const matches=link(fmt(row.match_count)+' '+ui('generated.players.matches.9f3e924','matches'),' /players/parties/'.trim()+kind+'/'+encodeURIComponent(String(key)),'players-directory-count players-inline-link'); top.append(copy,matches);card.append(top);return card;
  }
  function compactPlayerCard(row, slug, index, offset) {
    const id=row.id??row.player_id; const path=slug==='boosted'?'/players/boosted/'+id:slug==='suspicious'?'/evidence/'+id:slug==='automatic-afk'?'/players/afk-wintrade/'+id:'/players/'+id;
    const card=link('',path,'players-directory-card players-directory-card--compact'); card.dataset.playerId=String(id); const line=n('div','players-directory-card-line');
    if(['weirdos','hall-of-fame'].includes(slug))line.append(n('span','players-meta',fmt(offset+index+1)));
    line.append(directoryIdentity(row,undefined,slug));
    const field=slug==='wall-shooters'?'wall_shooter_count':slug==='master-feeding'?'master_feeding_count':diff.includes(slug)?'metric_count':slug==='boosted'?'party_match_count':slug==='droppers'?'dropper_vote_count':slug==='afk-wintrade'?'afk_wintrade_vote_count':slug==='automatic-afk'?'automatic_match_count':slug==='weirdos'?'weirdo_count':slug==='hall-of-fame'?'hall_of_fame_count':'sus_count';
    const isMatches=automatic.includes(slug)||diff.includes(slug)||slug==='automatic-afk'; const countLabel=isMatches?ui('generated.players.matches.9f3e924','matches'):slug==='boosted'?'':ui(Number(row[field])===1?'moderation.suspiciousVote':'moderation.suspiciousVotes',Number(row[field])===1?'vote':'votes');
    if(slug!=='boosted')line.append(n('span','players-directory-count',fmt(row[field])+' '+countLabel)); card.append(line);
    if(slug==='suspicious'){const reasons=Array.isArray(row.top_reasons)?row.top_reasons:[];const reason=n('span','players-directory-subline',reasons[0]?.reason||ui('generated.players.noReasonRecorded','No reason recorded'));if(reasons.length>1)reason.append(document.createTextNode(' +'+fmt(reasons.length-1)));card.append(reason);}
    if(slug==='boosted'){const cheaters=Array.isArray(row.cheaters)?row.cheaters:[];if(cheaters.length){const c=cheaters[0];card.append(n('span','players-directory-subline',c.name+' · '+fmt(c.match_count??c.matchCount)+(cheaters.length>1?' +'+fmt(cheaters.length-1):'')));}}
    return card;
  }
  function altGroupCard(row) {
    const card=n('article','players-directory-card players-directory-card--alt'); const head=n('div','players-directory-alt-head');const main=n('div');main.append(n('span','players-meta',ui('moderation.mainAccount','Main account')),taggedLink(row.main_player_name||ui('generated.players.player','Player')+' '+row.main_player_id,'/players/'+row.main_player_id,{id:row.main_player_id},'players-directory-name players-inline-link'),n('span','players-meta',[row.main_player_region,row.main_player_platform].filter(Boolean).join(' · ')));head.append(main,n('span','players-directory-count',fmt(row.total_votes)+' '+ui('generated.components.votes','votes')));card.append(head);
    const alts=Array.isArray(row.alt_accounts)?row.alt_accounts:[], list=n('div','players-directory-alt-list');list.append(n('span','players-meta',ui('moderation.altAccountList','Alt accounts ({value1})',{value1:fmt(alts.length)})));for(const alt of alts){const item=link('','/players/'+(alt.player_id||alt.id),'players-directory-alt-entry');const copy=n('span');copy.append(directoryIdentity(alt),n('span','players-meta',[alt.region,alt.platform].filter(Boolean).join(' · ')));item.append(copy,n('span','players-directory-count',fmt(alt.vote_count)+' '+ui('generated.components.votes','votes')));list.append(item);}card.append(list);return card;
  }
  function moderationDirectoryCards(host, entries, type, kind) {
    directoryGrid(host,entries,row=>{const id=row.subjectId??row.subject_id??row.playerId??row.player_id??row.id;const path=row.kind==='private'?'/players/private-accounts/'+encodeURIComponent(String(id)):'/evidence/'+encodeURIComponent(String(row.playerId??row.player_id??id));const card=link('',path,'players-directory-card players-directory-card--moderation');card.dataset.accent=type==='cheaters'?'red':'orange';const copy=n('span','players-directory-moderation-copy'); const heading=n('span','players-directory-moderation-heading');heading.append(icon('ShieldAlert'),n('span','players-directory-name',row.name||ui('discovery.players.nameUnavailable','Name unavailable')));copy.append(heading,n('span','players-directory-subline',row.reason||ui(type==='cheaters'?'moderation.confirmedCheater':'moderation.exploiterTitle',type==='cheaters'?'Confirmed cheater':'Exploiter')));const last=row.lastSeen??row.last_seen;if(kind==='inactive'&&last)copy.append(n('span','players-meta',ui('moderation.lastObserved','Last seen: {value1}',{value1:date(last)})));card.append(copy,icon('ArrowRight'));return card;},'moderation');
  }
  async function directory(path,match){const slug=match?.[1]||path.split('?')[0].split('/').pop();const card=catalogue.find(c=>c.path==='/players/'+slug);if(!card)return;const url=new URL(path,location.origin),query=url.searchParams.get('q')||'',current=Math.max(1,Number(url.searchParams.get('page'))||1),offset=(current-1)*24;const view='players-directory-'+slug;const ctx=begin(view,directoryTitle(card));if(descriptions[slug]){const keys={'wall-shooters':'moderation.wallShooterDescription','master-feeding':'moderation.masterFeedingDescription','tank-diff':'moderation.tankDiffDescription',hypercarry:'moderation.hypercarryDescription'};ctx.main.querySelector('header').append(paragraph(ui(keys[slug],descriptions[slug])));}const controls=n('div','players-controls');const search=field(ui('generated.players.search','Search')+' '+directoryTitle(card),query,()=>{});search.input.maxLength=100;const apply=()=>App.navigate(directoryRoute(slug,search.input.value.trim(),1,Object.fromEntries([...url.searchParams].filter(([key])=>!['q','page'].includes(key)))));search.input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();apply();}});controls.append(search.label,button(ui('generated.players.search','Search'),apply));if(slug==='parties'){const kind=url.searchParams.get('kind')==='pairs'?'pairs':'stacks';controls.append(select(ui('discovery.players.partyType','Party type'),[['stacks',ui('discovery.players.stacks','Stacks')],['pairs',ui('discovery.players.pairs','Pairs')]],kind,value=>App.navigate(directoryRoute(slug,query,1,{kind:value}))),select(ui('generated.players.stackSize','Party size'),[['',ui('generated.players.allSizes','All sizes')],['2',ui('common.count.playerMany','{count} players',{count:2})],['3',ui('common.count.playerMany','{count} players',{count:3})],['4',ui('common.count.playerMany','{count} players',{count:4})],['5',ui('common.count.playerMany','{count} players',{count:5})]],url.searchParams.get('size')||'',value=>App.navigate(directoryRoute(slug,query,1,{kind,size:value}))));}if(slug==='private-accounts')controls.append(select(ui('generated.players.filterPlayers','Account filter'),[['',ui('generated.players.all','All')],['cheater',ui('moderation.confirmedCheater','Confirmed cheater')],['suspicious',ui('moderation.suspiciousReviewOption','Suspicious')]],url.searchParams.get('filter')||'',value=>App.navigate(directoryRoute(slug,query,1,{filter:value}))));ctx.body.before(controls);
    const retry=()=>directory(path,match);let endpoint='';const q=new URLSearchParams();
    if(slug==='private-accounts'){q.set('page',String(current));q.set('perPage','24');if(query)q.set('q',query);const filter=url.searchParams.get('filter');if(filter==='cheater'||filter==='suspicious')q.set(filter,'true');endpoint='/player-ext/private';}
    else if(slug==='private-players'){q.set('page',String(current));q.set('perPage','24');if(query)q.set('q',query);endpoint='/player-ext/mcts-private';}
    else if(slug==='parties'){q.set('page',String(current));q.set('perPage','24');q.set('kind',url.searchParams.get('kind')==='pairs'?'pairs':'stacks');if(query)q.set('q',query);const size=url.searchParams.get('size');if(['2','3','4','5'].includes(size))q.set('size',size);endpoint='/coplay/parties';}
    else if(slug==='alt-accounts'){q.set('page',String(current));q.set('perPage','24');if(query)q.set('q',query);endpoint='/players/alt-account-relations';}
    else{q.set('limit','24');q.set('offset',String(offset));if(query)q.set('name',query);if(flagBySlug[slug]){endpoint='/players/search';q.set(flagBySlug[slug],'true');q.set('perPage','24');}else if(diff.includes(slug))endpoint='/players/performance-diff/'+slug;else endpoint='/players/'+slug;}
    try{const raw=await App.request(endpoint+'?'+q);if(!ctx.current())return;const entries=rows(raw);ctx.body.replaceChildren();const total=num(raw?.total)??num(entries[0]?.total_count)??num(entries[0]?.totalCount);ctx.body.append(paragraph(total!=null?ui('discovery.players.totalOnPage','{total} total · {count} on this page',{total:fmt(total),count:entries.length}):ui('discovery.players.onPage','{count} on this page',{count:entries.length})));
      if(slug==='private-accounts') directoryGrid(ctx.body,entries,privateCard,'wide');
      else if(slug==='private-players') directoryGrid(ctx.body,entries,mctsPrivateCard,'wide');
      else if(slug==='parties') directoryGrid(ctx.body,entries,row=>partyCard(row,q.get('kind')),'wide');
      else if(slug==='alt-accounts') directoryGrid(ctx.body,entries,altGroupCard,'wide');
      else directoryGrid(ctx.body,entries,(row,index)=>compactPlayerCard(row,slug,index,offset));
      if(slug==='afk-wintrade'){const automatic=panel(ui('moderation.automaticAfkBadge','Automatic AFK observations'));const community=ctx.body.querySelector('.players-directory-grid'); const communityHeading=n('h2','players-directory-heading',ui('moderation.communityMarkedAccountsTitle','Community-marked accounts')); if(community)community.before(communityHeading);ctx.body.insertBefore(automatic,communityHeading.isConnected?communityHeading:null);try{const ap=Math.max(1,Number(url.searchParams.get('automaticPage'))||1),observed=rows(await App.request('/players/automatic-afk?limit=24&offset='+((ap-1)*24)+(query?'&name='+encodeURIComponent(query):'')));if(!ctx.current())return;directoryGrid(automatic,observed,(row,index)=>compactPlayerCard(row,'automatic-afk',index,(ap-1)*24));pager(automatic,ap,num(observed[0]?.total_count),observed.length,next=>{const route=new URL(url);route.searchParams.set('automaticPage',String(next));App.navigate(route.pathname+route.search);});}catch(error){failure(automatic,error,retry);}}
      pager(ctx.body,current,total,entries.length,value=>{const next=new URL(url);next.searchParams.set('page',String(value));App.navigate(next.pathname+next.search);});
    }catch(error){if(ctx.current())failure(ctx.body,error,retry);}finally{if(ctx.current())ctx.body.setAttribute('aria-busy','false');}}
  App.registerRoute(/^\/players\/(private-players|private-accounts|parties|boosted|suspicious|weirdos|hall-of-fame|droppers|afk-wintrade|wall-shooters|master-feeding|tank-diff|support-diff|dps-diff|flank-diff|the-noob|hypercarry|alt-accounts)$/,directory);

  // Preserve the native portal cards and latest-entry anatomy from app/players/cheaters/page.tsx.
  Object.assign(icons, {"History":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-rotate-ccw-clock lucide-history\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"></path><path d=\"M3 3v5h5\"></path><path d=\"M12 7v5l4 2\"></path></svg>","FileImage":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-file-image\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"></path><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"></path><circle cx=\"10\" cy=\"12\" r=\"2\"></circle><path d=\"m20 17-1.296-1.296a2.41 2.41 0 0 0-3.408 0L9 22\"></path></svg>"});
  function cheaterMetric(label, value, title = label) {
    const cell = n('span', 'players-cheater-metric'); cell.title = title;
    cell.append(n('span', 'players-meta', label), n('span', 'players-cheater-value', value));
    return cell;
  }
  function cheaterPlatform(platform) {
    const normalized = String(platform ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    const name = normalized.includes('steam') ? 'Steam' : normalized.includes('epic') ? 'Epic_Games'
      : normalized.includes('playstation') || ['psn','ps4','ps5'].includes(normalized) ? 'PlayStation'
      : normalized.includes('xbox') ? 'Xbox' : normalized.includes('hirez') || normalized === 'pc' || normalized.includes('launcher') ? 'HiRez_PC' : null;
    if (!name) return null;
    const mark = n('span', 'players-cheater-platform'); mark.role = 'img';
    const key = {Steam:'steam',Epic_Games:'epic',PlayStation:'playstation',Xbox:'xbox',HiRez_PC:'hirez'}[name];
    mark.title = ui('common.platform.' + key, platform); mark.setAttribute('aria-label', mark.title);
    const image = n('img'); const asset = '/images/icons/platform/Platform_' + name;
    const version = name === 'Epic_Games' ? '?v=4' : '';
    image.src = asset + '.avif' + version; image.alt = ''; image.width = 18; image.height = 18;
    image.addEventListener('error', () => { image.src = asset + '.png' + version; }, {once:true});
    mark.append(image); return mark;
  }
  function cheaterLatestEntry(row, type = 'cheaters') {
    const subjectId = String(row.subjectId ?? row.subject_id ?? row.playerId ?? row.player_id ?? row.id ?? '');
    const playerId = num(row.playerId ?? row.player_id ?? row.id);
    const path = row.kind === 'private' ? '/players/private-accounts/' + encodeURIComponent(subjectId)
      : '/evidence/' + encodeURIComponent(String(playerId ?? subjectId));
    const entry = link('', path, 'players-cheater-entry'); entry.dataset.subjectId = subjectId;
    const copy = n('span', 'players-cheater-copy'), top = n('span', 'players-cheater-topline');
    top.append(n('span', 'players-cheater-name', row.name || ui('discovery.players.nameUnavailable','Name unavailable')));
    if (playerId != null) top.append(n('span', 'players-meta players-cheater-id', ui('moderation.playerId', 'Player ID: {value1}', {value1:String(playerId)})));
    top.append(cheaterMetric(ui('generated.players.level','Level'), fmt(row.level ?? row.accountLevel ?? row.account_level ?? row.profileLevel ?? row.profile_level)));
    const stats = n('span', 'players-cheater-stats'); stats.setAttribute('aria-label', ui('moderation.playerStatistics','Player statistics'));
    const platform = cheaterPlatform(row.platform ?? row.platform_name); if (platform) stats.append(platform);
    const wins = num(row.wins ?? row.totalWins ?? row.total_wins ?? row.globalWins ?? row.global_wins);
    const losses = num(row.losses ?? row.totalLosses ?? row.total_losses ?? row.globalLosses ?? row.global_losses);
    const winRate = num(row.winRate ?? row.win_rate ?? row.winrate) ?? (wins != null && losses != null && wins + losses > 0 ? wins / (wins + losses) * 100 : null);
    stats.append(cheaterMetric(ui('moderation.winsShort','W'), fmt(wins), ui('generated.players.wins','Wins')),
      cheaterMetric(ui('moderation.lossesShort','L'), fmt(losses), ui('generated.players.losses','Losses')),
      cheaterMetric(ui('moderation.winRateShort','WR'), winRate == null ? '—' : App.formatNumber(winRate, {minimumFractionDigits:1,maximumFractionDigits:1}) + '%', ui('generated.players.winRate','Win rate')));
    const bottom = n('span', 'players-cheater-bottomline');
    const reason = n('span', 'players-cheater-reason', row.reason || (type === 'exploiters' ? '—' : ui('moderation.confirmedCheater','Confirmed cheater'))); reason.title = reason.textContent; bottom.append(reason);
    const markedAt = type === 'exploiters' ? (row.lastSeen ?? row.last_seen) : (row.markedAt ?? row.marked_at ?? row.cheaterMarkedAt ?? row.cheater_marked_at);
    if (markedAt) { const time = n('time', '', date(markedAt)); time.dateTime = markedAt; bottom.append(time); }
    copy.append(top, stats, bottom); entry.append(copy, icon('ArrowRight')); return entry;
  }
  // The native CheaterActivityPanel consumes this independent, read-only aggregate.
  function mountCheaterActivity(host, ctx, endpoint = '/cheaters/activity', subject = ui('generated.players.cheaters','Cheaters')) {
    const colors = {NA:'var(--pc-series-emerald,#69c7a1)',EU:'var(--pc-series-sky,#68bfe0)',SEA:'var(--pc-series-violet,#a38adb)',JPN:'var(--pc-series-fuchsia,#d985ca)',RUS:'var(--pc-series-indigo,#8495e2)',BR:'var(--pc-series-amber,#e1bb70)',OCE:'var(--pc-series-cyan,#6acbd0)',LATAM:'var(--pc-series-orange,#dc9867)',SA:'var(--pc-series-orange,#dc9867)',ASIA:'var(--pc-series-violet,#a38adb)',Unknown:'var(--pc-series-slate,#8791a2)'};
    let selected = 'all', data = null;
    const color = region => colors[region] || colors.Unknown;
    const hourLabel = hour => {
      const value = new Date(hour.date + 'T' + String(hour.hour).padStart(2,'0') + ':00:00Z');
      return Number.isNaN(value.getTime()) ? '—' : App.formatDate(value, {hour:'numeric',minute:'2-digit'});
    };
    function draw() {
      host.replaceChildren();
      const selectedData = selected === 'all' ? data : data.queues.find(q => String(q.queueId) === selected);
      if (!selectedData) return;
      const charts = n('div','players-cheater-activity-grid');
      for (const kind of ['matches','players']) {
        const series = selectedData[kind], title = subject + ' · ' + (kind === 'matches' ? ui('playerActivity.matches24h','24h Match Activity') : ui('playerActivity.players24h','Players · last 24 hours'));
        const card = panel(); card.classList.add('players-cheater-activity-chart'); card.dataset.activityKind = kind;
        const heading = n('div','players-cheater-activity-heading'); heading.append(n('h2','players-section-title',title), n('strong','players-cheater-activity-total',fmt(series.total24h)));
        const queue = select(ui('playerActivity.queue','Queue'), [['all',ui('playerActivity.allQueues','All queues')], ...data.queues.map(q=>[String(q.queueId),q.queueName])], selected, value=>{selected=value;draw();});
        heading.append(queue); card.append(heading);
        const legend = n('div','players-cheater-activity-legend');
        for (const region of series.regions) { const item=n('span'); const dot=n('i'); dot.style.background=color(region.region); item.append(dot,document.createTextNode(region.region+' · '+fmt(region.total24h))); legend.append(item); }
        if (!series.regions.length) legend.append(n('span','players-meta',ui(kind === 'matches' ? 'playerActivity.noMatches' : 'playerActivity.noPlayers',kind === 'matches' ? 'No matches were observed for this selection.' : 'No public players were observed for this selection.')));
        card.append(legend);
        const rows = n('div','players-cheater-hourly'); const max=Math.max(1,...series.hourly.map(h=>Number(h.total)||0));
        for (const hour of series.hourly) {
          const row=n('div','players-cheater-hour'); row.dataset.activityHour=hour.date+'|'+hour.hour;
          const time=n('time','',hourLabel(hour)); time.dateTime=hour.date+'T'+String(hour.hour).padStart(2,'0')+':00:00Z';
          const bar=n('div','players-cheater-bar'); bar.setAttribute('aria-label',hourLabel(hour)+' · '+fmt(hour.total));
          const names=n('div','players-cheater-hour-names'); names.hidden=true;
          for (const region of series.regions) {
            const count=Number(hour.regions?.[region.region])||0; if (!count) continue;
            const people=hour.playersByRegion?.[region.region] || [];
            const segment=n(people.length ? 'button' : 'span','players-cheater-segment');
            segment.style.width=(count/max*100)+'%'; segment.style.background=color(region.region);
            segment.title=region.region+' · '+fmt(count); segment.setAttribute('aria-label',region.region+' · '+fmt(count));
            if (people.length) {segment.type='button';segment.setAttribute('aria-expanded','false');segment.addEventListener('click',()=>{const open=names.hidden||names.dataset.region!==region.region;names.hidden=!open;names.dataset.region=region.region;names.replaceChildren(...people.map(p=>n('span','',p.name)));for(const b of bar.querySelectorAll('button'))b.setAttribute('aria-expanded',String(open&&b===segment));});}
            bar.append(segment);
          }
          row.append(time,bar,n('span','players-cheater-hour-total',fmt(hour.total))); rows.append(row,names);
        }
        card.append(rows); charts.append(card);
      }
      host.append(charts);
      if (data.breakdown) {
        const summary=panel(ui('playerActivity.players24h','Players · last 24 hours')); summary.classList.add('players-cheater-breakdown');
        const total=n('p','players-cheater-breakdown-total',fmt(data.breakdown.public_players)); total.append(n('span','players-meta',ui('playerActivity.publicPlayers24h','Public players observed (24h)'))); summary.append(total);
        const groups=n('div','players-cheater-breakdown-grid');
        const columns=[['public_by_queue','playerActivity.playersByQueue','Players by queue','queue_name'],['public_by_platform','playerActivity.playersByPlatform','Players by platform','platform'],['public_by_region','playerActivity.playersByRegion','Players by region','region']];
        for (const [key,label,fallback,name] of columns) {
          const group=n('section','players-cheater-breakdown-group'); const groupTitle=n('h3','',ui(label,fallback));
          group.append(groupTitle);
          if(key==='public_by_queue') { const note=ui('playerActivity.queueOverlapNote','A player is counted once in each queue they played, but only once in the total.'); const details=n('details','players-cheater-queue-help'); const summary=n('summary','','ⓘ'); summary.setAttribute('aria-label',note); details.append(summary,n('p','players-copy',note)); group.append(details); }
          if(key==='public_by_platform') { const known=num(data.breakdown.profile_coverage?.platform_known) ?? (data.breakdown.public_by_platform || []).filter(r=>r.platform!=='Unknown').reduce((sum,r)=>sum+(Number(r.players)||0),0); const total=num(data.breakdown.profile_coverage?.total) ?? num(data.breakdown.public_players); if(total != null && total > 0) { const coverage=n('p','players-meta'); coverage.append(document.createTextNode(ui('playerActivity.platformCoverage','Platform coverage')+': '),n('span','',fmt(Math.round(known/total*100))+'%')); group.append(coverage); } }
          const entries=Array.isArray(data.breakdown[key]) ? [...data.breakdown[key]] : []; if(key==='public_by_region')entries.sort((a,b)=>Number(b.players)-Number(a.players));
          const max=Math.max(1,...entries.map(r=>Number(r.players)||0));
          if(!entries.length)group.append(n('span','players-meta','—'));
          for(const item of entries){const row=n('div','players-cheater-breakdown-row'),line=n('div');line.append(n('span','',item[name] || '—'),n('span','',fmt(item.players)));const track=n('div','players-cheater-breakdown-track'),fill=n('span');fill.style.width=Math.max(Number(item.players)>0?2:0,(Number(item.players)||0)/max*100)+'%';track.append(fill);row.append(line,track);group.append(row);}
          groups.append(group);
        }
        summary.append(groups); host.append(summary);
      }
    }
    async function load() {
      host.setAttribute('aria-busy','true'); state(host,ui('async.loading','Loading activity…')); window.DiscoveryLoading?.show(host,'compact');
      try { const response=await App.request(endpoint); if(!ctx.current()||!host.isConnected)return;
        if(!response || !Array.isArray(response.queues) || !['matches','players'].every(k=>response[k] && Array.isArray(response[k].hourly) && Array.isArray(response[k].regions)) || !response.queues.every(q=>['matches','players'].every(k=>q[k]&&Array.isArray(q[k].hourly)&&Array.isArray(q[k].regions))))throw new Error('Invalid activity response');
        data=response; draw();
      } catch(error) { if(ctx.current()&&host.isConnected) failure(host,error,load); }
      finally { if(ctx.current()&&host.isConnected) host.setAttribute('aria-busy','false'); }
    }
    void load();
  }
  async function cheaterPortal() {
    await loadView('players-cheaters', ui('generated.players.cheaters','Cheaters'), '/players', async () => {
      return App.request('/cheaters/portal');
    }, (ctx, raw) => {
      const data = raw.portal ?? raw;
      ctx.main.querySelector('header').append(paragraph(ui('moderation.cheaterPortalDescription','Browse confirmed cheaters and their evidence, or submit evidence for review.')));
      const grid = n('nav', 'players-cheater-portals'); grid.setAttribute('aria-label', ui('generated.players.directoryPages','Player directories'));
      const cards = [
        ['/players/cheaters/active','moderation.activeCheaters','Active cheaters','ShieldAlert','red',data.activeCount ?? data.active_count],
        ['/players/cheaters/inactive','moderation.inactiveCheaterDatabase','Inactive cheaters','History','violet',data.inactiveCount ?? data.inactive_count],
        ['/evidence','moderation.evidencePortal','Evidence','FileImage','amber',data.evidenceCount ?? data.evidence_count],
      ];
      for (const [path,key,label,mark,accent,count] of cards) {
        const card = link('', path, 'players-hub-card players-cheater-portal'); card.dataset.cardAccent = accent;
        card.append(icon(mark), n('h2','',ui(key,label)), n('span','players-cheater-count',fmt(count)),
          n('span','players-meta',ui(path === '/evidence' ? 'moderation.evidence' : 'moderation.recordsLabel', path === '/evidence' ? 'Evidence' : 'Records')), icon('ArrowRight'));
        grid.append(card);
      }
      const latest = panel(ui('moderation.latestCheaters','Latest cheaters'));
      latest.classList.add('players-cheater-latest');
      const entries = (data.latest ?? data.active ?? []).slice(0,20);
      if (!entries.length) latest.append(paragraph(ui('moderation.noConfirmedCheaters','No confirmed cheaters.')));
      else {
        const columns = n('div','players-cheater-columns');
        for (const chunk of [entries.slice(0,10),entries.slice(10,20)]) {
          if (!chunk.length) continue;
          const list = n('div','players-cheater-list'); list.append(...chunk.map(cheaterLatestEntry)); columns.append(list);
        }
        latest.append(columns);
      }
      ctx.body.append(grid, latest);
      const activity=n('section','players-cheater-activity'); activity.setAttribute('aria-label',ui('menu.playerActivity','Player activity')); ctx.body.append(activity); mountCheaterActivity(activity,ctx);
    });
  }
  App.registerRoute('/players/cheaters',cheaterPortal);
  async function exploiterPortal() {
    await loadView('players-exploiters',ui('moderation.exploiterTitle','Exploiters'),'/players',()=>Promise.allSettled([
      App.request('/players/exploiters/active?limit=20&offset=0'),App.request('/players/exploiters/inactive?limit=1&offset=0'),App.request('/cheaters/portal')
    ]),(ctx,result)=>{
      const [recent,historical,evidence]=result,active=recent.status==='fulfilled'?recent.value:null,inactive=historical.status==='fulfilled'?historical.value:null,portal=evidence.status==='fulfilled'?(evidence.value.portal ?? evidence.value):null;
      ctx.main.querySelector('header').append(paragraph(ui('moderation.exploiterDescription','Confirmed exploiters and their evidence.')));
      const grid=n('nav','players-cheater-portals');grid.setAttribute('aria-label',ui('generated.players.directoryPages','Player directories'));
      const cards=[['/players/exploiters/active','moderation.activeExploiters','Active exploiters','ShieldAlert','orange',active?.total],['/players/exploiters/inactive','moderation.inactiveExploiters','Inactive exploiters','History','violet',inactive?.total],['/evidence','moderation.evidencePortal','Evidence','FileImage','amber',portal?.evidenceCount ?? portal?.evidence_count]];
      for(const [path,key,label,mark,accent,count] of cards){const card=link('',path,'players-hub-card players-cheater-portal');card.dataset.cardAccent=accent;card.append(icon(mark),n('h2','',ui(key,label)),n('span','players-cheater-count',fmt(count)),n('span','players-meta',ui(path==='/evidence'?'moderation.evidence':'moderation.recordsLabel',path==='/evidence'?'Evidence':'Records')),icon('ArrowRight'));grid.append(card);}ctx.body.append(grid);
      const latest=panel(ui('moderation.activeExploiters','Active exploiters'));latest.classList.add('players-cheater-latest');
      if(!active){const status=n('div');latest.append(status);failure(status,recent.reason,exploiterPortal);}else {const entries=rows(active).slice(0,20);if(!entries.length)latest.append(paragraph(ui('moderation.noRecentActiveExploiters','No active exploiters in the last 30 days.')));else{const columns=n('div','players-cheater-columns');for(const chunk of [entries.slice(0,10),entries.slice(10,20)]){if(!chunk.length)continue;const list=n('div','players-cheater-list');list.append(...chunk.map(row=>cheaterLatestEntry(row,'exploiters')));columns.append(list);}latest.append(columns);}}ctx.body.append(latest);
      if(!inactive || !portal){const notice=n('div','players-state');notice.setAttribute('role','status');notice.append(paragraph(ui('moderation.exploiterDirectoryLoadFailed','The exploiter directory could not be loaded.')),button(ui('async.tryAgain','Try again'),exploiterPortal));ctx.body.append(notice);}
      const activity=n('section','players-cheater-activity');activity.setAttribute('aria-label',ui('menu.playerActivity','Player activity'));ctx.body.append(activity);mountCheaterActivity(activity,ctx,'/players/exploiters/activity',ui('moderation.exploiterTitle','Exploiters'));
    });
  }
  App.registerRoute('/players/exploiters',exploiterPortal);
  App.registerRoute(/^\/players\/(cheaters|exploiters)\/(active|inactive)$/,async(path,match)=>{const url=new URL(path,location.origin),type=match[1],kind=match[2],p=Math.max(1,Number(url.searchParams.get('page'))||1),query=url.searchParams.get('q')||'',view='players-'+type+'-'+kind;const ctx=begin(view,ui(type==='cheaters'?(kind==='active'?'moderation.activeCheaters':'moderation.inactiveCheaterDatabase'):(kind==='active'?'discovery.players.activeExploiters':'discovery.players.inactiveExploiters'),(kind==='active'?'Active ':'Inactive ')+type),'/players/'+type);const controls=n('div','players-controls');const search=field(ui('moderation.searchPlayerNameOrId','Search players'),query,()=>{});const go=()=>App.navigate('/players/'+type+'/'+kind+'?q='+encodeURIComponent(search.input.value.trim()));controls.append(search.label,button(ui('generated.players.search','Search'),go));ctx.body.before(controls);try{const data=await App.request((type==='cheaters'?'/cheaters/':'/players/exploiters/')+kind+'?limit=24&offset='+((p-1)*24)+(query?'&q='+encodeURIComponent(query):''));if(!ctx.current())return;ctx.body.replaceChildren();const entries=rows(data);moderationDirectoryCards(ctx.body,entries,type,kind);pager(ctx.body,p,num(data.total),entries.length,next=>App.navigate('/players/'+type+'/'+kind+'?page='+next+'&q='+encodeURIComponent(query)));}catch(error){if(ctx.current())failure(ctx.body,error,()=>App.navigate(path));}finally{if(ctx.current())ctx.body.setAttribute('aria-busy','false');}});

  function search() {
    document.dispatchEvent(new CustomEvent('discovery:native-route', { detail: { kind: 'search' } }));
  }
  App.registerRoute('/search',search);
})();
