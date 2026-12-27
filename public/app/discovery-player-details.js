// rust-exception: rung 4 browser script runs only in existing JavaScript host, Rust cannot execute the product DOM module natively per viking://resources/sop/sub/language.md
/* In-page profile and Evidence journeys reuse lib/api-client.ts and the owning player pages. */
(() => {
  'use strict';
  const U = window.DiscoveryPlayers;
  if (!U) return;
  const {App,t,ui,locale,n,num,fmt,rate,date,rows,button,link,paragraph,page,header,panel,state,failure,table,metrics,field,select,pager,privateName,displayPlayer,playerLink,matchRows,begin,loadView}=U;
  const positive = value => /^[1-9]\d*$/.test(String(value));
  const profileTabs = [['','Overview'],['matches','Match history'],['champions','Champions'],['loadouts','Loadouts'],['friends','Friends'],['relationships','Relationships'],['evidence','Evidence']];
  const profileTabKeys={"":"playerFriends.profile","matches":"generated.players.matches","champions":"common.playerChampions.title","loadouts":"generated.players.loadouts","friends":"playerFriends.title","relationships":"common.relationships.title","evidence":"moderation.evidencePortal"};
  const profileRequests = new Map();
  let championReferenceRequest;
  function championReferences() {
    if(!championReferenceRequest)championReferenceRequest=Promise.all(['/data/champion-data.json','/app/champion-titles.json?v=card-ids-1'].map(async path=>{const response=await fetch(path,{signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error('Champion reference unavailable');return response.json();})).then(([roster,titles])=>{const ids=new Map(),names=new Map();for(const[slug,row]of Object.entries(roster)){const champion={name:row.name,role:row.roles?.[0]};ids.set(Number(titles.championIds[slug]),champion);names.set(row.name.toLowerCase(),champion);}return{ids,names};}).catch(error=>{championReferenceRequest=null;throw error;});
    return championReferenceRequest;
  }
  function championIdentity(row,references) {
    const name=row.champion_name||'Champion';
    const canonical=references.names.get(name.toLowerCase())||references.ids.get(Number(row.champion_id));
    return{...row,champion_name:canonical?.name||name,role:canonical?.role||row.role};
  }
  function recordWinRate(wins,matches,explicit) {const value=num(explicit),w=num(wins),m=num(matches);return value??(w!=null&&m!=null&&m>0?w/m*100:null);}
  async function profile(id) {
    const inFlight = profileRequests.get(id);
    if (inFlight) return inFlight;
    const request = (async () => {
      let legacyError=null;
      try {
        const raw=await App.request('/players/'+id,{timeoutMs:65000}),player=raw.player??raw;
        if(!player||!positive(player.id))throw new Error('Invalid player profile');
        return{raw,player};
      } catch(error) {
        legacyError=error;
        if(Number(error?.status??error?.statusCode)!==404)throw error;
      }
      const mcts=await App.request('/players/'+id+'/mcts-profile',{timeoutMs:30000}).catch(()=>null);
      if(!mcts||String(mcts.player_id??'')!==String(id))throw legacyError;
      return{raw:{mcts},player:{id,name:mcts.name||null,mcts:true},mcts};
    })();
    profileRequests.set(id, request);
    try {
      return await request;
    } finally {
      if (profileRequests.get(id) === request) profileRequests.delete(id);
    }
  }
  function tabs(host,id,selected='',keys=null) {
    const nav=n('nav','players-subnav players-profile-tabs');nav.setAttribute('aria-label',ui('nav.players','Player sections'));
    for(const [key,label,translation] of [['','Stats','common.metrics.title'],['matches','Matches','generated.players.matches'],['loadouts','Loadouts','generated.players.loadouts'],['champions','Champion stats','common.playerChampions.title'],['friends','Friends','playerFriends.title'],['relationships','Relationships','common.relationships.title']]){
      if(keys&&!keys.includes(key))continue;
      const item=link(tr(translation,label),'/players/'+id+(key?'/'+key:''),'reference-filter'+(key===selected?' is-active':''));if(key===selected)item.setAttribute('aria-current','page');nav.append(item);
    }host.append(nav);return nav;
  }
  async function profileEvidenceTab(ctx,id,nav,selected) {
    try {const data=await App.request('/players/'+id+'/evidence',{timeoutMs:30000});if(!active(ctx))return;const reports=(data.flagEvidence||[]).filter(row=>row.origin==='player_submitted'||row.origin==='automated');if(!reports.length&&!(data.flags||[]).length&&!(data.cosmeticEvidence||[]).length)return;
      const item=link(tr('moderation.evidence','Evidence'),'/players/'+id+'/evidence','reference-filter'+(selected==='evidence'?' is-active':''));if(selected==='evidence')item.setAttribute('aria-current','page');nav.append(item);
    } catch(error) { /* A missing or inaccessible evidence record is not a positive evidence result. */ }
  }
  function timeDuration(value) {if(num(value)==null)return '—';const seconds=Math.max(0,Math.round(num(value)));return Math.floor(seconds/60)+'m '+seconds%60+'s';}
  function safeUrl(value) {if(typeof value!=='string'||!/^https?:\/\//i.test(value.trim()))return null;try{const url=new URL(value.trim());return ['http:','https:'].includes(url.protocol)?url:null;}catch{return null;}}
  function mediaUrl(value) {if(typeof value!=='string')return null;if(value.startsWith('/cheaters/evidence/'))return window.DiscoveryApi.path(value);const url=safeUrl(value);return url?url.href:null;}

  const tr = (key, fallback, variables = {}) => t(key, variables, fallback);
  const active = ctx => ctx.current() && !ctx.mctsDenied && ctx.main.isConnected && !ctx.main.inert;
  const hasUser = user => Boolean(user && Number.isSafeInteger(Number(user.id ?? user.user_id)) && Number(user.id ?? user.user_id) > 0);
  function permitted(user, kind = 'user') {
    if (!hasUser(user)) return false;
    if (kind === 'admin') return user.is_admin === true;
    if (kind === 'approved') return user.is_admin === true || user.is_approved === true;
    return true;
  }
  async function accountAction(ctx, notice, action, kind = 'user') {
    try {
      const user = await session();
      if (!active(ctx)) return;
      if (!hasUser(user)) { state(notice,tr('generated.auth.signIn','Sign in to continue.'));notice.append(link(tr('generated.auth.signIn','Sign in'),'/auth/login?redirect='+encodeURIComponent(App.currentPath()),'reference-filter'));return; }
      if (!permitted(user,kind)) { state(notice,tr('moderation.adminRequired','This action requires additional account access.'));return; }
      await action(user);
    } catch(error) { if(active(ctx)) failure(notice,error); }
  }
  function cooldownSeconds(freshness = {}) {
    const at = freshness.manual_refresh_available_at || freshness.next_refresh_at || freshness.expires_at;
    const remaining = num(freshness.manual_refresh_remaining_seconds) ?? num(freshness.remaining_seconds) ?? 0;
    const stamp = at ? Date.parse(at) : NaN;
    return Math.max(0, Number.isFinite(stamp) ? Math.ceil((stamp-Date.now())/1000) : remaining);
  }
  function profileDialog(ctx,label) {
    const dialog=n('dialog','players-profile-dialog pc-overlay-panel pc-glass'),heading=n('h2','players-section-title',label),head=n('div','players-profile-dialog-header'),content=n('div','players-state players-profile-dialog-body');
    heading.id=ctx.main.id+'-dialog-'+ctx.main.querySelectorAll('dialog').length;
    dialog.setAttribute('aria-labelledby',heading.id);content.setAttribute('role','status');
    let trigger,outside=false;
    const close=()=>{if(dialog.open)dialog.close();document.removeEventListener('discovery:view-changed',viewChanged);};
    const viewChanged=()=>{if(!active(ctx))close();};
    const dismiss=button(tr('generated.components.close','Close'),close);dismiss.autofocus=true;dismiss.classList.replace('reference-filter','pc-btn-ghost');
    head.append(heading,dismiss);dialog.append(head,content);ctx.main.append(dialog);
    const beyond=event=>{const box=dialog.getBoundingClientRect();return event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom;};
    dialog.addEventListener('pointerdown',event=>{outside=event.target===dialog&&beyond(event);});
    dialog.addEventListener('click',event=>{if((outside&&event.target===dialog&&beyond(event))||event.target.closest('a[href]'))close();outside=false;});
    dialog.addEventListener('close',()=>{document.removeEventListener('discovery:view-changed',viewChanged);if(active(ctx)&&trigger?.isConnected&&!trigger.disabled)trigger.focus({preventScroll:true});});
    return{content,close,open(source,title=label){if(!active(ctx))return;trigger=source;heading.textContent=title;if(!dialog.open){dialog.showModal();document.addEventListener('discovery:view-changed',viewChanged);}}};
  }
  function profileActionMenu(ctx,details,controls) {
    const summary=details.querySelector('summary'),topLayer=typeof controls.showPopover==='function';
    if(topLayer){controls.popover='auto';controls.style.position='fixed';}
    function position(){
      if(!details.open)return;
      const anchor=summary.getBoundingClientRect(),width=controls.getBoundingClientRect().width,gap=8;
      if(anchor.bottom<0||anchor.top>innerHeight){details.open=false;return;}
      const below=innerHeight-anchor.bottom-gap,above=anchor.top-gap,up=below<Math.min(controls.scrollHeight,240)&&above>below;
      controls.style.left=(Math.max(gap,Math.min(anchor.right-width,innerWidth-width-gap))-(topLayer?0:anchor.left))+'px';
      controls.style.right='auto';
      controls.style.maxHeight=Math.max(0,up?above:below)+'px';
      controls.style.top=topLayer?(up?Math.max(gap,anchor.top-controls.getBoundingClientRect().height-6):anchor.bottom+6)+'px':up?'auto':'calc(100% + 6px)';
      controls.style.bottom=topLayer?'auto':up?'calc(100% + 6px)':'auto';
    }
    const outside=event=>{if(!details.contains(event.target))details.open=false;};
    const escape=event=>{if(event.key==='Escape'){details.open=false;summary.focus();event.preventDefault();}};
    const viewChanged=()=>{if(!active(ctx)){details.open=false;listen(false);}};
    function listen(open){for(const[target,type,handler,capture]of [[document,'pointerdown',outside,false],[document,'keydown',escape,false],[document,'discovery:view-changed',viewChanged,false],[window,'resize',position,false],[window,'scroll',position,true]])target[open?'addEventListener':'removeEventListener'](type,handler,capture);}
    details.addEventListener('toggle',()=>{listen(details.open);if(details.open){if(topLayer&&!controls.matches(':popover-open'))controls.showPopover();position();}else if(topLayer&&controls.matches(':popover-open'))controls.hidePopover();});
    if(topLayer)controls.addEventListener('toggle',event=>{if(event.newState==='closed'&&details.open)details.open=false;});
    controls.addEventListener('click',event=>{if(event.target.closest('button'))details.open=false;},{capture:true});
  }
  function refreshControl(ctx, host, label, endpoint, freshness, after, timeoutMs=65000, feedback=null) {
    const notice=feedback?.content||n('div','players-state');notice.setAttribute('role','status');
    let working=false,until=Date.now()+cooldownSeconds(freshness)*1000;
    const control=button(label,async()=>{
      if(working||Date.now()<until)return;
      if(feedback){feedback.open(control);state(notice,tr('generated.players.loading','Loading…'));}
      working=true;control.disabled=true;
      await accountAction(ctx,notice,async()=>{
        const data=await App.request(endpoint,{method:'POST',timeoutMs,retries:0});
        if(!active(ctx))return;
        const next=data.freshness ?? data.refreshQuota ?? data.profileRefresh ?? {};
        until=Date.now()+cooldownSeconds(next)*1000;
        if(data.refresh_error||data.profileRefresh?.error||data.historyRefresh?.error||data.championStatsRefresh?.error)notice.replaceChildren(paragraph(data.refresh_error||data.profileRefresh?.error||data.historyRefresh?.error||data.championStatsRefresh?.error));
        await after(data);
      });
      working=false;sync();
    });
    function sync(){const seconds=Math.max(0,Math.ceil((until-Date.now())/1000));control.disabled=working||seconds>0;control.textContent=seconds?tr('generated.players.refreshInValue1','Refresh in {value1}',{value1:fmt(seconds)+'s'}):label;}
    sync();if(until>Date.now())setTimeout(()=>{if(active(ctx))sync();},Math.min(2147483647,until-Date.now()+20));
    host.append(control);if(!feedback)host.append(notice);return control;
  }
  function historyControl(ctx,id) {
    const details=n('details','players-section');details.append(n('summary','players-inline-link',tr('common.nameHistory.history','Name history')));const output=n('div');details.append(output);ctx.body.append(details);
    if(mctsMode()){output.append(paragraph(previewUnavailable('history')));return;}
    let pageNumber=1,working=false,started=false,entries=[];
    async function load(){if(working)return;working=true;state(output,tr('common.nameHistory.loading','Loading name history…'));try{const data=rows(await App.request('/player-ext/name-history/'+id+'?page='+pageNumber+'&perPage=20'));if(!active(ctx))return;entries.push(...data);output.replaceChildren();table(output,[tr('generated.champions.name',ui('generated.champions.name','Name')),tr('generated.players.firstObserved','Observed from'),tr('generated.players.lastObserved','Last seen')],entries.map(row=>[row.name,date(row.used_from),date(row.used_to)]),tr('common.nameHistory.title','Name history'));if(data.length===20)output.append(button(tr('common.nameHistory.more','Show more'),()=>{pageNumber++;void load();}));}catch(error){if(active(ctx))failure(output,error,load);}finally{working=false;}}
    details.addEventListener('toggle',()=>{if(details.open&&!started){started=true;void load();}});
  }
  const reportActions = {
    suspicious:['moderation.reportSuspicious','Report suspicious',[['boosted_by_cheater','moderation.boostedByCheater','Boosted by cheater'],['aim_hacks','moderation.aimHacks','Aim hacks'],['wall_hacks','moderation.wallHacks','Wall hacks'],['speed_hacks_no_cooldown','moderation.speedHacksNoCooldown','Speed hacks / no cooldown'],['afk_win_trade','moderation.afkWinTrade','AFK / Wintrade'],['other','moderation.other','Other']]],
    weirdo:['moderation.voteWeirdo','Vote Weirdo',[['unexpected_loadout','moderation.unexpectedLoadout','Unexpected loadout'],['wild_strategy','moderation.wildStrategy','Wild strategy'],['memorable_personality','moderation.memorablePersonality','Memorable personality'],['other','moderation.other','Other']]],
    hall_of_fame:['moderation.hallOfFameVote','Vote Hall of Fame',[['exceptional_teammate','moderation.exceptionalTeammate','Exceptional teammate'],['elite_gameplay','moderation.eliteGameplay','Elite gameplay'],['great_sportsmanship','moderation.greatSportsmanship','Great sportsmanship'],['other','moderation.other','Other']]],
    cheater:['moderation.flagCheater','Flag cheater',[['verified_evidence','moderation.verifiedCheatingEvidence','Verified evidence'],['account_review','moderation.accountReview','Account review'],['other','moderation.other','Other']]],
    exploiter:['moderation.flagExploiter','Flag exploiter',[['verified_exploit_evidence','moderation.verifiedCheatingEvidence','Verified evidence'],['account_review','moderation.accountReview','Account review'],['other','moderation.other','Other']]],
    dropper:['moderation.voteDropper','Vote Dropper',[]],afk_wintrade:['moderation.voteAfkWintrade','Vote AFK / Wintrade',[]]
  };
  function reportBody(type,reason,custom='') {
    const action=reportActions[type];if(!action)throw new Error('Invalid report action');
    if(action[2].length&&(!action[2].some(row=>row[0]===reason)||(reason==='other'&&!custom.trim())))throw new Error(tr('moderation.selectReason','Select a reason.'));
    return{type,...(action[2].length?{reason:reason==='other'?custom.trim():reason}:{})};
  }
  function reportEditor(ctx,id,type,host,isPrivate=false,onClose=()=>host.replaceChildren()) {
    const action=reportActions[type],form=n('form','players-form'),notice=n('div','players-state');notice.setAttribute('role','status');let reason='';
    if(!host.closest('dialog'))form.append(n('h2','players-section-title',tr(action[0],action[1])));
    const custom=field(tr('moderation.other','Other'),'',()=>{},'text');custom.label.hidden=true;
    if(action[2].length)form.append(select(tr('generated.components.reason','Reason'),[['',tr('moderation.selectReason','Select a reason')],...action[2].map(([value,key,fallback])=>[value,tr(key,fallback)])],reason,value=>{reason=value;custom.label.hidden=value!=='other';}));
    const submit=button(tr(action[0],action[1]),()=>{});submit.type='submit';form.append(custom.label,notice,submit,button(tr('generated.components.close','Close'),onClose));host.replaceChildren(form);
    form.addEventListener('submit',async event=>{event.preventDefault();let body;try{body=reportBody(type,reason,custom.input.value);}catch(error){notice.replaceChildren(paragraph(error.message));return;}if(submit.disabled)return;submit.disabled=true;await accountAction(ctx,notice,async()=>{await App.request((isPrivate?'/player-ext/private/':'/players/')+id+'/report',{method:'POST',body,retries:0});if(!active(ctx))return;profileRequests.delete(id);notice.replaceChildren(paragraph(tr('moderation.voteRecorded','Your report was recorded.')));},type==='exploiter'?'admin':type==='cheater'?'approved':'user');submit.disabled=false;});
  }
  async function relationEditor(ctx,id,host,onClose=()=>host.replaceChildren()) {
    const notice=n('div','players-state');host.replaceChildren(notice);
    await accountAction(ctx,notice,async()=>{
      const existing=n('div'),form=n('form','players-form'),search=field(tr('moderation.searchLinkedAccount','Search linked account'),'',()=>{selected=null;sequence++;results.replaceChildren();}),results=n('div','players-inline-list');let selected=null,role='',sequence=0;search.input.maxLength=100;
      const reload=async()=>{const data=rows(await App.request('/players/'+id+'/alt-account-relations/mine'));if(!active(ctx))return;existing.replaceChildren();for(const row of data){const other=String(row.main_player_id)===id?row.alt_player_id:row.main_player_id,entry=n('div','players-controls');entry.append(playerLink({id:row.main_player_id,name:row.main_player_name},'/players/'+row.main_player_id),n('span','','→'),playerLink({id:row.alt_player_id,name:row.alt_player_name},'/players/'+row.alt_player_id));const remove=button(tr('moderation.clearAltAccountTag','Remove my relation'),async()=>{if(remove.disabled)return;remove.disabled=true;await accountAction(ctx,notice,async()=>{await App.request('/players/'+id+'/alt-account-relations/'+other,{method:'DELETE',retries:0});await reload();});remove.disabled=false;});entry.append(remove);existing.append(entry);}};
      form.append(search.label,results,select(tr('moderation.altRelationTitle','Account relationship'),[['',tr('moderation.altRelationSelectionRequired','Choose a relationship')],['main',tr('moderation.selectedIsMain','Selected is main')],['alt',tr('moderation.selectedIsAlt','Alt account')]],role,value=>role=value));
      const searchButton=button(tr('generated.players.search','Search'),async()=>{const query=search.input.value.trim(),seq=++sequence;if(query.length<2)return;try{const data=rows(await App.request('/players/search?q='+encodeURIComponent(query)));if(!active(ctx)||seq!==sequence||search.input.value.trim()!==query)return;results.replaceChildren(...data.filter(row=>String(row.id)!==id).slice(0,8).map(row=>{const choice=button('',()=>{selected=row;search.input.value=displayPlayer(row);results.replaceChildren();}),name=n('span','',displayPlayer(row));window.DiscoveryPlayerName?.prepare(name,displayPlayer(row),row);choice.append(name,document.createTextNode(' · '+row.id));return choice;}));}catch(error){if(active(ctx)&&seq===sequence)failure(results,error);}});form.prepend(searchButton);
      const save=button(tr('moderation.voteAltAccount','Save account relationship'),()=>{});save.type='submit';form.append(save,notice,button(tr('generated.components.close','Close'),onClose));host.replaceChildren(existing,form);await reload();
      form.addEventListener('submit',async event=>{event.preventDefault();if(!selected||String(selected.id)===id||!['main','alt'].includes(role)){notice.replaceChildren(paragraph(tr('moderation.altRelationSelectionRequired','Select another player and their role.')));return;}if(save.disabled)return;save.disabled=true;await accountAction(ctx,notice,async()=>{await App.request('/players/'+id+'/alt-account-relations',{method:'POST',body:{otherPlayerId:selected.id,otherRole:role},retries:0});await reload();if(active(ctx))notice.replaceChildren(paragraph(tr('moderation.voteRecorded','Your relation was recorded.')));});save.disabled=false;});
    });
  }
  async function playerActions(ctx,id,player,isPrivate=false) {
    const details=n('details','players-section'),controls=n('div','players-controls pc-overlay-panel pc-glass-subtle pc-card-flush pc-overlay-menu'),dialog=profileDialog(ctx,tr('generated.players.actions','Actions')),editor=dialog.content;details.append(n('summary','players-inline-link',tr('generated.players.actions','Actions')),controls);ctx.body.append(details);profileActionMenu(ctx,details,controls);
    if(mctsMode()){controls.append(paragraph(previewUnavailable('actions')));return;}
    const actionButton=(label,action)=>{const control=button(label,action);control.classList.replace('reference-filter','pc-btn-ghost');return control;};
    let user;try{user=await session();}catch(error){if(active(ctx))failure(controls,error);return;}if(!active(ctx))return;
    const types=isPrivate?['suspicious']:['suspicious','weirdo','hall_of_fame','dropper','afk_wintrade'];if(permitted(user,'approved'))types.push('cheater');if(!isPrivate&&permitted(user,'admin'))types.push('exploiter');
    for(const type of types){const [key,fallback]=reportActions[type];controls.append(actionButton(tr(key,fallback),()=>{if(type==='suspicious'&&!isPrivate){App.navigate('/evidence/submit?playerId='+id);return;}dialog.open(details.querySelector('summary'),tr(key,fallback));reportEditor(ctx,id,type,editor,isPrivate,dialog.close);}));}
    if(!isPrivate)controls.append(actionButton(tr('moderation.voteAltAccount','Account relationships'),()=>{dialog.open(details.querySelector('summary'),tr('moderation.voteAltAccount','Account relationships'));void relationEditor(ctx,id,editor,dialog.close);}));
    if(!isPrivate&&permitted(user,'admin'))for(const[tag,present,key,fallback]of [['cheater',player.cheater,'moderation.clearCheaterTag','Clear cheater tag'],['exploiter',player.exploiter,'moderation.clearExploiterTag','Clear exploiter tag'],['suspicious',num(player.sus_count)>0,'moderation.clearSuspiciousTag','Clear suspicious tag'],['dropper',player.dropper,'moderation.clearDropperTag','Clear Dropper tag'],['afk_wintrade',player.afk_wintrade,'moderation.clearAfkWintradeTag','Clear AFK / Wintrade tag'],['alt_account',player.alt_account,'moderation.clearAltAccountTag','Clear alt-account tag']])if(present){const clear=actionButton(tr(key,fallback),async()=>{if(clear.disabled||!window.confirm(tr('moderation.confirmClearModerationTag','Clear this moderation tag?')))return;clear.disabled=true;dialog.open(details.querySelector('summary'),tr(key,fallback));await accountAction(ctx,editor,async()=>{await App.request('/players/'+id+'/clear-tag',{method:'POST',body:{tag},retries:0,timeoutMs:15000});profileRequests.delete(id);if(active(ctx))App.navigate('/players/'+id);},'admin');clear.disabled=false;});controls.append(clear);}
  }

  let loadingFrameManifest;
  function avatarPath(player) {
    const id=Number(player.avatar_id);if(!Number.isSafeInteger(id)||id<=0||id>9999999999)return null;
    try{const url=new URL(player.avatar_url);if(url.origin!=='https://hirez-api.onrender.com'||url.pathname!=='/paladins/avatar/'+id||url.username||url.password||url.search||url.hash)return null;}catch{return null;}return'/player-avatars/'+id+'.png';
  }
  window.DiscoveryPlayerAvatarPath = avatarPath;
  function frameKey(value){return String(value||'').replace(/<[^>]*>/g,' ').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('en-US').replace(/&/g,' and ').replace(/\bloading\s+frame\b/g,' ').replace(/\bframe\b/g,' ').replace(/[^a-z0-9]+/g,'');}
  async function identityArt(ctx,host,player,verifiedAvatarId=null) {
    const defaultAvatar='/images/icons/Avatar_Default_Icon.avif',avatar=/^[1-9]\d{0,9}$/.test(String(verifiedAvatarId))?'/player-avatars/'+verifiedAvatarId+'.png':avatarPath(player)||defaultAvatar;
    if(!loadingFrameManifest)loadingFrameManifest=fetch('/images/loading-frames/manifest.json',{signal:AbortSignal.timeout(10000)}).then(response=>{if(!response.ok)throw Error('Frame manifest unavailable');return response.json();}).catch(error=>{loadingFrameManifest=null;throw error;});
    let frame;try{const manifest=await loadingFrameManifest,key=frameKey(player.loading_frame||'Default Ally Team');frame=manifest.frames.find(row=>[row.name,...row.aliases].some(alias=>frameKey(alias)===key))||manifest.frames.find(row=>row.name==='Default Ally Team');}catch{}
    if(!active(ctx))return;
    if(!frame){const image=n('img','search-result-avatar');image.src=avatar;image.alt=tr('generated.players.value1SPaladinsAvatar',"{value1}'s Paladins avatar",{value1:player.name});image.addEventListener('error',()=>{image.src=defaultAvatar;},{once:true});host.prepend(image);return;}
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 83.2 112');svg.setAttribute('width','83.2');svg.setAttribute('height','112');svg.setAttribute('role','img');svg.setAttribute('aria-label',tr('generated.players.value1SPaladinsAvatar',"{value1}'s Paladins avatar",{value1:player.name})+' · '+frame.name);
    const portrait=document.createElementNS(svg.namespaceURI,'image');portrait.setAttribute('href',avatar);portrait.setAttribute('x','17.472');portrait.setAttribute('y','20.16');portrait.setAttribute('width','48.256');portrait.setAttribute('height','75.04');portrait.setAttribute('preserveAspectRatio','xMidYMid slice');portrait.addEventListener('error',()=>portrait.setAttribute('href',defaultAvatar),{once:true});const border=document.createElementNS(svg.namespaceURI,'image');border.setAttribute('href',frame.preferredFormat==='webp'?frame.assets.webp:frame.assets.png);border.setAttribute('width','83.2');border.setAttribute('height','112');border.addEventListener('error',()=>border.setAttribute('href',frame.assets.png),{once:true});svg.append(portrait,border);host.prepend(svg);
  }

  async function profileControls(ctx,id,raw,player) {
    const identity=n('section','players-panel players-profile-hero'),person=n('div','players-profile-person'),art=n('div','players-profile-art'),copy=n('div','players-profile-copy'),toolbar=n('div','players-controls players-profile-toolbar');const nameLine=n('div','players-profile-name-line');nameLine.append(ctx.main.querySelector('h1'));const platform=String(player.platform||'').toLowerCase().replace(/[\s_-]+/g,'');const platformFile=platform.includes('steam')?'Steam':platform.includes('epic')?'Epic_Games':platform.includes('playstation')||['psn','ps4','ps5'].includes(platform)?'PlayStation':platform.includes('xbox')?'Xbox':platform.includes('hirez')||platform==='pc'?'HiRez_PC':null;if(platformFile){const icon=n('img','players-profile-platform');icon.src='/images/icons/platform/Platform_'+platformFile+'.avif';icon.alt=player.platform;nameLine.prepend(icon);}copy.append(nameLine);void identityArt(ctx,art,player,mctsMode()?player.avatar_id:null);if(player.title)copy.append(profileTitle(player.title));if(player.personal_status_message)copy.append(paragraph(player.personal_status_message));if(player.loading_frame)copy.append(paragraph(player.loading_frame));person.append(art,copy);identity.append(person,toolbar);
    const status=raw.presence,statusKeys=['offline','lobby','selection','match','online','unknown'];const presence=n('span','players-meta',status?tr('common.playerPresence.'+(statusKeys[status.status]||'unknown'),status.status_string||'Unknown'):tr('common.playerPresence.unavailable','Presence unavailable'));presence.title=raw.statusRefresh?.error||'';presence.setAttribute('role','status');toolbar.append(presence);
    if(mctsMode()){
      const meta=[tr('mctsProfile.playerId','Player #{value1}',{value1:id})];
      if(player.level!=null)meta.push(tr('generated.players.level','Level')+' '+fmt(player.level));
      if(player.region)meta.push(player.region);
      if(player.platform)meta.push(player.platform);
      if(player.kbm_tier!=null)nameLine.append(profileRankBadge(player));
      if(Number.isFinite(Date.parse(raw.observed_at)))meta.push(tr('common.playerChampions.updated','Updated')+' '+date(raw.observed_at));
      copy.append(n('span','players-meta',meta.join(' · ')));
    }
    const currentFeedback=profileDialog(ctx,tr('generated.players.current','Current')),notice=currentFeedback.content;const current=button(tr('generated.players.current','Current'),async()=>{if(current.disabled)return;currentFeedback.open(current);current.disabled=true;state(notice,tr('generated.players.loading','Loading…'));try{const data=await App.request('/live/players/'+id+'?refresh=true',{timeoutMs:60000});if(!active(ctx))return;notice.replaceChildren();if(data.error)notice.append(paragraph(data.error));else if(data.pending)notice.append(paragraph(tr('generated.players.loading','Loading…')));else if(!data.match)notice.append(paragraph(tr('generated.players.notInALiveMatch','Not in a live match')));else{notice.append(link(tr('generated.players.matchValue1','Match {value1}',{value1:data.match.match_id}),'/matches/'+data.match.match_id),paragraph([data.match.map,data.match.status].filter(Boolean).join(' · ')));table(notice,[tr('generated.players.player','Player'),tr('generated.players.team','Team'),tr('generated.players.champion',ui('generated.players.champion','Champion')),tr('generated.players.level','Level'),tr('generated.players.rating','ELO')],(data.players||[]).map(row=>[positive(row.player_id)?playerLink({id:row.player_id,name:row.player_name||ui('generated.players.player','Player')+' '+row.player_id},'/players/'+row.player_id):row.player_name||tr('generated.players.privateAccount','Private account'),fmt(row.task_force),row.champion_name||'—',fmt(row.profile_level??row.account_level),fmt(row.queue_elo)]));}}catch(error){if(active(ctx))failure(notice,error);}finally{current.disabled=false;}});current.dataset.profileCurrent='';toolbar.append(current);
    if(mctsMode()){
      current.disabled=true;
      const refresh=button(tr('generated.players.refresh','Refresh'),()=>{if(active(ctx))void showProfile(ctx.mctsPath,[null,id,ctx.mctsChild]);});
      refresh.dataset.profileRefresh='';
      toolbar.append(refresh);
    }else{
      const refreshFeedback=profileDialog(ctx,tr('generated.players.refresh','Refresh'));const profileRefreshButton=refreshControl(ctx,toolbar,tr('generated.players.refresh','Refresh'),'/players/'+id+'/refresh',raw.refreshQuota?.remaining===0?raw.refreshQuota:{},async()=>{profileRequests.delete(id);if(active(ctx))await showProfile('/players/'+id,[null,id,'']);},65000,refreshFeedback);profileRefreshButton.dataset.profileRefresh='';
    }
    ctx.body.append(identity,n('div','players-profile-notice'));historyControl(ctx,id);await playerActions(ctx,id,player);
  }


  function friendPlatformIcon(platform) {
    const key=String(platform||'').toLowerCase().replace(/[\s_-]+/g,''),name=key.includes('steam')?'Steam':key.includes('epic')?'Epic_Games':key.includes('playstation')||['psn','ps4','ps5'].includes(key)?'PlayStation':key.includes('xbox')?'Xbox':key.includes('hirez')||key==='pc'?'HiRez_PC':null;
    if(!name)return null;const img=n('img','players-friend-platform');img.src='/images/icons/platform/Platform_'+name+'.avif';img.alt=String(platform);return img;
  }
  async function friendsView(ctx,id,url) {
    const kind=url.searchParams.get('relationship')==='Blocked'?'Blocked':'Friend',controls=n('div','players-profile-segment');
    controls.append(n('span','players-meta',tr('playerFriends.title','Friends')));
    for(const [value,label] of [['Friend',tr('playerFriends.title','Friends')],['Blocked',tr('playerFriends.blocked','Blocked')]]){const b=button(label,()=>App.navigate('/players/'+id+'/friends?relationship='+value));b.classList.toggle('is-active',kind===value);b.setAttribute('aria-pressed',String(kind===value));controls.append(b);}ctx.body.append(controls);
    let data;try{data=await App.request('/players/'+id+'/friends?refresh=true',{timeoutMs:30000});}catch(error){if(error.code!=='REMOTE_LOOKUP_NOT_AVAILABLE')throw error;data=await App.request('/players/'+id+'/friends',{timeoutMs:30000});}
    if(!active(ctx))return;if(!Array.isArray(data.friends)||!['ready','private','unavailable'].includes(data.status))throw Error('Invalid friends response');
    const section=panel();section.classList.add('players-friends-panel');ctx.body.append(section);
    if(data.status==='private'){section.append(paragraph(tr('playerFriends.private','This friend list is private.')));return;}
    if(data.status==='unavailable'){state(section,tr('playerFriends.title','Friends')+': '+(data.refresh_error||ui('discovery.players.friendsUnavailable','No saved friends list is available.')),()=>App.navigate('/players/'+id+'/friends?relationship='+kind));return;}

    const entries=data.friends.filter(row=>row.status===kind);if(!entries.length){section.append(paragraph(tr(kind==='Blocked'?'playerFriends.blockedEmpty':'playerFriends.empty',kind==='Blocked'?'No blocked players.':'No friends.')));return;}
    const grid = n('ul', 'players-friends-grid');
    const names = [];
    for (const row of entries) {
      const item = n('li');
      const anchor = link('', '/players/' + row.id, 'players-friends-entry');
      const identity = n('span', 'players-friend-identity', row.name || String(row.id));
      const platform = friendPlatformIcon(row.platform);
      if (platform) anchor.append(platform);
      anchor.append(identity);
      item.append(anchor);
      grid.append(item);
      if (row.moderation) names.push([identity, row]);
    }
    section.append(grid);
    for (const [identity, row] of names) {
      window.DiscoveryPlayerName?.mountStored?.(identity, identity.textContent, row.id, row.moderation, true);
    }
  }
  function masteryLevel(xp) {const value=Math.max(0,num(xp)??0);return value>=25500000?50+Math.floor((value-25500000)/1000000):Math.floor((Math.sqrt(1+value/2500)-1)/2);}
  function sortChampions(entries,key,direction) {
    if(mctsMode()){
      const compare=(a,b)=>String(a).localeCompare(String(b),locale(),{numeric:true});
      const value=row=>key==='champion'?row.champion_name:key==='queue'?privateQueueName(row):key==='matches'?row.games:row[key];
      return [...entries].sort((a,b)=>{
        const left=value(a),right=value(b);
        if((left==null)!==(right==null))return left==null?1:-1;
        const delta=typeof left==='string'?compare(left,right):left-right;
        return direction*delta||compare(a.champion_name,b.champion_name)||a.queue_id-b.queue_id;
      });
    }
    const value=row=>key==='level'?masteryLevel(row.xp):key==='winRate'?num(row.win_rate)??-1:key==='rating'?num(row.rating)??-1:key==='xp'?num(row.xp)??0:num(row.matches_played)??0;return [...entries].sort((a,b)=>direction*(value(a)-value(b))||(key==='level'?direction*((num(a.xp)??0)-(num(b.xp)??0)):0)||a.champion_name.localeCompare(b.champion_name,locale()));
  }
  function trendValue(total,metric) {if(!total)return null;if(metric==='winRate')return total.matches>0?100*total.wins/total.matches:null;const count=num(total.samples?.[metric])??0;return count>0?(num(total.sums?.[metric])??0)/count:null;}
  function openingTotals(total,buckets) {const result={...total,sums:{...total.sums},samples:{...total.samples}};for(const bucket of buckets.filter(row=>row.championId===total.championId)){result.matches-=bucket.matches;result.wins-=bucket.wins;for(const key of Object.keys(bucket.samples)){result.sums[key]=(result.sums[key]??0)-(bucket.sums[key]??0);result.samples[key]=Math.max(0,(result.samples[key]??0)-bucket.samples[key]);}}return result;}
  const trendDay=86400000;
  function trendQueues(source) {
    const common=[['486',tr('stats.scope.ranked','Ranked Siege')],['424',tr('stats.performance.siege','Siege')],['452',tr('stats.performance.onslaught','Onslaught')],['469',tr('stats.scope.teamDeathmatch','Team Deathmatch')]];
    if(!source)return common;
    return source.queues.map(queue=>common.find(([id])=>Number(id)===queue)||[String(queue),privateQueueName({queue_id:queue})]);
  }
  // Each result uses only observations that carry every counter required by this metric.
  function mctsTrendValue(entries,metric) {
    let samples=0,wins=0,kills=0,deaths=0,assists=0,seconds=0,amount=0;
    for(const row of entries){
      if(metric==='winRate'){
        if(typeof row.win!=='boolean')continue;
        if(row.win)wins++;
      }else if(metric==='kda'){
        if(![row.kills,row.deaths,row.assists].every(Number.isFinite))continue;
        kills+=row.kills;deaths+=row.deaths;assists+=row.assists;
      }else{
        const duration=row.duration_seconds;
        if(!(duration>0))continue;
        const counter=metric==='kpm'?row.kills:metric==='deaths_per_minute'?row.deaths:null;
        const perMinute=row[metric==='gpm'?'cpm':metric];
        if(Number.isFinite(counter))amount+=counter*60;
        else if(Number.isFinite(perMinute))amount+=perMinute*duration;
        else continue;
        seconds+=duration;
      }
      samples++;
    }
    const value=!samples?null:metric==='winRate'?100*wins/samples:metric==='kda'?mctsKda(kills,deaths,assists):amount/seconds;
    return {value,samples};
  }
  async function mctsTrendSource(ctx,id) {
    const history=await mctsRecent(ctx,id);
    const now=Date.now(),today=Math.floor(now/trendDay)*trendDay;
    const entries=history.filter(row=>!row.dodged&&row.stats_kept!==false&&row.time>=today-29*trendDay&&row.time<=now);
    const queues=[...new Set(entries.map(row=>row.queue_id))];
    const metrics=['winRate','kda','dpm','hpm','shpm','spm','gpm','kpm','deaths_per_minute']
      .filter(key=>mctsTrendValue(entries,key).samples>0);
    const options=queues.includes(424)?[424,...queues.filter(key=>key!==424)]:queues;
    for(const queue of options){
      const current=entries.filter(row=>row.queue_id===queue);
      const metric=metrics.find(key=>mctsTrendValue(current,key).value!=null);
      if(metric)return {entries,today,queues,metrics,queue,metric};
    }
    return {entries,today,queues,metrics,queue:queues[0],metric:metrics[0]};
  }
  function mctsTrendWindow(source,queue,days) {
    const start=source.today-(days-1)*trendDay;
    const observations=source.entries.filter(row=>row.queue_id===queue&&row.time>=start);
    return {days,start,observations,coverage:{availableFrom:observations.at(-1)?.entry_datetime}};
  }
  function mctsTrendSeries(data,ids,metric,mode) {
    const byDay=Array.from({length:data.days},()=>[]);
    for(const row of data.observations)byDay[Math.floor((row.time-data.start)/trendDay)].push(row);
    const cumulative=[];
    return byDay.map((bucket,index)=>{
      cumulative.push(...bucket);
      const rows=mode==='cumulative'?cumulative:bucket;
      const point={date:new Date(data.start+index*trendDay).toISOString().slice(0,10)};
      for(const id of ids)point[id]=mctsTrendValue(id===0?rows:rows.filter(row=>row.champion_id===id),metric).value;
      return point;
    });
  }
  function trendDetails(target,data,ids,name,metric) {
    const format=value=>metric==='winRate'?rate(value):fmt(value);
    const labels=[tr('playerTrends.champions',ui('generated.players.champion','Champion')),tr('playerTrends.current','Current')];
    if(!data.observations)labels.push(tr('playerTrends.change','Change'),tr('playerTrends.global','Global'));
    labels.push(tr('playerTrends.samples','Samples'));
    table(target,labels,ids.map(id=>{
      if(data.observations){
        const entries=id===0?data.observations:data.observations.filter(row=>row.champion_id===id);
        const {value,samples}=mctsTrendValue(entries,metric);
        return [name(id),format(value),fmt(samples)];
      }
      const total=data.totals.find(row=>row.championId===id),now=trendValue(total,metric);
      const before=total?trendValue(openingTotals(total,data.buckets),metric):null;
      const global=trendValue(data.globalTotals.find(row=>row.championId===id),metric);
      return [name(id),format(now),now==null||before==null?'—':fmt(now-before),format(global),fmt(metric==='winRate'?total?.matches:total?.samples?.[metric])];
    }));
  }
  function trendSeries(data,ids,metric,mode) {
    if(data.observations)return mctsTrendSeries(data,ids,metric,mode);
    const totals=new Map(ids.map(id=>[id,openingTotals(data.totals.find(row=>row.championId===id)||{championId:id,matches:0,wins:0,sums:{},samples:{}},data.buckets)])),ratings=new Map(data.totals.filter(row=>row.openingElo!=null).map(row=>[row.championId,row.openingElo]));return Array.from({length:data.days},(_,index)=>{const day=new Date(Date.parse(data.from)+index*86400000).toISOString().slice(0,10),point={date:day};for(const id of ids){const bucket=data.buckets.find(row=>row.championId===id&&row.date===day),total=totals.get(id);if(bucket){total.matches+=bucket.matches;total.wins+=bucket.wins;for(const key of Object.keys(bucket.samples)){total.sums[key]=(total.sums[key]??0)+(bucket.sums[key]??0);total.samples[key]=(total.samples[key]??0)+bucket.samples[key];}if(bucket.elo!=null)ratings.set(id,bucket.elo);}point[id]=metric==='elo'?ratings.get(id)??null:trendValue(mode==='cumulative'?total:bucket,metric);}return point;});}
  function trendPlot(host,series,ids,name,metric) {
    const values=series.flatMap(point=>ids.map(id=>point[id])).filter(value=>num(value)!=null);if(!values.length)return;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 720 240');svg.setAttribute('width','100%');svg.setAttribute('role','img');svg.setAttribute('aria-label',tr('playerTrends.title','Player trends'));
    const low=Math.min(...values),high=Math.max(...values),span=high-low||1;const y=value=>205-(value-low)/span*180;const x=index=>50+index*650/Math.max(1,series.length-1);const colors=['var(--accent)','var(--gold)','var(--lavender)','var(--blue)','var(--text)'];
    ids.forEach((id,index)=>{let segment=[];const flush=()=>{if(!segment.length)return;const line=document.createElementNS(svg.namespaceURI,'polyline');line.setAttribute('points',segment.join(' '));line.setAttribute('fill','none');line.setAttribute('stroke',colors[index%colors.length]);line.setAttribute('stroke-width','2');line.setAttribute('pointer-events','none');svg.append(line);segment=[];};series.forEach((point,i)=>{if(num(point[id])==null){flush();return;}segment.push(x(i)+','+y(point[id]));const dot=document.createElementNS(svg.namespaceURI,'circle');dot.setAttribute('cx',x(i));dot.setAttribute('cy',y(point[id]));dot.setAttribute('r','3');dot.setAttribute('fill',colors[index%colors.length]);const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=name(id)+' · '+point.date+' · '+(metric==='winRate'?rate(point[id]):fmt(point[id]));dot.append(title);
      if(!point.href){svg.append(dot);return;}
      svg.setAttribute('role','group');
      const anchor=document.createElementNS(svg.namespaceURI,'a');
      anchor.setAttribute('href',point.href);anchor.setAttribute('aria-label',title.textContent);
      anchor.addEventListener('click',event=>{if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey){event.preventDefault();App.navigate(point.href);}});
      dot.setAttribute('r','5');anchor.append(dot);svg.append(anchor);
    });flush();});
    for(const value of new Set([low,high])){const text=document.createElementNS(svg.namespaceURI,'text');text.setAttribute('x','2');text.setAttribute('y',y(value));text.setAttribute('fill','var(--secondary)');text.setAttribute('font-size','12');text.textContent=fmt(value);svg.append(text);}host.append(svg);
  }
  function trendsControl(ctx,id,isChampions=false) {
    const details=n('details','players-section');details.append(n('summary','players-inline-link',tr(isChampions?'playerTrends.championTitle':'playerTrends.title',isChampions?'Champion trends':'Player trends')));const controls=n('div','players-controls'),output=n('div'),selection=n('div','players-inline-list');details.append(controls,selection,output);ctx.body.append(details);let ready=false,days=30,queue=486,metric='elo',mode='daily',selected=[],sequence=0,controller;
    const labels={elo:['playerTrends.elo','ELO'],winRate:['common.metrics.winRate','Win rate'],dpm:['common.metrics.dpm','Damage / min'],wpm:['common.metrics.wpm','Weapon / min'],apm:['common.metrics.apm','Ability / min'],hpm:['common.metrics.hpm','Healing / min'],shpm:['common.metrics.shpm','Self healing / min'],spm:['common.metrics.spm','Shielding / min'],gpm:['common.metrics.gpm','Credits / min'],egpm:['common.metrics.egpm','Effective credits / min'],kda:['common.metrics.kda','KDA'],kpm:['common.metrics.kpm','Kills / min'],deaths_per_minute:['common.metrics.deathsPerMinute','Deaths / min']};
    let refs,source;const name=championId=>championId===0?tr('playerTrends.account','Account'):refs?.ids.get(championId)?.name||String(championId);
    const load=async()=>{controller?.abort();controller=new AbortController();const seq=++sequence;state(output,tr('generated.players.loading','Loading…'));try{const query=new URLSearchParams({days:String(days),queueId:String(queue)});if(selected.length)query.set('championIds',[...selected].sort((a,b)=>a-b).join(','));const data=source?mctsTrendWindow(source,queue,days):await App.request('/players/'+id+'/trends?'+query,{signal:controller.signal});if(!active(ctx)||seq!==sequence)return;if(!source&&(!Array.isArray(data.buckets)||!Array.isArray(data.totals)||!Array.isArray(data.globalTotals)))throw new Error('Invalid trend response');output.replaceChildren();const ids=selected.length?selected:[0],series=trendSeries(data,ids,metric,mode);trendPlot(output,series,ids,name,metric);const format=value=>metric==='winRate'?rate(value):fmt(value);
        if(isChampions){if(!output.querySelector('svg'))output.append(paragraph(tr('playerTrends.empty','No trend data available.')));else{const legend=n('div','players-champion-trend-legend');for(const championId of ids)legend.append(n('span','players-meta',name(championId)));output.append(legend);}}
        else table(output,[tr('generated.matches.date.eb9a4bc','Date'),...ids.map(name)],series.map(point=>[source?point.date:date(point.date+'T00:00:00Z'),...ids.map(championId=>format(point[championId]))]),tr('playerTrends.title','Player trends'));
        if(metric!=='elo'){const target=isChampions?n('details','players-section players-profile-trend-details'):output;if(isChampions)target.append(n('summary','players-inline-link',tr('generated.matches.details','Details')));trendDetails(target,data,ids,name,metric);if(isChampions)output.append(target);}
        if(data.coverage?.availableFrom)output.append(paragraph(tr('playerTrends.coverage','Available from {date}',{date:date(data.coverage.availableFrom)})));}catch(error){if(active(ctx)&&seq===sequence)failure(output,error,load);}};
    const renderControls=()=>{
      controls.append(select(tr('playerTrends.metric','Metric'),Object.entries(labels).filter(([key])=>!source||source.metrics.includes(key)).map(([key,[translation,fallback]])=>[key,tr(translation,fallback)]),metric,value=>{metric=value;if(queue!==486&&metric==='elo')metric='winRate';void load();}),select(tr('playerTrends.queue','Queue'),trendQueues(source),String(queue),value=>{queue=Number(value);if(queue!==486&&metric==='elo'){metric='winRate';controls.querySelector('select').value=metric;}void load();}),select(tr('playerTrends.window','Window'),[['7',tr('generated.stats.last7Days','Last 7 days')],['30',tr('generated.stats.last30Days','Last 30 days')]],String(days),value=>{days=Number(value);void load();}),select(tr('playerTrends.metric','Display'),[['daily',tr('playerTrends.daily','Daily')],['cumulative',tr('playerTrends.cumulative','Cumulative')]],mode,value=>{mode=value;void load();}));
      if(isChampions){const inputs=[...controls.querySelectorAll('select')],holders=[...controls.querySelectorAll('label')];const makeSegments=(index,label,values)=>{const original=inputs[index],holder=holders[index],segment=n('div','players-profile-trend-segment'),buttons=n('div','players-profile-trend-segment-buttons');segment.append(n('span','players-meta',label),buttons);holder.hidden=true;holder.after(segment);const sync=()=>{for(const b of buttons.children){b.classList.toggle('is-active',b.dataset.value===original.value);b.setAttribute('aria-pressed',String(b.dataset.value===original.value));}};for(const [value,text] of values){const b=button(text,()=>{original.value=value;original.dispatchEvent(new Event('change'));sync();});b.dataset.value=value;buttons.append(b);}sync();return segment;};
        makeSegments(2,tr('playerTrends.window','Window'),[['7',tr('generated.stats.last7Days','Last 7 days')],['30',tr('generated.stats.last30Days','Last 30 days')]]);
        const display=makeSegments(3,tr('playerTrends.metric','Display'),[['daily',tr('playerTrends.daily','Daily')],['cumulative',tr('playerTrends.cumulative','Cumulative')]]),syncDisplay=()=>{display.hidden=inputs[0].value==='elo';};inputs[0].addEventListener('change',syncDisplay);inputs[1].addEventListener('change',syncDisplay);syncDisplay();
      }
    };
    if(!mctsMode())renderControls();
    details.addEventListener('toggle',async()=>{
      if(!details.open||ready)return;
      ready=true;
      try{
        if(mctsMode()){
          state(output,tr('generated.players.loading','Loading…'));
          source=await mctsTrendSource(ctx,id);
          if(!active(ctx))return;
          if(!source.metric){state(output,tr('playerTrends.empty','No trend data available.'));return;}
          queue=source.queue;metric=source.metric;
          const ids=new Map();
          for(const row of source.entries){
            if(positive(row.champion_id))ids.set(row.champion_id,{name:row.champion_name||String(row.champion_id)});
          }
          refs={ids};
          renderControls();
        }else refs=await championReferences();
        if(!active(ctx))return;{selected=isChampions?[...refs.ids.keys()].filter(Number.isFinite):[];const chooser=n('details','players-section');chooser.append(n('summary','players-inline-link',tr('playerTrends.champions','Champions')));const checkboxes=n('div','players-inline-list'),search=field(tr('playerTrends.search','Search champions'),'',value=>{for(const label of checkboxes.children)label.hidden=!label.textContent.toLocaleLowerCase(locale()).includes(value.toLocaleLowerCase(locale()));});chooser.append(search.label,button(tr('playerTrends.selectAll','Select all'),()=>{selected=[...refs.ids.keys()].filter(Number.isFinite);checkboxes.querySelectorAll('input').forEach(input=>input.checked=true);void load();}),button(tr('playerTrends.clear','Clear'),()=>{selected=[];checkboxes.querySelectorAll('input').forEach(input=>input.checked=false);void load();}),checkboxes);for(const[championId,champion]of refs.ids){if(!Number.isFinite(championId))continue;const label=n('label','players-inline-list',champion.name),input=n('input');input.type='checkbox';input.checked=isChampions;input.addEventListener('change',()=>{selected=input.checked?[...selected,championId]:selected.filter(value=>value!==championId);void load();});label.prepend(input);checkboxes.append(label);}selection.append(chooser);}void load();
      }catch(error){
        if(!active(ctx))return;
        if(mctsMode()&&previewDenied(error)){clearPreview(ctx,id,error);return;}
        ready=false;failure(output,error);
      }
    });
  }
  async function championsView(ctx,id,url) {
    const relay=mctsMode(),params=url.searchParams,roles=['Frontline','Damage','Flank','Support'];
    const mode=params.get('scope')==='casual'?'casual':'ranked';
    const [data,references]=await Promise.all([
      relay?null:App.request('/players/'+id+'/champions?scope='+mode),
      championReferences().catch(error=>{if(!relay)throw error;return null;})
    ]);
    if(!active(ctx))return;
    let career,recentOnly=false;
    if(relay){
      try{career=await mctsCareer(id,url,references);}
      catch(error){
        // An unsupported career operation may fall back only to the same player's
        // verified window. Never substitute it for a refusal or a requested capture.
        const unavailable=(error?.status===400&&error.data?.operation==='mcts.player.champions'&&
          /^Unsupported HirezRelay operation/.test(error.data.error))||error?.data?.reason==='career_not_supplied';
        if(!unavailable||previewDenied(error)||params.has('reference')||!active(ctx))throw error;
        recentOnly=true;
        career=(await mctsRecent(ctx,id)).filter(row=>!row.dodged&&row.stats_kept!==false&&positive(row.champion_id));
      }
    }
    if(!active(ctx))return;
    // Several relay versions zero-fill entire accolade columns. Keep real
    // zeroes only for counters that have evidence in the same career response.
    // Display the in-game mastery ceiling without truncating accumulated XP.
    const mastery=new Map((ctx.mctsIdentity?.champion_mastery??[])
      .filter(item=>positive(item.champion_id)&&counter(item.level)!=null&&counter(item.xp)!=null)
      .map(item=>[item.champion_id,{level:Math.min(999,item.level),xp:item.xp,
        seconds:counter(item.played_seconds),skin:counter(item.skin_id)}]));
    for(const row of career??[]){
      if(row.progress){
        const progress=row.progress;
        mastery.set(row.champion_id,{level:Math.min(999,progress.level),xp:progress.xp,
          seconds:counter(progress.played_seconds),skin:counter(progress.skin_id)});
      }
    }
    const observedCounters=relay?extraCounters.filter(([key])=>career.some(row=>counter(row[key])>0&&row[key]<4294967295)):[];
    const trendHost=n('div');
    trendsControl({...ctx,body:trendHost},id,true);
    const trend=trendHost.querySelector('details');
    if(trend){
      trend.classList.add('players-panel','players-champion-trends');
      trend.querySelector('summary').tabIndex=-1;
      trend.open=true;
      trend.addEventListener('toggle',()=>{if(!trend.open)trend.open=true;});
    }
    draw();
    function draw(){
      const controls=n('div','players-controls'),heading=n('div','players-tab-heading');
      heading.append(n('h2','players-section-title',tr('common.playerChampions.title','Champion stats')));
      function change(key,value){
        if(!active(ctx))return;
        const next=new URL(url);
        next.searchParams.set(key,value);
        if(!relay)return App.navigate(next.pathname+next.search);
        if(key==='scope')next.searchParams.delete('queue');
        const path=next.pathname+next.search+next.hash;
        window.history.replaceState(window.history.state,'',path);
        App.record('player-'+id+'-champions',path);
        url.search=next.search;
        ctx.mctsPath=path;
        draw();
      }
      const direction=params.get('direction')==='asc'?1:-1;
      const role=relay?roles.find(key=>key.toLowerCase()===params.get('role')?.toLowerCase())||'':params.get('role')||'';
      const roleButtons=n('div','players-profile-segment');
      for(const key of ['',...roles]){
        const b=button(tr(key?'common.roles.'+key.toLowerCase():'generated.champions.all',key||'All'),()=>change('role',role===key?'':key));
        b.classList.toggle('is-active',role===key);
        b.setAttribute('aria-pressed',String(role===key));
        roleButtons.append(b);
      }
      controls.append(roleButtons);
      function option(key,label,choices,requested=params.get(key)){
        const value=choices.some(([name])=>name===requested)?requested:choices[0][0];
        controls.append(select(label,choices,value,next=>change(key,next)));
        return value;
      }
      const scopes=relay?['all','ranked','casual','tdm','onslaught','special'].map(key=>[key,privateScopeName(key)]):
        [['ranked',tr('stats.scope.ranked','Ranked')],['casual',tr('stats.scope.casual','Casual')]];
      const scope=option('scope',tr('stats.scope.label','Statistics mode'),scopes);
      const queueLabel=tr('generated.players.queue','Queue');
      let filtered,min=0;
      if(relay){
        filtered=career.filter(row=>scope==='all'||row.scope===scope);
        const ids=new Set(filtered.map(row=>Number(row.queue_id)));
        if(/^\d{1,9}$/.test(params.get('queue')))ids.add(Number(params.get('queue')));
        const queues=[...ids].sort((a,b)=>a-b).map(id=>[String(id),privateQueueName({queue_id:id})+(PRIVATE_QUEUES[id]||MCTS_QUEUE_LABELS[id]?' #'+id:'')]);
        const queue=option('queue',queueLabel,[['all',privateScopeName(scope)],...queues]);
        filtered=filtered.filter(row=>(queue==='all'||String(row.queue_id)===queue)&&(!role||row.roleKey===role.toLowerCase()));
        min=Number(option('min',tr('generated.players.minimumMatches','Minimum matches'),[0,1,5,10,25,50,100].map(value=>[String(value),fmt(value)])));
      }
      const sort=option('sort',tr('generated.players.sort','Sort champions'),relay?[
        ['matches',tr('generated.players.matches','Matches')],['champion',tr('common.playerChampions.champion','Champion')],['queue',queueLabel],
        ['wins',tr('common.playerChampions.winsShort','Wins')],['losses',tr('common.playerChampions.lossesShort','Losses')],
        ['winRate',tr('common.metrics.winRate','Win rate')],['kda',tr('common.metrics.kda','KDA')],
        ...(filtered.some(row=>row.last_played||row.entry_datetime)?[['last_played',tr('generated.players.lastObserved','Last observed')]]:[]),
        ...(mastery.size?[['level',tr('generated.players.level','Level')],['xp',tr('generated.players.xp','XP')]]:[])
      ]:[['level',tr('common.playerChampions.sortLevel','Level')],['matches',tr('generated.players.matches','Matches')],['winRate',tr('common.metrics.winRate','Win rate')],['rating',tr('generated.players.rating','Rating')],['xp',tr('generated.players.championXp','Experience')]],relay&&params.get('sort')==='games'?'matches':params.get('sort'));
      const byQueue=sort==='queue';
      const careerTime=relay&&!recentOnly&&!byQueue&&scope==='all'&&(!params.has('queue')||params.get('queue')==='all');
      controls.append(button(tr(direction===1?'generated.champions.ascending':'generated.champions.descending',direction===1?'Ascending ↑':'Descending ↓'),()=>change('direction',direction===1?'desc':'asc')));
      let all;
      if(relay){
        if(recentOnly)heading.append(n('strong','players-meta',tr('generated.players.recentMatches','Recent matches')+' · '+tr('discovery.players.career','Career')+' · '+tr('discovery.players.operationUnavailable','Unavailable on this relay')));
        else if(params.get('reference')==='capture')heading.append(n('strong','players-meta','MCTS · '+tr('mctsProfile.capturedAt','Captured')+' · '+id));
        all=previewGroups(filtered,byQueue?'pair':'champion_id')
          .filter(row=>!min||row.games>=min)
          .map(row=>({
            champion_id:row.champion_id,champion_name:row.champion_name,role:roles.find(key=>key.toLowerCase()===row.roleKey),
            level:mastery.get(row.champion_id)?.level,xp:mastery.get(row.champion_id)?.xp,
            queue_id:row.queue_id,games:row.games,matches_played:row.games,wins:row.wins,losses:row.losses,win_rate:row.winRate,
            winRate:row.winRate,minutes_played:recentOnly&&row.total('duration_seconds')!=null?Math.floor(row.total('duration_seconds')/60):
              careerTime&&mastery.get(row.champion_id)?.seconds>0?Math.floor(mastery.get(row.champion_id).seconds/60):null,
            last_played:row.last_played,kills:row.kills,deaths:row.deaths,assists:row.assists,kda:row.kda,total:row.total
          }));
      } else {
        all=rows(data).map(row=>championIdentity(row,references));
        const lastUpdated=Math.max(0,...all.map(row=>Date.parse(row.last_updated)||0));const refreshButton=refreshControl(ctx,controls,tr('common.playerChampions.refresh','Refresh champions'),'/players/'+id+'/champions/refresh',{remaining_seconds:Math.max(0,Math.ceil((lastUpdated+180000-Date.now())/1000))},async()=>{if(active(ctx))await showProfile(url.pathname+url.search,[null,id,'champions']);});
        heading.append(refreshButton);
      }
      const entries=sortChampions(all.filter(row=>!role||row.role===role),sort,direction);
      const tableHost=n('div'),detailsList=[];
      const columns=[tr('common.playerChampions.champion','Champion'),tr('generated.players.level','Level'),tr('generated.players.championXp','XP'),tr('generated.players.matches','Matches'),tr('common.playerChampions.winsShort','Wins'),tr('common.playerChampions.lossesShort','Losses'),tr('common.metrics.winRate','Win rate'),tr('common.playerChampions.kdaShort','K / D / A'),tr('common.metrics.kda','KDA'),tr('generated.app.stats.page.gold','Gold'),tr('generated.players.playtime','Playtime'),tr('generated.players.lastObserved','Last observed'),tr('generated.players.rating','Rating')];
      const duration=minutes=>num(minutes)==null?'—':Math.floor(Number(minutes)/60)+'h '+(Number(minutes)%60)+'m';
      if(byQueue)columns.splice(1,0,queueLabel);
      table(tableHost,columns,entries.map(row=>[row.champion_name,...(byQueue?[privateQueueName(row)]:[]),relay?fmt(row.level):fmt(masteryLevel(row.xp)),fmt(row.xp),fmt(row.matches_played),fmt(row.wins),fmt(row.losses),rate(relay?row.winRate:recordWinRate(row.wins,row.matches_played,row.win_rate)),[row.kills,row.deaths,row.assists].map(fmt).join(' / '),relay?row.kda?.toFixed(2)??'—':num(row.kills)!=null&&num(row.assists)!=null&&num(row.deaths)!=null?fmt((Number(row.kills)+Number(row.assists)/2)/Math.max(1,Number(row.deaths))):'—',fmt(row.gold),duration(row.minutes_played),date(row.last_played),fmt(row.rating)]),tr('common.playerChampions.title','Player champion statistics'));
      const countChampions=entries=>new Set(entries.map(row=>row.champion_id)).size;
      const classes=relay&&all.some(row=>!row.role)?[...roles,undefined]:roles;
      const classTotals=classes.map(key=>{
        const members=all.filter(row=>row.role===key);
        if(relay){
          const totals=previewTotals(members);
          const seconds=recentOnly?members.reduce((sum,row)=>{
            const duration=row.total('duration_seconds');
            return sum==null||duration==null?null:sum+duration;
          },members.length?0:null):null;
          const latest=members.map(row=>row.last_played).filter(Boolean).sort().at(-1);
          const xp=[...new Map(members.map(row=>[row.champion_id,row.xp])).values()];
          const totalXp=xp.length&&xp.every(Number.isFinite)?xp.reduce((a,b)=>a+b,0):null;
          const label=key?tr('common.roles.'+key.toLowerCase(),key):tr('generated.players.unknown','Unknown');
          return [label+' ('+fmt(countChampions(members))+')',fmt(totalXp),fmt(totals.games),
            fmt(totals.wins)+' / '+fmt(totals.losses),rate(totals.winRate),[totals.kills,totals.deaths,totals.assists].map(fmt).join(' / '),
            totals.kda?.toFixed(2)??'—','—',privatePlaytime(seconds),date(latest)];
        }
        const sum=field=>members.reduce((total,row)=>total+(num(row[field])??0),0),wins=sum('wins'),losses=sum('losses'),matches=sum('matches_played'),kills=sum('kills'),deaths=sum('deaths'),assists=sum('assists'),last=members.map(row=>row.last_played).filter(value=>Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(b)-Date.parse(a))[0];return[key+' ('+fmt(members.length)+')',fmt(sum('xp')),fmt(matches),fmt(wins)+' / '+fmt(losses),rate(matches>0?wins/matches*100:null),[kills,deaths,assists].map(fmt).join(' / '),fmt((kills+assists/2)/Math.max(1,deaths)),fmt(sum('gold')),duration(sum('minutes_played')),date(last)];});
      const overall=panel(tr('generated.players.overall','Class totals'));table(overall,[tr('generated.champions.class.41ff354','Role'),tr('generated.players.totalXp','XP'),tr('generated.players.totalMatches','Matches'),tr('common.playerChampions.winsLosses','Wins / losses'),tr('common.metrics.winRate','Win rate'),tr('common.playerChampions.kdaShort','K / D / A'),tr('common.metrics.kda','KDA'),tr('generated.app.stats.page.gold','Gold'),tr('generated.players.playtime','Playtime'),tr('generated.players.lastObserved','Last observed')],classTotals);
      for(const row of entries){const details=n('details','players-section');details.append(n('summary','players-inline-link',row.champion_name+' · '+tr('generated.matches.details','Details')));let loaded=false;details.addEventListener('toggle',()=>{if(!details.open||loaded)return;loaded=true;const values=row.cumulative_metrics||{},globals=row.global_metrics||{},ownGrid=n('div','players-champion-metric-grid'),relativeGrid=n('div','players-champion-metric-grid');relativeGrid.title=tr('generated.stats.vsGlobal','vs global');
        if(relay){
          const members=filtered.filter(item=>item.champion_id===row.champion_id&&(!byQueue||item.queue_id===row.queue_id));
          for(const queue of previewGroups(members,'queue_id')){
            const grid=n('div','players-champion-metric-grid');
            const cells=[
              [queueLabel,privateQueueName(queue)],
              [tr('common.playerChampions.winsLosses','Wins / losses'),fmt(queue.wins)+' / '+fmt(queue.losses)],
              [tr('common.metrics.winRate','Win rate'),rate(queue.winRate)],
              [tr('common.playerChampions.kdaShort','K / D / A'),[queue.kills,queue.deaths,queue.assists].map(fmt).join(' / ')],
              [tr('common.metrics.kda','KDA'),queue.kda?.toFixed(2)??'—']
            ];
            for(const [label,value] of cells){
              const cell=n('span');
              cell.append(n('strong','',label+' '),document.createTextNode(value));
              grid.append(cell);
            }
            details.append(grid);
            // Preserve each observed counter, including zeros that a compact
            // summary omits. Never pool legacy fields across game modes.
            const fields=[...sourceCounters,...extraCounters.map(([key])=>key)]
              .map(key=>[key,queue[key]]);
            for(const key of ['name_msg_id','desc_msg_id','queue_type_value_id','ranking_type_id','sort_order','ui_hint_value_id']){
              fields.push([key,queue.queue_info?.[key]]);
            }
            const observed=fields.filter(([,value])=>counter(value)!=null&&value!==0xffffffff);
            if(observed.length||positive(queue.last_event?.match_id)){
              const source=n('details'),body=n('div','players-champion-metric-grid');
              source.append(n('summary','players-inline-link','MCTS · '+privateQueueName(queue)));
              for(const [key,value] of observed){
                const cell=n('span');
                cell.append(n('code','',key+' '),document.createTextNode(fmt(value)));
                body.append(cell);
              }
              const event=queue.last_event;
              if(positive(event?.match_id)){
                body.append(link('#'+event.match_id+' · '+date(event.entry_datetime),'/matches/'+event.match_id+'?player='+id,'players-inline-link'));
                if(positive(event.map_instance_id))body.append(n('code','','map_instance_id '+event.map_instance_id));
              }
              source.append(body);
              details.append(source);
            }
          }
          const progress=mastery.get(row.champion_id);
          for(const [key,fallback,value] of [
            ['discovery.players.totalChampionTime','Champion playtime · all queues',progress?.seconds>0?privatePlaytime(progress.seconds):null],
            ['discovery.match.skinId','Skin ID',progress?.skin>0?String(progress.skin):null]
          ]){
            if(value==null)continue;
            const cell=n('span');
            cell.append(n('strong','',tr(key,fallback)+' '),document.createTextNode(value));
            ownGrid.append(cell);
          }
          for(const [key,label,fallback] of observedCounters){
            const count=row.total(key);
            if(count==null)continue;
            const cell=n('span');
            cell.append(n('strong','',tr('generated.matches.'+label,fallback)+' '),document.createTextNode(fmt(count)));
            ownGrid.append(cell);
          }
          if(ownGrid.children.length)details.append(ownGrid);
          return;
        }
        for(const [key,fallback] of [['dpm','avg_dpm'],['wpm','avg_wpm'],['apm','avg_apm'],['hpm','avg_hpm'],['shpm','avg_shpm'],['spm','avg_spm'],['gpm','avg_gpm'],['egpm','avg_egpm'],['kpm'],['deaths_per_minute']]){const own=num(values[key]??row[fallback]),global=num(globals[key]),label=tr(key==='deaths_per_minute'?'common.metrics.deathsPerMinute':'common.metrics.'+key,key.toUpperCase()),ownCell=n('span'),relCell=n('span');ownCell.append(n('strong','',label+' '),document.createTextNode(fmt(own)));relCell.append(n('strong','',label+' '),document.createTextNode(own!=null&&global!=null&&global>0?fmt((own-global)/global*100)+'%':'—'));ownGrid.append(ownCell);relativeGrid.append(relCell);}details.append(ownGrid,relativeGrid);});detailsList.push(details);}
      const mainTable=tableHost.querySelector('.players-table-wrap'),tableRows=mainTable?[...mainTable.querySelector('tbody').children]:[];
      if(mainTable)mainTable.classList.add('players-champion-table');detailsList.forEach((detail,index)=>{const row=tableRows[index];if(!row)return;const cell=row.children[0],champion=entries[index],summary=detail.querySelector('summary'),toggle=n('button','players-champion-expand'),sub=n('tr','players-champion-detail-row'),td=n('td');toggle.type='button';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label',tr('generated.matches.expand','Expand')+' '+champion.champion_name+' '+tr('generated.matches.details','Details'));sub.id=ctx.main.id+'-champion-'+String(champion.champion_id)+'-'+index;toggle.setAttribute('aria-controls',sub.id);toggle.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>';detail.hidden=true;summary.tabIndex=-1;cell.prepend(profileMatchIcon(champion.champion_name));cell.append(toggle,detail);td.colSpan=columns.length;sub.hidden=true;sub.append(td);row.after(sub);toggle.addEventListener('click',()=>{detail.open=!detail.open;});detail.addEventListener('toggle',()=>{sub.hidden=!detail.open;toggle.setAttribute('aria-expanded',String(detail.open));toggle.setAttribute('aria-label',tr(detail.open?'generated.matches.collapse':'generated.matches.expand',detail.open?'Collapse':'Expand')+' '+champion.champion_name+' '+tr('generated.matches.details','Details'));});detail.addEventListener('toggle',()=>{const content=[...detail.children].filter(child=>child!==summary);for(const child of content)td.append(child);},{once:true});});
      const activeChampions=all.filter(row=>(num(row.matches_played)??0)>0);
      const sum=key=>activeChampions.reduce((total,row)=>total+(num(row[key])??0),0);
      const totals=relay?previewTotals(all):null;
      const totalMatches=relay?totals.games:sum('matches_played');
      const winRate=relay?totals.winRate:totalMatches>0?sum('wins')/totalMatches*100:null;
      const summary=n('dl','players-metrics players-champion-summary');for(const [label,value] of [[tr('generated.champions.champions','Champions'),fmt(relay?countChampions(all):activeChampions.length)],[tr('generated.players.matches','Matches'),fmt(totalMatches)],[tr('common.metrics.winRate','Win rate'),rate(winRate)]]){const pair=n('div');pair.append(n('dt','',label),n('dd','',value));summary.append(pair);}
      overall.querySelector('h2').textContent=tr('generated.players.overall','Overall')+' '+tr('generated.champions.class.41ff354','Class');
      const panels=[heading,summary,...(trend?[trend]:[]),overall];
      if(!relay&&scope==='ranked'){
        const ranked=panel(tr('generated.players.championRatings','Champion ratings'));ranked.classList.add('players-champion-ratings');const ratings=activeChampions.filter(row=>num(row.rating)!=null&&num(row.rating_deviation)!=null).sort((a,b)=>num(b.rating)-num(a.rating)).slice(0,10);
        if(!ratings.length)ranked.append(paragraph(tr('generated.stats.noRatingDataAvailable','No rating data available.')));else for(const row of ratings){const item=n('div','players-rating-chart-row'),track=n('div','players-rating-chart-track'),range=n('span','players-rating-chart-range'),point=n('span','players-rating-chart-point'),rating=num(row.rating),deviation=num(row.rating_deviation),start=Math.max(0,Math.min(100,(rating-deviation-500)/25)),end=Math.max(start,Math.min(100,(rating+deviation-500)/25));range.style.left=start+'%';range.style.width=Math.max(1,end-start)+'%';point.style.left=Math.max(0,Math.min(100,(rating-500)/25))+'%';track.append(range,point);item.append(n('span','',row.champion_name),track,n('span','players-meta',fmt(rating)+' ± '+fmt(deviation)));ranked.append(item);}
        panels.push(ranked);
      }
      ctx.body.replaceChildren(...panels,controls,...tableHost.children);
    }
  }



  function relationshipPlayerLink(row) {
    const name = row.other_player_name || String(row.other_player_id);
    const anchor = link(name, '/players/' + row.other_player_id, 'players-inline-link');
    // A legacy response still renders the link with no lookup.
    window.DiscoveryPlayerName?.mountStored?.(anchor, name, row.other_player_id, row.moderation);
    return anchor;
  }

  async function relationshipsView(ctx,id,url) {
    const scope=url.searchParams.get('scope')==='casual'?'casual':'ranked',modes=[['teammates','common.relationships.teammates','Teammates'],['opponents','common.relationships.opponents','Opponents'],['party_partners','common.relationships.partyPartners','Party partners']],mode=modes.some(([value])=>value===url.searchParams.get('mode'))?url.searchParams.get('mode'):'teammates';
    const route=values=>{const next=new URL(url);for(const[key,value]of Object.entries(values))next.searchParams.set(key,value);return next.pathname+next.search;},scopeBar=n('div','players-profile-segment');scopeBar.append(n('span','players-meta',tr('common.relationships.title','Relationships')));
    for(const value of ['ranked','casual']){const b=button(tr('generated.players.'+value,value==='ranked'?'Ranked':'Casual'),()=>App.navigate(route({scope:value})));b.classList.toggle('is-active',scope===value);b.setAttribute('aria-pressed',String(scope===value));scopeBar.append(b);}ctx.body.append(scopeBar);
    const data=await App.request('/coplay/summary/'+id+'?limit=50&contract=metrics-v3&scope='+scope);if(!active(ctx))return;if(data.scope&&data.scope!==scope)throw Error('Relationship scope mismatch');
    ctx.body.append(n('h2','players-section-title',tr(scope==='casual'?'common.relationships.casualTitle':'common.relationships.rankedTitle',scope==='casual'?'Casual relationships':'Ranked relationships')));
    if(scope==='casual')ctx.body.append(n('p','players-meta',tr('common.relationships.casualDescription','Casual teammate, opponent and party history.')));else ctx.body.append(n('p','players-meta',tr('common.relationships.rankedDescription','Ranked teammate, opponent and party history from the last 30 days.')));
    const totals=data.totals||{},partyMatches=num(totals.party_metric_matches),stats=n('dl','players-metrics players-relationship-summary');for(const [label,value] of [[tr('common.relationships.teammates','Teammates'),fmt(totals.teammate_matches)],[tr('common.relationships.opponents','Opponents'),fmt(totals.opponent_matches)],[tr('common.relationships.partyPartners','Party partners'),fmt(totals.party_partners)],[tr('common.relationships.matchesTogether','Matches together'),fmt(totals.party_matches)],[tr('common.metrics.winRate','Win rate'),rate(partyMatches>0?num(totals.party_wins)/partyMatches*100:null)]]){const pair=n('div');pair.append(n('dt','',label),n('dd','',value));stats.append(pair);}ctx.body.append(stats);
    const section=panel(),head=n('div','players-relationship-head'),modeBar=n('div','players-profile-segment');head.append(n('h2','players-section-title',tr(scope==='casual'?'common.relationships.casualEncounterMix':'common.relationships.encounterMix','Encounter mix')),modeBar);section.append(head);
    for(const [key,tkey,fallback] of modes){const b=button(tr(tkey,fallback)+' · '+fmt(key==='teammates'?totals.unique_teammates:key==='opponents'?totals.unique_opponents:totals.party_partners),()=>App.navigate(route({mode:key})));b.classList.toggle('is-active',mode===key);b.setAttribute('aria-pressed',String(mode===key));modeBar.append(b);}
    const entries=rows(data[mode]||[]),grid=n('div','players-relationship-grid'),max=Math.max(1,...entries.map(row=>num(row.match_count)||0));if(!entries.length)section.append(paragraph(tr('common.relationships.empty','No relationship history available.')));
    for(const row of entries){const card=n('article','players-relationship-card'),top=n('div','players-relationship-card-top'),title=positive(row.other_player_id)?relationshipPlayerLink(row):n('span','',row.other_player_name||'—');const topValues=n('span','players-meta');topValues.append(document.createTextNode(fmt(row.match_count)+' · '),n('span','players-win-rate',rate(row.win_rate)));top.append(title,topValues);card.append(top);const track=n('div','players-relationship-track'),fill=n('span','players-relationship-fill');fill.style.width=Math.max(3,(num(row.match_count)||0)/max*100)+'%';track.dataset.mode=mode;track.append(fill);const record=n('p','players-meta');record.append(document.createTextNode(tr('common.metrics.winRate','Win rate')+': '),n('span','players-win-rate',rate(row.win_rate)));if(num(row.metric_match_count)>0)record.append(document.createTextNode(' · '+fmt(row.wins)+' / '+fmt(row.losses)));card.append(track,record);
      const maps=[['partner_role_counts','generated.champions.class.41ff354','Partner roles'],['partner_champion_counts','playerTrends.champions','Partner champions']];if(maps.some(([key])=>Object.values(row[key]||{}).some(value=>Number(value)>0))){const details=n('details','players-relationship-detail');details.append(n('summary','players-inline-link',tr('generated.matches.details','Details')));for(const[field,key,fallback]of maps){const counts=Object.entries(row[field]||{}).filter(([,count])=>Number(count)>0).sort((a,b)=>Number(b[1])-Number(a[1]));if(counts.length)table(details,[tr(key,fallback),tr('generated.players.matches','Matches')],counts.map(([name,count])=>[name,fmt(count)]));}card.append(details);}grid.append(card);
    }section.append(grid);ctx.body.append(section);
  }

  function evidencePicture(src,alt) {
    const safe=mediaUrl(src);if(!safe)return null;const picture=n('picture'),source=n('source');source.srcset=safe+(safe.includes('?')?'&':'?')+'format=avif';source.type='image/avif';const image=n('img','players-evidence-media');image.src=safe+(safe.includes('?')?'&':'?')+'format=original';image.alt=alt;image.loading='lazy';image.decoding='async';picture.append(source,image);return picture;
  }
  function evidenceCard(row,compact=false,showTitle=true) {
    const card=panel();const title=row.title||tr('moderation.evidencePortal','Evidence report');if(showTitle)card.append(link(title,'/evidence/reports/'+encodeURIComponent(row.id),'players-section-title'));if(row.subjectName)card.append(row.playerId?link(row.subjectName,'/players/'+row.playerId):paragraph(row.subjectName));card.append(paragraph(date(row.createdAt)));
    const description=paragraph(row.description||'');description.classList.add('players-evidence-description');card.append(description);if(row.provider)card.append(n('span','players-meta',row.provider));
    if(row.playerId)card.append(link(tr('playerFriends.profile','Player profile'),'/players/'+row.playerId));
    if(row.matchId)card.append(n('span','players-meta',' · '),link(tr('moderation.supportingMatchNumber','Match {value1}',{value1:row.matchId}),'/matches/'+row.matchId));
    const urls=Array.isArray(row.imageUrls)?row.imageUrls:Array.isArray(row.images)?row.images.map(item=>item.url):row.imageUrl?[row.imageUrl]:[];
    urls.forEach((src,index)=>{const picture=evidencePicture(src,tr('moderation.evidenceImageAlt','Evidence image {value1}: {value2}',{value1:fmt(index+1),value2:row.subjectName||title}));if(picture)card.append(picture);});
    const embed=safeUrl(row.embedUrl);if(embed){const holder=n('div','players-section'),provider=String(row.provider||'external');holder.append(paragraph(tr('common.media.externalVideoPrivacy','Load video from {value1} only when you choose to.',{value1:provider})));holder.append(button(tr('common.media.loadExternalVideo','Load {value1} video',{value1:provider}),()=>{const direct=['medal','discord'].includes(provider.toLowerCase()),media=n(direct?'video':'iframe',direct?'players-evidence-media':'players-evidence-embed');if(provider.toLowerCase()==='twitch')embed.searchParams.set('parent',location.hostname);media.src=embed.href;media.title=tr('moderation.evidenceVideoTitle','{value1} evidence video: {value2}',{value1:provider,value2:row.subjectName||title});if(direct){media.controls=true;media.playsInline=true;media.preload='metadata';}else{media.allowFullscreen=true;media.referrerPolicy='strict-origin-when-cross-origin';media.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';}holder.replaceChildren(media);}));card.append(holder);}
    const source=safeUrl(row.sourceUrl);if(source){const anchor=n('a','players-inline-link',tr('moderation.openOriginalSource','Original media source'));anchor.href=source.href;anchor.target='_blank';anchor.rel='noopener noreferrer';card.append(anchor);}return card;
  }

  function profileTitle(value) {
    const raw=String(value),plain=raw.replace(/<!--[\s\S]*?(?:-->|$)/g,'').replace(/<\/?[a-z][^>]*>/gi,''),element=paragraph(plain);
    const color=raw.match(/^\s*<font\s+[^>]*color\s*=\s*["']?(#[0-9a-f]{6})["']?[^>]*>/i);
    if(color)element.style.color=color[1];return element;
  }
  const profileIcons = {"loadouts":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-panels-top-left lucide-layout\" aria-hidden=\"true\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"></rect><path d=\"M3 9h18\"></path><path d=\"M9 21V9\"></path></svg>","champions":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chart-column-increasing lucide-bar-chart-4\" aria-hidden=\"true\"><path d=\"M13 17V9\"></path><path d=\"M18 17V5\"></path><path d=\"M3 3v16a2 2 0 0 0 2 2h16\"></path><path d=\"M8 17v-3\"></path></svg>","friends":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-user-round-plus lucide-user-plus-2\" aria-hidden=\"true\"><path d=\"M2 21a8 8 0 0 1 13.292-6\"></path><circle cx=\"10\" cy=\"8\" r=\"5\"></circle><path d=\"M19 16v6\"></path><path d=\"M22 19h-6\"></path></svg>","relationships":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-waypoints\" aria-hidden=\"true\"><path d=\"m10.586 5.414-5.172 5.172\"></path><path d=\"m18.586 13.414-5.172 5.172\"></path><path d=\"M6 12h12\"></path><circle cx=\"12\" cy=\"20\" r=\"2\"></circle><circle cx=\"12\" cy=\"4\" r=\"2\"></circle><circle cx=\"20\" cy=\"12\" r=\"2\"></circle><circle cx=\"4\" cy=\"12\" r=\"2\"></circle></svg>","matches":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-swords\" aria-hidden=\"true\"><path d=\"m13 19 6-6\"></path><path d=\"M14.5 17.5 3.586 6.586A2 2 0 013 5.172V3h2.172a2 2 0 011.414.586L17.5 14.5\"></path><path d=\"m14.828 6.172 2.586-2.586A2 2 0 0118.828 3H21v2.172a2 2 0 01-.586 1.414l-2.586 2.586\"></path><path d=\"m16 16 4 4\"></path><path d=\"m19 21 2-2\"></path><path d=\"m5 14 4 4\"></path><path d=\"m5 21-2-2\"></path><path d=\"M7.5 16.5 4 20\"></path></svg>","evidence":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-shield-check\" aria-hidden=\"true\"><path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"></path><path d=\"m9 12 2 2 4-4\"></path></svg>"};
  function profileRank(tierValue,rankValue) {
    let tier=num(tierValue),rank=num(rankValue);
    if(tier==null||tier<0||tier>27)return {name:'—',icon:null};
    if(tier===26&&rank>0&&rank<=100)tier=27;
    const groups=['Bronze','Silver','Gold','Platinum','Diamond'],romans=['V','IV','III','II','I'];
    const base=tier===0?'Qualifying':tier===26?'Master':tier===27?'Grandmaster':groups[Math.floor((tier-1)/5)];
    const name=tier===0?tr('generated.players.unranked','Unranked'):tier>=26?base:base+' '+romans[(tier-1)%5];
    const suffix=tier>0&&tier<26?'_'+(5-(tier-1)%5):'';
    return {name,icon:'/images/rank-tiers/'+base.toLowerCase()+'/RankIcon_'+base+suffix+'.avif'};
  }
  function profileStat(host,label,value) {
    const row=n('div','players-profile-stat'),term=n('dt','',label),detail=n('dd','',value==null||value===''?'—':String(value));row.append(term,detail);host.append(row);return detail;
  }
  function profileStats(host,items) {const list=n('dl','players-profile-stats');for(const [label,value] of items)profileStat(list,label,value);host.append(list);return list;}
  function profileRankBadge(player) {
    const rank=profileRank(player.kbm_tier,player.kbm_rank),badge=n('span','players-profile-rank');
    if(rank.icon){const img=n('img');img.src=rank.icon;img.alt='';badge.append(img);}
    badge.append(document.createTextNode(rank.name));return badge;
  }
  function profileAccount(player) {
    const card=panel();card.classList.add('players-profile-account');card.setAttribute('aria-label',tr('playerProfile.accountOverview','Account overview'));
    const columns=n('div','players-profile-account-columns'),info=n('div'),overall=n('div','players-profile-overall');
    const top=n('div','players-profile-account-top');
    if(player.mctsSummary&&player.kbm_tier!=null){
      top.append(profileRankBadge(player));
      if(player.kbm_points!=null)top.append(n('span','players-meta',fmt(player.kbm_points)+' '+tr('generated.players.tp','TP')));
    }
    for(const v of [player.region,player.platform,player.platform_name?'('+player.platform_name+')':null,player.dnd===true?tr('discovery.players.doNotDisturb','Do not disturb'):null,player.streaming===true?tr('discovery.players.streaming','Streaming'):null,player.game_verified===true?tr('discovery.players.gameVerified','Verified in game'):null,num(player.level)!=null?'Lv '+fmt(player.level):null,num(player.mastery_level)!=null?tr('generated.players.mastery','Mastery')+' '+fmt(player.mastery_level):null])if(v){if(top.childNodes.length)top.append(n('span','players-profile-separator','·'));top.append(n('span','players-meta',String(v)));}
    info.append(top);const mins=num(player.minutes_played),hours=num(player.hours_played),playtime=mins!=null?Math.floor(mins/60)+'h '+(mins%60)+'m':hours!=null?fmt(hours)+'h':'—';
    const summary=player.mctsSummary;
    if(summary){
      const {totals,champions,seconds}=summary;
      profileStats(info,[
        [tr('generated.players.kills','Kills'),fmt(totals.kills)],
        [tr('generated.players.deaths','Deaths'),fmt(totals.deaths)],
        [tr('generated.players.assists','Assists'),fmt(totals.assists)],
        [tr('common.metrics.kda','KDA'),totals.kda?.toFixed(2)],
        [tr('generated.players.champions','Champions'),fmt(champions)],
        ...(totals.total('minion_kills')!=null?[[tr('generated.matches.minionKills','Minion kills'),fmt(totals.total('minion_kills'))]]:[]),
        [tr('generated.players.playtime','Playtime'),privatePlaytime(seconds)],
        ...(player.clan_name?[[tr('discovery.players.clan','Clan'),[player.clan_tag,player.clan_name].filter(Boolean).join(' · ')]]:[]),
        ...(player.clan_name&&player.clan_level!=null?[[tr('discovery.players.clanLevel','Clan level'),fmt(player.clan_level)]]:[]),
        ...(player.clan_name&&player.clan_points!=null?[[tr('discovery.players.clanPoints','Clan points'),fmt(player.clan_points)]]:[]),
        ...(player.total_xp!=null?[[tr('generated.players.totalXp','Total XP'),fmt(player.total_xp)]]:[]),
        ...(player.champion_xp!=null?[[tr('discovery.players.championXp','Champion XP'),fmt(player.champion_xp)]]:[]),
        ...(player.battle_pass_xp!=null?[[tr('discovery.players.battlePassXp','Battle Pass XP'),fmt(player.battle_pass_xp)]]:[]),
        ...(player.profile_points!=null?[[tr('discovery.players.profilePoints','Profile points'),fmt(player.profile_points)]]:[]),
        ...(player.map_name_msg_id!=null?[[tr('discovery.players.mapMessageId','Map message ID'),String(player.map_name_msg_id)]]:[]),
        ...(summary.lastPlayed?[[tr('generated.players.lastObserved','Last observed'),date(summary.lastPlayed)]]:[]),
        ...(Number.isFinite(Date.parse(player.created_datetime))?[[tr('generated.players.created','Created'),new Intl.DateTimeFormat(locale(),{dateStyle:'medium'}).format(new Date(player.created_datetime))]]:[])
      ]);
    }else profileStats(info,[[tr('generated.players.created','Created'),player.created_datetime&&Number.isFinite(Date.parse(player.created_datetime))?new Intl.DateTimeFormat(locale(),{dateStyle:'medium'}).format(new Date(player.created_datetime)):'—'],[tr('generated.players.lastLogin','Last login'),date(player.last_login_datetime)],[tr('generated.players.playtime','Playtime'),playtime],[tr('generated.players.totalXp','Total XP'),fmt(player.total_xp)],[tr('generated.players.achievements','Achievements'),fmt(player.total_achievements)],[tr('generated.players.championXp','Champion XP'),fmt(player.total_worshippers)]]);
    if(player.personal_status_message){const status=n('p','players-profile-status',player.personal_status_message);info.append(status);}
    const wins=num(player.wins),losses=num(player.losses),available=wins!=null&&losses!=null&&!/dummy-mode synthetic/i.test(player.name_anomaly_reason||''),matches=available?wins+losses:null;
    overall.append(n('h3','',summary?.label??tr('generated.players.overall','Overall')));profileStats(overall,[[tr('generated.players.totalMatches','Matches'),fmt(summary?summary.totals.games:matches)],summary?[tr('generated.players.dodged','Dodged'),fmt(summary.dodges)]:[tr('generated.players.casualDeserted','Deserted'),fmt(player.leaves)],[tr('generated.players.totalWins','Wins'),fmt(available?wins:null)],[tr('generated.players.totalLosses','Losses'),fmt(available?losses:null)],[tr('common.metrics.winRate','Win rate'),rate(matches>0?wins/matches*100:null)]]);
    columns.append(info,overall);card.append(columns);return card;
  }
  function profileShortcuts(id) {
    const group=n('div','players-profile-shortcuts');
    for(const [key,label,path] of [['loadouts',tr('generated.players.loadouts','Player loadouts'),'loadouts'],['champions',tr('common.playerChampions.title','Champion stats'),'champions'],['friends',tr('playerFriends.title','Friends'),'friends'],['matches',tr('generated.players.matches','Matches'),'matches'],['evidence',tr('moderation.evidencePortal','Evidence portal'),'evidence']]){
      const card=link('', '/players/'+id+'/'+path,'players-profile-shortcut');const icon=n('span','players-profile-shortcut-icon');icon.innerHTML=profileIcons[key];card.append(icon,n('span','players-profile-shortcut-name',label),n('span','players-profile-shortcut-arrow','→'));group.append(card);
    }
    return group;
  }
  function profileRelationships(ctx,id) {
    const card=panel();card.classList.add('players-profile-relationships');card.setAttribute('aria-label',tr('common.relationships.title','Player relationships'));
    const controls=n('div','players-profile-scope'),output=n('div');let details=link(tr('generated.matches.details','Details'),'/players/'+id+'/relationships?scope=ranked','players-inline-link players-profile-details-link');card.append(controls,output,details);let scope='ranked',seq=0;
    const load=async()=>{const current=++seq;controls.replaceChildren(n('span','players-profile-scope-label',tr('common.relationships.title','Player relationships')));for(const value of ['ranked','casual']){const b=button(value==='ranked'?tr('stats.scope.ranked','Ranked'):tr('stats.scope.casual','Casual'),()=>{if(scope!==value){scope=value;void load();}});b.classList.toggle('is-active',scope===value);b.setAttribute('aria-pressed',String(scope===value));controls.append(b);}
      const updated=link(tr('generated.matches.details','Details'),'/players/'+id+'/relationships?scope='+scope,'players-inline-link players-profile-details-link');details.replaceWith(updated);details=updated;state(output,tr('generated.players.loading','Loading…'));
      try {const data=await App.request('/coplay/summary/'+id+'?limit=4&contract=metrics-v3&scope='+scope,{timeoutMs:30000});if(!active(ctx)||current!==seq)return;output.replaceChildren();const total=data.totals||{},team=num(total.teammate_matches),opponents=num(total.opponent_matches),party=num(total.party_metric_matches),wins=num(total.party_wins),den=(team??0)+(opponents??0),share=den>0?100*(team??0)/den:50;
        const layout=n('div','players-profile-rel-layout'),icon=n('span','players-profile-rel-icon'),content=n('div','players-profile-rel-content');icon.innerHTML=profileIcons.relationships;layout.append(icon,content);
        content.append(n('p','players-profile-rel-description',tr(scope==='ranked'?'common.relationships.description':'common.relationships.casualDescription',scope==='ranked'?'Ranked teammate, opponent and party history.':'Casual teammate, opponent and party history.')));
        const bar=n('div','players-profile-rel-bar'),a=n('span','players-profile-rel-team'),b=n('span','players-profile-rel-opponent');bar.setAttribute('aria-hidden','true');a.style.width=share+'%';b.style.width=(100-share)+'%';bar.append(a,b);content.append(bar);
        const stats=n('div','players-profile-rel-stats');for(const [label,value,cls] of [[tr('common.relationships.teammates','Teammates'),fmt(team),'team'],[tr('common.relationships.opponents','Opponents'),fmt(opponents),'opponent'],[tr('common.relationships.partyPartners','Party partners'),fmt(total.party_partners),'party']]){const cell=n('div','players-profile-rel-'+cls);cell.append(n('span','players-meta',label),n('strong','',value));stats.append(cell);}content.append(stats);
        const wr=n('div','players-profile-rel-win');wr.append(n('span','players-meta',tr('common.metrics.winRate','Win rate')+': '),n('strong','',rate(party>0&&wins!=null?wins/party*100:null)));if(party>0&&party!==num(total.party_matches))wr.append(n('span','players-meta',' ('+fmt(party)+'/'+fmt(total.party_matches)+' '+tr('generated.players.matches','matches')+')'));content.append(wr);output.append(layout);
        if(Array.isArray(data.party_partners)&&data.party_partners.length){const partners=n('div','players-profile-partners');for(const row of data.party_partners.slice(0,3)){const item=n('div','players-profile-partner');item.append(positive(row.other_player_id)?relationshipPlayerLink(row):n('span','',row.other_player_name||'—'),n('span','players-meta',fmt(row.match_count)));partners.append(item);}output.append(partners);}
      }catch(error){if(active(ctx)&&current===seq)failure(output,error,load);}
    };void load();return card;
  }

  function profileRanked(player,raw) {
    const fragment=document.createDocumentFragment(),ranked=panel();ranked.classList.add('players-profile-ranked');ranked.setAttribute('aria-label',tr('generated.players.ranked','Ranked'));
    const top=n('div','players-ranked-overview'),identity=n('div','players-ranked-identity'),rank=profileRank(player.kbm_tier,player.kbm_rank),details=n('div','players-ranked-details');
    if(rank.icon){const img=n('img');img.src=rank.icon;img.alt='';identity.append(img);}identity.append(n('strong','',player.mctsSummary&&player.kbm_tier==null?privateQueueName({queue_id:486}):rank.name));if(num(player.kbm_points)>0||(player.mctsSummary&&player.kbm_points===0))identity.append(n('span','players-meta',fmt(player.kbm_points)+' TP'));identity.append(n('span','players-meta',player.mctsSummary&&player.kbm_tier!=null?privateQueueName({queue_id:486}):player.mctsSummary?.label??tr('generated.players.season','Season')+' '+fmt(player.kbm_season)));top.append(identity,details);ranked.append(top);
    const rankedTotals=player.mctsSummary?.ranked;
    if(rankedTotals&&player.kbm_tier==null)identity.append(n('span','players-meta',tr('generated.players.latestRank','Rank tier')+' —'));
    const hasStandingDetails=[player.kbm_rank,player.kbm_peak_tier,player.kbm_dodges,player.kbm_prev_rank,player.kbm_trend,
      player.kbm_matches_in_tier,player.kbm_region_id,player.kbm_last_played,player.kbm_recommended_tier].some(value=>value!=null);
    if(player.mctsSummary&&player.kbm_tier!=null&&hasStandingDetails)profileStats(details,[
      [tr('generated.players.rank','Rank'),player.kbm_rank>0?'#'+fmt(player.kbm_tier===26&&player.kbm_rank>100?player.kbm_rank-100:player.kbm_rank):'—'],
      [tr('generated.players.highestRank','Highest rank'),profileRank(player.kbm_peak_tier,null).name],
      [tr('generated.players.dodged','Dodged'),fmt(player.kbm_dodges)],
      ...(player.kbm_prev_rank>0?[[tr('generated.players.prev','Prev'),'#'+fmt(player.kbm_prev_rank)]]:[]),
      ...(player.kbm_trend!=null?[[tr('generated.players.trend','Trend'),(player.kbm_trend>0?'+':'')+fmt(player.kbm_trend)+' TP']]:[]),
      ...(player.kbm_matches_in_tier!=null?[[tr('mctsProfile.matchesInTier','Matches in tier'),fmt(player.kbm_matches_in_tier)]]:[]),
      ...(player.kbm_region_id>0?[[tr('generated.players.region','Region'),({1:'North America',2:'Europe'})[player.kbm_region_id]||'#'+player.kbm_region_id]]:[]),
      ...(player.kbm_recommended_tier!=null?[[tr('mctsProfile.recommendedTier','Recommended tier'),profileRank(player.kbm_recommended_tier,null).name]]:[]),
      ...(Number.isFinite(Date.parse(player.kbm_last_played))?[[tr('generated.players.lastObserved','Last observed'),date(player.kbm_last_played)]]:[])
    ]).classList.add('players-ranked-standing');
    else if(rankedTotals)profileStats(details,[
      [tr('generated.players.kills','Kills'),fmt(rankedTotals.kills)],
      [tr('generated.players.deaths','Deaths'),fmt(rankedTotals.deaths)],
      [tr('generated.players.assists','Assists'),fmt(rankedTotals.assists)],
      [tr('common.metrics.kda','KDA'),rankedTotals.kda?.toFixed(2)]
    ]);
    else profileStats(details,[[tr('generated.players.rank','Rank'),num(player.kbm_rank)>0?'#'+fmt(num(player.kbm_tier)===26&&num(player.kbm_rank)>100?num(player.kbm_rank)-100:player.kbm_rank):'—'],[tr('generated.players.prev','Prev'),num(player.kbm_prev_rank)>0?'#'+fmt(player.kbm_prev_rank):'—'],[tr('generated.players.trend','Trend'),fmt(player.kbm_trend)],[tr('common.metrics.deserted','Deserted'),fmt(player.kbm_leaves)]]);
    // The league reply may carry only a tier. Keep the existing ranked
    // counters visible with their own scope and never mix two records.
    const scoped=rankedTotals&&(player.kbm_wins==null||player.kbm_losses==null);
    const wins=num(scoped?rankedTotals.wins:player.kbm_wins),losses=num(scoped?rankedTotals.losses:player.kbm_losses);
    if(scoped&&player.kbm_tier!=null&&wins!=null&&losses!=null)ranked.append(n('div','players-meta',player.mctsSummary.label+' · '+privateQueueName({queue_id:486})));
    const matches=wins!=null&&losses!=null?wins+losses:null,record=n('dl','players-ranked-record');for(const [label,value] of [[tr('generated.players.wins','Wins'),fmt(wins)],[tr('generated.players.losses','Losses'),fmt(losses)],[tr('common.metrics.winRate','Win rate'),rate(matches>0?wins/matches*100:null)]]){const pair=n('div');pair.append(n('dt','players-meta',label),n('dd','',value));record.append(pair);}ranked.append(record);
    const ratings=Array.isArray(raw.queueRatings)?raw.queueRatings:[],rating=ratings.find(row=>Number(row.queue_id)===486),glicko=n('div','players-profile-glicko');glicko.setAttribute('aria-label',ui('generated.players.glicko2Rating','Glicko rating'));
    if(rating){const title=n('div','players-glicko-title');title.append(n('strong','',fmt(rating.mu)),n('span','players-meta',tr('generated.players.glicko2Rating','Glicko rating')));glicko.append(title);const values=n('dl','players-glicko-grid');for(const [label,value] of [[tr('generated.players.deviation','Deviation'),fmt(rating.phi)],[tr('generated.players.volatility','Volatility'),num(rating.volatility)!=null?Number(rating.volatility).toFixed(4):'—']]){const pair=n('div');pair.append(n('dt','players-meta',label),n('dd','',value));values.append(pair);}glicko.append(values);const results=n('dl','players-ranked-record');for(const [label,value] of [[tr('generated.players.wins','Wins'),fmt(rating.wins)],[tr('generated.players.losses','Losses'),fmt(rating.losses)],[tr('common.metrics.winRate','Win rate'),rate(recordWinRate(rating.wins,rating.matches_played,null))]]){const pair=n('div');pair.append(n('dt','players-meta',label),n('dd','',value));results.append(pair);}glicko.append(results);}
    else if(player.mctsSummary){
      const recent=player.mctsSummary.recent;
      if(recent){
        const heading=tr('generated.players.recentMatches','Recent matches')+' · '+tr('common.playerChampions.allQueues','All queues');
        glicko.setAttribute('aria-label',heading);
        glicko.append(n('strong','',heading));
        profileStats(glicko,[[tr('generated.players.wins','Wins'),fmt(recent.wins)],
          [tr('generated.players.losses','Losses'),fmt(recent.losses)],
          [tr('common.metrics.winRate','Win rate'),rate(recent.winRate)],
          [tr('common.metrics.kda','KDA'),recent.kda?.toFixed(2)],
          [tr('generated.players.dodged','Dodged'),fmt(recent.dodges)],
          [tr('generated.players.playtime','Playtime'),privatePlaytime(recent.total('duration_seconds'))],
          ...recent.rates]);
      }else glicko.hidden=true;
    }
    else glicko.append(paragraph(tr('generated.players.noRankedRatingYet','No ranked rating yet')));ranked.append(glicko);fragment.append(ranked);
    const otherRatings=ratings.filter(row=>Number(row.queue_id)!==486);if(otherRatings.length){const other=panel(tr('generated.players.rating','Queue ratings'));table(other,[tr('generated.players.queue','Queue'),tr('generated.players.rating','Rating'),tr('generated.players.deviation','Deviation')],otherRatings.map(row=>[fmt(row.queue_id),fmt(row.mu),fmt(row.phi)]));fragment.append(other);}return fragment;
  }
  function profileMatchKda(row) {
    if(mctsMode()||row.source==='mcts')return row.dodged?'—':mctsKda(row.kills,row.deaths,row.assists)?.toFixed(2)??'—';
    return [row.kills,row.deaths,row.assists].every(value=>num(value)!=null)?((num(row.kills)+num(row.assists)/2)/Math.max(num(row.deaths),1)).toFixed(2):'—';
  }
  function eventStats(row) {
    if(!mctsMode()||row.dodged||!row.event_stats)return null;
    const {level,...values}=row.event_stats;
    const label=level==null?'MCTS':tr('discovery.match.matchLevel','Match level')+' '+fmt(level);
    if(!Object.keys(values).length)return n('span','players-meta',label);
    const details=n('details'),grid=n('div','players-champion-metric-grid');
    details.append(n('summary','players-inline-link',label));
    // Legacy names have no verified Paladins equivalents. Never add these
    // events to totals already counted in the career projection.
    for(const [key,value] of Object.entries(values)){
      const cell=n('span');
      cell.append(n('code','',key+' '),document.createTextNode(fmt(value)));
      grid.append(cell);
    }
    details.append(grid);
    return details;
  }
  function profileMatchFlags(row,mobile=false) {
    const stats=mobile?null:eventStats(row);
    const group=n(stats?'div':'span','players-profile-match-flags');
    group._performanceTags=row.performance_tags;
    if(stats)group.append(stats);
    return group;
  }
  function profileMatchIcon(name) {const normalized=String(name||'').toLowerCase().replace(/[^a-z]/g,''),exceptions={bettylabomba:'BettyLaBomba',bombking:'BombKing',shalin:'ShaLin',maldamba:"Mal'Damba",vii:'VII'},image=n('img');image.src=normalized?'/images/champions/Champion '+(exceptions[normalized]||String(name).trim())+' Icon.avif':'/images/champions/Champion_Generic_Icon.avif';image.alt='';image.loading='lazy';image.onerror=()=>{image.onerror=null;image.src='/images/champions/Champion_Generic_Icon.avif';};return image;}
  function profileChampionCell(row) {const box=n('span','players-profile-match-champion');box.append(profileMatchIcon(row.champion_name),n('span','',row.champion_name||'—'));return box;}
  function profileMatchResult(row) {if(mctsMode()&&row.dodged)return n('span','players-profile-match-result',tr('generated.players.dodged','Dodged'));const winner=String(row.win_status||'').toLowerCase(),el=n('span','players-profile-match-result',winner==='winner'?tr('generated.players.win','Win'):winner==='loser'?tr('generated.players.loss','Loss'):(row.win_status||'—'));if(winner==='winner'||winner==='loser')el.classList.add('is-'+winner);return el;}

  function profileMatchMap(row) {if(mctsMode()&&(row.dodged||!row.map))return '—';const name=row.map||tr('generated.players.unknownMap','Unknown map');return Number(row.queue_id)===486?String(name).replace(/^Ranked\s+/i,''):String(name);}
  function profileMatchClock(value) {if(num(value)==null)return '—';const seconds=Math.max(0,Math.round(Number(value)));return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');}
  function historyQueueName(row) {
    const label=privateQueueName(row);
    const mode=row.map&&(label.startsWith('Custom ')||MCTS_QUEUE_LABELS[row.queue_id])?label.split(' — ')[0]:label;
    return row.region&&!row.dodged?mode+' · '+row.region:mode;
  }
  function profileMatchQueue(row) {const box=n('div','players-match-queue'),mode=mctsMode()?historyQueueName(row):Number(row.queue_id)===486?tr('generated.players.ranked','Ranked'):row.queue_id?tr('generated.players.casual','Casual'):tr('generated.players.unknown','Unknown'),map=profileMatchMap(row);box.append(n('span','',mode),n('span','players-meta',map));box.lastChild.title=map;return box;}
  function profileMatchPath(row,older) {
    const query=mctsMode()&&positive(row.player_id)?'?player='+row.player_id:older?'?source=archive':'';
    return '/matches/'+row.match_id+query;
  }
  function profileMatchMobile(entries,older) {
    const list=n('div','players-profile-mobile-matches');for(const row of entries){const card=link('',positive(row.match_id)?profileMatchPath(row,older):'/matches','players-profile-mobile-match'),copy=n('span','players-profile-mobile-copy'),heading=n('span','players-match-mobile-heading'),scores=n('span','players-profile-mobile-scores');
      heading.append(n('strong','',row.champion_name||'—'),profileMatchResult(row));copy.append(n('span','players-profile-mobile-id','#'+String(row.match_id??'—')),profileMatchFlags(row,true),heading,n('span','players-meta',(mctsMode()?historyQueueName(row):Number(row.queue_id)===486?tr('generated.players.ranked','Ranked'):tr('generated.players.casual','Casual'))+(mctsMode()&&!row.map?'':' · '+profileMatchMap(row))),n('span','players-meta',date(row.entry_datetime)));
      scores.append(n('strong','',[row.kills,row.deaths,row.assists].map(fmt).join(' / ')),n('span','players-meta',profileMatchKda(row)+' '+tr('generated.players.kda','KDA')),n('span','players-meta',profileMatchClock(row.duration_seconds)));card.append(profileMatchIcon(row.champion_name),copy,scores);
      // Keep the disclosure outside the match link for keyboard and touch.
      const stats=eventStats(row);
      if(stats){const entry=n('div');entry.append(card,stats);list.append(entry);}else list.append(card);
    }return list;
  }
  function profileRecentMatches(ctx,id,mcts=false,initialPage=null,sharedHistory=false) {
    const section=n('section','players-profile-recent'),title=n('h2','players-section-title',tr('generated.players.recentMatches','Recent matches')),sources=n('div','players-controls'),output=n('div'),controls=n('div','players-profile-match-controls');section.append(title,sources,output,controls);let pageNumber=1;const limit=25;let older=false;let seeded=initialPage==null;
    const recent=button(mctsMode()?tr('generated.players.recentMatches','Recent matches'):tr('history.recent','Past 30 days'),()=>{older=false;pageNumber=1;void load();}),past=button(tr('history.loadOlderMatches','Load older matches'),()=>{older=true;pageNumber=1;void load();});sources.append(recent,past,link(tr('generated.stats.playerCharts','Player charts'),'/stats/player/'+id+'/charts','players-inline-link'));
    // Overview reuses the same validated 50 events as the chart and account.
    // Only the standalone Matches tab needs another paginated request.
    if(sharedHistory||window.DiscoveryApi?.mctsRead)past.hidden=true;
    const loader=window.DiscoveryArchive.createLoader({request:sharedHistory?()=>mctsRecent(ctx,id):mctsMode()?async path=>publicRead(await previewRead(path),id):App.request,current:()=>active(ctx),changed:async result=>{
      output.setAttribute('aria-busy',String(result.status==='loading'));recent.disabled=result.status==='loading';past.disabled=result.status==='loading';recent.setAttribute('aria-pressed',String(!older));past.setAttribute('aria-pressed',String(older));title.textContent=older?tr('history.older','Older'):tr('generated.players.recentMatches','Recent matches');controls.replaceChildren();
      if(result.status==='loading'){state(output,tr('generated.players.loading','Loading…'));return;}
      if(result.status==='error'){if(mctsMode()&&previewDenied(result.error)){clearPreview(ctx,id,result.error);return;}failure(output,result.error,()=>loader.retry());return;}
      if(result.status!=='ready')return;
      let rawEntries;try{rawEntries=sharedHistory?result.data.slice((pageNumber-1)*limit,pageNumber*limit):mctsMode()?recentRows(result.data,id,await championReferences().catch(()=>null),ctx.mctsIdentity.match_metrics):mcts?window.DiscoveryArchive.mctsHistory(result.data,id):rows(result.data);}catch(error){failure(output,error,()=>loader.retry());return;}if(!active(ctx)||loader.snapshot()!==result)return;let references=null;if(rawEntries.some(row=>!row.champion_name&&positive(row.champion_id))){try{references=await championReferences();}catch{}if(!active(ctx)||loader.snapshot()!==result)return;}const entries=[...new Map(rawEntries.map(row=>[String(row.match_id),references&&!row.champion_name?championIdentity(row,references):row])).values()];output.replaceChildren();
      if(!entries.length)output.append(paragraph(older?tr('history.noOlderMatches','No older matches found.'):tr('generated.players.noMatchesRecordedYet','No matches recorded yet.')));
      else table(output,[tr('generated.players.match.0335207','Match'),tr('generated.players.flags','Flags'),tr('generated.players.champion','Champion'),tr('generated.players.queue','Queue'),tr('common.playerChampions.killsShort','K'),tr('common.playerChampions.deathsShort','D'),tr('common.playerChampions.assistsShort','A'),'KDA',tr('generated.players.result','Result'),tr('generated.players.time','Time'),tr('generated.players.played','Played')],entries.map(row=>[positive(row.match_id)?link('#'+String(row.match_id),profileMatchPath(row,older&&!mcts)):fmt(row.match_id),profileMatchFlags(row),profileChampionCell(row),profileMatchQueue(row),fmt(row.kills),fmt(row.deaths),fmt(row.assists),profileMatchKda(row),profileMatchResult(row),profileMatchClock(row.duration_seconds),date(row.entry_datetime)]),tr('generated.players.recentMatches','Recent matches'));
      if(entries.length)output.append(profileMatchMobile(entries,older&&!mcts));
      if(!mctsMode()&&window.DiscoveryPlayerName?.mountMatchTags)output.querySelectorAll('.players-profile-match-flags').forEach(group=>window.DiscoveryPlayerName.mountMatchTags(group,group._performanceTags));
      const info=n('span','players-meta',tr('generated.players.page','Page')+' '+pageNumber+' · '+entries.length+' '+tr('generated.players.paginationShown','shown')),nav=n('div','players-profile-match-pager'),prev=button('‹ '+tr('generated.players.previous','Previous'),()=>{if(pageNumber>1){pageNumber--;void load();}}),next=button(tr('generated.players.next','Next')+' ›',()=>{pageNumber++;void load();});prev.disabled=pageNumber===1;next.disabled=sharedHistory?pageNumber*limit>=result.data.length:rawEntries.length<limit||(mctsMode()&&pageNumber*limit>=50);nav.append(prev,next);controls.append(info,nav);
    }});
    const load=()=>{if(!seeded){seeded=true;loader.seed(initialPage,{older:false,page:pageNumber});return;}loader.run(mcts?window.DiscoveryArchive.mctsPlayerMatches(id,limit,(pageNumber-1)*limit):window.DiscoveryArchive.playerMatches(id,older,limit,(pageNumber-1)*limit),{older,page:pageNumber});};void load();return section;
  }

  function playerCharts(path,match) {
    if(mctsMode())return showProfile(path,[match[0],match[1],'charts']);
    const id=match[1],ctx=begin('player-'+id+'-charts',tr('generated.stats.playerCharts','Player charts'),'/players/'+id),sources=n('div','players-controls'),output=n('div'),controls=n('div','players-profile-match-controls');ctx.body.replaceChildren(sources,output,controls);let older=false,pageNumber=1;const limit=50;
    const recent=button(tr('history.recent','Past 30 days'),()=>{older=false;pageNumber=1;void load();}),past=button(tr('history.loadOlderData','Load older data'),()=>{older=true;pageNumber=1;void load();});sources.append(recent,past);
    const loader=window.DiscoveryArchive.createLoader({request:App.request,current:()=>active(ctx),changed:result=>{
      const busy=result.status==='loading';ctx.body.setAttribute('aria-busy',String(busy));output.setAttribute('aria-busy',String(busy));recent.disabled=busy;past.disabled=busy;recent.setAttribute('aria-pressed',String(!older));past.setAttribute('aria-pressed',String(older));controls.replaceChildren();
      if(busy){state(output,tr('generated.players.loading','Loading…'));return;}
      if(result.status==='error'){failure(output,result.error,()=>loader.retry());return;}
      if(result.status!=='ready')return;output.replaceChildren();const entries=rows(result.data);
      renderPlayerCharts(output,entries,older);
      const prev=button('‹ '+tr('generated.players.previous','Previous'),()=>{pageNumber--;void load();}),next=button(tr('generated.players.next','Next')+' ›',()=>{pageNumber++;void load();});prev.disabled=pageNumber===1;next.disabled=entries.length<limit;controls.append(n('span','players-meta',(older?tr('history.older','Older'):tr('history.recent','Past 30 days'))+' · '+tr('generated.players.page','Page')+' '+pageNumber),prev,next);
    }});
    const load=()=>loader.run(window.DiscoveryArchive.playerCharts(id,older,limit,(pageNumber-1)*limit),{older,page:pageNumber});void load();
  }
  function renderPlayerCharts(output,entries,older,mcts=false) {
    output.replaceChildren();
    const charts=[
      ['kda',tr('generated.stats.kdaHistory','KDA history'),['kills','deaths','assists']],
      ['dpm',tr('generated.stats.damagePerMinute','Damage per minute'),['damage_per_minute']],
    ];
    if(!mcts)charts.push(['rating',tr('generated.stats.glicko2Rating','Glicko-2 rating'),['rating']]);
    const names={kills:tr('common.playerChampions.killsShort','K'),deaths:tr('common.playerChampions.deathsShort','D'),assists:tr('common.playerChampions.assistsShort','A'),damage_per_minute:tr('generated.stats.damagePerMinute','Damage per minute'),rating:tr('generated.stats.glicko2Rating','Glicko-2 rating')};
    for(const [key,label,fields] of charts){
      if(!entries.length||mcts&&!entries.some(row=>fields.some(field=>num(row[field])!=null)))continue;
      const section=panel(label);
      const series=[...entries].reverse().map(row=>({
        date:date(row.entry_datetime),href:mcts?row.href:null,
        ...Object.fromEntries(fields.map(field=>[field,num(row[field])]))
      }));
      trendPlot(section,series,fields,field=>names[field],key);
      table(section,[tr('generated.matches.date.eb9a4bc','Date'),...fields.map(field=>names[field])],entries.map(row=>[
        mcts?link(date(row.entry_datetime),row.href):date(row.entry_datetime),
        ...fields.map(field=>fmt(row[field]))
      ]),label);
      output.append(section);
    }
    if(!output.children.length)output.append(paragraph(older&&!entries.length?tr('history.noOlderData','No older data found.'):tr('generated.stats.noKdaDataAvailable','No chart data available.')));
  }
  async function mctsPlayerCharts(ctx,id,url) {
    const older=url.searchParams.get('older')==='1',limit=50;
    const offset=/^\d{1,7}$/.test(url.searchParams.get('offset'))?Number(url.searchParams.get('offset')):0;
    const pageNumber=1+Math.floor(offset/limit);
    const history=await mctsRecent(ctx,id,older,offset);
    if(!active(ctx))return;
    const entries=history.filter(row=>!row.dodged&&row.stats_kept!==false).map(row=>({
      ...row,damage_per_minute:row.dpm,href:'/matches/'+row.match_id+'?player='+id
    }));
    const sources=n('div','players-controls'),output=n('div'),controls=n('div','players-profile-match-controls');
    ctx.body.replaceChildren(sources,output,controls);
    let queue=url.searchParams.get('queue');
    if(!/^\d{1,9}$/.test(queue))queue='all';
    const navigate=(past,next)=>{
      const params=new URLSearchParams();
      if(past)params.set('older','1');
      if(next>0)params.set('offset',String(next));
      if(queue!=='all')params.set('queue',queue);
      App.navigate('/stats/player/'+id+'/charts'+(params.size?'?'+params:''));
    };
    const recent=tr('generated.players.recentMatches','Recent matches');
    sources.append(button(recent,()=>navigate(false,0),!older),button(tr('history.loadOlderData','Load older data'),()=>navigate(true,0),older));
    const queues=[...new Set(entries.map(row=>row.queue_id))];
    if(queue!=='all'&&!queues.includes(Number(queue)))queues.push(Number(queue));
    const draw=()=>renderPlayerCharts(output,entries.filter(row=>queue==='all'||String(row.queue_id)===queue),older,true);
    if(queues.length)sources.append(select(tr('playerTrends.queue','Queue'),[['all',privateScopeName('all')],...trendQueues({queues})],queue,value=>{queue=value;draw();}));
    draw();
    const prev=button('‹ '+tr('generated.players.previous','Previous'),()=>navigate(older,offset-limit));
    const next=button(tr('generated.players.next','Next')+' ›',()=>navigate(older,offset+limit));
    prev.disabled=offset===0;next.disabled=history.length<limit;
    controls.append(n('span','players-meta',(older?tr('history.older','Older'):recent)+' · '+tr('generated.players.page','Page')+' '+pageNumber),prev,next);
  }

  async function profileEvidence(ctx,id,host,before) {
    try {
      const data=await App.request('/players/'+id+'/evidence',{timeoutMs:30000});if(!active(ctx))return;
      const evidence=[...(data.flagEvidence||[]).filter(row=>row.origin==='player_submitted'||row.origin==='automated').map(row=>({title:row.title||row.description,detail:row.description,match:row.matchId})),...(data.flags||[]).map(row=>({title:row.reason||row.voteType})),...(data.cosmeticEvidence||[]).map(row=>({title:row.name||row.kind,detail:row.reason}))];
      if(!evidence.length)return;const section=panel(tr('moderation.evidence','Evidence'));section.classList.add('players-profile-evidence');
      for(const row of evidence){const item=n('div','players-profile-evidence-item');item.append(n('span','',row.title||'—'));if(row.detail&&row.detail!==row.title)item.append(n('span','players-meta',row.detail));if(positive(row.match))item.append(link(tr('generated.players.match.0335207','Match')+' '+row.match,'/matches/'+row.match));section.append(item);}
      section.append(link(tr('moderation.evidencePortal','Evidence portal'),'/players/'+id+'/evidence'));host.insertBefore(section,before);
    } catch(error) { if(Number(error.status)!==404&&active(ctx)){const section=panel(tr('moderation.evidence','Evidence'));failure(section,error,()=>{section.remove();void profileEvidence(ctx,id,host,before);});host.insertBefore(section,before);} }
  }

  function profileTrends(ctx,id) {
    const section=panel();section.classList.add('players-profile-trends','players-profile-trends-pro');section.setAttribute('aria-label',tr('playerTrends.title','Player trends'));
    const controls=n('div','players-profile-trend-controls'),caption=n('p','players-meta'),output=n('div');section.append(controls,caption,output);
    const labels={elo:['playerTrends.elo','ELO'],winRate:['common.metrics.winRate','Win rate'],dpm:['common.metrics.dpm','Damage / min'],wpm:['common.metrics.wpm','Weapon / min'],apm:['common.metrics.apm','Ability / min'],hpm:['common.metrics.hpm','Healing / min'],shpm:['common.metrics.shpm','Self healing / min'],spm:['common.metrics.spm','Shielding / min'],gpm:['common.metrics.gpm','Credits / min'],egpm:['common.metrics.egpm','Effective credits / min'],kda:['common.metrics.kda','KDA'],kpm:['common.metrics.kpm','Kills / min'],deaths_per_minute:['common.metrics.deathsPerMinute','Deaths / min']};
    let days=30,queue=486,metric='elo',mode='daily',sequence=0,controller,source;
    const renderControls=()=>{controls.replaceChildren();controls.append(select(tr('playerTrends.metric','Metric'),Object.entries(labels).filter(([key])=>source?source.metrics.includes(key):queue===486||key!=='elo').map(([key,[translation,fallback]])=>[key,tr(translation,fallback)]),metric,value=>{metric=value;void load();}),select(tr('playerTrends.queue','Queue'),trendQueues(source),String(queue),value=>{queue=Number(value);if(queue!==486&&metric==='elo')metric='winRate';void load();}));
      const segmented=(label,values,current,update)=>{const box=n('div','players-profile-trend-segment'),title=n('span','players-meta',label),group=n('div','players-profile-trend-segment-buttons');box.append(title,group);for(const [value,text] of values){const b=button(text,()=>update(value));b.classList.toggle('is-active',value===current);b.setAttribute('aria-pressed',String(value===current));group.append(b);}controls.append(box);};
      segmented(tr('playerTrends.window','Window'),[['7',tr('generated.stats.last7Days','Last 7 days')],['30',tr('generated.stats.last30Days','Last 30 days')]],String(days),value=>{days=Number(value);void load();});
      if(metric!=='elo')segmented(tr('playerTrends.metric','Display'),[['daily',tr('playerTrends.daily','Daily')],['cumulative',tr('playerTrends.cumulative','Cumulative')]],mode,value=>{mode=value;void load();});
    };
    const load=async()=>{
      controller?.abort();controller=new AbortController();
      const current=++sequence;
      // Overview has no preloaded match window; opening the Matches tab owns
      // that 50-event read. Keep the existing empty state until it exists.
      if(mctsMode()&&!ctx.mctsHistory){state(output,tr('playerTrends.empty','No trend data available.'));return;}
      state(output,tr('generated.players.loading','Loading…'));
      try{
        if(mctsMode()&&!source){
          source=await mctsTrendSource(ctx,id);
          if(!active(ctx)||current!==sequence)return;
          if(!source.metric){state(output,tr('playerTrends.empty','No trend data available.'));return;}
          queue=source.queue;metric=source.metric;
        }
        renderControls();
        const data=source?mctsTrendWindow(source,queue,days):await App.request('/players/'+id+'/trends?'+new URLSearchParams({days:String(days),queueId:String(queue)}),{signal:controller.signal,timeoutMs:30000});if(!active(ctx)||current!==sequence)return;if(!source&&(!Array.isArray(data.buckets)||!Array.isArray(data.totals)||!Array.isArray(data.globalTotals)))throw Error('Invalid trend response');
        caption.textContent=data.coverage?.availableFrom?tr('playerTrends.coverage','Available from {date}',{date:date(data.coverage.availableFrom)}):tr('playerTrends.noCoverage','Coverage unavailable');output.replaceChildren();const name=()=>tr('playerTrends.account','Account'),series=trendSeries(data,[0],metric,mode);if(!series.some(row=>num(row[0])!=null)){output.append(paragraph(tr('playerTrends.empty','No trend data available.')));return;}trendPlot(output,series,[0],name,metric);
        const legend=n('div','players-profile-trend-legend');legend.append(n('span','players-profile-trend-line'),n('span','players-meta',name()));output.append(legend);
        if(metric!=='elo'){const details=n('details','players-section players-profile-trend-details');details.append(n('summary','players-inline-link',tr('generated.matches.details','Details')));trendDetails(details,data,[0],name,metric);output.append(details);}
      }catch(error){
        if(!active(ctx)||current!==sequence)return;
        if(mctsMode()&&previewDenied(error)){clearPreview(ctx,id,error);return;}
        failure(output,error,load);
      }
    };void load();return section;
  }
  function renderProfileOverview(ctx,id,raw,player) {
    const grid=n('div','players-profile-grid'),left=n('div','players-profile-left'),right=n('aside','players-profile-right');ctx.body.append(grid);grid.append(left,right);if(mctsMode())mctsAccount(ctx,id,raw,player,left,right);
    else {left.append(profileAccount(player));right.append(profileRanked(player,raw));}
    const access=raw.access??player.access;if(access&&access.fullAccess===false)left.append(n('p','players-note',ui('discovery.players.limitedProfile','This profile has limited access. Sign in and complete the required account verification for full statistics.')));
    left.append(profileTrends(ctx,id));
    if(mctsMode()&&ctx.mctsHistory)left.append(profileRecentMatches(ctx,id,false,null,true));
  }
  // Paladins account level from XP: T(L) = 10,000 x L x (L+3) XP to reach L+1.
  // level = 1 + floor((sqrt(9 + xp/2500) - 3) / 2), capped at 999.
  function accountLevel(xp){const value=num(xp);if(value==null||value<0)return null;return Math.min(999,1+Math.floor((Math.sqrt(9+value/2500)-3)/2));}
  function privateSeconds(value){const seconds=num(value);return seconds==null||seconds<0?null:Math.round(seconds);}
  function privatePlaytime(seconds){return seconds==null?'—':Math.floor(seconds/3600)+'h '+Math.floor(seconds%3600/60)+'m';}
  function privateKda(kills,deaths,assists){return mctsKda(num(kills),num(deaths),num(assists))?.toFixed(2)??'—';}
  function privateKdaText(row){return privateKda(row.kills,row.deaths,row.assists);}
  function privateResult(row){return profileMatchResult({win_status:row.dodged===true?tr('generated.players.dodged','Dodged'):row.win===true?'winner':row.win===false?'loser':''});}
  // Queue registry mirrors paladinscat-wiki/documents/04-game-data/queue-ids.md: id -> [resolved name, scope].
  const PRIVATE_QUEUES={423:['Custom Siege — Stone Keep','special'],424:['Casual Siege','casual'],425:['Siege Training','special'],426:['Custom Siege — Bazaar','special'],427:['Practice','special'],428:['Competitive GamePad','ranked'],429:['Retired queue','special'],430:['Custom Siege — Timber Mill','special'],431:['Custom Siege — Fish Market','special'],432:['Custom Siege — Frozen Guard','special'],433:['Custom Siege — Frog Isle','special'],434:['Shooting Range','special'],437:['Payload','special'],438:['Custom Siege — Jaguar Falls','special'],439:['Custom Siege — Ice Mines','special'],440:['Custom Siege — Serpent Beach','special'],441:['Challenge TP','special'],442:['Challenge FP','special'],443:['Challenge IP','special'],444:['Tutorial','special'],446:['PvE — Hands That Bind','special'],447:['PvE — Los Pollos Fernandos','special'],448:['PvE — High Rollers','special'],449:['PvE — HnS','special'],450:['PvE — Leap Frogs','special'],451:['PvE — Survival','special'],452:['Casual Onslaught','onslaught'],453:['Onslaught Training','special'],454:['Custom Onslaught — Snowfall Junction','special'],455:['Custom Onslaught — Primal Court','special'],458:['Custom Siege — Brightmarsh','special'],459:['Custom Siege — Splitstone Quarry','special'],462:['Custom Onslaught — Foreman Rise','special'],464:['Custom Onslaught — Magistrate Archives','special'],465:['Classic Siege','special'],468:['Custom TDM — Trade District','special'],469:['Team Deathmatch','tdm'],470:['TDM Training','special'],471:['Custom TDM — Foreman Rise','special'],472:['Custom TDM — Magistrate Archives','special'],473:['Custom Siege — Ascension Peak','special'],474:['Battlegrounds Solo','special'],475:['Battlegrounds Duo','special'],476:['Battlegrounds Quad','special'],477:['Event — Ascension Peak','special'],478:['Event — Rise of Furia','special'],479:['Custom TDM — Abyss','special'],480:['Custom TDM — Throne','special'],483:['Custom Onslaught — Marauder Port','special'],484:['Custom TDM — Dragon Arena','special'],485:['Custom Siege — Warder Gate','special'],486:['Ranked Siege','ranked'],487:['Custom Siege — Shattered Desert','special'],488:['Event — End Times','special'],489:['Custom Event — End Times','special'],999:['Multi Queue','special'],10210:['Custom Siege — Stone Keep (Night)','special'],10219:['Custom Siege — WIP East Watch','special'],10220:['Custom Siege — WIP Moss Garden','special'],10221:['Custom Siege — WIP Salt','special'],10222:['Custom Siege — WIP Sand Bridge','special'],10223:['Custom Siege — WIP Sierra','special'],10224:['Custom Siege — WIP Undercity','special'],10225:['Custom Siege — WIP Waterway','special'],10256:['Custom Siege — LIVE Dawnforge','special'],10297:['TDM Training','special'],10332:['Arcade','special'],10348:['Wave Defense Party Beta','special'],10362:['Wave Defense Public Beta','special'],10367:['Newcomer','special'],10369:['Experiment — Subclasses','special']};
  // The website's queue-labels.ts and queue-ids.md distinguish the name
  // of a legacy queue from inclusion in the current ranked statistics.
  const MCTS_QUEUE_SCOPE={424:'casual',452:'onslaught',469:'tdm',486:'ranked'};
  const MCTS_QUEUE_LABELS={
    1:'Casual Queue',2:'KBM',4:'1v1',8:'Team Queue',16:'Open',32:'Doomspire',
    428:'Ranked Siege (Controller)',437:'Casual Payload',451:'PvE Survival',
    469:'Casual Team Deathmatch',474:'Casual Battlegrounds Solo',
    475:'Casual Battlegrounds Duo',476:'Casual Battlegrounds Quad',
    10200:"KOTH — Magistrate's Archives",
    10201:"KOTH — Snowfall Junction",
    10202:"KOTH — Marauder's Port",
    10203:"KOTH — Trade District",
    10215:"Siege — Jaguar Falls Rework",
    10217:"Siege — WIP Bog District",
    10218:"Siege — WIP Crossing",
    10239:"Siege — Stone Keep (Day)",
    10253:"Custom Siege — Warder's Gate",
    10298:"TDM — Snowfall Junction",
    10299:"Siege — WIP Serpent Beach V2",
    10312:"Custom Siege — Timber Mill V1",
    10324:"Custom Payload — Hidden Temple",
    10337:"Custom Payload — Frostbite Cavern",
    10338:"Custom Payload — Greenwood Outpost",
    10354:"Custom Onslaught — Ascension Peak",
    10355:"Custom Onslaught — Brightmarsh",
    10356:"Custom Onslaught — Bazaar",
    10357:"Onslaught — Snowfall Junction",
    10364:"Custom TDM — Trade District Classic",
    10365:"Custom TDM — Dragon's Call",
    10366:"KOTH — Trade District Classic",
  };
  function privateQueueInfo(row) {
    const id=num(row&&row.queue_id),hit=id==null?null:PRIVATE_QUEUES[id];
    if(mctsMode()&&id!=null){
      const name=MCTS_QUEUE_LABELS[id]||hit?.[0]||tr('generated.players.queueId','Queue')+' #'+id;
      return {id,name,scope:MCTS_QUEUE_SCOPE[id]||'special'};
    }
    return {id,name:hit?hit[0]:id==null?tr('generated.players.unknown','Unknown'):tr('generated.players.queueId','Queue')+' #'+id,scope:hit?hit[1]:'special'};
  }
  function privateScopeName(scope) {
    return scope==='ranked'?tr('generated.players.ranked','Ranked'):scope==='casual'?tr('generated.players.casual','Casual'):scope==='tdm'?tr('generated.players.teamDeathmatch','Team Deathmatch'):scope==='onslaught'?tr('generated.players.onslaught','Onslaught'):scope==='special'?tr('generated.players.special','Special'):tr('generated.players.allQueues','All queues');
  }
  function privateScopeOf(row){return privateQueueInfo(row).scope;}
  function privateQueueName(row){return privateQueueInfo(row).name;}
  function privateQueue(row) {
    const info=privateQueueInfo(row),box=n('div','players-match-queue');
    box.append(n('span','',info.name),n('span','players-meta',privateScopeName(row.scope??info.scope)));
    return box;
  }
  function privateMatches(data) {
    const seen=new Map();
    (data.matches||[]).forEach((row,index)=>{if(row&&typeof row==='object')seen.set(row.match_id==null?'#'+index:String(row.match_id),row);});
    return [...seen.values()].sort((a,b)=>(Date.parse(b.entry_datetime)||0)-(Date.parse(a.entry_datetime)||0));
  }
  function privateTotals(data,matches,scope='all') {
    const inScope=row=>scope==='all'||privateScopeOf(row)===scope,scoped=scope==='all'?matches:matches.filter(inScope);
    const stats=(data.champion_stats||[]).filter(row=>row&&typeof row==='object'&&inScope(row)),sum=(list,key)=>list.reduce((total,row)=>total+(num(row[key])??0),0),known=(list,key)=>list.some(row=>num(row[key])!=null),decisive=scoped.filter(row=>typeof row.win==='boolean');
    let wins=null,losses=null,games=null;
    if(stats.length){if(known(stats,'wins'))wins=sum(stats,'wins');if(known(stats,'losses'))losses=sum(stats,'losses');games=known(stats,'games')?sum(stats,'games'):wins!=null&&losses!=null?wins+losses:null;}
    else if(decisive.length){wins=decisive.filter(row=>row.win===true).length;losses=decisive.filter(row=>row.win===false).length;games=decisive.length;}
    const combat=stats.length&&known(stats,'kills')?stats:scoped,kills=known(combat,'kills')?sum(combat,'kills'):null,deaths=known(combat,'deaths')?sum(combat,'deaths'):null,assists=known(combat,'assists')?sum(combat,'assists'):null;
    const timed=scoped.filter(row=>privateSeconds(row.duration_seconds)!=null),captured=timed.reduce((total,row)=>total+privateSeconds(row.duration_seconds),0),whole=games==null||scoped.length>=games,seconds=timed.length&&whole?captured:null;
    const roster=stats.length?stats:scoped,championIds=new Set(roster.map(row=>row.champion_id).filter(value=>num(value)!=null));
    return {matches:scoped.length,games,wins,losses,winRate:wins!=null&&losses!=null&&wins+losses>0?100*wins/(wins+losses):null,kills,deaths,assists,kda:privateKda(kills,deaths,assists),seconds,champions:championIds.size||null};
  }
  function privateChampions(data,matches,scope='all') {
    const inScope=row=>scope==='all'||privateScopeOf(row)===scope,stats=(data.champion_stats||[]).filter(row=>row&&typeof row==='object'&&inScope(row)),byName=(a,b)=>String(a.champion_name||'').localeCompare(String(b.champion_name||''),locale());
    if(stats.length){const xp=new Map((data.champions||[]).map(row=>[Number(row.champion_id),num(row.xp)])),merged=new Map(),pick=(row,key)=>{const value=num(row[key]);return value==null?0:value;};
      for(const row of stats){const key=row.champion_id==null?String(row.champion_name||''):String(row.champion_id);if(!key)continue;const entry=merged.get(key)||{champion_id:row.champion_id,champion_name:row.champion_name,games:0,wins:0,losses:0,kills:null,deaths:null,assists:null,level:null};
        entry.games+=pick(row,'games');entry.wins+=pick(row,'wins');entry.losses+=pick(row,'losses');
        for(const field of ['kills','deaths','assists'])if(num(row[field])!=null)entry[field]=(entry[field]??0)+num(row[field]);
        merged.set(key,entry);}
      return [...merged.values()].map(row=>{const value=xp.get(Number(row.champion_id));return {...row,level:value!=null?masteryLevel(value):null,winRate:recordWinRate(row.wins,row.games,null)};}).sort((a,b)=>(num(b.games)??0)-(num(a.games)??0)||byName(a,b));}
    const entries=new Map();
    for(const row of scope==='all'?matches:matches.filter(inScope)){const key=row.champion_id==null?String(row.champion_name||''):String(row.champion_id);if(!key)continue;const entry=entries.get(key)||{champion_id:row.champion_id,champion_name:row.champion_name,games:0,wins:0,losses:0,kills:null,deaths:null,assists:null,level:null};entry.games+=1;if(row.win===true)entry.wins+=1;else if(row.win===false)entry.losses+=1;if(num(row.kills)!=null||num(row.deaths)!=null||num(row.assists)!=null){entry.kills=(entry.kills??0)+(num(row.kills)??0);entry.deaths=(entry.deaths??0)+(num(row.deaths)??0);entry.assists=(entry.assists??0)+(num(row.assists)??0);}entries.set(key,entry);}
    return [...entries.values()].map(row=>({...row,winRate:row.wins+row.losses>0?100*row.wins/(row.wins+row.losses):null})).sort((a,b)=>b.games-a.games||byName(a,b));
  }
  function privateScopes(data,matches) {
    const present=new Set([...(data.champion_stats||[]),...matches].map(row=>privateScopeOf(row)));
    return ['all',...['ranked','casual','tdm','onslaught','special'].filter(key=>present.has(key))];
  }
  function privateScopeBar(id,tab,scope,available) {
    const bar=n('div','players-profile-segment');
    for(const key of available){const b=button(privateScopeName(key),()=>App.navigate('/players/'+id+'/'+tab+(key==='all'?'':'?scope='+key)));b.classList.toggle('is-active',scope===key);b.setAttribute('aria-pressed',String(scope===key));bar.append(b);}
    return bar;
  }
  function privateQueueRows(data,matches,scope='all') {
    const inScope=row=>scope==='all'||privateScopeOf(row)===scope,stats=(data.champion_stats||[]).filter(row=>row&&typeof row==='object'&&inScope(row)),groups=new Map(),ensure=row=>{const info=privateQueueInfo(row),key=info.id==null?'?':String(info.id);let group=groups.get(key);if(!group){group={queue_id:info.id,name:info.name,scope:info.scope,games:0,wins:0,losses:0,kills:0,deaths:0,assists:0};groups.set(key,group);}return group;};
    if(stats.length){for(const row of stats){const group=ensure(row);for(const field of ['games','wins','losses','kills','deaths','assists'])group[field]+=num(row[field])??0;}}
    else for(const row of (scope==='all'?matches:matches.filter(inScope))){const group=ensure(row);group.games+=1;if(row.win===true)group.wins+=1;else if(row.win===false)group.losses+=1;for(const field of ['kills','deaths','assists'])group[field]+=num(row[field])??0;}
    return [...groups.values()].map(group=>({...group,winRate:group.wins+group.losses>0?100*group.wins/(group.wins+group.losses):null,kda:privateKda(group.kills,group.deaths,group.assists)})).sort((a,b)=>b.games-a.games||String(a.name).localeCompare(String(b.name),locale()));
  }
  function privateQueuePanel(data,matches,scope,title,compact=false) {
    const rows=privateQueueRows(data,matches,scope);
    if(!rows.length)return null;
    const card=panel(title||tr('generated.players.queues','Queues'));
    if(compact){table(card,[tr('generated.players.queue','Queue'),tr('generated.players.matches','Matches'),tr('common.metrics.winRate','Win rate')],rows.map(row=>[n('span','',row.name),fmt(row.games),rate(row.winRate)]),tr('generated.players.queues','Queues'));return card;}
    table(card,[tr('generated.players.queue','Queue'),tr('generated.players.matches','Matches'),tr('common.playerChampions.winsShort','Wins'),tr('common.playerChampions.lossesShort','Losses'),tr('common.metrics.winRate','Win rate'),tr('common.metrics.kda','KDA')],rows.map(row=>[n('span','',row.name),fmt(row.games),fmt(row.wins),fmt(row.losses),rate(row.winRate),row.kda]),tr('generated.players.queues','Queues'));
    return card;
  }
  function privateMatchSection(matches,title,publicId=null) {
    const path=row=>'/matches/'+row.match_id+(publicId?'?player='+publicId:'');
    const linked=row=>positive(row.match_id)&&(publicId||row.paladinscat_match===true);
    const section=n('section','players-profile-recent'),heading=n('h2','players-section-title',title),output=n('div');section.append(heading,output);
    if(!matches.length){output.append(paragraph(tr('generated.players.noMatchesRecordedYet','No matches recorded yet.')));return section;}
    table(output,[tr('generated.players.match.0335207','Match'),tr('generated.players.champion','Champion'),tr('generated.players.queue','Queue'),tr('common.playerChampions.killsShort','K'),tr('common.playerChampions.deathsShort','D'),tr('common.playerChampions.assistsShort','A'),tr('common.metrics.kda','KDA'),tr('generated.players.result','Result'),tr('generated.players.time','Time'),tr('generated.players.played','Played')],matches.map(row=>[linked(row)?link('#'+String(row.match_id),path(row)):n('span','','#'+String(row.match_id??'—')),profileChampionCell(row),privateQueue(row),fmt(row.kills),fmt(row.deaths),fmt(row.assists),profileMatchKda(row),privateResult(row),profileMatchClock(row.duration_seconds),date(row.entry_datetime)]),title);
    const list=n('div','players-profile-mobile-matches');
    for(const row of matches){const card=linked(row)?link('',path(row),'players-profile-mobile-match'):n('div','players-profile-mobile-match'),copy=n('span','players-profile-mobile-copy'),headingRow=n('span','players-match-mobile-heading'),scores=n('span','players-profile-mobile-scores');headingRow.append(n('strong','',row.champion_name||'—'),privateResult(row));copy.append(n('span','players-profile-mobile-id','#'+String(row.match_id??'—')),headingRow,n('span','players-meta',privateQueueName(row)+' · '+date(row.entry_datetime)));scores.append(n('strong','',[row.kills,row.deaths,row.assists].map(fmt).join(' / ')),n('span','players-meta',profileMatchKda(row)+' '+tr('generated.players.kda','KDA')),n('span','players-meta',profileMatchClock(row.duration_seconds)));card.append(profileMatchIcon(row.champion_name),copy,scores);list.append(card);}
    output.append(list);return section;
  }
  function privateOverview(host,data,id,matches,champions) {
    const totals=privateTotals(data,matches),level=num(data.account_level)??accountLevel(data.xp_level),grid=n('div','players-profile-grid'),left=n('div','players-profile-left'),right=n('aside','players-profile-right');
    const card=panel();card.classList.add('players-profile-account');card.setAttribute('aria-label',tr('playerProfile.accountOverview','Account overview'));
    const columns=n('div','players-profile-account-columns'),info=n('div'),overall=n('div','players-profile-overall'),top=n('div','players-profile-account-top');
    for(const value of [level!=null?'Lv '+fmt(level):null,tr('generated.players.privateAccount','Private account')]){if(!value)continue;if(top.childNodes.length)top.append(n('span','players-profile-separator','·'));top.append(n('span','players-meta',String(value)));}
    info.append(top);
    profileStats(info,[[tr('generated.players.playtime','Playtime'),privatePlaytime(totals.seconds)],[tr('generated.champions.champions','Champions'),fmt(totals.champions)],[tr('generated.players.playerId','Player ID'),String(data.player_id??id)]]);
    overall.append(n('h3','',tr('generated.players.overall','Overall')));
    profileStats(overall,[[tr('generated.players.totalMatches','Matches'),fmt(totals.games)],[tr('generated.players.totalWins','Wins'),fmt(totals.wins)],[tr('generated.players.totalLosses','Losses'),fmt(totals.losses)],[tr('common.metrics.winRate','Win rate'),rate(totals.winRate)],[tr('generated.players.kda','KDA'),totals.kda]]);
    columns.append(info,overall);card.append(columns);left.append(card);
    if(champions.length){const block=panel(tr('generated.champions.champions','Champions'));block.classList.add('players-profile-top-champions');table(block,[tr('generated.champions.name','Champion'),tr('generated.players.matches','Matches'),tr('common.metrics.winRate','Win rate'),tr('common.metrics.kda','KDA')],champions.slice(0,5).map(row=>[profileChampionCell(row),fmt(row.games),rate(row.winRate),privateKdaText(row)]),tr('generated.champions.champions','Champions'));left.append(block);}
    if(totals.kills!=null||totals.deaths!=null||totals.assists!=null){const combat=panel(tr('common.metrics.kda','KDA'));metrics(combat,[[tr('common.playerChampions.killsShort','K'),fmt(totals.kills)],[tr('common.playerChampions.deathsShort','D'),fmt(totals.deaths)],[tr('common.playerChampions.assistsShort','A'),fmt(totals.assists)],[tr('common.metrics.kda','KDA'),totals.kda]]);right.append(combat);}
    grid.append(left,right);host.append(grid);
    const queueOverview=privateQueuePanel(data,matches,'all');if(queueOverview)host.append(queueOverview);
    if(matches.length)host.append(privateMatchSection(matches.slice(0,25),tr('generated.players.recentMatches','Recent matches')));
  }
  function privateChampionStats(host,data,matches,scope,id) {
    const totals=privateTotals(data,matches,scope),champions=privateChampions(data,matches,scope),heading=n('div','players-tab-heading');heading.append(n('h2','players-section-title',tr('common.playerChampions.title','Champion stats')));host.append(heading,privateScopeBar(id,'champions',scope,privateScopes(data,matches)));
    if(!champions.length){host.append(paragraph(tr('generated.players.noMatchesRecordedYet','No matches recorded yet.')));return;}
    const summary=n('dl','players-metrics players-champion-summary');
    for(const [label,value] of [[tr('generated.champions.champions','Champions'),fmt(champions.length)],[tr('generated.players.matches','Matches'),fmt(totals.games)],[tr('common.metrics.winRate','Win rate'),rate(totals.winRate)]]){const pair=n('div');pair.append(n('dt','',label),n('dd','',value));summary.append(pair);}
    const card=panel(tr('common.playerChampions.title','Champion stats'));
    const showLevel=champions.some(row=>row.level!=null),head=[tr('generated.champions.name','Champion'),...(showLevel?[tr('common.playerChampions.sortLevel','Level')]:[]),tr('generated.players.matches','Matches'),tr('common.playerChampions.winsShort','Wins'),tr('common.playerChampions.lossesShort','Losses'),tr('common.metrics.winRate','Win rate'),tr('common.playerChampions.kdaShort','K / D / A'),tr('common.metrics.kda','KDA')],rows=champions.map(row=>[profileChampionCell(row),...(showLevel?[fmt(row.level)]:[]),fmt(row.games),fmt(row.wins),fmt(row.losses),rate(row.winRate),[row.kills,row.deaths,row.assists].map(fmt).join(' / '),privateKdaText(row)]);
    table(card,head,rows,tr('common.playerChampions.title','Player champion statistics'));
    const queues=privateQueuePanel(data,matches,scope);
    host.append(summary);
    if(queues)host.append(queues);
    host.append(card);
  }
  function privateHero(ctx,id,data) {
    const hero=n('section','players-panel players-profile-hero'),person=n('div','players-profile-person'),art=n('div','players-profile-art'),copy=n('div','players-profile-copy'),toolbar=n('div','players-controls players-profile-toolbar'),line=n('div','players-profile-name-line'),name=ctx.main.querySelector('h1'),level=num(data.account_level)??accountLevel(data.xp_level);
    if(name)line.append(name);
    line.append(n('span','players-directory-tag',tr('generated.players.privateAccount','Private account')));
    copy.append(line,paragraph('Default Ally Team'));
    if(level!=null)copy.append(n('p','players-meta',tr('generated.players.level','Level')+' '+fmt(level)));
    person.append(art,copy);hero.append(person,toolbar);ctx.body.append(hero);
    void identityArt(ctx,art,{name:data.name||data.gamer_tag||String(data.player_id??id),loading_frame:'Default Ally Team'});
  }
  async function renderMctsProfile(ctx,id,data,child='',url=null) {
    const matches=privateMatches(data),champions=privateChampions(data,matches),keys=matches.length||champions.length?['','matches','champions']:[''],selected=keys.includes(child)?child:'',available=privateScopes(data,matches),requested=url&&url.searchParams?url.searchParams.get('scope'):'',scope=available.includes(requested)?requested:'all';
    privateHero(ctx,id,data);ctx.main.querySelector('.players-hub-header')?.remove();
    tabs(ctx.body,id,selected,keys);
    const content=n('div','players-profile-tab-content');ctx.body.append(content);ctx.body=content;
    if(keys.length===1){content.append(n('p','players-note',tr('generated.players.privateProfileEmpty','No champion, loadout or inventory records are available for this account yet.')));return;}
    if(selected==='matches'){content.append(privateScopeBar(id,'matches',scope,available),privateMatchSection(scope==='all'?matches:matches.filter(row=>privateScopeOf(row)===scope),tr('generated.players.recentMatches','Recent matches')));return;}
    if(selected==='champions'){privateChampionStats(content,data,matches,scope,id);return;}
    privateOverview(content,data,id,matches,champions);
  }
  async function profileShell(ctx,id,raw,player,selected,outage=false) {
    await profileControls(ctx,id,raw,player);if(!ctx.current())return null;
    const [hero,notice,history,actions]=Array.from(ctx.body.children),copy=hero.querySelector('.players-profile-copy'),toolbar=hero.querySelector('.players-profile-toolbar');const nameLine=copy.querySelector('.players-profile-name-line');nameLine.append(history);if(!mctsMode()&&window.DiscoveryPlayerName){const tagHost=n('span','players-profile-tags');nameLine.append(tagHost);if(selected==='friends'||selected==='relationships'){
      window.DiscoveryPlayerName.mountStored?.(tagHost,undefined,id,player);
    }else{
      window.DiscoveryPlayerName.mountTags(tagHost,window.DiscoveryPlayerName.propsFromRow(player));
    }}toolbar.append(actions);ctx.main.querySelector('.players-hub-header')?.remove();
    ctx.body.replaceChildren(hero,notice);const nav=tabs(ctx.body,id,selected),content=n('div','players-profile-tab-content');ctx.body.append(content);if(!outage)void profileEvidenceTab(ctx,id,nav,selected);ctx.body=content;return content;
  }
  // The local relay serves normal public URLs. Recheck the identity on each visit and
  // coalesce in-flight reads only. Filters operate on this view's validated snapshot.
  const previewRequests=new Map();
  const openedMatchTabs=new Set();
  async function previewRead(path) {
    if(previewRequests.has(path))return previewRequests.get(path);
    const get=route=>App.request(route,{timeoutMs:30000,retries:0});
    const read=()=>window.DiscoveryApi?.mctsRead ? window.DiscoveryApi.mctsRead(get,path) : get(path);
    const request=read().catch(error=>{
      // On a player switch the relay sometimes refuses a read before
      // returning any identity. Repeat that exact refusal once. A returned
      // identity is always checked and never retried on an ownership error.
      if(/^\/players\/[1-9]\d*$/.test(path)&&error?.status===502&&error.data?.operation==='mcts.player.profile'&&
        error.data?.errorCode==='RELAY_OPERATION_FAILED'&&error.data?.error==='player mismatch')return read();
      throw error;
    });
    previewRequests.set(path,request);
    try{return await request;}finally{previewRequests.delete(path);}
  }
  function publicRead(raw,id) {
    for(const item of [raw,raw?.player]){
      if(!item)continue;
      if([item.is_private,item.private,item.private_profile,item.privacy_flag].some(value=>value!=null&&![false,0,'0'].includes(value))||String(item.status).toLowerCase()==='private'
        ||(item.stats_eligible!=null&&item.stats_eligible!==false)||(item.authoritative!=null&&item.authoritative!==false)
        ||(item.player_id!=null&&String(item.player_id)!==id)||(item.source!=null&&item.source!=='mcts')){
        throw Object.assign(new Error('Unavailable public player'),{status:403});
      }
    }
    if(raw?.player&&String(raw.player.id)!==id)throw Object.assign(new Error('Player mismatch'),{status:403});
    return raw;
  }
  function previewRow(row,references) {
    const champion=references?.ids.get(Number(row.champion_resolved_id||row.champion_id));
    const fallback=positive(row.champion_id)?tr('mctsProfile.championFallback','Champion #{value1}',{value1:row.champion_id}):'—';
    const role=champion?.role?.toLowerCase();
    return {...row,champion_name:champion?.name||row.champion_name||fallback,roleKey:role||'unknown',role:role?tr('common.roles.'+role,champion.role):'—',
      scope:privateScopeOf(row)};
  }
  function previewUnavailable(child) {
    const labels={history:['common.nameHistory.history','Name history'],actions:['generated.players.actions','Actions'],rating:['generated.players.glicko2Rating','Glicko rating']};
    const tab=profileTabs.find(([key])=>key===child);
    const label=tab?tr(profileTabKeys[child],tab[1]):labels[child]?tr(...labels[child]):tr('generated.players.player','Player');
    return 'MCTS · '+label+' · '+tr('discovery.players.operationUnavailable','Unavailable on this relay');
  }
  function previewDenied(error) {
    return [401,403].includes(Number(error?.status??error?.statusCode))||error?.data?.reason==='source_private_profile'||
      /privacy|private|redacted gamer tag/i.test(String(error?.data?.error??''));
  }
  function clearPreview(ctx,id,error) {
    if(!active(ctx))return;
    ctx.mctsDenied=true;
    const title=tr('generated.players.player','Player')+' '+id;
    header(ctx.main,title);
    document.title=title+' · PaladinsCat';
    ctx.body=ctx.mctsShell||ctx.body;
    ctx.main.append(ctx.body);
    failure(ctx.body,error?.data?.reason==='source_private_profile'?{status:404}:error);
  }
  const sourceCounters=['distance_traveled','kills_fire_giant','kills_gold_fury','kills_phoenix',
    'kills_siege_juggernaut','kills_wild_juggernaut','kills_bull_king'];
  const extraCounters=[
    ['kills_first_blood','firstBlood','First blood'],['kills_double','doubleKills','Double kills'],
    ['kills_triple','tripleKills','Triple kills'],['kills_quadra','quadraKill','Quadra kills'],
    ['kills_penta','pentaKill','Penta kills'],['spree_killing','spree','Killing sprees'],
    ['spree_shutdown','shutdown','Shutdowns'],['accolade_revenge','revenge','Revenge'],
    ['minion_kills','minionKills','Minion kills'],['building_kills','buildingKills','Structure kills'],
    ['kills_single','singleKills','Single kills'],['camps_cleared','campsCleared','Camps cleared'],
    ['spree_rampage','rampage','Rampage'],['spree_unstoppable','unstoppable','Unstoppable'],
    ['spree_divine','divine','Divine'],['spree_immortal','immortal','Immortal'],['spree_godlike','godlike','Godlike'],
    ['accolade_no_scope','noScope','No scope'],['accolade_hold_the_line','holdLine','Hold the line'],
    ['accolade_tower_dive','towerDive','Tower dive'],['accolade_obj_steal','objectiveSteal','Objective steals']
  ];
  function mctsMode() {return window.DiscoveryApi?.mctsPreview===true;}
  function mctsKda(kills,deaths,assists) {
    if([kills,deaths,assists].some(value=>counter(value)==null)||deaths===0)return null;
    return (kills+assists/2)/deaths;
  }
  const counter=value=>Number.isSafeInteger(value)&&value>=0?value:null;
  function previewTotals(entries) {
    function total(key) {
      let sum=0;
      for(const row of entries){if(counter(row[key])==null)return null;sum+=row[key];}
      return entries.length?counter(sum):null;
    }
    const wins=total('wins'),losses=total('losses'),games=total('games');
    const kills=total('kills'),deaths=total('deaths'),assists=total('assists');
    const kda=mctsKda(kills,deaths,assists);
    const winRate=wins!=null&&losses!=null&&wins+losses>0?100*wins/(wins+losses):null;
    return {games,wins,losses,winRate,kills,deaths,assists,kda,total};
  }
  function previewGroups(entries,key) {
    const groups=new Map();
    for(const row of entries){
      if(!groups.has(row[key]))groups.set(row[key],[]);
      groups.get(row[key]).push(row);
    }
    return [...groups.values()].map(group=>({...group[0],...previewTotals(group),
      last_played:group.map(row=>row.last_played??row.entry_datetime).filter(Boolean).sort().at(-1)}))
      .sort((a,b)=>(b.games??-1)-(a.games??-1));
  }
  function careerRows(raw,id,references) {
    if(String(raw?.player_id)!==id||!Array.isArray(raw.champion_stats))throw new Error('Invalid career');
    const seen=new Set(),latest=new Map(),progress=new Map(),queues=new Map();
    for(const queue of raw.queues??[]){
      publicRead(queue,id);
      if(!positive(queue.queue_id)||queues.has(queue.queue_id))throw new Error('Invalid career queue');
      queues.set(queue.queue_id,queue);
    }
    for(const event of raw.matches??[]){
      publicRead(event,id);
      if(!positive(event.champion_id)||!positive(event.queue_id)||!Number.isFinite(Date.parse(event.entry_datetime)))continue;
      const pair=event.queue_id+'/'+event.champion_id;
      if(!latest.has(pair)||Date.parse(event.entry_datetime)>Date.parse(latest.get(pair).entry_datetime))latest.set(pair,event);
    }
    for(const item of raw.mastery?.champions??[]){
      publicRead(item,id);
      if(positive(item.champion_id)&&counter(item.level)!=null&&counter(item.xp)!=null)progress.set(item.champion_id,item);
    }
    return raw.champion_stats.map(row=>{
      publicRead(row,id);
      if(!positive(row?.champion_id)||!(counter(row.queue_id)>0))throw new Error('Invalid career row');
      const championId=positive(row.champion_resolved_id)?row.champion_resolved_id:row.champion_id;
      const key=row.queue_id+'/'+championId;
      if(seen.has(key))throw new Error('Duplicate career row');
      seen.add(key);
      const games=counter(row.wins)!=null&&counter(row.losses)!=null?row.wins+row.losses:null;
      return previewRow({...row,champion_id:championId,games,pair:key,progress:progress.get(championId),
        last_played:latest.get(key)?.entry_datetime,last_event:latest.get(key),queue_info:queues.get(row.queue_id)},references);
    });
  }
  function recentRows(raw,id,references,metrics) {
    const details=new Map();
    for(const item of Array.isArray(metrics)?metrics:[]){
      if(item?.source==='mcts'&&item.authoritative===false&&item.stats_eligible===false&&String(item.player_id)===id&&positive(item.match_id)){
        publicRead(item,id);
        if(details.has(String(item.match_id)))throw new Error('Duplicate match metrics');
        details.set(String(item.match_id),item);
      }
    }
    return window.DiscoveryArchive.mctsHistory(raw,id).map(row=>{
      const time=Date.parse(row.entry_datetime);
      if(!Number.isFinite(time))throw new Error('Invalid match time');
      const win=row.dodged||!row.win_status?null:row.win_status==='Winner';
      const detail=details.get(String(row.match_id)),extra={};
      if(detail&&!row.dodged&&['queue_id','champion_id','task_force','duration_seconds'].every(key=>row[key]!=null&&row[key]===detail[key])){
        Object.assign(extra,{damage:counter(detail.damage),healing:counter(detail.healing),credits:counter(detail.credits),
          shielding:counter(detail.shielding),objective:counter(detail.objective),healing_self:counter(detail.healing_self)});
      }else if(!row.dodged){
        Object.assign(extra,{damage:counter(row.damage_done),healing:counter(row.healing),credits:counter(row.gold_earned)});
      }
      const seconds=counter(row.duration_seconds);
      const perMinute=value=>seconds>0&&counter(value)!=null?value*60/seconds:null;
      Object.assign(extra,{dpm:perMinute(extra.damage),hpm:perMinute(extra.healing),cpm:perMinute(extra.credits),
        spm:perMinute(extra.shielding),shpm:perMinute(extra.healing_self)});
      return previewRow({...row,...extra,time,win,pair:row.queue_id+'/'+row.champion_id,games:1,wins:Number(win===true),losses:Number(win===false)},references);
    }).sort((a,b)=>b.time-a.time||b.match_id-a.match_id);
  }
  const deckReferences=new Map();
  async function deckReference(type) {
    if(!deckReferences.has(type)){
      const request=fetch('/data/paladins-'+type+'-reference.json',{signal:AbortSignal.timeout(10000)})
        .then(async response=>{
          if(!response.ok)throw new Error('Missing deck reference');
          return new Map(Object.values(await response.json()).map(row=>[Number(row.id),row]));
        }).catch(()=>{deckReferences.delete(type);return new Map();});
      deckReferences.set(type,request);
    }
    return deckReferences.get(type);
  }
  async function mctsCareer(id,url,references) {
    const capture=url.searchParams.get('reference')==='capture';
    const data=publicRead(await previewRead('/players/'+id+'/mcts-profile'+(capture?'?reference=capture':'')),id);
    if(capture?data?.previewReference!=='MCTS capture':data?.previewReference!=null)throw new Error('Career source mismatch');
    return careerRows(data,id,references);
  }
  async function mctsRecent(ctx,id,older=false,offset=null) {
    // Overview and trends share a single validated window. Standalone charts
    // request one explicit page and never include retained rows by default.
    const windowRead=offset==null;
    if(windowRead&&ctx.mctsHistory)return ctx.mctsHistory;
    const load=async()=>{
      // The relay supplies a maximum of 50 current events, without a cursor.
      const path=window.DiscoveryArchive.playerMatches(id,older,50,offset??0);
      const [data,references]=await Promise.all([previewRead(path),championReferences().catch(()=>null)]);
      return recentRows(publicRead(data,id),id,references,ctx.mctsIdentity.match_metrics);
    };
    if(!windowRead)return load();
    ctx.mctsHistory=load();
    try{return await ctx.mctsHistory;}catch(error){ctx.mctsHistory=null;throw error;}
  }
  function mctsAccount(ctx,id,raw,player,left,right){
    let account,careerSnapshot,recentTotals;
    const url=new URL(ctx.mctsPath,location.origin);
    const paint=(entries,label,career=false)=>{
      if(!active(ctx))return;
      if(career)careerSnapshot={entries,label};
      else if(entries.length){
        const counted=entries.filter(row=>!row.dodged&&row.stats_kept!==false);
        const rates=[['kpm','common.metrics.kpm','Kills/min'],['deaths_per_minute','common.metrics.deathsPerMinute','Deaths/min'],
          ['dpm','common.metrics.dpm','DPM'],['hpm','common.metrics.hpm','HPM'],['spm','common.metrics.spm','SPM'],
          ['gpm','common.metrics.cpm','CPM'],['shpm','common.metrics.shpm','SHPM']]
          .map(([key,label,title])=>[tr(label,title),mctsTrendValue(counted,key).value])
          .filter(([,value])=>Number.isFinite(value)).map(([label,value])=>[label,value.toFixed(2)]);
        recentTotals={...previewTotals(counted),rates,lastPlayed:counted[0]?.entry_datetime,
          dodges:entries.filter(row=>row.dodged).length};
      }
      if(careerSnapshot){({entries,label}=careerSnapshot);career=true;}
      const played=entries.filter(row=>!row.dodged&&row.stats_kept!==false);
      const totals=previewTotals(played),ranked=previewTotals(played.filter(row=>row.queue_id===486));
      const champions=played.length&&played.every(row=>positive(row.champion_id))?new Set(played.map(row=>row.champion_resolved_id||row.champion_id)).size:null;
      // Career already carries dated, played events. The overview must not
      // issue a history request or use a ranked-only date for all queues.
      const lastPlayed=played.reduce((latest,row)=>{
        const at=row.last_played??row.entry_datetime;
        return Number.isFinite(Date.parse(at))&&(!latest||Date.parse(at)>Date.parse(latest))?at:latest;
      },recentTotals?.lastPlayed);
      const snapshot={...player,wins:totals.wins,losses:totals.losses,
        mctsSummary:{label,totals,ranked,champions,lastPlayed,recent:recentTotals,seconds:career?(player.played_seconds??player.champion_played_seconds):totals.total('duration_seconds'),dodges:!career&&entries.length?entries.filter(row=>row.dodged).length:null}};
      const card=profileAccount(snapshot);
      if(account)account.replaceWith(card);else left.append(card);
      account=card;
      right.replaceChildren(profileRanked(snapshot,raw));

    };
    const recent=tr('generated.players.recentMatches','Recent matches');
    const refused=error=>{if(previewDenied(error))clearPreview(ctx,id,error);};
    if(openedMatchTabs.has(id)){
      paint([],tr('generated.players.loading','Loading…'));
      void mctsRecent(ctx,id).then(rows=>paint(rows,recent),error=>{
        refused(error);
        paint([],tr('discovery.players.loadFailed','This section could not be loaded.'));
      });
    }else{
      account=profileAccount(player);
      left.append(account);
      right.append(profileRanked(player,raw));
    }
    // The full career always supersedes a partial recent window. Never combine them.
    void mctsCareer(id,url,null).then(rows=>{
      if(!rows.length)return;
      const label=tr('discovery.players.career','Career');
      paint(rows,url.searchParams.get('reference')==='capture'?label+' · '+tr('mctsProfile.capturedAt','Captured'):label,true);
    },refused);
  }
  async function previewProfile(ctx,id,child,url,view) {
    const raw=publicRead(await previewRead('/players/'+id),id);
    const player=window.DiscoveryArchive.mctsProfile(raw,id);
    if(!active(ctx))return;
    player.avatar_id=raw.player.avatar_id??player.avatar?.match(/^https:\/\/hirez-api\.onrender\.com\/paladins\/avatar\/([1-9]\d{0,9})$/)?.[1]??player.avatar;
    Object.assign(ctx,{mctsIdentity:raw,mctsShell:ctx.body,mctsChild:child,mctsPath:url.pathname+url.search});
    ctx.main.querySelector('h1').textContent=player.name;
    if(document.querySelector('.dashboard-shell')?.dataset.view===view)document.title=player.name+' · PaladinsCat';
    ctx.body.replaceChildren();
    await profileShell(ctx,id,raw,player,child,true);
    if(!active(ctx))return;
    try{
      if(child==='charts')return await mctsPlayerCharts(ctx,id,url);
      // The champion trends section opens immediately. Join its on-page
      // window after the identity verdict, alongside the career projection.
      if(child==='champions'&&window.DiscoveryApi?.mctsRead&&!url.searchParams.has('reference')){
        void mctsRecent(ctx,id).catch(error=>{if(previewDenied(error))clearPreview(ctx,id,error);});
      }
      if(!['','matches','champions','loadouts'].includes(child))return state(ctx.body,previewUnavailable(child));
      await profileContent(ctx,id,child,url,raw,player);
    }catch(error){
      if(!active(ctx))return;
      if(previewDenied(error)){clearPreview(ctx,id,error);return;}
      const retry=()=>showProfile(ctx.mctsPath,[null,id,child]);
      if(Number(error?.status??error?.statusCode)===400&&['champions','loadouts'].includes(child))state(ctx.body,previewUnavailable(child),retry);
      else failure(ctx.body,error,retry);
    }
  }
  async function showProfile(path,match) {
    const id=match[1],child=match[2]||'',url=new URL(path,location.origin),view='player-'+id+(child?'-'+child:'-overview');
    const ctx=begin(view,ui('generated.players.player','Player')+' '+id,child?'/players/'+id:'/players');const shellBody=ctx.body;
    try {
      if(mctsMode())return await previewProfile(ctx,id,child,url,view);
      // Outage mapping: a canonical overview visit is mapped onto the validated MCTS
      // source and re-rendered through this module's existing profile shell (no
      // duplicate layout). The temporary URL switch commits only AFTER the raw
      // response passes source validation; invalid or unavailable data never switches
      // and never fabricates data. Direct /mcts visits render the same shell and
      // recover to canonical when the status gate says the source is healthy again.
      // Child tabs and the private /mcts-profile path stay canonical/untouched.
      const outagePath=url.pathname.startsWith('/mcts/');
      if(!child){
        const outage=await window.DiscoveryApi?.hirezOutage?.('profile').catch(()=>null);
        if(!ctx.current())return;
        if(outage===true||outagePath){
          if(outage!==true){App.navigate('/players/'+id+url.search+url.hash);return;}
          try{
            const rawMcts=await App.request(window.DiscoveryArchive.mctsPlayer(id),{timeoutMs:30000});
            if(!ctx.current())return;
            const mp=window.DiscoveryArchive.mctsProfile(rawMcts,id);
            if(!ctx.current())return;
            // Joint readiness: the temporary URL commits only after BOTH the
            // provisional profile AND the initial bare history page pass source
            // validation. The history page is fetched exactly once here and
            // preloaded into the recent-matches loader below, so the first render
            // never re-fetches it (single fetch); paging and retry keep fetching
            // normally. An empty initial page is unproven and never switches.
            const historyRaw=await App.request(window.DiscoveryArchive.mctsPlayerMatches(id,25,0),{timeoutMs:30000});
            if(!ctx.current())return;
            const initialHistory=window.DiscoveryArchive.mctsHistory(historyRaw,id);
            if(!ctx.current())return;
            if(!initialHistory.length)throw new Error('MCTS history initial page is empty');
            if(!outagePath){const mctsUrl='/mcts/players/'+id+url.search+url.hash;App.record(view,mctsUrl);try{window.history.replaceState(window.history.state,'',mctsUrl);}catch{}}
            const renderPlayer={id:mp.id,name:mp.name,level:mp.level};
            const avatarMatch=typeof mp.avatar==='string'?/paladins\/avatar\/([1-9]\d{0,9})/.exec(mp.avatar):null;
            if(avatarMatch){renderPlayer.avatar_id=Number(avatarMatch[1]);renderPlayer.avatar_url=mp.avatar;}
            const playerTitle=mp.name||ui('generated.players.player','Player')+' '+id;
            ctx.main.querySelector('h1').textContent=playerTitle;
            if(document.querySelector('.dashboard-shell')?.dataset.view===view)document.title=playerTitle+' · PaladinsCat';
            ctx.body.replaceChildren();
            await profileShell(ctx,id,rawMcts,renderPlayer,child,true);if(!ctx.current())return;
            if(mp.level!=null){const hero=shellBody.querySelector('.players-profile-hero');const copy=hero&&hero.querySelector('.players-profile-copy');if(copy)copy.append(n('p','players-meta',tr('generated.players.level','Level')+' '+fmt(mp.level)));}
            ctx.body.append(profileRecentMatches(ctx,id,true,initialHistory));
            return;
          }catch(outageError){
            if(!ctx.current())return;
            // Direct-URL provenance: a failed provisional MCTS render must never
            // leave canonical (HiRez) data under a /mcts/ URL. Restore the
            // canonical player URL in place before the canonical read below.
            // replaceState runs first: a failure propagates to the existing
            // failure UI instead of continuing with mismatched provenance.
            // App.record then syncs currentPath without another navigation.
            // App.navigate is deliberately not used during an outage: it would
            // re-enter this route and loop.
            if(location.pathname.startsWith('/mcts/')){
              const canonicalUrl='/players/'+id+url.search+url.hash;
              window.history.replaceState(window.history.state,'',canonicalUrl);
              App.record(view,canonicalUrl);
            }
          }
        }
      }
      const {raw,player}=await profile(id);if(!ctx.current())return;const playerTitle=player.name||ui('generated.players.player','Player')+' '+id;ctx.main.querySelector('h1').textContent=playerTitle;if(document.querySelector('.dashboard-shell')?.dataset.view===view)document.title=playerTitle+' · PaladinsCat';ctx.body.replaceChildren();if(player.mcts){await renderMctsProfile(ctx,id,raw.mcts,child,url);return;}await profileShell(ctx,id,raw,player,child);if(!ctx.current())return;
      await profileContent(ctx,id,child,url,raw,player);
    }catch(error){
      if(!ctx.current())return;
      const retry=()=>showProfile(path,match);
      if(mctsMode()&&error?.status===503&&error.data?.errorCode==='MCTS_PUBLIC_ENDPOINT_REQUIRED'){
        state(ctx.body,tr('discovery.players.mctsPreviewDisconnected','The public PaladinsCat API isn’t serving live MCTS data yet.'),retry);
      }else failure(ctx.body,error,retry);
    }finally{if(ctx.current()){shellBody.setAttribute('aria-busy','false');ctx.body.setAttribute('aria-busy','false');}}
  }
  async function profileContent(ctx,id,child,url,raw,player){
    if(!child) {
      renderProfileOverview(ctx,id,raw,player);
    } else if(child==='matches') {
      openedMatchTabs.add(id);
      ctx.body.append(profileRecentMatches(ctx,id));
    } else if(child==='champions') {
      await championsView(ctx,id,url);
    } else if(child==='loadouts') {
      await loadouts(ctx,id,url);
    } else if(child==='friends') {
      await friendsView(ctx,id,url);
    } else if(child==='relationships') {
      await relationshipsView(ctx,id,url);
    } else if(child==='evidence') {
      const data=await App.request('/players/'+id+'/evidence');if(!ctx.current())return;renderProfileEvidenceTab(ctx.body,data,id);
    }
  }

  function renderProfileEvidenceTab(host,data,id) {
    const entries=[];
    for(const row of data.flagEvidence||[]){if(!['player_submitted','automated'].includes(row.origin))continue;entries.push({type:row.origin==='player_submitted'?tr('moderation.evidenceReported','Reported'):tr('moderation.evidenceSystem','System'),title:row.title||row.description,detail:row.description,match:row.matchId,when:row.createdAt,source:row.sourceUrl,report:row.origin==='player_submitted'?row.id:null});}
    for(const row of data.flags||[])entries.push({type:tr('moderation.evidenceSystem','System'),title:row.reason||row.voteType,when:row.createdAt});
    for(const row of data.cosmeticEvidence||[])entries.push({type:tr('moderation.evidenceCosmetic','Cosmetic'),title:row.name||row.kind,detail:row.reason,when:row.observedDate||row.accountCreatedDate});
    const heading=n('div','players-tab-heading');heading.append(n('h2','players-section-title',tr('moderation.evidenceTitle','Evidence')),n('span','players-meta',fmt(entries.length)+' '+tr('moderation.evidence','evidence')));host.append(heading);
    const section=panel();table(section,[tr('moderation.evidenceSource','Source'),tr('moderation.evidenceReason','Reason'),tr('generated.players.match.0335207','Match'),tr('generated.players.played','Played')],entries.map(row=>{const detail=n('div','players-profile-evidence-reason');detail.append(row.report?link(row.title||'—','/evidence/reports/'+encodeURIComponent(row.report)):n('strong','',row.title||'—'));if(row.detail&&row.detail!==row.title)detail.append(n('span','players-meta',row.detail));const source=safeUrl(row.source);if(source){const anchor=n('a','players-inline-link',source.href);anchor.href=source.href;anchor.target='_blank';anchor.rel='noopener noreferrer';detail.append(anchor);}return[n('span','players-directory-tag',row.type),detail,positive(row.match)?link('#'+row.match,'/matches/'+row.match):'—',date(row.when)];}),tr('moderation.evidenceTitle','Evidence'));host.append(section,link(tr('moderation.evidencePortal','Evidence portal'),'/evidence/'+id,'players-inline-link'));
  }
  function renderPlayerEvidence(ctx,data,id) {
    const host=ctx.body,heading=ctx.main.querySelector('h1'),header=heading.parentElement;
    heading.replaceChildren(link(data.player?.name||ui('generated.players.player','Player')+' '+id,'/players/'+id),document.createTextNode(' '+ui('moderation.evidence','Evidence')));
    header.classList.add('players-evidence-header');
    header.append(link(ui('moderation.submitEvidence','Submit supporting evidence'),'/evidence/submit?playerId='+id,'reference-filter players-evidence-submit'));
    const reports=(data.flagEvidence??data.evidence??[]).filter(row=>row.origin==='player_submitted'||row.origin==='automated');const flags=n('section','players-section');flags.append(n('h2','players-section-title',ui('moderation.evidence','Reports')));for(const row of reports){if(row.origin==='player_submitted'){flags.append(evidenceCard({...row,subjectName:data.player?.name,playerId:id}));}else{const item=panel(row.title||ui('moderation.evidence','Evidence'));item.append(paragraph(row.description||''));if(positive(row.matchId))item.append(link(ui('generated.players.match.0335207','Match')+' '+row.matchId,'/matches/'+row.matchId));flags.append(item);}}if(!reports.length)flags.append(paragraph(ui('moderation.noPublishedEvidence','No evidence reports are available.')));host.append(flags);
    // Match/talent observations are general history. Evidence cards own their
    // supporting match links; the observation arrays never define evidence.
    if(Array.isArray(data.cosmeticEvidence)&&data.cosmeticEvidence.length){const section=panel(ui('moderation.cosmeticEvidenceTitle','Cosmetics'));table(section,[ui('moderation.cosmeticEvidenceType','Type'),ui('generated.champions.name','Name'),ui('moderation.evidenceReason','Reason'),ui('generated.players.observed','Observed')],data.cosmeticEvidence.map(row=>[row.kind,row.name,row.reason,date(row.observedDate)]),ui('moderation.cosmeticEvidenceTitle','Cosmetic evidence'));host.append(section);}
    if(Array.isArray(data.flags)&&data.flags.length){const section=panel(ui('moderation.evidenceSystem','Flags'));table(section,[ui('moderation.cosmeticEvidenceType','Type'),ui('moderation.evidenceReason','Reason'),ui('generated.players.firstObserved','Created')],data.flags.map(row=>[row.voteType,row.reason,date(row.createdAt)]),ui('moderation.evidenceSystem','Recorded flags'));host.append(section);}
  }
  function evidenceAccountRequirement(user) {
    if(!hasUser(user))return 'login';
    if(!positive(user.linked_player_id??user.linkedPlayerId))return 'link';
    if((user.invitation_required??user.invitationRequired)!==false&&(user.invitation_active??user.invitationActive)!==true)return 'invite';
    return null;
  }

  function showEvidenceAccountRequirement(host,requirement,path,forSubmission=false) {
    if(requirement==='login'){
      state(host,forSubmission?tr('moderation.signInSubmitEvidence','Sign in to submit evidence.'):tr('generated.auth.signIn','Sign in'));
      host.append(link(tr('generated.auth.signIn','Sign in'),'/auth/login?redirect='+encodeURIComponent(path),'reference-filter'));
    } else if(requirement==='link'){
      const message=forSubmission?ui('discovery.players.linkBeforeEvidence','Link your player account and complete account verification before submitting evidence.'):tr('invitation.linkAccount','Link account');
      host.append(n('p','players-note',message),link(tr('invitation.linkAccount','Link account'),'/link-account','reference-filter'));
    } else {
      host.append(n('p','players-note',tr('invitation.description','Redeem an invitation code.')),link(tr('invitation.title','Invitation access'),'/settings#invitation','reference-filter'));
    }
  }

  App.registerRoute(/^\/evidence\/([1-9]\d*)$/,async(path,match)=>{
    const id=match[1];
    await loadView('players-evidence-subject-'+id,ui('moderation.evidence','Player evidence'),'/evidence',async()=>{
      const requirement=evidenceAccountRequirement(await session());
      if(requirement)return {requirement};
      try{return {data:await App.request('/players/exploiters/'+id)};}
      catch(error){if(Number(error.status)!==404)throw error;return {data:await App.request('/cheaters/'+id)};}
    },(ctx,{data,requirement})=>{
      if(requirement)showEvidenceAccountRequirement(ctx.body,requirement,path);
      else renderPlayerEvidence(ctx,data,id);
    });
  });
  App.registerRoute(/^\/players\/([1-9]\d*)(?:\/(matches|champions|loadouts|friends|relationships|evidence))?$/,showProfile);

  // Temporary outage fallback: /mcts/players/<id> routes into the canonical
  // showProfile handler above. During a server-confirmed outage a canonical
  // overview visit is mapped onto the validated MCTS source and rendered through
  // this module's existing profile shell (hero, controls and recent matches);
  // direct /mcts visits recover to the canonical route when the source is
  // healthy. The gate is re-checked on every visit and the private
  // /mcts-profile fallback is untouched.
  const MCTS_OUTAGE_PLAYER_ROUTE=/^\/mcts\/players\/([1-9]\d*)$/;
  App.registerRoute(MCTS_OUTAGE_PLAYER_ROUTE,showProfile);

  App.registerRoute(/^\/stats\/player\/([1-9]\d*)\/charts$/,playerCharts);

  async function exportDeck(ctx,target,deck,status,control) {
    if(control.disabled)return;control.disabled=true;target.dataset.imageExport='true';
    try{await import('/app/discovery-community-export.js?v=1');if(!window.htmlToImage?.toPng)throw Error('Image exporter unavailable');await document.fonts.ready;await Promise.all([...target.querySelectorAll('img')].map(image=>image.decode?.().catch(()=>{})));if(!active(ctx))return;
      const background=getComputedStyle(document.documentElement).getPropertyValue('--pc-bg-secondary').trim(),data=await window.htmlToImage.toPng(target,{width:1280,height:720,canvasWidth:2048,canvasHeight:1152,pixelRatio:1,cacheBust:false,backgroundColor:background,style:{width:'1280px',height:'720px',overflow:'hidden',transform:'none'}});if(!active(ctx))return;if(!data.startsWith('data:image/png;base64,'))throw Error('Invalid PNG export');const anchor=n('a','players-inline-link',tr('generated.matches.saveImage','Save image'));anchor.href=data;anchor.download='paladinscat-loadout-'+String(deck.champion_name||'champion').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+deck.id+'.png';status.replaceChildren(anchor);anchor.click();
    }catch(error){if(active(ctx))failure(status,error);}finally{delete target.dataset.imageExport;control.disabled=false;}
  }

  async function mctsDecks(id,reference) {
    const raw=publicRead(await previewRead('/players/'+id+'/loadouts'),id);
    if(String(raw?.player?.id)!==id||!Array.isArray(raw.loadouts))throw Error('Invalid loadouts');
    const [cards,talents]=await Promise.all([deckReference('card'),deckReference('talent')]);
    const text=value=>typeof value==='string'?value.trim()||null:null;
    const loadouts=raw.loadouts.map(row=>{
      publicRead(row,id);
      if(!Array.isArray(row?.cards)||row.cards.length>5)throw Error('Invalid deck');
      const talent=talents.get(Number(row.legendary_item_id));
      const owners=new Set([row.champion_id,talent?.championId].filter(positive).map(Number));
      const slots=row.cards.map(card=>{
        publicRead(card,id);
        if(!positive(card?.id))throw Error('Invalid card');
        const ref=cards.get(Number(card.id));
        if(positive(ref?.championId))owners.add(Number(ref.championId));
        const level=counter(card.level)??counter(card.points);
        return {id:Number(card.id),name:text(card.name),level:level!=null&&level<=5?level:null};
      });
      if(owners.size>1)throw Error('Loadout champion mismatch');
      const [championId]=owners;
      return {
        id:positive(row.loadout_id)?String(row.loadout_id):null,loadout_name:text(row.name),
        sort_order:counter(row.sort_order),type_value_id:counter(row.type_value_id),
        champion_id:championId,champion_name:reference.ids.get(championId)?.name,
        talent:talent?.name||(positive(row.legendary_item_id)?'#'+row.legendary_item_id:null),
        card_ids:slots.map(slot=>slot.id),card_levels:slots.map(slot=>slot.level),card_names:slots.map(slot=>slot.name)
      };
    });
    loadouts.sort((a,b)=>(a.sort_order??Infinity)-(b.sort_order??Infinity));
    // The public loadout response mixes 17000 card builds with other item sets.
    // Preserve every record without turning item sets into champion deck counts.
    const decks=[],other=[];
    for(const row of loadouts){
      const cardBuild=row.type_value_id==null||row.type_value_id===17000;
      (cardBuild&&row.champion_name?decks:other).push(row);
    }
    return {loadouts:decks,other,cards};
  }
  function savedDeckTitle(deck) {
    if(deck.loadout_name&&(!mctsMode()||!/^\*+$/.test(deck.loadout_name)))return deck.loadout_name;
    if(mctsMode()&&deck.id)return tr('mctsProfile.loadoutFallback','Loadout #{value1}',{value1:deck.id});
    return tr('generated.matches.loadout','Loadout');
  }
  async function loadouts(ctx,id,url) {
    const relay=mctsMode();
    const [reference,api,rosterResponse]=await Promise.all([
      championReferences(),relay?null:App.request('/players/'+id+'/loadouts'),
      relay?null:fetch('/data/champion-data.json',{signal:AbortSignal.timeout(10000)})
    ]);
    if(!active(ctx))return;
    const data=relay?await mctsDecks(id,reference):api;
    if(!active(ctx))return;
    if(!Array.isArray(data.loadouts)||(!relay&&!rosterResponse.ok))throw Error('Invalid loadout response');
    const championId=url.searchParams.get('champion'),header=n('div','players-tab-heading');
    header.append(n('h2','players-section-title',tr('generated.players.playerLoadouts','Player loadouts')));
    if(!relay){
      const actions=n('div','players-controls');refreshControl(ctx,actions,tr('generated.players.refreshAllLoadouts','Refresh all loadouts'),'/players/'+id+'/loadouts/refresh',data.freshness,async()=>{if(active(ctx))await showProfile(url.pathname+url.search,[null,id,'loadouts']);});header.append(actions);
    }
    ctx.body.append(header);
    if(data.refresh_error)ctx.body.append(n('p','players-note',data.refresh_error));
    // A native loadout id without a champion, talent or card reference
    // cannot establish an empty collection for any particular champion.
    const other=relay?data.other:[];
    const unassigned=other.some(row=>!positive(row.champion_id)&&(row.type_value_id==null||row.type_value_id===17000));
    if(!championId){
      if(other.length){
        const details=n('details','players-section');
        const title=unassigned?tr('mctsProfile.loadoutsUnassigned','MCTS returned loadout IDs without enough information to identify their champions.'):
          'MCTS · '+tr('generated.players.playerLoadouts','Player loadouts');
        details.append(n('summary','players-inline-link',title+' ('+fmt(other.length)+')'));
        table(details,[tr('generated.matches.loadout','Loadout'),tr('generated.players.name','Name'),
          tr('common.playerChampions.champion','Champion'),'type_value_id','sort_order',tr('generated.matches.items','Items')],
          other.map(row=>[row.id?'#'+row.id:'—',row.loadout_name&&!/^\*+$/.test(row.loadout_name)?row.loadout_name:'—',
            row.champion_name||(row.champion_id?'#'+row.champion_id:'—'),String(row.type_value_id??'—'),String(row.sort_order??'—'),
            row.card_ids.map((cid,i)=>(row.card_names[i]||'#'+cid)+(row.card_levels[i]==null?'':' × '+row.card_levels[i])).join(' · ')||'—']),
          tr('generated.players.playerLoadouts','Player loadouts'));
        ctx.body.append(details);
      }
      if(relay&&!data.loadouts.length&&!other.length)ctx.body.append(paragraph(tr('mctsProfile.noLoadouts','No loadouts were captured.')));
      const counts=new Map();for(const row of data.loadouts)counts.set(Number(row.champion_id),(counts.get(Number(row.champion_id))||0)+1);
      for(const [role,key] of [['Frontline','common.roles.frontline'],['Damage','common.roles.damage'],['Flank','common.roles.flank'],['Support','common.roles.support']]){
        const section=n('section','players-loadout-role'),grid=n('div','players-loadout-roster');section.append(n('h3','',tr(key,role)),grid);
        for(const [cid,champion] of reference.ids){if(champion.role!==role)continue;const count=counts.get(cid)||0,item=link('', '/players/'+id+'/loadouts/'+cid,'players-loadout-roster-card');item.append(profileMatchIcon(champion.name),n('strong','',champion.name),n('span','players-meta',count?tr(count===1?'common.count.savedDeckOne':'common.count.savedDeckMany','{count} saved decks',{count:fmt(count)}):unassigned?'—':tr('generated.players.noSavedDeck','No saved deck')));grid.append(item);}ctx.body.append(section);
      }return;
    }
    const champion=reference.ids.get(Number(championId));if(!champion){ctx.body.append(paragraph(tr('generated.players.thisChampionIsNotInTheCurrentRoster','This champion is not in the current roster.')));return;}
    header.querySelector('h2').textContent=champion.name+' '+tr('generated.players.loadouts','Loadouts');header.prepend(link(tr('generated.players.playerLoadouts','Player loadouts'),'/players/'+id+'/loadouts','reference-filter'));
    const cardsById=relay?data.cards:new Map(Object.values(await rosterResponse.json()).flatMap(row=>row.loadouts||[]).map(card=>[Number(card.id),card]));
    if(!active(ctx))return;
    const entries=data.loadouts.filter(row=>String(row.champion_id)===championId),grid=n('div','players-loadout-decks');
    for(const row of entries){
      const linked=!relay||row.id&&entries.filter(item=>item.id===row.id).length===1;
      const card=linked?link('', '/players/'+id+'/loadouts/'+championId+'/'+row.id,'players-loadout-deck'):n('article','players-loadout-deck');
      const head=n('div','players-loadout-deck-head'),copy=n('div');
      copy.append(n('strong','',savedDeckTitle(row)),n('span','players-meta',row.talent&&relay?tr('mctsProfile.loadoutTalent','Talent')+' · '+row.talent:tr('generated.players.savedDeck.90cdf3b','Saved deck')));
      head.append(copy);
      if(linked)head.append(n('span','players-inline-link',tr('generated.players.view','View')));
      const icons=n('div','players-loadout-deck-icons');
      for(const [index,cardId] of (row.card_ids||[]).slice(0,5).entries()){
        const ref=cardsById.get(Number(cardId)),image=n('img');
        image.src=ref?.iconUrl||'/images/icons/Player_Loadouts_Icon.png';
        image.alt=ref?.name||(relay&&row.card_names[index])||String(cardId);
        const box=n('span','players-loadout-deck-icon');
        box.append(image);
        const level=num(row.card_levels?.[index]);
        if(level>0||(relay&&level===0))box.append(n('span','',String(level)));
        if(relay)box.title=image.alt+(level==null?'':' · '+tr('common.playerChampions.level','Lv. {level}',{level:fmt(level)}));
        icons.append(box);
      }
      card.append(head,icons);grid.append(card);
    }
    if(!entries.length)grid.append(paragraph(unassigned?previewUnavailable('loadouts'):tr('generated.players.thisPlayerHasNoSaved','This player has no saved')+' '+champion.name+' '+tr('generated.players.loadouts','loadouts')));ctx.body.append(grid);
  }

  async function showLoadout(path,match) {
    const id=match[1],champion=match[2],deckId=match[3];if(!deckId){await showProfile('/players/'+id+'/loadouts?champion='+champion,[null,id,'loadouts']);return;}
    await loadView('player-'+id+'-loadout-'+deckId,tr('generated.matches.loadout','Loadout'),'/players/'+id+'/loadouts?champion='+champion,async()=>{
      if(mctsMode()){
        const raw=publicRead(await previewRead('/players/'+id),id);
        const player=window.DiscoveryArchive.mctsProfile(raw,id);
        const reference=await championReferences(),decks=await mctsDecks(id,reference);
        const found=decks.loadouts.filter(row=>String(row.champion_id)===champion&&row.id===deckId);
        if(found.length!==1||!found[0].champion_name)throw Object.assign(Error('Loadout missing'),{status:404});
        return {data:{loadout:found[0]},player,cardReferences:decks.cards};
      }
      const [data,rosterResponse,profileData]=await Promise.all([App.request('/players/'+id+'/loadouts/decks/'+deckId),fetch('/data/champion-data.json',{signal:AbortSignal.timeout(10000)}),profile(id).catch(()=>null)]);if(!rosterResponse.ok)throw Error('Card reference unavailable');return{data,roster:await rosterResponse.json(),player:profileData?.player};
    },(ctx,{data,roster,player,cardReferences})=>{
      const deck=data.loadout;
      if(!deck||String(deck.champion_id)!==champion)throw Object.assign(Error('Loadout missing'),{status:404});
      const relay=mctsMode(),title=savedDeckTitle(deck);
      const refs=cardReferences??new Map(Object.values(roster).flatMap(row=>row.loadouts??[]).map(ref=>[Number(ref.id),ref]));
      const ids=(deck.card_ids??[]).slice(0,5),levels=deck.card_levels??[],slug=String(deck.champion_name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
      const cards=ids.map((cardId,index)=>{
        const ref=refs.get(Number(cardId)),name=ref?.name||(relay&&deck.card_names[index])||tr('generated.players.cardValue1','Card {value1}',{value1:cardId});
        const level=relay?levels[index]:Math.max(1,Math.min(5,Number(levels[index])||1));
        const description=relay&&!(level>0)?'':tr('champions.'+slug+'.loadouts.'+String(ref?.name||'').toLowerCase().replace(/[^a-z0-9]/g,'')+'.description',ref?.description||'');
        return {...ref,id:cardId,name,description,level,category:'General'};
      });
      const detail=n('section','players-saved-deck'),background=n('img','players-saved-deck-background'),bannerName=slug==='bettylabomba'?'Betty_la_Bomba':slug==='maldamba'?"Mal'Damba":String(deck.champion_name||'').trim().replaceAll(' ','_');background.src='/images/champions/Banner_'+bannerName+'.avif';background.alt='';background.onerror=()=>{background.onerror=null;background.src=profileMatchIcon(deck.champion_name).src;};detail.append(background);
      const heading=n('header','players-saved-deck-header'),brand=n('div','players-saved-deck-brand'),logo=n('img');logo.src='/images/icons/paladinscat.png';logo.alt='';brand.append(logo,n('span','','PaladinsCat'),n('span','players-saved-deck-tag',tr('generated.matches.loadout','Loadout')));const identity=n('div','players-saved-deck-identity');identity.append(brand,n('div','players-saved-deck-player',player?.name||tr('generated.players.player','Player')+' '+id));const context=n('div','players-saved-deck-context');const deckTitle=n('h1','players-saved-deck-name',title);deckTitle.id=ctx.main.id+'-title';deckTitle.tabIndex=-1;context.append(n('span','',deck.champion_name||'—'),deckTitle);identity.append(context);heading.append(identity);detail.append(heading);
      if(relay&&deck.talent)context.append(n('span','',tr('mctsProfile.loadoutTalent','Talent')+' · '+deck.talent));
      if(relay&&!cards.length){
        detail.append(paragraph(tr('mctsProfile.noLoadoutItems','No items captured')));
        ctx.main.querySelector('.players-hub-header')?.remove();ctx.body.append(detail);return;
      }
      const rendered=window.DiscoveryChampionCards?.render(cards,slug),grid=rendered?.querySelector('.champion-loadout-card-grid');
      if(!grid)throw Error('Champion card renderer unavailable');
      rendered.querySelectorAll('.champion-loadout-category-title,.champion-loadout-card-footer').forEach(el=>el.remove());
      // The shared renderer defaults to level one. A missing MCTS level has no rank-specific art or scaling.
      if(relay)for(const card of grid.querySelectorAll('.champion-loadout-card')){
        const source=cards.find(item=>String(item.id)===card.dataset.cardId);
        if(source?.level>0)continue;
        card.dataset.level=source?.level==null?'':String(source.level);
        card.querySelector('.champion-loadout-frame')?.remove();
        card.querySelector('.champion-loadout-cooldown')?.remove();
        const label=card.querySelector('.champion-loadout-level');
        if(label)label.textContent=fmt(source?.level);
      }
      grid.classList.add('players-saved-deck-cards');grid.setAttribute('aria-label',tr('generated.players.deckCards','Deck cards'));const cardArea=n('div','champion-loadout-categories players-saved-deck-card-area');cardArea.append(grid);detail.append(cardArea);
      const status=n('div','players-state'),save=button(tr('generated.matches.saveImage','Save image'),()=>void exportDeck(ctx,detail,deck,status,save));save.classList.add('players-saved-deck-save');heading.append(save);ctx.main.querySelector('.players-hub-header')?.remove();ctx.body.append(detail,status);
    });
  }
  App.registerRoute(/^\/players\/([1-9]\d*)\/loadouts\/([1-9]\d*)(?:\/([1-9]\d*))?$/,showLoadout);

  App.registerRoute(/^\/players\/private-accounts\/([1-9]\d*)$/,showPrivateAccount);
  App.registerRoute(/^\/players\/parties\/(pairs|stacks)\/([^/]+)$/,async(path,match)=>{const kind=match[1],key=decodeURIComponent(match[2]),url=new URL(path,location.origin),p=Math.max(1,Number(url.searchParams.get('page'))||1);await loadView('player-party-'+kind+'-'+key.replace(/[^0-9a-z]/gi,'-'),ui('generated.players.rankedParties','Ranked party'),'/players/parties?kind='+kind,()=>App.request('/coplay/parties/'+kind+'/'+encodeURIComponent(key)+'?page='+p+'&perPage=20'),(ctx,data)=>{if(!data.party)throw Object.assign(new Error('Party missing'),{status:404});const people=n('div','players-inline-list');for(const person of data.party.players??[])people.append(link(person.name,'/players/'+person.id));ctx.body.append(people);metrics(ctx.body,[[ui('generated.players.stackSize','Party size'),fmt(data.party.stack_size)],[ui('generated.players.matches','Matches'),fmt(data.party.match_count)]]);matchRows(ctx.body,data.matches??[]);pager(ctx.body,p,num(data.total),(data.matches??[]).length,next=>App.navigate('/players/parties/'+kind+'/'+encodeURIComponent(key)+'?page='+next),20);});});
  App.registerRoute(/^\/players\/(boosted|afk-wintrade|cheaters|exploiters)\/([1-9]\d*)$/,showCase);


  function matchRecord(row) {return{...row,match_id:row.match_id??row.matchId,champion_name:row.champion_name??row.championName,queue_id:row.queue_id??row.queueId,queue_name:row.queue_name??row.queueName,win_status:row.win_status??row.winStatus,duration_seconds:row.duration_seconds??row.durationSeconds,entry_datetime:row.entry_datetime??row.entryDatetime,talent_name:row.talent_name??row.talentName};}
  function caseMatches(host,data,type) {
    const entries=rows(data).map(matchRecord),extra=type==='boosted'?tr('moderation.cheaterDuo','Cheater partners'):type==='afk-wintrade'?tr('common.metrics.egpm','ECPM'):tr('generated.matches.talent','Talent');
    table(host,[tr('generated.players.match.0335207','Match'),tr('generated.players.champion',ui('generated.players.champion','Champion')),tr('generated.players.queue','Queue'),tr('generated.matches.map','Map'),tr('generated.players.region','Region'),tr('generated.players.result','Result'),tr('common.playerChampions.kdaShort','K / D / A'),tr('generated.players.time','Duration'),tr('generated.players.played','Played'),extra],entries.map(row=>{let evidence;if(type==='boosted'){evidence=n('div','players-inline-list');for(const person of row.cheaters||[])evidence.append(link(person.name||String(person.id),'/players/'+person.id));}else evidence=type==='afk-wintrade'?fmt(row.ecpm):row.talent_name||'—';return[link(String(row.match_id),'/matches/'+row.match_id),row.champion_name||'—',row.queue_name||fmt(row.queue_id),row.map||'—',row.region||'—',row.win_status||'—',[row.kills,row.deaths,row.assists].map(fmt).join(' / '),timeDuration(row.duration_seconds),date(row.entry_datetime),evidence];}),tr('generated.players.matches','Matches'));
  }
  function caseMetrics(type,player,matches) {
    if(type==='afk-wintrade')return[[tr('generated.players.trackedMatches','Observed matches'),fmt(player.automatic_match_count)],[tr('moderation.lowestEcpm','Lowest ECPM'),fmt(player.lowest_ecpm)],[tr('moderation.averageEcpm','Average ECPM'),fmt(player.average_ecpm)],[tr('generated.players.firstObserved','First seen'),date(player.first_seen)],[tr('generated.players.lastObserved','Last seen'),date(player.last_seen)]];
    return[[tr('generated.players.trackedMatches','Tracked matches'),fmt(matches.length)],[tr('moderation.cheaterDuo','Cheater partners'),fmt((player.cheaters||[]).length)],[tr('generated.players.matches','Party matches'),fmt(player.party_match_count)],[tr('common.metrics.winRate','Win rate'),rate(player.win_rate)]];
  }
  async function showCase(path,match) {
    const type=match[1],id=match[2],endpoint=type==='cheaters'?'/cheaters/'+id:type==='afk-wintrade'?'/players/automatic-afk/'+id:'/players/'+type+'/'+id;
    await loadView('player-case-'+type+'-'+id,ui('generated.players.player','Player case'),'/players/'+type,()=>App.request(endpoint),(ctx,data)=>{const player=data.player??{},matches=data.matches??[];ctx.main.querySelector('h1').textContent=player.name||ui('generated.players.player','Player')+' '+id;ctx.body.append(link(tr('playerFriends.profile','Player profile'),'/players/'+id,'reference-filter'));if(type==='cheaters'||type==='exploiters')renderPlayerEvidence(ctx,data,id);else{metrics(ctx.body,caseMetrics(type,player,matches));if(type==='boosted'){const partners=panel(tr('moderation.cheaterDuo','Cheater partners'));table(partners,[tr('generated.players.player','Player'),tr('generated.players.matches',ui('generated.players.matches','Matches')),tr('generated.players.firstObserved','First seen'),tr('generated.players.lastObserved','Last seen')],(player.cheaters||[]).map(row=>[link(row.name,'/players/'+row.id),fmt(row.match_count),date(row.first_seen),date(row.last_seen)]));ctx.body.append(partners);}caseMatches(ctx.body,matches,type);}});
  }
  async function showPrivateAccount(path,match) {
    const id=match[1];await loadView('player-private-'+id,tr('generated.players.privateAccount','Private account'),'/players/private-accounts',()=>App.request('/player-ext/private/'+id),async(ctx,data)=>{const account=data.account;if(!account)throw new Error('Invalid private account');const heading=ctx.main.querySelector('h1');heading.textContent=privateName(account);if(window.DiscoveryPlayerName){const tags=n('span','players-private-tags');heading.append(tags);window.DiscoveryPlayerName.mountTags(tags,{...window.DiscoveryPlayerName.propsFromRow(account,'private-account'),verified:false},true);}
      metrics(ctx.body,[[tr('generated.players.level','Account level'),fmt(account.account_level)],[tr('generated.players.latestMastery','Mastery'),fmt(account.mastery_level)],[tr('generated.players.latestRank','Rank tier'),fmt(account.league_tier)],[tr('generated.players.latestTp','Rank points'),fmt(account.league_points)],[tr('generated.players.trackedMatches','Matches'),fmt(account.match_count)],[tr('generated.players.identityConfidence','Identity confidence'),rate(account.identity_confidence)+(account.identity_status?' · '+account.identity_status:'')]]);if(account.verified_name)ctx.body.append(paragraph(tr('generated.players.verifiedFromSubmittedEvidence','Verified from submitted evidence')));
      await playerActions(ctx,id,account,true);if(!active(ctx))return;
      table(ctx.body,[tr('generated.players.match.0335207','Match'),tr('generated.players.champion',ui('generated.players.champion','Champion')),tr('generated.players.level','Level'),tr('generated.players.latestMastery','Mastery'),tr('generated.players.latestRank','Rank tier'),tr('generated.players.latestTp','Rank points'),tr('playerTrends.change','TP change'),tr('generated.players.result','Result'),tr('generated.matches.map','Map'),tr('generated.players.region','Region'),tr('generated.players.time','Duration'),tr('generated.players.played',ui('generated.players.observed','Observed'))],(data.observations??[]).map(row=>[link(String(row.match_id),'/matches/'+row.match_id),row.champion_name||'—',fmt(row.account_level),fmt(row.mastery_level),fmt(row.league_tier),fmt(row.league_points),fmt(row.tp_delta),row.win_status||'—',row.map||'—',row.region||'—',timeDuration(row.duration_seconds),date(row.entry_datetime)]),tr('generated.players.privateAccount','Private account observations'));
    });
  }

  function evidenceNav(host,selected) {const nav=n('nav','players-subnav');nav.setAttribute('aria-label',ui('moderation.evidence','Evidence sections'));nav.append(link(ui('moderation.evidence','Reports'),'/evidence','reference-filter'+(selected==='feed'?' is-active':'')),link(ui('moderation.submitEvidence','Submit'),'/evidence/submit','reference-filter'+(selected==='submit'?' is-active':'')));host.append(nav);void session(true).then(user=>{if(nav.isConnected&&permitted(user,'admin'))nav.append(link(ui('moderation.evidenceReview','Review'),'/evidence/review','reference-filter'+(selected==='review'?' is-active':'')));}).catch(()=>{});}
  let evidenceLayoutRequest;
  function evidenceLayout() {return evidenceLayoutRequest??=(import('./discovery-evidence.js?v=2').then(()=>window.DiscoveryEvidence).catch(error=>{evidenceLayoutRequest=null;throw error;}));}
  async function evidenceFeed(path) {
    window.DiscoveryEvidence?.dispose();
    const url=new URL(path,location.origin),p=Math.max(1,Number(url.searchParams.get('page'))||1),ctx=begin('players-evidence',ui('moderation.evidence','Evidence'),'/players');
    window.DiscoveryLoading?.show(ctx.body,'cards','players-panel');evidenceNav(ctx.main,'feed');ctx.main.insertBefore(ctx.main.lastChild,ctx.body);
    try {
      const layout=await evidenceLayout();if(!ctx.current())return;
      const data=await layout.load(p);if(!ctx.current())return;
      const entries=data.items;ctx.body.replaceChildren();ctx.body.append(paragraph(ui('moderation.evidenceCount','{value1} reports',{value1:fmt(data.total)})));
      if(!entries.length)ctx.body.append(paragraph(ui('moderation.noEvidenceYet','No reports yet.')));
      const feed=n('div','discovery-evidence-source');ctx.body.append(feed);layout.mount(feed,entries);
      pager(ctx.body,p,num(data.total),entries.length,next=>App.navigate('/evidence?page='+next),layout.PAGE_SIZE);
    }catch(error){if(ctx.current())failure(ctx.body,error,()=>evidenceFeed(path));}
    finally{if(ctx.current())ctx.body.setAttribute('aria-busy','false');}
  }
  App.registerRoute('/evidence',evidenceFeed);App.registerRoute('/players/cheaters/evidence',path=>evidenceFeed(path.replace('/players/cheaters/evidence','/evidence')));
  App.registerRoute(/^\/(?:evidence\/reports|players\/cheaters\/evidence)\/([1-9]\d*)$/,async(path,match)=>{await loadView('players-evidence-report-'+match[1],ui('moderation.evidence','Evidence report'),'/evidence',()=>App.request('/cheaters/evidence/'+match[1]),(ctx,data)=>{const report=data.evidence??data;if(report.origin&&report.origin!=='player_submitted')throw Object.assign(new Error('Report not found'),{status:404});ctx.main.querySelector('h1').textContent=report.title||ui('moderation.evidence','Evidence report');ctx.body.append(evidenceCard(report,false,false));});});
  async function session(refresh=false) {if(window.DiscoveryCommunity?.session)return window.DiscoveryCommunity.session(refresh);try{const user=await App.request('/auth/me');return user&&String(user.id??user.user_id??'').trim()?user:null;}catch(error){if([401,403].includes(Number(error.status)))return null;throw error;}}
  async function evidenceSubmit(path) {
    const ctx=begin('players-evidence-submit',tr('moderation.submitEvidence','Submit evidence'),'/evidence');evidenceNav(ctx.main,'submit');ctx.main.insertBefore(ctx.main.lastChild,ctx.body);
    try{
      const requirement=evidenceAccountRequirement(await session(true));
      if(!ctx.current())return;
      ctx.body.replaceChildren();
      if(requirement){showEvidenceAccountRequirement(ctx.body,requirement,path,true);return;}
      const form=n('form','players-form players-panel players-evidence-form');let selected=null;const playerSearch=field(tr('moderation.playerNameOrId','Player name or ID'),'',()=>{selected=null;});playerSearch.input.required=true;playerSearch.input.minLength=2;playerSearch.input.maxLength=100;const candidates=n('div','players-inline-list');let searchSequence=0,timer;
      playerSearch.input.addEventListener('input',()=>{clearTimeout(timer);const query=playerSearch.input.value.trim();const seq=++searchSequence;candidates.replaceChildren();if(query.length<2)return;timer=setTimeout(async()=>{try{const data=await App.request('/players/search?q='+encodeURIComponent(query));if(seq!==searchSequence||!ctx.current())return;candidates.replaceChildren(...rows(data).slice(0,8).map(row=>button(row.name+' · '+row.id,()=>{selected=row;playerSearch.input.value=row.name;candidates.replaceChildren(paragraph(ui('generated.players.player','Selected player')+' '+row.id));})));}catch(error){if(seq===searchSequence)failure(candidates,error,()=>playerSearch.input.dispatchEvent(new Event('input')));}},200);});
      const preset=new URL(path,location.origin).searchParams.get('playerId');if(positive(preset)){try{const data=await App.request('/players/search?q='+preset);selected=rows(data).find(row=>String(row.id)===preset)||null;if(selected)playerSearch.input.value=selected.name;}catch{}}
      const match=field(tr('moderation.optionalSupportingMatch','Supporting match ID (optional)'),'',()=>{},'text');match.input.inputMode='numeric';match.input.pattern='[1-9][0-9]*';const description=n('label','players-field',tr('moderation.explanation','Explanation'));const text=n('textarea');text.required=true;text.maxLength=4000;text.rows=6;description.append(text);const source=field(tr('moderation.sourceLink','Source media link (or attach images)'),'',()=>{},'url');source.input.maxLength=2000;const filesLabel=n('label','players-field',ui('discovery.players.imagesInstructions','Images: up to five PNG, JPEG or WebP files (12 MiB each; 13 MiB total upload)'));const files=n('input');files.type='file';files.accept='image/png,image/jpeg,image/webp';files.multiple=true;filesLabel.append(files);const notice=n('div','players-state');notice.setAttribute('role','status');const submit=button(tr('moderation.submitForReview','Submit for review'),()=>{});submit.type='submit';form.append(playerSearch.label,candidates,match.label,description,source.label,filesLabel,notice,submit);ctx.body.append(form);
      form.addEventListener('submit',async event=>{event.preventDefault();if(submit.disabled)return;notice.replaceChildren();if(!selected){notice.append(paragraph(tr('moderation.selectPlayerRequired','Select a player from the search results.')));return;}if(!text.value.trim()){notice.append(paragraph(ui('discovery.players.explainEvidence','Explain what the evidence shows.')));return;}const images=[...files.files];if(images.length>5||images.some(file=>!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size<1||file.size>12*1024*1024)){notice.append(paragraph(ui('discovery.players.imageValidation','Choose at most five PNG, JPEG or WebP images, each between 1 byte and 12 MB.')));return;}if(images.reduce((total,file)=>total+file.size,0)>13*1024*1024){notice.append(paragraph(ui('discovery.players.selectedTotal','The selected images exceed the 13 MiB total upload limit.')));return;}if(!images.length&&!source.input.value.trim()){notice.append(paragraph(tr('moderation.evidenceMediaRequired','Attach evidence images or a source media link.')));return;}const data=new FormData();data.set('player_id',String(selected.id));data.set('subject_name',selected.name);data.set('description',text.value);if(match.input.value.trim())data.set('match_id',match.input.value.trim());if(source.input.value.trim())data.set('source_url',source.input.value.trim());images.forEach(file=>data.append('images',file,file.name));submit.disabled=true;try{const uploadBytes=(await new Request(location.href,{method:'POST',body:data}).blob()).size;if(uploadBytes>13*1024*1024){notice.append(paragraph(ui('discovery.players.combinedTotal','The images and text exceed the 13 MiB upload limit. Reduce the attachments and try again.')));return;}await App.request('/cheaters/evidence',{method:'POST',body:data,timeoutMs:180000,retries:0});if(!ctx.current())return;notice.append(paragraph(tr('moderation.evidenceSubmitted','Evidence submitted.')));form.reset();selected=null;candidates.replaceChildren();}catch(error){if(ctx.current()){if(Number(error.status)===413)notice.append(paragraph(ui('discovery.players.requestTotal','The upload exceeds the 13 MiB request limit. Reduce the attachments and try again.')));else failure(notice,error);}}finally{submit.disabled=false;}});
    }catch(error){if(ctx.current())failure(ctx.body,error,()=>evidenceSubmit(path));}finally{if(ctx.current())ctx.body.setAttribute('aria-busy','false');}
  }
  App.registerRoute('/evidence/submit',evidenceSubmit);App.registerRoute('/players/cheaters/evidence/submit',evidenceSubmit);
  async function evidenceReview(path) {const url=new URL(path,location.origin),current=Math.max(1,Number(url.searchParams.get('page'))||1);const ctx=begin('players-evidence-review',tr('moderation.evidenceReview','Evidence review queue'),'/evidence');evidenceNav(ctx.main,'review');ctx.main.insertBefore(ctx.main.lastChild,ctx.body);try{const user=await session();if(!ctx.current())return;if(!permitted(user,'admin')){ctx.body.replaceChildren(n('p','players-note',tr('moderation.adminRequired','Evidence review is restricted to administrators.')),link(ui('seo.auth.title','Account access'),'/account','reference-filter'));return;}const data=await App.request('/cheaters/evidence/review?limit=20&offset='+((current-1)*20));if(!ctx.current())return;ctx.body.replaceChildren();const entries=rows(data).filter(row=>row.origin==null||row.origin==='player_submitted');if(!entries.length)ctx.body.append(paragraph(tr('moderation.noEvidenceForReview','There are no pending evidence reports.')));for(const row of entries){const card=evidenceCard(row);const count=num(row.imageCount)??0;for(let i=0;i<count;i++){const picture=evidencePicture('/cheaters/evidence/'+encodeURIComponent(row.id)+'/media/'+i,tr('moderation.pendingEvidenceImage','Pending evidence image {value1}',{value1:fmt(i+1)}));if(picture)card.append(picture);}let tag='cheater';const controls=n('div','players-controls');controls.append(select(tr('moderation.evidenceReview','Approved tag'),[['cheater',tr('moderation.confirmedCheater','Confirmed cheater')],['exploit',tr('moderation.exploiterShort','Exploiter')],['suspicious',tr('moderation.suspiciousReviewOption','Suspicious')]],tag,value=>tag=value));const note=field(tr('moderation.customTagReviewNote','Review note (optional)'),'',()=>{},'text');controls.append(note.label);const notice=n('div','players-state');let reviewing=false;const review=async decision=>{if(reviewing)return;reviewing=true;controls.querySelectorAll('button').forEach(el=>el.disabled=true);try{await App.request('/cheaters/evidence/'+encodeURIComponent(row.id)+'/review',{method:'POST',body:{decision,note:note.input.value,...(decision==='approve'?{tag}:{})},retries:0});if(ctx.current())card.replaceChildren(paragraph(decision==='approve'?ui('discovery.players.reportApproved','Report approved.'):ui('discovery.players.reportDenied','Report denied.')));}catch(error){if(ctx.current())failure(notice,error);}finally{reviewing=false;controls.querySelectorAll('button').forEach(el=>el.disabled=false);}};const actions=n('div','players-review-actions');actions.append(button(tr('moderation.deny','Deny'),()=>void review('deny')),button(tr('moderation.approve','Approve'),()=>void review('approve')));controls.append(actions);card.append(controls,notice);ctx.body.append(card);}pager(ctx.body,current,num(data.total),entries.length,next=>App.navigate('/evidence/review?page='+next),20);}catch(error){if(ctx.current())failure(ctx.body,error,()=>evidenceReview(path));}finally{if(ctx.current())ctx.body.setAttribute('aria-busy','false');}}
  App.registerRoute('/evidence/review',evidenceReview);App.registerRoute('/players/cheaters/evidence/review',evidenceReview);
})();
