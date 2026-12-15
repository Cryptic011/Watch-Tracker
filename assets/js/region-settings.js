/* Release schedules use UK availability and GMT on every device. */
function releaseViewingCountry(){return "GB";}
function regionalScheduleItem(item){
  return globalThis.WatchLogRegionalReleases?.resolve(item,{country:"GB",timeZone:"UTC"})||item;
}
function reminderViewingLocale(){return "en-GB";}

let regionalRefreshAt=0,regionalRefreshCountry='',regionalRefreshController=null;
function refreshRegionalReleaseSources(){
  if(!currentUser||!navigator.onLine||document.visibilityState==='hidden'||!homeSchedulesVisible()){pauseRegionalReleaseSources();return;}
  if(regionalRefreshController?.signal.aborted)regionalRefreshAt=0;
  const releases=globalThis.WatchLogRegionalReleases;
  if(typeof releases?.refresh!=='function')return;
  const country=releaseViewingCountry(),now=Date.now();
  // Preserve deterministic library order without sorting the complete library.
  // A reorder may cause one harmless recheck; it must not block navigation on
  // an O(n log n) allocation/sort just to build a refresh key.
  const signature=country+':'+mediaItems.map(item=>String(item.tvmazeShowId||'')+':'+String(item.nextEpisodeDate||'')).join('|');
  if(signature===regionalRefreshCountry&&now-regionalRefreshAt<3600000)return;
  regionalRefreshCountry=signature;regionalRefreshAt=now;
  regionalRefreshController?.abort();
  const controller=new AbortController(),account=String(currentUser.id);regionalRefreshController=controller;
  let refresh;
  try{
    refresh=releases.refresh(mediaItems,{country,timeZone:DEVICE_TIME_ZONE,signal:controller.signal});
  }catch(error){
    if(regionalRefreshController===controller){regionalRefreshAt=0;regionalRefreshController=null;}
    console.debug("Regional release refresh could not start",error);
    return;
  }
  void Promise.resolve(refresh).then(changed=>{
    if(controller.signal.aborted){if(regionalRefreshController===controller)regionalRefreshAt=0;return;}
    // A no-op/unchanged refresh must not call render(): render invalidates the
    // Home, Library and Calendar caches and makes the next page switch rebuild
    // views which have not changed. Refresh implementations return true only
    // when they actually changed schedule data.
    if(changed!==true)return;
    if(String(currentUser?.id)===account&&document.visibilityState!=='hidden'&&homeSchedulesVisible()&&country===releaseViewingCountry())render();
  }).catch(error=>{
    if(regionalRefreshController===controller)regionalRefreshAt=0;
    if(!controller.signal.aborted)console.debug("Regional release refresh failed",error);
  }).finally(()=>{if(regionalRefreshController===controller)regionalRefreshController=null;});
}
function pauseRegionalReleaseSources(){regionalRefreshController?.abort();}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')pauseRegionalReleaseSources();});
window.addEventListener('pagehide',pauseRegionalReleaseSources);
function regionalScheduleEvent(item,event){const resolved=globalThis.WatchLogRegionalReleases?.resolveEvent?.(item,event,{country:releaseViewingCountry()})||event;return {...resolved,streamingUnconfirmed:resolved.streamingUnconfirmed===true||(!resolved.releaseSchedule&&!item.releaseSchedule)};}

// A display-only projection. Keep provider timestamps intact in saved records.
const releaseClockItems=new WeakSet();
function releaseTimelineItem(original){
  if(!original||releaseClockItems.has(original))return original;
  const item=regionalScheduleItem(original);
  const rows=Array.isArray(item.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[];
  const event=(raw,kind,season,number,releaseTimeConfirmed)=>regionalScheduleEvent(item,{raw,kind,season,number,releaseTimeConfirmed}).raw;
  const episodeSeason=(raw,number)=>Number(rows.find(row=>String(row.raw||'')===String(raw||'')&&Number(row.number)===Number(number))?.season||item.airingSeason||item.curSeason||item.nextSeasonNum)||null;
  const result={...item,
    nextEpisodeDate:event(item.nextEpisodeDate,'episode',episodeSeason(item.nextEpisodeDate,item.nextEpisodeNum),item.nextEpisodeNum,item.nextEpisodeTimeConfirmed===true),
    latestEpisodeDate:event(item.latestEpisodeDate,'episode',episodeSeason(item.latestEpisodeDate,item.latestEpisodeNum),item.latestEpisodeNum,item.latestEpisodeTimeConfirmed===true),
    nextSeasonDate:event(item.nextSeasonDate,'season',item.nextSeasonNum,item.nextSeasonNum,item.nextSeasonTimeConfirmed===true),
    seriesReleaseDate:event(item.seriesReleaseDate,'episode',1,1),
    scheduledEpisodeReleases:rows.map(row=>regionalScheduleEvent(item,{...row,kind:'episode'}))};
  releaseClockItems.add(result);
  return result;
}

function releaseAvailableEpisodeMap(item,map,now=Date.now()){
  const timeline=releaseTimelineItem(item),pending=new Set();
  for(const row of timeline.scheduledEpisodeReleases||[]){
    if(row.streamingUnconfirmed||Date.parse(row.raw)>now)pending.add(Number(row.season)+':'+Number(row.number));
  }
  for(const prefix of ['latest','next']){
    const raw=item[prefix+'EpisodeDate'],number=Number(item[prefix+'EpisodeNum']);
    if(!raw||!number)continue;
    const row=(item.scheduledEpisodeReleases||[]).find(row=>Number(row.number)===number&&row.raw===raw);
    const season=Number(row?.season||item.airingSeason||item.curSeason||item.nextSeasonNum);
    const event=regionalScheduleEvent(item,{...row,raw,kind:'episode',season,number,
      releaseTimeConfirmed:row?.releaseTimeConfirmed===true||item[prefix+'EpisodeTimeConfirmed']===true});
    if(event.streamingUnconfirmed||Date.parse(event.raw)>now)pending.add(season+':'+number);
  }
  // Release corrections must never erase a person's existing watch history.
  const watched=(season,number)=>(Array.isArray(item.watchedEpisodes?.[season])?item.watchedEpisodes[season].includes(number):Boolean(item.watchedEpisodes?.[season]?.[number]))||
    Number(item.watchedSeasons)>=season||
    (Number(item.curSeason)===season&&number<=Number(item.curEp))||
    (item.episodeHistory||[]).some(event=>event.kind==='mark'&&Number(event.season)===season&&Number(event.episode)===number);
  return Object.fromEntries(Object.entries(map).map(([season,numbers])=>[season,numbers.filter(number=>!pending.has(Number(season)+':'+number)||watched(Number(season),number))]).filter(([,numbers])=>numbers.length));
}
