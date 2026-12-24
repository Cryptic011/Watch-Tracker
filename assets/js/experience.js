/* Home, saved-library navigation and device continuity. */
let recommendationJob=null;
function homeIsVisible(){return Boolean(currentUser&&currentTab==='library'&&!libraryOnlyPage&&!calendarOnlyPage);}
function homeArtworkItem(item){return {...item,type:item.type||item.format||'Series',id:item.id||item.externalId||item.tvmazeId||item.imdbId,tvmazeShowId:item.tvmazeShowId||item.tvmazeId||(item.source==='tvmaze'?item.externalId:'')};}
function homePoster(item,attributes,subtitle='',still=''){
  const artwork=homeArtworkItem(item),key=`${artwork.type}:${artwork.imdbId||artwork.tvmazeShowId||artwork.id}`;
  return `<button type="button" class="home-poster" ${attributes}><span class="home-poster-art"><span>${esc(item.title)}</span><img hidden alt="" data-art="${esc(key)}"${still?` data-episode-art="${esc(still)}"`:''} decoding="async"></span><strong>${esc(item.title)}</strong>${subtitle?`<small>${esc(subtitle)}</small>`:''}</button>`;
}
function insertHomeTopRow(selected,item,rank,limit,compareRanks){
  let index=0;
  // Insert after equal-ranked rows to preserve Array#sort's stable order.
  while(index<selected.length&&compareRanks(selected[index].rank,rank)<=0)index++;
  if(index>=limit)return;
  selected.splice(index,0,{item,rank});
  if(selected.length>limit)selected.pop();
}
function topHomeRows(items,limit,rankFor,compareRanks){
  const maximum=Math.max(0,Math.floor(Number(limit)||0)),selected=[];
  if(!maximum)return selected;
  for(const item of items){
    const rank=rankFor(item);
    if(rank===null||rank===undefined)continue;
    insertHomeTopRow(selected,item,rank,maximum,compareRanks);
  }
  return selected;
}
function homeActivityTime(item){
  const history=Array.isArray(item.episodeHistory)?item.episodeHistory:[];
  let hasMarked=false,latest=0;
  for(const event of history){
    if(!event||event.kind==='unmark')continue;
    hasMarked=true;
    const time=toMillis(event?.watchedAt);
    if(time>latest)latest=time;
  }
  return hasMarked?latest:toMillis(item.lastEpisodeWatchedAt);
}
function homeShelfData(sourceItems,forSearch=false){
  const items=[],continued=[],recent=[],recentlyWatched=[],seeds=[];
  for(const item of sourceItems){
    if(item.archived)continue;
    items.push(item);
    const trackable=isEpisodeTrackable(item);
    const added=recentAdditionTime(item);
    if(!forSearch)insertHomeTopRow(recent,item,added,20,(left,right)=>right-left);
    if(forSearch){
      const watched=Object.values(item.watchedEpisodes||{}).some(episodes=>Array.isArray(episodes)&&episodes.length)||Number(item.curEp)>0||Number(item.watchedSeasons)>0;
      const rating=Number(item.personalRating)||0;
      if(item.status==='Dropped'||(rating&&rating<=4))continue;
      const weight=Math.min(6,1+(item.favorite?3:0)+(watched||item.status==='Watched'?1:0)
        +(item.status==='Watching'?1:0)+(rating>=9?3:rating>=7?2:0)+(item.rewatchCount>0?1:0));
      insertHomeTopRow(seeds,item,{weight,added},32,(left,right)=>right.weight-left.weight||right.added-left.added);
      continue;
    }
    if(!trackable)continue;
    const activity=homeActivityTime(item);
    if(!activity)continue;
    insertHomeTopRow(recentlyWatched,item,activity,20,(left,right)=>right-left);
    if(item.status==='Paused'||item.status==='Dropped')continue;
    const next=nextWatchEpisode(item);
    if(next)insertHomeTopRow(continued,item,{activity,next},12,(left,right)=>right.activity-left.activity);
  }
  const recommendationSeeds=seeds.map(({item,rank})=>({
    title:item.title,type:item.type,tvmazeId:item.tvmazeShowId,imdbId:item.imdbId,
    genres:item.genres||item.verifiedDetails?.genres||[],description:item.description||item.verifiedDetails?.description||'',weight:rank.weight
  }));
  return{items,continued,recent,recentlyWatched,seeds:recommendationSeeds};
}
function homeSection(title,content){return `<section class="home-section"><h2>${title}</h2>${content}</section>`;}
function releasesInNextWeek(schedule,today){
  const todayKey=today.toISOString().slice(0,10),end=today.getTime()+7*86400000;
  const endKey=new Date(end).toISOString().slice(0,10);
  return schedule.filter(({date,dateOnly})=>{
    if(!dateOnly)return date>today&&date.getTime()<=end;
    const day=date.toISOString().slice(0,10);
    return day>=todayKey&&day<endKey;
  });
}
// Keep provider order as a tie-breaker. Count each title once per genre.
function personalPicks(rows,items){
  const affinity=new Map(),seen=new Set();
  const genres=item=>new Set((Array.isArray(item.genres)&&item.genres.length?item.genres:
    Array.isArray(item.verifiedDetails?.genres)?item.verifiedDetails.genres:[])
    .map(g=>String(g?.name||g||'').trim().toLowerCase()).filter(Boolean));
  for(const item of items){
    const rating=Number(item.personalRating)||0;
    const weight=item.status==='Dropped'||(rating&&rating<=4)?-3:
      (item.favorite?3:0)+(rating>=8?2:0)+(item.rewatchCount>0?2:0)+(item.status==='Watching'?1:0);
    if(weight)for(const g of genres(item))affinity.set(g,(affinity.get(g)||0)+weight);
  }
  return rows.filter(row=>{
    const key=String(row?.title||'').trim().toLowerCase();
    if(!key||seen.has(key))return false;
    seen.add(key);return true;
  }).map(row=>{
    const tags=genres(row);
    let score=0;
    for(const g of tags)score+=affinity.get(g)||0;
    return {row,score:score/Math.max(1,tags.size)};
  }).sort((a,b)=>b.score-a.score).map(entry=>entry.row);
}
function searchRecommendations(){
  const account=String(currentUser.id),key='watchlog_recommendations_v3_'+account;
  const {items,seeds}=homeShelfData(mediaItems,true);
  if(!seeds.length)return [];
  const country=typeof releaseViewingCountry==='function'?releaseViewingCountry():'GB';
  const signature=JSON.stringify([country,seeds]),cached=safeReadJSON(key,null);
  const fresh=cached?.signature===signature&&Date.now()-cached.savedAt<6*3600000;
  const sameJob=recommendationJob?.account===account&&recommendationJob.signature===signature;
  if(!fresh&&navigator.onLine!==false&&(!sameJob||Date.now()>recommendationJob.retryAt)){
    const job=recommendationJob={account,signature,retryAt:Date.now()+60000};
    const exclude=items.slice(0,1000).map(item=>({title:item.title,tvmazeId:item.tvmazeShowId,imdbId:item.imdbId}));
    pinApi('recommendations',{seeds,country,exclude}).then(result=>{
      if(job!==recommendationJob||String(currentUser?.id)!==account||!Array.isArray(result.results))return;
      if(safeWriteJSON(key,{items:result.results,savedAt:Date.now(),signature})&&currentTab==='search')renderDiscoveryShelves();
    }).catch(()=>{}); // Offline search still has saved titles.
  }
  return cached?.signature===signature&&Array.isArray(cached.items)?personalPicks(cached.items,items):[];
}
function homeCard(item,event){
  let subtitle='',still='';
  if(isEpisodeTrackable(item)){
    const releases=releasedEpisodeMap(item);
    const latest=highestWatchedEpisode(releases);
    const fallback=item.latestEpisodeNum?{season:item.airingSeason||item.curSeason,episode:item.latestEpisodeNum}:null;
    const last=event||latest||fallback;
    if(last){
      const {season,episode}=last;
      const date=last.date||scheduleEpisodeAirTimes(item,releases).get(season+':'+episode)||
        item.episodeReleaseDates?.[season]?.[episode]||(!event&&episode===item.latestEpisodeNum?item.latestEpisodeDate:'');
      const number=episode?(season?'S'+season+' ':'')+'E'+episode:last.label;
      subtitle=[number,date&&Number.isFinite(+new Date(date))?formatLocalDate(new Date(date)):''].filter(Boolean).join(' · ');
      if(item.episodeImagesSource==='TVMaze'&&!viewerPrefs.spoilerFree)still=item.episodeImages?.[season]?.[episode]||'';
    }
  }
  return homePoster(item,`data-home-item="${esc(item.id)}"`,subtitle,still);
}
function renderHomeDashboard(){
  const root=$('home-view');if(!root||!homeIsVisible())return;
  const {items,continued,recent,recentlyWatched}=homeShelfData(mediaItems);
  const today=new Date(),week=new Date(today.getTime()-7*86400000);
  const schedule=calendarEvents(items,week,15,today).events;
  const upcoming=[],scheduled=new Set();
  for(const event of releasesInNextWeek(schedule,today)){
    if(scheduled.has(event.item.id))continue;
    scheduled.add(event.item.id);upcoming.push(event);
    if(upcoming.length===12)break;
  }
  const fresh=new Map();
  for(let i=schedule.length-1;i>=0&&fresh.size<12;i--){
    const event=schedule[i];
    if(event.date<=today&&event.date>=week&&!fresh.has(event.item.id))fresh.set(event.item.id,event);
  }
  const shelf=(label,rows)=>rows.length?homeSection(label,`<div class="home-carousel">${rows.map(({item,event})=>homeCard(item,event)).join('')}</div>`):'';
  const markup=items.length?
    shelf('Next 7 days',upcoming.map(event=>({item:event.item,event})))+
    shelf('Recently released',[...fresh.values()].map(event=>({item:event.item,event})))+
    shelf('Continue Watching',continued)+shelf('Recently Added',recent)+shelf('Recently Watched',recentlyWatched):
    '<section class="home-welcome"><h2>Start your library</h2><p>Save a show or film to see it here.</p><button type="button" class="btn btn-primary" data-find-title>Find a show or film</button></section>';
  if(root._homeMarkup!==markup||!root.firstElementChild){root.innerHTML=markup;root._homeMarkup=markup;}
  root._artItems=items;
  window.WatchLogGallery?.observeScheduleArtwork?.(root,items);
}
$('home-view').addEventListener('click',event=>{
  const open=event.target.closest('[data-home-item]');
  if(open)openMediaRow(open.dataset.homeItem,open);
});
