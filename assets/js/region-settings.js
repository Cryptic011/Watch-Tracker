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
  const timeline=releaseTimelineItem(item),pending=new Map();
  // Keep the release check live, but only inspect episodes in affected seasons.
  function defer(season,number){
    if(!pending.has(season))pending.set(season,new Set());
    pending.get(season).add(number);
  }
  function releasePending(event){
    if(event?.releaseSourceMismatch)return true;
    const raw=String(event?.raw||'');if(!raw)return false;
    const dateOnly=event.streamingUnconfirmed===true||
      /^\\d{4}-\\d{2}-\\d{2}$/.test(raw)||
      /^\\d{4}-\\d{2}-\\d{2}T12:00(?::00(?:\\.0{1,3})?)?(?:Z|\\+00:00)?$/.test(raw);
    if(dateOnly)return Date.parse(raw.slice(0,10)+'T23:59:59.999Z')>now;
    return event.streamingUnconfirmed===true||Date.parse(raw)>now;
  }
  for(const row of timeline.scheduledEpisodeReleases||[]){
    if(releasePending(row))defer(Number(row.season),Number(row.number));
  }
  for(const prefix of ['latest','next']){
    const raw=item[prefix+'EpisodeDate'],number=Number(item[prefix+'EpisodeNum']);
    if(!raw||!number)continue;
    const row=(item.scheduledEpisodeReleases||[]).find(row=>Number(row.number)===number&&row.raw===raw);
    const season=Number(row?.season||item.airingSeason||item.curSeason||item.nextSeasonNum);
    const event=regionalScheduleEvent(item,{...row,raw,kind:'episode',season,number,
      releaseTimeConfirmed:row?.releaseTimeConfirmed===true||item[prefix+'EpisodeTimeConfirmed']===true});
    if(releasePending(event))defer(season,number);
  }
  // Release corrections must never erase a person's existing watch history.
  const watched=(season,number)=>(Array.isArray(item.watchedEpisodes?.[season])?item.watchedEpisodes[season].includes(number):Boolean(item.watchedEpisodes?.[season]?.[number]))||
    Number(item.watchedSeasons)>=season||
    (Number(item.curSeason)===season&&number<=Number(item.curEp))||
    (item.episodeHistory||[]).some(event=>event.kind==='mark'&&Number(event.season)===season&&Number(event.episode)===number);
  const available={};
  for(const [key,numbers] of Object.entries(map)){
    const season=Number(key),blocked=pending.get(season);
    const episodes=blocked?numbers.filter(number=>!blocked.has(Number(number))||watched(season,number)):numbers.slice();
    if(episodes.length)available[key]=episodes;
  }
  return available;
}

// BBFC cinema classifications stay available even when a build cannot reach
// the Film Distributors' Association calendar. Do not infer a screening time.
const classifiedUKFilms=[
  // https://www.bbfc.co.uk/release/dune-part-three-q29sbgvjdglvbjpwwc0xmteyntq4
  {title:'Dune: Part Three',imdbId:'tt31378509',date:'2026-12-18'},
  // https://www.bbfc.co.uk/release/avengers-doomsday-q29sbgvjdglvbjpwwc0xmdm0nzi1
  {title:'Avengers: Doomsday',imdbId:'tt21357150',date:'2026-12-16'}
];
const cinemaKey=title=>String(title||'').normalize('NFKC').toLowerCase()
  .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const ukOpenings=new Map();
for(const {title,date} of globalThis.WATCHLOG_BUILD?.ukCinema||[]){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)continue;
  const key=date.slice(0,4)+' '+cinemaKey(title);
  // Two dates under one title and year are ambiguous.
  ukOpenings.set(key,ukOpenings.has(key)&&ukOpenings.get(key)!==date?null:date);
}
function ukCinemaRelease(item){
  if((item.format||item.type)!=='Film'||releaseViewingCountry()!=='GB')return null;
  const year=String(item.year||item.releaseYear||'');
  const id=String(item.imdbId||(item.source==='imdb'?item.externalId:'')||'');
  const name=cinemaKey(item.title);
  if(!name)return null;
  const classified=classifiedUKFilms.find(row=>cinemaKey(row.title)===name||row.imdbId===id);
  if(classified){
    if(cinemaKey(classified.title)!==name||(id&&id!==classified.imdbId)||
       (year?year!==classified.date.slice(0,4):!id))return null;
    return {date:classified.date,source:'UK cinema · BBFC',imdbId:classified.imdbId};
  }
  const date=ukOpenings.get(year+' '+name);
  return date?{date,source:'UK cinema · Film Distributors’ Association',imdbId:id}:null;
}
