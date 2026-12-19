/* Home, saved-library navigation and device continuity. */
let homeRecommendationRequest=null,homeRecommendationRetryAt=0,homeRecommendationFailure=null;
function homeIsVisible(){return Boolean(currentUser&&currentTab==='library'&&!libraryOnlyPage&&!calendarOnlyPage);}
function homeArtworkItem(item){return {...item,type:item.type||item.format||'Series',id:item.id||item.externalId||item.tvmazeId||item.imdbId,tvmazeShowId:item.tvmazeShowId||item.tvmazeId||(item.source==='tvmaze'?item.externalId:'')};}
function homePoster(item,attributes,subtitle=''){
  const artwork=homeArtworkItem(item),key=`${artwork.type}:${artwork.imdbId||artwork.tvmazeShowId||artwork.id}`;
  return `<button type="button" class="home-poster" ${attributes}><span class="home-poster-art"><span>${esc(item.title)}</span><img hidden alt="" data-art="${esc(key)}" decoding="async"></span><strong>${esc(item.title)}</strong>${subtitle?`<small>${esc(subtitle)}</small>`:''}</button>`;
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
function homeShelfData(sourceItems){
  const items=[],continued=[],recent=[],seeds=[];
  for(const item of sourceItems){
    if(item.archived)continue;
    items.push(item);
    const trackable=isEpisodeTrackable(item);
    const added=recentAdditionTime(item);
    insertHomeTopRow(recent,item,added,12,(left,right)=>right-left);
    const watched=Object.values(item.watchedEpisodes||{}).some(episodes=>Array.isArray(episodes)&&episodes.length)||Number(item.curEp)>0||Number(item.watchedSeasons)>0;
    const weight=1+(item.favorite?3:0)+(watched||item.status==='Watched'?2:0)+(item.status==='Watching'?1:0);
    insertHomeTopRow(seeds,item,{weight,added},32,(left,right)=>right.weight-left.weight||right.added-left.added);
    if(!trackable||item.status==='Paused'||item.status==='Dropped')continue;
    const activity=homeActivityTime(item);
    if(!activity)continue;
    const next=nextWatchEpisode(item);
    if(next)insertHomeTopRow(continued,item,{activity,next},12,(left,right)=>right.activity-left.activity);
  }
  const recommendationSeeds=seeds.map(({item,rank})=>({
    title:item.title,type:item.type,tvmazeId:item.tvmazeShowId,imdbId:item.imdbId,
    genres:item.genres||item.verifiedDetails?.genres||[],description:item.description||item.verifiedDetails?.description||'',weight:rank.weight
  }));
  return{items,continued,recent,seeds:recommendationSeeds};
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
function renderHomeDashboard(){
  const root=$('home-view');if(!root||!homeIsVisible())return;
  const {items,continued,recent,seeds}=homeShelfData(mediaItems),account=String(currentUser.id);
  const today=new Date(),week=new Date(today.getTime()-7*86400000);
  const schedule=calendarEvents(items,week,15,today).events;
  const weekAhead=releasesInNextWeek(schedule,today);
  const upcoming=weekAhead.slice(0,12);
  const timeline=weekAhead.length?airingSoonTimeline(weekAhead):'';
  const signature=JSON.stringify(seeds),cacheKey='watchlog_recommendations_v2_'+account;
  const cached=safeReadJSON(cacheKey,null);
  const recommendations=(Array.isArray(cached?.items)?cached.items:[]).filter(row=>row?.title&&!discoveryDuplicate(row)).slice(0,12);
  const carousel=cards=>`<div class="home-carousel">${cards}</div>`;
  const summary=items.length?'':`<section class="home-welcome"><h2>Start your library</h2><p>Save a show or film to track your progress and see upcoming releases.</p>
    <button type="button" class="btn btn-primary" data-find-title>Find a show or film</button></section>`;
  const failed=homeRecommendationFailure?.account===account&&homeRecommendationFailure.signature===signature;
  const finding=items.length>0&&navigator.onLine!==false&&!failed&&cached?.signature!==signature;
  const recommendationStatus=!items.length?'Save a few shows to discover recommendations.':
    navigator.onLine===false?'Connect to discover recommendations based on your library.':
    failed?'Recommendations are temporarily unavailable.':
    cached?.signature===signature?'No new recommendations match your library yet.':'Finding shows based on your library…';
  const recommendationContent=recommendations.length?carousel(recommendations.map((item,index)=>homePoster(item,`data-home-recommend="${index}"`,item.reason||'Based on your library')).join('')):`<p class="home-empty" aria-busy="${finding}">${recommendationStatus}</p>`;
  const lead=continued[0],next=lead?.rank.next;
  const leadProgress=lead&&typeof viewerProgress==='function'?viewerProgress(lead.item):null;
  const leadLeft=leadProgress?Math.max(0,leadProgress.total-leadProgress.done):0;
  const leadCatchUp=leadLeft&&typeof viewingMinutes==='function'&&typeof durationLabel==='function'?`<small class="watch-copy">${leadLeft} left · ~${durationLabel(leadLeft*viewingMinutes(lead.item))}</small>`:'';
  const upNext=lead?homeSection('Up Next',`<div class="watch-lead"><button type="button" data-home-item="${esc(lead.item.id)}">${window.WatchLogGallery.poster(lead.item)}<strong>${esc(lead.item.title)}</strong>${leadCatchUp}</button><button type="button" class="home-mark" data-home-mark="${esc(lead.item.id)}" data-season="${next.season}" data-episode="${next.episode}" ${episodeLogBusy.has(String(lead.item.id))?'disabled':''}>Mark S${next.season} E${next.episode} watched</button></div>`):'';
  const fresh=new Map();
  for(let i=schedule.length-1;i>=0&&fresh.size<12;i--){
    const event=schedule[i];
    const {item,season,episode,date}=event;
    if(!episode||date>today||date<week||fresh.has(item.id))continue;
    const releases=releasedEpisodeMap(item);
    if(releases[season]?.includes(episode)&&!watchedEpisodeMap(item,releases)[season]?.includes(episode))fresh.set(item.id,event);
  }
  const released=fresh.size?homeSection('Recently released',carousel([...fresh.values()].map(({item,label,date,season,episode})=>`<article class="home-continue home-released-card">${homePoster(item,`data-home-item="${esc(item.id)}"`,label+' · '+formatLocalDate(date))}<button type="button" class="home-mark home-released-check" data-home-mark="${esc(item.id)}" data-season="${season}" data-episode="${episode}" aria-label="Mark ${esc(item.title)} S${season} E${episode} watched"${episodeLogBusy.has(String(item.id))?' disabled':''}>✓ Mark S${season} E${episode}</button></article>`).join(''))):'';
  const markup=summary+timeline+upNext+released+homeSection('Recommended for you',recommendationContent)+homeSection('Continue Watching',continued.length?carousel(continued.map(({item,rank})=>{const next=rank.next;return `<article class="home-continue">${homePoster(item,`data-home-item="${esc(item.id)}"`,`Next · S${next.season} E${next.episode}`)}${progressStrip(item)}<button type="button" class="home-mark" data-home-mark="${esc(item.id)}" data-season="${next.season}" data-episode="${next.episode}"${episodeLogBusy.has(String(item.id))?' disabled':''}>Mark watched</button></article>`;}).join('')):'<p class="home-empty">Mark an episode watched to continue that show here.</p>')+homeSection('Coming Up',upcoming.length?carousel(upcoming.map(event=>homePoster(event.item,`data-home-item="${esc(event.item.id)}"`,`${event.label} · ${formatLocalDate(event.date)}`)).join('')):'<p class="home-empty">No saved releases in the next seven days.</p>')+homeSection('Recently Added',recent.length?carousel(recent.map(({item})=>homePoster(item,`data-home-item="${esc(item.id)}"`)).join('')):'<p class="home-empty">Your newest saved titles will appear here.</p>');
  if(root._homeMarkup!==markup||!root.firstElementChild){root.innerHTML=markup;root._homeMarkup=markup;}
  root._recommendations=recommendations;
  root._artItems=[...items,...recommendations.map(homeArtworkItem)];
  window.WatchLogGallery?.observeScheduleArtwork?.(root,root._artItems);
  if(items.length&&navigator.onLine!==false&&!homeRecommendationRequest&&Date.now()>homeRecommendationRetryAt&&(!cached||cached.signature!==signature||Date.now()-cached.savedAt>((cached.items||[]).length?6*3600000:60000))){
    homeRecommendationRetryAt=Date.now()+60000;
    homeRecommendationRequest=pinApi('recommendations',{seeds,country:typeof releaseViewingCountry==='function'?releaseViewingCountry():'GB',exclude:items.slice(0,1000).map(item=>({title:item.title,tvmazeId:item.tvmazeShowId,imdbId:item.imdbId}))}).then(result=>{
      if(String(currentUser?.id)!==account)return;
      if(!Array.isArray(result.results))throw Error('Invalid recommendation results');
      homeRecommendationFailure=null;
      safeWriteJSON(cacheKey,{items:result.results,savedAt:Date.now(),signature});
    }).catch(()=>{
      if(String(currentUser?.id)===account)homeRecommendationFailure={account,signature};
    }).finally(()=>{
      homeRecommendationRequest=null;
      if(String(currentUser?.id)===account&&homeIsVisible())renderHomeDashboard();
    });
  }
}
$('home-view').addEventListener('click',event=>{
  if(event.target.closest('[data-open-agenda]')){switchTab('calendar');return;}
  const open=event.target.closest('[data-home-item]');
  if(open){openMediaRow(open.dataset.homeItem,open);return;}
  const mark=event.target.closest('[data-home-mark]');
  if(mark){void toggleEpisodeWatched(mark.dataset.homeMark,Number(mark.dataset.season),Number(mark.dataset.episode));return;}
  const recommendation=event.target.closest('[data-home-recommend]');
  if(recommendation){const item=$('home-view')._recommendations?.[Number(recommendation.dataset.homeRecommend)];if(item)showDiscoveryDetail(item,recommendation);}
});
