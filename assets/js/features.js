/* Library organisation, Continue Watching, offline readiness and recovery. */
let libraryScope='',featureAccount='',continueExpanded=false;
// Keep status, favourites and collection filters together.
const libraryFilterPills=document.querySelector('#list-toolbar .filter-pills');
const libraryCollectionControl=$('library-collections');
if(libraryFilterPills&&libraryCollectionControl){
  const panel=document.createElement('section');panel.className='library-filter-panel';panel.setAttribute('aria-label','Filter titles');
  libraryFilterPills.before(panel);panel.append(libraryFilterPills,libraryCollectionControl);
  libraryCollectionControl.querySelector('label').textContent='Favourites & collections';
}
function collectionNames(items=mediaItems){return [...new Set(items.flatMap(item=>Array.isArray(item.lists)?item.lists:[]))].filter(name=>typeof name==='string'&&name.trim()).sort((a,b)=>titleCollator.compare(a,b));}
function isFinishedSeries(item){
  if(!isEpisodeTrackable(item))return false;
  const raw=String(item?.seriesStatus||item?.showStatus||'').trim().toLowerCase();
  return raw==='ended'||raw.includes('cancel');
}
function isHiatusSeries(item){
  if(!isEpisodeTrackable(item))return false;
  const raw=String(item?.seriesStatus||item?.showStatus||'').trim().toLowerCase();
  return raw.includes('hiatus')||raw.includes('to be determined')||raw==='tbd';
}
function libraryScopeIncludes(item){
  if(libraryScope==='archived')return item.archived===true;
  if(item.archived===true)return false;
  if(libraryScope==='finished')return isFinishedSeries(item);
  if(libraryScope==='hiatus')return isHiatusSeries(item);
  if(libraryScope==='viewed'){const time=lastViewed(item);return time>0&&time>=Date.now()-30*86400000&&time<=Date.now();}
  if(libraryScope.startsWith('smart:'))return smartGroups(item).includes(libraryScope.slice(6));
  if(libraryScope==='favourites')return item.favorite===true;
  if(libraryScope.startsWith('list:'))return (Array.isArray(item.lists)?item.lists:[]).includes(libraryScope.slice(5));
  return true;
}
async function saveTitleOrganisation(id,patch){
  const index=mediaItems.findIndex(item=>String(item.id)===String(id));if(index<0)return false;
  const previous=mediaItems[index],updated={...previous,...patch,updatedAt:nowISO()};
  mediaItems[index]=updated;
  try{await persistLibrary(mediaItems,{background:true,precleaned:true});render();return true;}
  catch(error){const currentIndex=mediaItems.findIndex(item=>String(item.id)===String(id));if(currentIndex>=0&&mediaItems[currentIndex]===updated)mediaItems[currentIndex]=previous;render();showAppToast('This change could not be saved. Please retry.','warn');return false;}
}
function libraryContinueRows(items,scopeIncludes,filter,expanded,visible=true,limit=8){
  const rows=[];
  let total=0;
  if(!visible)return{rows,total};
  for(const item of items){
    if(!scopeIncludes(item)||item.archived===true||!isEpisodeTrackable(item))continue;
    if(filter==='All'&&(item.status==='Paused'||item.status==='Dropped'))continue;
    if(filter!=='All'&&item.status!==filter)continue;
    const releases=releasedEpisodeMap(item),watched=watchedEpisodeMap(item,releases),next=nextWatchEpisode(item,releases,watched);
    if(!next||!(item.status==='Watching'||Object.values(watched).some(episodes=>episodes.length)))continue;
    total++;
    const entry={item,next,activity:toMillis(item.lastEpisodeWatchedAt)};
    if(expanded){rows.push(entry);continue;}
    let index=0;
    while(index<rows.length&&(rows[index].activity>entry.activity||
      (rows[index].activity===entry.activity&&titleCollator.compare(rows[index].item.title,item.title)<=0)))index++;
    if(index>=limit)continue;
    rows.splice(index,0,entry);
    if(rows.length>limit)rows.pop();
  }
  if(expanded)rows.sort((a,b)=>b.activity-a.activity||titleCollator.compare(a.item.title,b.item.title));
  return{rows,total};
}
function renderLibraryFeatures(){
  const account=String(currentUser?.id||'');
  if(featureAccount!==account){featureAccount=account;libraryScope='';continueExpanded=false;}
  const toolbar=$('library-collections'),root=$('continue-watching');if(!toolbar||!root)return;
  const category=window.WatchLogGallery?.getCategory?.()||'';
  const visible=Boolean(currentUser&&savedTitleControlsVisible());
  toolbar.classList.toggle('hidden',!visible);
  $('library-features').classList.toggle('hidden',!visible);
  root.classList.add('hidden');
  if(!visible){if(currentTab==='library'&&!category)libraryScope='';return;}
  const categoryItems=mediaItems.filter(item=>!category||category==='All'|| (category==='Film'?item.type==='Film':item.type!=='Film'));
  const hasHiatus=category!=='Film'&&categoryItems.some(item=>!item.archived&&isHiatusSeries(item));
  const options=[['',category==='Film'?'All movies':category==='Series'?'All series':'All titles'],['favourites','Favourites'],...(category!=='Film'?[['finished','Finished series (binge-ready)']]:[]),...(hasHiatus?[['hiatus','On hiatus / TBD']]:[]),['viewed','Recently watched · 30 days'],['archived','Archived'],...[...new Set(categoryItems.filter(item=>!item.archived).flatMap(smartGroups))].sort().map(name=>['smart:'+name,name]),...collectionNames(categoryItems).map(name=>['list:'+name,name])];
  if(!options.some(([value])=>value===libraryScope))libraryScope='';
  const select=$('library-collection-select'),markup=options.map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join('');
  if(select._options!==markup){select.innerHTML=markup;select._options=markup;}select.value=libraryScope;
  const continueVisible=category==='Series'&&!String(searchQuery||'').trim()&&['All','Watching'].includes(activeFilter);
  const {rows,total:continueTotal}=libraryContinueRows(mediaItems,libraryScopeIncludes,activeFilter,continueExpanded,continueVisible); 
  const shown=rows;
  root.classList.toggle('hidden',!continueVisible||!continueTotal);
  updateDashboardMarkup(root,rows.length?`<details class="dashboard-section continue-watching-section" data-dashboard-section="continue" aria-labelledby="continue-watching-title"><summary><h2 id="continue-watching-title">Continue Watching</h2><span class="continue-chevron" aria-hidden="true">⌄</span></summary><div class="continue-list">${shown.map(({item,next})=>`<article class="continue-row"><button type="button" class="continue-open" data-continue-open="${esc(item.id)}"><strong>${esc(item.title)}</strong><span>Next · S${next.season} E${next.episode}</span>${progressStrip(item)}</button><button type="button" class="episode-quick-button" data-continue-mark="${esc(item.id)}" data-season="${next.season}" data-episode="${next.episode}"${episodeLogBusy.has(String(item.id))?' disabled':''}>${episodeLogBusy.has(String(item.id))?'Saving…':'Mark watched'}</button></article>`).join('')}</div>${continueTotal>8?`<button type="button" class="btn btn-secondary" data-continue-more>${continueExpanded?'Show fewer':'Show all '+continueTotal+' shows'}</button>`:''}</details>`:'');
  renderSmartViewsBar();
}
$('library-collection-select').addEventListener('change',event=>{saveNavigationPosition();libraryScope=event.target.value;render();recordAppNavigation();});
$('continue-watching').addEventListener('click',event=>{
  const open=event.target.closest('[data-continue-open]');if(open){openMediaRow(open.dataset.continueOpen,open);return;}
  const mark=event.target.closest('[data-continue-mark]');if(mark){void toggleEpisodeWatched(mark.dataset.continueMark,Number(mark.dataset.season),Number(mark.dataset.episode));return;}
  if(event.target.closest('[data-continue-more]')){continueExpanded=!continueExpanded;renderLibraryFeatures();}
});
function openTitleLists(id){
  const item=mediaItems.find(row=>String(row.id)===String(id));if(!item)return;
  const dialog=$('title-lists-dialog');dialog.dataset.item=String(id);
  $('title-lists-options').innerHTML=collectionNames().map(name=>`<label class="list-choice"><input type="checkbox" value="${esc(name)}"${(item.lists||[]).includes(name)?' checked':''}><span>${esc(name)}</span></label>`).join('')||'<p>No custom lists yet. Create one below.</p>';
  $('title-new-list').value='';$('title-lists-status').textContent='';dialog.showModal();
}
$('save-title-lists').addEventListener('click',async()=>{
  const button=$('save-title-lists'),dialog=$('title-lists-dialog'),name=$('title-new-list').value.trim();
  const lists=[...new Set([...dialog.querySelectorAll('input[type="checkbox"]:checked')].map(input=>input.value).concat(name?[name]:[]))];
  if(lists.length>20||lists.some(value=>value.length>40)){ $('title-lists-status').textContent='Use up to 20 lists per title, with names up to 40 characters.';return; }
  button.disabled=true;
  try{if(await saveTitleOrganisation(dialog.dataset.item,{lists}))dialog.close();}
  finally{button.disabled=false;}
});
$('close-title-lists').addEventListener('click',()=>$('title-lists-dialog').close());

let displayedRecoveryCode='';
function showRecoveryCode(code){
  displayedRecoveryCode=String(code||'');$('recovery-code-output').textContent=displayedRecoveryCode;
  $('recovery-code-saved').checked=false;$('close-recovery-code').disabled=true;$('recovery-copy-status').textContent='';$('recovery-code-dialog').showModal();
}
$('generate-recovery-code').addEventListener('click',async()=>{
  const button=$('generate-recovery-code'),input=$('recovery-current-pin'),status=$('recovery-status');
  if(navigator.onLine===false){status.textContent='Connect to the internet to create a recovery code.';return;}
  if(!/^\d{4}$/.test(input.value)){status.textContent='Enter your current 4-digit PIN.';return;}
  button.disabled=true;status.textContent='Creating recovery code…';
  try{const result=await pinApi('recovery_generate',{pin:input.value});input.value='';status.textContent='Recovery code created. Creating another replaces the previous code.';showRecoveryCode(result.recoveryCode);}
  catch(error){status.textContent=error.message||'Recovery code could not be created.';}
  finally{input.value='';button.disabled=false;}
});
$('recovery-code-saved').addEventListener('change',event=>{$('close-recovery-code').disabled=!event.target.checked;});
$('copy-recovery-code').addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(displayedRecoveryCode);$('recovery-copy-status').textContent='Copied. Store this somewhere safe outside Watch Tracker.';}
  catch(_){$('recovery-copy-status').textContent='Select and copy the code above.';}
});
$('close-recovery-code').addEventListener('click',()=>{displayedRecoveryCode='';$('recovery-code-output').textContent='';$('recovery-code-dialog').close();});
$('recovery-code-dialog').addEventListener('cancel',event=>{if(!$('recovery-code-saved').checked)event.preventDefault();});
$('recovery-code-dialog').addEventListener('close',()=>{displayedRecoveryCode='';$('recovery-code-output').textContent='';setTimeout(applyPendingAppUpdate,0);});
$('forgot-pin').addEventListener('click',()=>{$('recover-email').value=authEmail.value;$('recover-status').textContent='';$('recover-code').value='';$('recover-pin').value='';$('recover-account-dialog').showModal();});
$('close-recover-account').addEventListener('click',()=>$('recover-account-dialog').close());
$('recover-account-form').addEventListener('submit',async event=>{
  event.preventDefault();const button=$('recover-submit'),status=$('recover-status');
  if(navigator.onLine===false){status.textContent='Account recovery needs an internet connection.';return;}
  button.disabled=true;status.textContent='Checking recovery code…';
  try{
    const result=await pinApi('recover',{email:$('recover-email').value.trim(),code:$('recover-code').value,pin:$('recover-pin').value},'');
    const recoveredEmail=normalizeEmail($('recover-email').value);
    if(pinOnlyAccount&&pinOnlyAccount.email!==recoveredEmail){forgetOwnerHint();updateAuthMode();}
    authEmail.value=pinOnlyAccount?'':recoveredEmail;authPin.value='';$('recover-account-dialog').close();
    showMessage('PIN reset. Sign in with your new PIN. Your old sessions and recovery code have been replaced.','success');showRecoveryCode(result.recoveryCode);
  }catch(error){status.textContent=error.message||'Account could not be recovered.';}
  finally{button.disabled=false;$('recover-code').value='';$('recover-pin').value='';}
});
$('recover-account-dialog').addEventListener('close',()=>{$('recover-email').value='';$('recover-code').value='';$('recover-pin').value='';});

function requestOfflineStatus(){
  const status=$('offline-status');
  if(!('serviceWorker' in navigator)){status.textContent='Offline installation is not supported in this browser.';return;}
  navigator.serviceWorker.ready.then(registration=>{(navigator.serviceWorker.controller||registration.active)?.postMessage({type:'offline-status'});}).catch(()=>{status.textContent='Offline copy is not ready yet. Open the app while online to finish setup.';});
}
if(navigator.serviceWorker){
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(requestOfflineStatus).catch(()=>{$('offline-status').textContent='Offline copy is not ready yet. Try updating it while connected.';});
  navigator.serviceWorker.addEventListener('message',event=>{if(event.data?.type==='offline-status')$('offline-status').textContent=event.data.ready&&event.data.build===window.WATCHLOG_BUILD?.sha?'Ready for offline use on this device. Changes save locally and sync when connected.':event.data.ready?'A previous offline copy is ready. Update the offline copy to save this version.':'Preparing the offline copy. Keep the app open while connected.';});
  navigator.serviceWorker.addEventListener('controllerchange',requestOfflineStatus);requestOfflineStatus();
}
$('refresh-offline-copy').addEventListener('click',async()=>{
  try{const registration=await navigator.serviceWorker?.getRegistration();if(registration)await registration.update();requestOfflineStatus();}
  catch(_){$('offline-status').textContent='Could not update the offline copy. Try again when connected.';}
});

document.querySelectorAll('dialog[data-block-refresh]').forEach(dialog=>dialog.addEventListener('close',()=>setTimeout(applyPendingAppUpdate,0)));

// Preferences are scoped to the signed-in viewer on this device.
const viewerTabs={library:'Home',collection:'Library',calendar:'Calendar',search:'Search',settings:'Settings'};
let viewerPrefs={},viewerKey='';
function setupViewer(){
  viewerKey='watchlog_view_v1_'+currentUser.id;
  viewerPrefs=safeReadJSON(viewerKey,{})||{};
  const panel=document.querySelector('[data-settings-panel="general"]');
  let box=$('viewer-options');
  if(!box){
    box=document.createElement('section');box.id='viewer-options';box.className='profile-card';
    panel.querySelector('.appearance-card').after(box);
    box.addEventListener('change',e=>{
      const field=e.target.dataset.pref;
      if(!field)return;
      viewerPrefs[field]=e.target.type==='checkbox'?e.target.checked:e.target.value;
      safeWriteJSON(viewerKey,viewerPrefs);applyViewer();
    });
    box.addEventListener('click',e=>{
      const move=e.target.closest('[data-move]');if(!move)return;
      const order=tabBtns.map(b=>b.dataset.tab),i=order.indexOf(move.dataset.name),j=i+Number(move.dataset.move);
      if(j<0||j>=order.length)return;
      [order[i],order[j]]=[order[j],order[i]];
      viewerPrefs.order=order;safeWriteJSON(viewerKey,viewerPrefs);applyViewer();
      box.querySelector('[data-name="'+move.dataset.name+'"]:not(:disabled)')?.focus();
    });
  }
  box.innerHTML='<h3>Navigation and calendar</h3><label>Open on <select data-pref="start">'+Object.entries(viewerTabs).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')+'</select></label>'+
    '<label>High contrast calendar days<input type="checkbox" data-pref="calendarContrast"></label><h3>Library and episodes</h3><label>Open series on <select data-pref="seriesTab"><option value="watch">Episodes</option><option value="details">Details</option></select></label>'+
    [['compact','Compact library'],['reverse','Latest season first'],['collapse','Collapse seasons when completed'],['spoilerFree','Spoiler-free mode (blur unwatched episodes)']].map(([key,name])=>'<label>'+name+'<input type="checkbox" data-pref="'+key+'"></label>').join('')+'<details><summary>Tab order</summary><div id="viewer-order"></div></details>';
  for(const input of box.querySelectorAll('[data-pref]')){
    const value=viewerPrefs[input.dataset.pref];
    if(input.type==='checkbox')input.checked=!!value;else if(input.dataset.pref==='seriesTab')input.value=value==='details'?'details':'watch';else input.value=Object.hasOwn(viewerTabs,value)?value:'library';
  }
  applyViewer();
}
function applyViewer(){
  document.body.classList.toggle('calendar-contrast',!!viewerPrefs.calendarContrast);
  document.body.classList.toggle('compact-library',!!viewerPrefs.compact);
  document.body.classList.toggle('spoiler-free',!!viewerPrefs.spoilerFree);
  const order=[...new Set([...(Array.isArray(viewerPrefs.order)?viewerPrefs.order:[]),...PRIMARY_TAB_ORDER])].filter(k=>PRIMARY_TAB_ORDER.includes(k));
  tabBtns.sort((a,b)=>order.indexOf(a.dataset.tab)-order.indexOf(b.dataset.tab));
  bottomTabs.append(...tabBtns);
  updateTabSelection(bottomTabs.dataset.activeTab||'library');
  $('viewer-order').innerHTML=order.map((key,i)=>`<div>${viewerTabs[key]}<span>${[-1,1].map(d=>`<button type="button" data-name="${key}" data-move="${d}" aria-label="Move ${viewerTabs[key]} ${d<0?'earlier':'later'}" ${i+d<0||i+d>=order.length?'disabled':''}>${d<0?'↑':'↓'}</button>`).join('')}</span></div>`).join('');
}
function smartGroups(item){
  const genres=item.genres?.length?item.genres:item.verifiedDetails?.genres||item.genre||'';
  const names=(Array.isArray(genres)?genres:String(genres).split(/[,|]/)).map(g=>String(g?.name||g||'').trim()).filter(Boolean);
  const runRaw=isEpisodeTrackable(item)?String(item?.seriesStatus||item?.showStatus||'').trim().toLowerCase():'';
  const runLabel=runRaw==='ended'?'Ended':runRaw.includes('cancel')?'Cancelled':(runRaw.includes('hiatus')||runRaw.includes('to be determined')||runRaw==='tbd')?'Hiatus':runRaw==='running'?'Running':'';
  return ['Status · '+(item.status==='Saved'?'Planned':item.status||'Planned'),'Platform · '+(item.platform||'Unspecified'),...(runLabel?['Run · '+runLabel]:[]),...(names.length?names:['Unspecified']).map(g=>'Genre · '+g)];
}
function viewingMinutes(item){
  const minutes=Number(item.runtimeMinutes||item.runtime||item.verifiedDetails?.runtime||item.averageRuntime);
  return minutes>0&&minutes<=600?Math.round(minutes):item.type==='Film'?110:45;
}
function durationLabel(minutes){
  return [minutes>=60?Math.floor(minutes/60)+'h':'',minutes%60?minutes%60+'m':''].filter(Boolean).join(' ')||'0m';
}
function viewerProgress(item){
  if(item.type==='Film')return {total:1,done:Number(item.status==='Watched')};
  const releases=releasedEpisodeMap(item),seen=watchedEpisodeMap(item,releases);
  let total=0,done=0;
  for(const [season,episodes] of Object.entries(releases)){
    const watched=new Set(seen[season]);total+=episodes.length;
    for(const episode of episodes)if(watched.has(episode))done++;
  }
  return {total,done};
}
function progressStrip(item){
  const {total,done}=viewerProgress(item);
  const left=Math.max(0,total-done),est=left&&typeof viewingMinutes==='function'?' · ~'+durationLabel(left*viewingMinutes(item)):'';
  return `<progress class="watch-meter" aria-label="Episodes watched" value="${done}" max="${total||1}"></progress><small class="watch-copy">${total?Math.round(done/total*100)+"% · "+left+" left"+est:"No released episodes"}</small>`;
}
function lastViewed(item){
  if(item.type==='Film')return item.status==='Watched'?toMillis(item.date):0;
  const history=Array.isArray(item.episodeHistory)?item.episodeHistory:[];
  const seen=new Set();
  let time=0;
  for(let i=history.length-1;i>=0;i--){
    const row=history[i];
    if(!row||!Number.isInteger(Number(row.season))||!Number.isInteger(Number(row.episode)))continue;
    const key=row.season+':'+row.episode;
    if(seen.has(key))continue;
    seen.add(key);
    if(row.kind==='mark')time=Math.max(time,toMillis(row.watchedAt));
  }
  return history.length?time:toMillis(item.lastEpisodeWatchedAt);
}
function viewerRank(item,sort){
  if(sort==='lastViewed')return lastViewed(item);
  if(sort==='completion'){const {done,total}=viewerProgress(item);return total?done/total:-1;}
  const now=Date.now();
  let latest=0;
  for(const value of [item.filmReleaseDate,item.seriesReleaseDate,item.latestEpisodeDate,...scheduleEpisodeAirTimes(item).values()]){
    const t=typeof value==='number'?value:Date.parse(value);
    if(t<=now&&t>latest)latest=t;
  }
  return latest;
}

// Saved filter presets (Smart Views) pinned above the Library grid.
function smartViewsStorageKey(){
  return currentUser?'watchlog_smart_views_v1_'+currentUser.id:'';
}
function loadSmartViews(){
  const key=smartViewsStorageKey();
  if(!key)return[];
  const rows=safeReadJSON(key,[]);
  return Array.isArray(rows)?rows.filter(row=>row&&typeof row.id==='string'&&typeof row.name==='string'&&row.name.trim()).slice(0,12):[];
}
function saveSmartViews(list){
  const key=smartViewsStorageKey();
  return Boolean(key&&safeWriteJSON(key,(Array.isArray(list)?list:[]).slice(0,12)));
}
function currentSmartViewSnapshot(){
  return {
    category:window.WatchLogGallery?.getCategory?.()||'',
    filter:typeof activeFilter==='string'?activeFilter:'All',
    scope:typeof libraryScope==='string'?libraryScope:'',
    sort:typeof activeSort==='string'?activeSort:'current',
    query:typeof searchQuery==='string'?searchQuery.trim():''
  };
}
function smartViewMatchesCurrent(view){
  const cur=currentSmartViewSnapshot();
  return String(view.category||'')===cur.category&&String(view.filter||'All')===cur.filter&&String(view.scope||'')===cur.scope&&String(view.sort||'current')===cur.sort&&String(view.query||'')===cur.query;
}
function describeSmartView(view){
  const parts=[];
  if(view.category==='Film')parts.push('Films');
  else if(view.category==='Series')parts.push('Shows');
  else if(view.category==='All')parts.push('All titles');
  if(view.filter&&view.filter!=='All')parts.push(view.filter);
  if(view.scope){
    if(view.scope==='favourites')parts.push('Favourites');
    else if(view.scope==='finished')parts.push('Finished');
    else if(view.scope==='hiatus')parts.push('Hiatus');
    else if(view.scope==='archived')parts.push('Archived');
    else if(view.scope==='viewed')parts.push('Recent 30d');
    else if(view.scope.startsWith('smart:'))parts.push(view.scope.slice(6).replace(/^(?:Status|Platform|Genre|Run) · /,''));
    else if(view.scope.startsWith('list:'))parts.push(view.scope.slice(5));
  }
  const sortLabel=Array.from(sortMode?.options||[]).find(option=>option.value===view.sort)?.textContent||view.sort;
  if(view.sort&&view.sort!=='current')parts.push(sortLabel);
  if(view.query)parts.push('“'+view.query+'”');
  return parts.join(' · ')||'All titles';
}
function renderSmartViewsBar(){
  const panel=document.querySelector('#list-toolbar .library-filter-panel');
  if(!panel)return;
  let bar=document.getElementById('smart-views-bar');
  if(!bar){
    bar=document.createElement('div');
    bar.id='smart-views-bar';
    bar.className='smart-views-bar';
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label','Saved filter presets');
    panel.appendChild(bar);
    bar.addEventListener('click',event=>{
      const applyBtn=event.target.closest('[data-smart-view-apply]');
      if(applyBtn){
        const view=loadSmartViews().find(v=>v.id===applyBtn.dataset.smartViewApply);
        if(view)applySmartView(view);
        return;
      }
      const removeBtn=event.target.closest('[data-smart-view-remove]');
      if(removeBtn){
        const next=loadSmartViews().filter(v=>v.id!==removeBtn.dataset.smartViewRemove);
        if(!saveSmartViews(next)){showAppToast('Could not remove the saved view on this device.','warn');return;}
        renderSmartViewsBar();
        showAppToast('Removed saved view.','success');
        return;
      }
      if(event.target.closest('[data-smart-view-save]'))openSmartViewDialog();
    });
  }
  const views=loadSmartViews();
  const chips=views.map(view=>{
    const active=smartViewMatchesCurrent(view);
    return `<span class="smart-view-chip${active?' is-active':''}"><button type="button" class="smart-view-pill" data-smart-view-apply="${esc(view.id)}" aria-pressed="${active}" title="${esc(describeSmartView(view))}">${esc(view.name)}</button><button type="button" class="smart-view-remove" data-smart-view-remove="${esc(view.id)}" aria-label="Remove ${esc(view.name)} preset">×</button></span>`;
  }).join('');
  const saveBtn=views.length<12?'<button type="button" id="save-smart-view-btn" class="smart-view-save" data-smart-view-save>+ Save view</button>':'';
  const markup=chips+saveBtn;
  if(bar._markup!==markup){bar.innerHTML=markup;bar._markup=markup;}
}
function applySmartView(view){
  if(!view)return;
  if(typeof saveNavigationPosition==='function')saveNavigationPosition();
  if(view.category&&window.WatchLogGallery?.setCategory){
    savedShows=view.category==='Series';
    window.WatchLogGallery.setCategory(view.category);
  }
  activeFilter=['All','Recent','Planned','Watching','Watched','Paused','Dropped'].includes(view.filter)?view.filter:'All';
  pillBtns.forEach(b=>{b.classList.toggle('active',b.dataset.filter===activeFilter);b.setAttribute('aria-pressed',String(b.dataset.filter===activeFilter));});
  libraryScope=typeof view.scope==='string'?view.scope:'';
  activeSort=['current','recent','release','title','platform','watched','shows','latest','lastViewed','completion'].includes(view.sort)?view.sort:'current';
  if(typeof sortMode!=='undefined'&&sortMode)sortMode.value=activeSort;
  searchQuery=typeof view.query==='string'?view.query:'';
  render();
  renderSmartViewsBar();
  if(typeof recordAppNavigation==='function')recordAppNavigation();
}
let smartViewDialog=null;
function openSmartViewDialog(){
  if(!currentUser)return;
  if(!smartViewDialog){
    smartViewDialog=document.createElement('dialog');
    smartViewDialog.id='smart-view-dialog';
    smartViewDialog.className='changelog-dialog feature-dialog';
    smartViewDialog.setAttribute('aria-labelledby','smart-view-dialog-title');
    smartViewDialog.innerHTML='<header class="changelog-heading"><h2 id="smart-view-dialog-title">Save Smart View</h2><button type="button" class="close-btn" data-smart-view-close aria-label="Close save view dialog">×</button></header><div class="changelog-body"><p class="small-note" id="smart-view-snapshot"></p><label for="smart-view-name">Preset name</label><input id="smart-view-name" maxlength="40" placeholder="e.g. Watching Sci-Fi" /><p id="smart-view-status" role="status" aria-live="polite"></p><button type="button" id="confirm-save-smart-view" class="btn btn-primary btn-full">Save preset</button></div>';
    document.body.appendChild(smartViewDialog);
    smartViewDialog.addEventListener('click',event=>{
      if(event.target===smartViewDialog||event.target.closest('[data-smart-view-close]'))smartViewDialog.close();
    });
    document.getElementById('smart-view-name').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();document.getElementById('confirm-save-smart-view').click();}});
    document.getElementById('confirm-save-smart-view').addEventListener('click',()=>{
      const nameInput=document.getElementById('smart-view-name'),status=document.getElementById('smart-view-status');
      const name=nameInput.value.trim();
      if(!name){status.textContent='Enter a name for this preset.';return;}
      const snapshot=currentSmartViewSnapshot();
      const views=loadSmartViews();
      if(views.length>=12){status.textContent='You can save up to 12 presets. Remove one first.';return;}
      const id='sv-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6);
      views.push({id,name:name.slice(0,40),...snapshot});
      if(!saveSmartViews(views)){status.textContent='Could not save this view. Check device storage and try again.';return;}
      renderSmartViewsBar();
      smartViewDialog.close();
      showAppToast('Saved Smart View “'+name.slice(0,40)+'”.','success');
    });
  }
  const snap=currentSmartViewSnapshot();
  const desc=describeSmartView(snap);
  document.getElementById('smart-view-snapshot').textContent='Saves: '+desc;
  document.getElementById('smart-view-name').value=desc.slice(0,40);
  document.getElementById('smart-view-status').textContent='';
  smartViewDialog.showModal();
  document.getElementById('smart-view-name').select();
}
