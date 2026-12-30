/* Library presentation only. All progress, edits and reminders use the existing app. */
window.WatchLogGallery=(()=>{
  let category='',api=null,host=null,observer=null,dialog=null,returnFocus=null,active=0;
  let reminderTimer=null;
  const cache=new Map(),pending=new Set(),queue=[],artTargets=new Map(),runStatusCache=new Map();
  const ARTWORK_CACHE_MS=6*60*60*1000;
  const ARTWORK_STORAGE_KEY='watchlog_verified_posters_v2';
  const freshArt=id=>{const entry=cache.get(id);return entry&&Date.now()-entry.checkedAt<(entry.url?ARTWORK_CACHE_MS:5*60*1000)?entry:null;};
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const isFilm=item=>item.type==='Film';
  const key=item=>`${item.type}:${item.imdbId||item.tvmazeShowId||item.id}`;
  const safeImage=value=>{if(!value)return "";try{const u=new URL(value);return u.protocol==='https:'&&(/(^|\.)media-amazon\.com$|(^|\.)tvmaze\.com$|(^|\.)mzstatic\.com$/.test(u.hostname)||u.hostname==='image.tmdb.org'&&/^\/t\/p\/w500\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(u.pathname))?u.href:'';}catch{return '';}};
  try{for(const [id,entry] of JSON.parse(localStorage.getItem(ARTWORK_STORAGE_KEY)||'[]').slice(-250))if(safeImage(entry?.url)&&Date.now()-entry.checkedAt<ARTWORK_CACHE_MS)cache.set(id,entry);}catch(_){}
  function savedArt(item){
    return safeImage(item?.posterUrl)||safeImage(item?.imageUrl)||safeImage(item?.poster)||safeImage(item?.image?.original)||safeImage(item?.image?.medium);
  }
  function persistArt(){
    try{localStorage.setItem(ARTWORK_STORAGE_KEY,JSON.stringify([...cache].filter(([,entry])=>entry.url).slice(-250)));}catch(_){}
  }
  function revealImage(img){
    delete img.dataset.loading;
    img.hidden=false;
    img._galleryImageFailedAt=0;
  }
  function applyImage(img,url){
    const still=safeImage(img.dataset?.episodeArt);
    if(still)url=still;
    if(!url)return;
    if(img.getAttribute?.('src')===url&&(!img._galleryImageFailedAt||Date.now()-img._galleryImageFailedAt<60000))return;
    img._galleryImageFailedAt=0;
    img._decodeGen=(img._decodeGen||0)+1;
    if(!img._artListeners){
      img._artListeners=true;
      img.addEventListener('load',()=>{
        const gen=img._decodeGen;
        if(typeof img.decode==='function'){
          img.decode().catch(()=>{}).finally(()=>{if(img._decodeGen===gen&&img.getAttribute?.('src'))revealImage(img);});
        }else revealImage(img);
      });
      img.addEventListener('error',()=>{
        img._decodeGen++;
        const url=img.getAttribute('src');
        delete img.dataset.loading;
        img.hidden=true;img._galleryImageFailedAt=Date.now();
        const id=img.dataset?.art,entry=cache.get(id);
        if(img.dataset.episodeArt){
          delete img.dataset.episodeArt;
          applyImage(img,entry?.url||savedArt(img._galleryItem));
          return;
        }
        if(!id||entry?.url!==url)return;
        const alternate=safeImage(entry.alternate)||savedArt(img._galleryItem);
        if(alternate&&alternate!==url){
          cache.set(id,{url:alternate,checkedAt:Date.now()});
          for(const target of artTargets.get(id)||[])applyImage(target,alternate);
        }else cache.delete(id);
        persistArt();
      });
    }
    // The parent card is observed for visibility. A hidden lazy image never
    // starts loading, so it cannot fire the load event that reveals it.
    if(img.hidden)img.dataset.loading='';
    img.loading='eager';img.decoding='async';img.src=url;
  }
  async function fetchArt(item,options){
    const signal=AbortSignal.timeout(6500);
    // Saved artwork may be an early teaser. Check the same title's provider
    // identity again, retaining the saved image only when no update is available.
    const direct=savedArt(item);
    const showPoster=show=>{
      const full=safeImage(show.image?.original),medium=safeImage(show.image?.medium);
      if(full&&medium&&medium!==full)options.alternate=medium;
      return full||medium;
    };
    const title=String(item.title||'').trim(),query=encodeURIComponent(title);
    let artworkImdbId=String(item.imdbId||'').trim();
    const normalized=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    if(!isFilm(item)){
      const imdbId=String(item.imdbId||'').trim(),showId=String(item.tvmazeShowId||'').trim();
      const matches=show=>{
        // A saved show ID plus an exact title and year can repair a stale IMDb ID safely.
        if(showId&&String(show?.id)!==showId)return false;
        if(showId&&item.releaseYear&&normalized(show?.name)===normalized(title)&&
          String(show?.premiered||'').slice(0,4)===String(item.releaseYear))return true;
        if(imdbId)return show?.externals?.imdb===imdbId;
        if(showId)return (!show?.name||normalized(show.name)===normalized(title))&&
          (!item.releaseYear||!show.premiered||String(show.premiered).slice(0,4)===String(item.releaseYear));
        return normalized(show?.name)===normalized(title)&&(!item.releaseYear||String(show?.premiered||'').slice(0,4)===String(item.releaseYear));
      };
      const url=/^\d+$/.test(showId)?`https://api.tvmaze.com/shows/${showId}`:/^tt\d+$/.test(imdbId)?`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(imdbId)}`:'';
      if(url)try{const response=await fetch(url,{signal});if(response.ok){const show=await response.json();if(matches(show)){if(/^tt\d+$/.test(String(show.externals?.imdb||'')))artworkImdbId=show.externals.imdb;const image=showPoster(show);if(image)return image;}}}catch(_){}
      // Never replace a known identity with the first same-name search result.
      if(!imdbId&&!showId&&query)try{
        const response=await fetch(`https://api.tvmaze.com/search/shows?q=${query}`,{signal});
        if(response.ok){const rows=await response.json(),candidates=Array.isArray(rows)?rows.map(row=>row.show).filter(matches):[];
          if(candidates.length===1){const image=showPoster(candidates[0]);if(image)return image;}}
      }catch(_){}
    }
    if(!query)return direct;
    // A known TVMaze show must never fall back to a different title identity.
    if(!isFilm(item)&&item.tvmazeShowId&&!artworkImdbId)return direct;
    // IMDb suggestion responses do not grant browser CORS access. Use the
    // existing authenticated catalogue endpoint and match identity, not rank.
    if(api?.artwork)try{
      const rows=await api.artwork(artworkImdbId?{...item,imdbId:artworkImdbId}:item);
      const candidates=Array.isArray(rows)?rows:[];
      const format=isFilm(item)?'Film':'Series';
      const matches=candidates.filter(row=>row.format===format&&normalized(row.title)===normalized(title)&&
        (!item.releaseYear||(artworkImdbId?!row.year||String(row.year)===String(item.releaseYear):String(row.year)===String(item.releaseYear)))&&
        (!artworkImdbId||row.imdbId===artworkImdbId));
      const tmdbMatches=matches.filter(row=>row.source==='tmdb'&&safeImage(row.posterUrl));
      const sourceMatches=new Map();
      for(const row of matches){if(!sourceMatches.has(row.source))sourceMatches.set(row.source,[]);sourceMatches.get(row.source).push(row);}
      const ambiguousSource=[...sourceMatches.values()].some(rows=>rows.length>1);
      const priority={tmdb:0,imdb:1,apple:2,tvmaze:3};
      const match=tmdbMatches.length===1?tmdbMatches[0]:tmdbMatches.length>1||ambiguousSource?null:
        matches.filter(row=>safeImage(row.posterUrl)).sort((a,b)=>(priority[a.source]??4)-(priority[b.source]??4))[0]||null;
      const image=safeImage(match?.posterUrl);if(image)return image;
    }catch(_){}
    return direct;
  }
  function pump(){
    if(document.visibilityState==='hidden'||window.navigator?.onLine===false)return;
    while(active<3&&queue.length){const item=queue.shift(),id=key(item),targets=artTargets.get(id);
    if(!targets?.size||![...targets].some(img=>typeof img.parentElement?.getClientRects!=='function'||img.parentElement.getClientRects().length)){pending.delete(id);continue;}
    const options={};
    // Keep any saved poster visible while checking for a newer one.
    for(const img of targets)if(!img.getAttribute('src'))img.dataset.loading='';
    active++;fetchArt(item,options).catch(()=>'').then(url=>{
    cache.set(id,{url,...options,checkedAt:Date.now()});if(cache.size>250)cache.delete(cache.keys().next().value);
    if(url)persistArt();
    artTargets.get(id)?.forEach(img=>{
      if(!url&&!img.getAttribute('src'))delete img.dataset.loading;
      applyImage(img,url);
    });
  }).finally(()=>{active--;pending.delete(id);pump();});}}
  function observe(root,items){
    // Keep observing the other calendar and the Library when one surface
    // renders or opens a title. Remove only nodes that have left the page.
    for(const [id,targets] of artTargets){
      for(const img of targets)if(img.isConnected===false){observer?.unobserve(img.parentElement);targets.delete(img);}
      if(!targets.size)artTargets.delete(id);
    }
    const byKey=new Map(items.map(item=>[key(item),item]));
    const enqueue=(img,item)=>{
      const id=key(item),cached=freshArt(id);
      applyImage(img,cached?.url||savedArt(item));
      if(!cached&&!pending.has(id)){pending.add(id);queue.push(item);pump();}
    };
    if(!observer&&typeof IntersectionObserver!=="undefined")observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        const box=entry.target;observer.unobserve(box);
        const img=box.querySelector("img[data-art]");
        if(img?._galleryItem)enqueue(img,img._galleryItem);
      }
    },{rootMargin:'160px'});
    let prioritySlot=0;
    for(const img of root.querySelectorAll('[data-art]')){
      const item=byKey.get(img.dataset.art);img._galleryItem=item;
      if(!item)continue;
      if(!img.getAttribute?.('src'))img.fetchPriority=prioritySlot++<6?'high':'low';
      if(!artTargets.has(img.dataset.art))artTargets.set(img.dataset.art,new Set());
      artTargets.get(img.dataset.art).add(img);
      const cached=freshArt(img.dataset.art);
      applyImage(img,cached?.url||savedArt(item));
      if(cached)continue;
      if(observer)observer.observe(img.parentElement);
      else enqueue(img,item);
    }
  }
  if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState!=='hidden')pump();});
  window.addEventListener?.('online',pump);
  function art(item,overview=''){
    const initials=String(item.title||'?').split(/\s+/).slice(0,2).map(s=>s[0]).join('');
    const title=`<div class="gallery-art-title">${esc(item.title||'Untitled')}</div>`;
    const copy=overview?`<div class="hero-copy">${title}${overview}</div>`:
      `${title}<div class="gallery-art-meta">${esc(isFilm(item)?'FILM':'SERIES')} · ${esc(item.releaseYear||'WATCH TRACKER')}</div>`;
    return `<div class="gallery-art"><span aria-hidden="true">${esc(initials)}</span>${copy}<img hidden alt="" data-art="${esc(key(item))}" decoding="async"></div>`;
  }
  function showProgress(item){
    if(isFilm(item))return '';
    if(typeof api?.released!=='function'||typeof api?.watched!=='function')return '';
    const releases=api.released(item)||{},watched=api.watched(item,releases)||{};
    return progressCaption(episodeCounts(releases,watched));
  }
  function progressCaption({done,total}){
    return total?`${episodeMeter(done,total)}<span class="meter-caption">${Math.round(done/total*100)}% · ${done}/${total} ep</span>` : '';
  }
  function episodeCounts(releases,watched){
    let total=0,done=0;
    for(const [season,episodes] of Object.entries(releases)){
      if(!Array.isArray(episodes))continue;
      total+=episodes.length;
      if(!watched[season]?.length)continue;
      const seen=new Set(watched[season]);
      for(const episode of episodes)if(seen.has(episode))done++;
    }
    return {done,total};
  }
  function episodeMeter(done,total){
    return `<progress class="watch-meter" aria-label="Episodes watched" value="${done}" max="${total||1}"></progress>`;
  }
  function viewingStatus(item){
    return item.status==='Saved'?'Planned':item.status||'Planned';
  }
  function seriesRunStatusInfo(item){
    if(!item||isFilm(item))return null;
    const raw=String(item.seriesStatus||item.showStatus||runStatusCache.get(String(item.id))||'').trim().toLowerCase();
    if(!raw)return null;
    if(raw==='ended')return{key:'ended',label:'Ended'};
    if(raw.includes('cancel'))return{key:'cancelled',label:'Cancelled'};
    if(raw.includes('hiatus')||raw.includes('to be determined')||raw==='tbd')return{key:'hiatus',label:'Hiatus'};
    return null;
  }
  function runStatusBadge(item){
    const info=seriesRunStatusInfo(item);
    return info?`<span class="gallery-run-status" data-run-status="${info.key}" title="Series status: ${esc(info.label)}">${esc(info.label)}</span>`:'';
  }
  function stateBadge(item){
    const last=api.last(item),status=viewingStatus(item);
    const detail=last?` · S${esc(last.season)} E${esc(last.episode)} watched`:'';
    return `<span class="gallery-tile-status badge ${esc(status.toLowerCase())}${last?' done':''}" title="${esc(status)}${detail}">${esc(status)}</span>`;
  }
  function releaseTime(item){if(typeof releaseTimelineItem==='function')item=releaseTimelineItem(item);const value=isFilm(item)?item.filmReleaseDate:item.seriesReleaseDate;const time=Date.parse(value?(/^\d{4}-\d{2}-\d{2}$/.test(String(value))?`${value}T12:00:00Z`:value):'');return Number.isFinite(time)?time:0;}
  function releaseYear(item){const time=releaseTime(item);return time?String(new Date(time).getUTCFullYear()):/^\d{4}$/.test(String(item.releaseYear||''))?String(item.releaseYear):'Date unknown';}
  function releaseGroups(items){
    const groups=new Map();
    for(const item of items){const year=releaseYear(item);if(!groups.has(year))groups.set(year,[]);groups.get(year).push(item);}
    return [...groups].sort(([a],[b])=>(Number(b)||0)-(Number(a)||0)).map(([year,rows])=>({year,rows:rows.slice().sort((a,b)=>releaseTime(b)-releaseTime(a)||String(a.title).localeCompare(String(b.title)))}));
  }
  function releasedByYear(item,now){return /^\d{4}$/.test(String(item.releaseYear||''))&&Number(item.releaseYear)<new Date(now).getUTCFullYear();}
  function sections(items,upcoming,now=Date.now()){
    const future=[],released=[],remaining=[],events=new Map();
    for(const item of items){
      const event=upcoming(item,now),time=releaseTime(item);
      events.set(item,event);
      const isUpcoming=event.rank>0;
      const isReleased=time>0?time<=now:releasedByYear(item,now)||!isFilm(item)&&Object.values(item.releasedEpisodes||{}).some(a=>a.length);
      if(isUpcoming)future.push(item);
      if(isReleased)released.push(item);
      if(!isUpcoming&&!isReleased)remaining.push(item);
    }
    future.sort((a,b)=>events.get(a).time-events.get(b).time);
    return {future,released,remaining};
  }
  function tile(item,upcoming=false){
    const event=upcoming?api.upcoming(item):null;
    let subtitle=releaseTime(item)?api.date(new Date(releaseTime(item))):item.releaseYear||'Date unknown';
    if(upcoming){const season=event.season||item.nextSeasonNum||item.airingSeason||item.curSeason||'?';const label=event.kind==='episode'?`S${season} E${event.number||'?'}`:event.kind==='season'?`Season ${event.number||'?'}`:'Film release';subtitle=`${label} · ${event.rank===2?(event.dateOnly?api.date(new Date(event.time)):api.dateTime(new Date(event.time))):'Date TBA'}`;}
    return `<button type="button" class="gallery-tile" data-gallery-item="${esc(item.id)}" aria-label="Open ${esc(item.title)}">${art(item)}${stateBadge(item)}${runStatusBadge(item)}<strong>${esc(item.title)}</strong><small>${esc(subtitle)}</small>${showProgress(item)}</button>`;
  }
  function manageButton(items,label){
    return `<button type="button" class="gallery-manage-button" data-gallery-manage="${esc(label)}" data-gallery-manage-ids="${esc(JSON.stringify(items.map(item=>String(item.id))))}" aria-label="Manage ${esc(label.toLowerCase())} titles" title="Manage ${esc(label.toLowerCase())} titles"${items.length?'':' disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5M4 20l4-1L21 6a2.8 2.8 0 0 0-4-4L4 15l-1 6Z"/></svg></button>`;
  }
  function section(title,items,carousel=false){return items.length?`<section class="gallery-section" data-gallery-section="${esc(title)}"><h3>${esc(title)}<span class="gallery-count">${items.length}</span></h3><div class="${carousel?'gallery-carousel'+(category==='Film'?' gallery-film-carousel':''):'gallery-grid'}">${items.map(item=>tile(item,carousel)).join('')}</div></section>`:'';}
  function paintTrackerImage(container,url,label,fallback=""){
    const placeholder=`<span class="gallery-artwork-placeholder" aria-label="No artwork available">${esc(label)}</span>`;
    if(container._trackerImage===url)return;
    container._trackerImage=url;
    container.innerHTML=url?`<img data-loading src="${esc(url)}" alt="" loading="lazy" decoding="async">`:placeholder;
    const image=container.querySelector('img');
    if(!image)return;
    const reveal=()=>delete image.dataset.loading;
    if(image.complete&&image.naturalWidth)reveal();
    else image.addEventListener('load',reveal,{once:true});
    image.addEventListener('error',()=>{
      if(container.querySelector('img')!==image)return;
      if(fallback&&fallback!==url){container._trackerImage=null;paintTrackerImage(container,fallback,label);}
      else container.innerHTML=placeholder;
    });
  }
  // Reviewed previews fill gaps while catalogue providers catch up.
  // The ABC premiere is a US broadcast anchor only, never a local release override.
  const episodePreviews=[
    {imdb:'tt7587890',title:'The Rookie',year:2018,season:9,episode:1,
     name:'Once Upon a Time',broadcast:'2027-01-07T02:00:00Z',
     source:'https://bleedingcool.com/tv/the-rookie-season-9-e01-once-upon-a-time-images-overview-released/',
     summary:'Nolan, Harper and Lopez go off the books to bring Tim and Lucy home. As Miles and Celina try to hold their nerve, Grey turns to an unlikely contact for answers.',
     still:'https://mlpnk72yciwc.i.optimole.com/cqhiHLc.IIZS~2ef73/w:auto/h:auto/q:75/https://bleedingcool.com/wp-content/uploads/2026/12/182949-0047.jpg'}
  ];
  function mergeTrackerDetails(item,previous,incoming){
    const result={...previous,...incoming,previews:{}};
    for(const field of ['episodeTitles','episodeDescriptions','episodeReleaseDates','episodeImages','episodeImageFallbacks']){
      const rows=result[field]={};
      for(const source of [previous,incoming]){
        for(const [season,values] of Object.entries(source[field]||{})){
          for(const [number,value] of Object.entries(values||{})){
            if(!value||(field==='episodeTitles'&&!episodeTitle(value)))continue;
            if(field==='episodeDescriptions'&&!String(value).replace(/<[^>]*>/g,'').trim())continue;
            (rows[season]??={})[number]=value;
          }
        }
      }
    }
    result.seasonImages={...previous.seasonImages,...incoming.seasonImages};
    for(const preview of episodePreviews){
      if(item.imdbId?item.imdbId!==preview.imdb:
        String(item.title).trim().toLowerCase()!==preview.title.toLowerCase()||Number(item.releaseYear)!==preview.year)continue;
      const {season,episode,name,summary,still,broadcast}=preview;
      const current=result.episodeTitles[season]?.[episode];
      if(current&&current.trim().toLowerCase()!==name.toLowerCase())continue;
      result.previews[season+':'+episode]=preview;
      (result.episodeTitles[season]??={})[episode] ||= name;
      (result.episodeDescriptions[season]??={})[episode] ||= summary;
      (result.episodeReleaseDates[season]??={})[episode] ||= broadcast;
      (result.episodeImages[season]??={})[episode] ||= still;
      (result.episodeImageFallbacks[season]??={})[episode] ||= still;
    }
    return result;
  }
  function episodeTitle(value){
    const title=String(value||'').trim();
    return /^(?:(?:episode|ep\.?)\s*\d+|TBA|TBD|to be announced|untitled)$/i.test(title)?'':title;
  }
  function episodeDate(value){
    const date=new Date(value);
    return value&&Number.isFinite(date.getTime())?`${String(date.getUTCDate()).padStart(2,'0')}/${String(date.getUTCMonth()+1).padStart(2,'0')}/${String(date.getUTCFullYear()).slice(-2)}`:'';
  }
  function episodeScheduleIndex(item){
    const index=new Map();
    for(const row of item.scheduledEpisodeReleases||[]){
      if(!row)continue;
      const key=Number(row.season)+':'+Number(row.number);
      if(!index.has(key))index.set(key,row);
    }
    return index;
  }
  function paintTrackerArtwork(section,artwork){
    const schedule=artwork.releaseItem?episodeScheduleIndex(artwork.releaseItem):null;
    for(const row of section.querySelectorAll('[data-gallery-episode]')){
      const [season,episode]=row.dataset.galleryEpisode.split(':').map(Number);
      const verified=artwork.episodePosterPolicy==='posters-with-verified-episode-stills-v4';
      paintTrackerImage(row.querySelector('.gallery-episode-art'),verified?artwork.episodeImages?.[season]?.[episode]||'':'',`E${episode}`,verified?artwork.episodeImageFallbacks?.[season]?.[episode]||'':'');
      const subtitle=row.querySelector('.gallery-episode-title'),title=episodeTitle(artwork.episodeTitles?.[season]?.[episode]);
      if(subtitle&&title){if(row.classList?.contains?.('is-spoiler-masked')){subtitle.dataset.realTitle=title;subtitle.textContent='Tap to reveal title';subtitle.hidden=false;}else{subtitle.textContent=title;subtitle.hidden=false;}}
      const date=row.querySelector('.gallery-episode-date'),raw=artwork.episodeReleaseDates?.[season]?.[episode];
      if(date){
        const scheduled=schedule?.get(season+':'+episode);
        const value=scheduled?.raw||raw||date.dateTime;
        const event=artwork.releaseItem&&typeof regionalScheduleEvent==='function'?regionalScheduleEvent(artwork.releaseItem,{...scheduled,kind:'episode',season,number:episode,raw:value}):{raw:value};
        const release=event.releaseSourceMismatch?'':event.raw;
        const text=episodeDate(release);
        date.textContent=text?`${subtitle?.textContent?' · ':''}${text}`:'';date.hidden=!text;
        if(release)date.dateTime=release;
      }
    }
    for(const poster of section.querySelectorAll('[data-gallery-season-art]')){
      paintTrackerImage(poster,artwork.seasonImages?.[poster.dataset.gallerySeasonArt]||'',`S${poster.dataset.gallerySeasonArt}`);
    }
  }
  function addConfirmedUpcomingEpisodes(item,artwork){
    const section=dialog.querySelector('.gallery-season-list');
    if(!section)return;
    const released=dialog._episodeReleases||api.released?.(item)||item.releasedEpisodes||{};
    const displayItem={...item,episodeTitles:artwork.episodeTitles||{},episodeDescriptions:artwork.episodeDescriptions||{},episodeReleaseDates:artwork.episodeReleaseDates||{}};
    const schedule=episodeScheduleIndex(displayItem);
    const groups=new Map();
    for(const [season,episodes] of Object.entries(artwork.episodeTitles||{})){
      const seasonNumber=Number(season);
      if(!Number.isInteger(seasonNumber)||seasonNumber<1)continue;
      const available=new Set((released[seasonNumber]||[]).map(Number));
      for(const [number,value] of Object.entries(episodes||{})){
        const episode=Number(number);
        if(!Number.isInteger(episode)||episode<1||available.has(episode))continue;
        const scheduled=schedule.get(seasonNumber+':'+episode);
        const raw=scheduled?.raw||artwork.episodeReleaseDates?.[season]?.[number];
        if(!raw||!episodeTitle(value))continue;
        if(!descriptionText(artwork.episodeDescriptions?.[season]?.[number])&&!artwork.episodeImages?.[season]?.[number])continue;
        const event=typeof regionalScheduleEvent==='function'?regionalScheduleEvent(item,{...scheduled,kind:'episode',season:seasonNumber,number:episode,raw}):{raw};
        const preview=artwork.previews?.[seasonNumber+':'+episode];
        if((!event.raw||event.releaseSourceMismatch)&&!preview)continue;
        const groupDate=event.releaseSourceMismatch||!event.raw?preview.broadcast:event.raw;
        const dateOnly=/^\d{4}-\d{2}-\d{2}$/.test(groupDate);
        const releaseDate=new Date(dateOnly?groupDate+'T12:00:00Z':groupDate);
        if(!Number.isFinite(releaseDate.getTime())||releaseDate.getTime()<=Date.now())continue;
        if(!groups.has(seasonNumber))groups.set(seasonNumber,[]);
        groups.get(seasonNumber).push(episode);
      }
    }
    dialog._episodeDisplayItem=displayItem;
    dialog._confirmedUpcomingEpisodes=groups;
    // A season can arrive after the dialog has rendered its empty state.
    const empty=section.querySelector('[data-gallery-episodes-empty]');
    if(empty)empty.hidden=groups.size>0;
    const existing=new Set();
    for(const node of section.querySelectorAll('.gallery-season')){
      const season=Number(node.dataset.season);
      if(!released[season]?.length&&!groups.has(season))node.remove();
      else existing.add(season);
    }
    let watched;
    const progress=()=>{watched??=api.watched?.(item,released)||item.watchedEpisodes||{};return watched;};
    for(const season of groups.keys()){
      if(existing.has(season))continue;
      const reverse=typeof viewerPrefs!=='undefined'&&viewerPrefs.reverse;
      const anchor=[...section.querySelectorAll('.gallery-season')].find(node=>reverse?Number(node.dataset.season)<season:Number(node.dataset.season)>season);
      if(anchor)anchor.insertAdjacentHTML('beforebegin',seasonRow(item,season,released,progress()));
      else section.insertAdjacentHTML('beforeend',seasonRow(item,season,released,progress()));
    }
    for(const node of section.querySelectorAll('.gallery-season')){
      const season=Number(node.dataset.season),container=node.querySelector('.gallery-season-episodes');
      if(container?.dataset.seasonLoaded==='true'){
        const episodes=[...new Set([...(released[season]||[]).map(Number),...(groups.get(season)||[])])].sort((a,b)=>a-b);
        renderSeasonEpisodes(container,displayItem,season,episodes,new Set(progress()[season]||[]),schedule,groups.get(season));
      }
    }
  }
  function renderWatchPreviews(item,releases,watched,next){
    const strip=dialog.querySelector('.series-next'),artwork=dialog._trackerArtwork;
    if(!strip)return;
    const season=Number(next?.season),seen=new Set(watched[season]||[]);
    const episodes=(releases[season]||[]).map(Number).filter(n=>n>=next?.episode&&!seen.has(n)).slice(0,10);
    const images=artwork?.episodePosterPolicy==='posters-with-verified-episode-stills-v4'&&artwork.episodeImages?.[season];
    strip.hidden=!images?.[episodes[0]];
    if(strip.hidden){strip.replaceChildren();return;}
    const key=season+':'+episodes.join(',');
    if(strip.dataset.key!==key||!strip.childElementCount){
      const cards=episodes.map(n=>`<button type="button" data-preview-episode="${season}:${n}">
      <span class="gallery-episode-art"></span><small>Episode ${n}</small>
      <strong></strong></button>`).join('');
      strip.innerHTML=`<h3>Watch Next <span>Season ${season}</span></h3><div>${cards}</div>`;
      strip.dataset.key=key;
    }
    strip.querySelectorAll('button').forEach((button,index)=>{
      const n=episodes[index];
      paintTrackerImage(button.firstElementChild,images[n]||'', 'E'+n,artwork.episodeImageFallbacks?.[season]?.[n]);
      button.lastElementChild.textContent=typeof viewerPrefs!=='undefined'&&viewerPrefs.spoilerFree?'Tap to reveal title':episodeTitle(artwork.episodeTitles?.[season]?.[n]||item.episodeTitles?.[season]?.[n]);
    });
  }
  async function loadTrackerArtwork(item){
    const section=dialog.querySelector('.gallery-season-list'),callbacks=api;
    if(!section)return;
    dialog._trackerArtwork={releaseItem:item,posterUrl:savedArt(item)||freshArt(key(item))?.url||'',episodeReleaseDates:item.episodeReleaseDates||{},episodeTitles:item.episodeTitles||{},episodeDescriptions:item.episodeDescriptions||{},episodePosterPolicy:'posters-with-verified-episode-stills-v4',episodeImages:{},episodeImageFallbacks:{},seasonImages:item.seasonImagesSource==='TVMaze'?item.seasonImages||{}:{}};
    dialog._trackerArtwork=mergeTrackerDetails(item,dialog._trackerArtwork,{});
    addConfirmedUpcomingEpisodes(item,dialog._trackerArtwork);
    paintTrackerArtwork(section,dialog._trackerArtwork);
    if(!callbacks.trackerArtwork)return;
    const applyArtwork=artwork=>{
      // Reauthentication temporarily closes the same dialog without replacing it.
      // Keep its response, but never paint a dismissed or replaced title.
      if(!artwork||!(dialog.open||dialog._authPaused)||section!==dialog.querySelector('.gallery-season-list')||dialog.dataset.item!==String(item.id))return;
      if(artwork.details?.status&&item.id!=null){
        const prevStatus=runStatusCache.get(String(item.id));
        const nextStatus=String(artwork.details.status);
        runStatusCache.set(String(item.id),nextStatus);
        if(prevStatus!==nextStatus&&!item.seriesStatus)patchItem(item);
      }
      dialog._trackerArtwork=mergeTrackerDetails(item,dialog._trackerArtwork,artwork);
      addConfirmedUpcomingEpisodes(item,dialog._trackerArtwork);
      paintTrackerArtwork(section,dialog._trackerArtwork);
      const current=api.items().find(row=>String(row.id)===String(item.id))||item;
      const releases=dialog._episodeReleases,watched=api.watched?.(current,releases)||current.watchedEpisodes||{};
      renderWatchPreviews(current,releases,watched,api.next?.(current,releases,watched));
    };
    try{applyArtwork(await callbacks.trackerArtwork(item,applyArtwork));}catch(_){}
  }
  function renderSeasonEpisodes(container,item,season,episodes,watched,schedule,upcoming=[]){
    // A late artwork response must not replace identical episode controls,
    // losing keyboard focus or repeating DOM and image work.
    const spoiler=typeof viewerPrefs!=='undefined'&&Boolean(viewerPrefs.spoilerFree);
    const key=(spoiler?'S:':'')+episodes.join(',')+'|'+upcoming.join(',');
    if(container._episodeRowsKey===key)return false;
    const previews=new Set(upcoming);
    container.innerHTML=episodes.map(episode=>episodeRow(item,season,episode,watched,schedule,previews.has(episode))).join('');
    container._episodeRowsKey=key;
    return true;
  }
  function episodeRow(item,season,episode,watched,schedule,upcoming=false){
    const complete=watched.has(episode),title=episodeTitle(item.episodeTitles?.[season]?.[episode]);
    const spoilerHidden=!complete&&typeof viewerPrefs!=='undefined'&&Boolean(viewerPrefs.spoilerFree);
    const scheduled=schedule?schedule.get(season+':'+episode):item.scheduledEpisodeReleases?.find(row=>row&&Number(row.season)===season&&Number(row.number)===episode);
    const raw=scheduled?.raw||item.episodeReleaseDates?.[season]?.[episode]||'';
    const event=typeof regionalScheduleEvent==='function'?regionalScheduleEvent(item,{...scheduled,kind:'episode',season,number:episode,raw}):{raw};
    const date=event.releaseSourceMismatch?'':event.raw,dateText=episodeDate(date);
    const visibleTitle=spoilerHidden&&title?'Tap to reveal title':title;
    return `<div class="gallery-episode-row${spoilerHidden?' is-spoiler-masked':''}" data-gallery-episode="${season}:${episode}" data-unwatched="${complete?'false':'true'}">
      <span class="gallery-episode-art"><span class="gallery-artwork-placeholder">E${episode}</span></span>
      <button type="button" class="gallery-episode-copy" data-episode-description="${season}:${episode}" aria-label="Description for Episode ${episode}"><strong>Episode ${episode}</strong><small><span class="gallery-episode-title"${visibleTitle?'':' hidden'}${spoilerHidden&&title?` data-real-title="${esc(title)}"`:''}>${esc(visibleTitle)}</span><time class="gallery-episode-date" datetime="${esc(date)}"${dateText?'':' hidden'}>${dateText?`${visibleTitle?' · ':''}${esc(dateText)}`:''}</time></small></button>
      ${!upcoming?`<button type="button" class="gallery-episode-toggle" data-gallery-toggle-episode="${season}:${episode}" aria-pressed="${complete}" aria-label="Mark S${season} E${episode} ${complete?'unwatched':'watched'}"><span class="gallery-episode-check" aria-hidden="true">${complete?'✓':''}</span></button>`:''}
    </div>`;
  }
  function seasonRow(item,season,releases,watched){
    const episodes=(releases[season]||[]).map(Number).filter(number=>Number.isInteger(number)&&number>0).sort((left,right)=>left-right);
    const done=new Set((watched[season]||[]).map(Number)),watchedCount=episodes.filter(episode=>done.has(episode)).length,complete=episodes.length>0&&watchedCount===episodes.length;
    return `<details class="gallery-season" data-season="${season}">
      <summary><span class="gallery-season-poster" data-gallery-season-art="${season}"><span class="gallery-artwork-placeholder">S${season}</span></span>
        <span class="gallery-season-label"><strong>Season ${season} <span class="gallery-season-chevron" aria-hidden="true">›</span></strong>${episodes.length?`<small>${watchedCount} of ${episodes.length} episodes watched</small>`:'<small class="gallery-upcoming-label">Upcoming</small>'}</span>
        ${episodes.length?`<button type="button" class="gallery-season-state" data-gallery-season="${season}" aria-pressed="${complete}" aria-label="Mark all Season ${season} episodes ${complete?'unwatched':'watched'}"><span class="gallery-season-check" aria-hidden="true">${complete?'✓':''}</span></button>`:''}
      </summary><div class="gallery-season-episodes" data-season-loaded="false"></div>
    </details>`;
  }
  function populateSeason(node,item,releases,watched){
    const container=node.querySelector('.gallery-season-episodes');
    if(!container||container.dataset.seasonLoaded==='true')return;
    const season=Number(node.dataset.season),done=new Set(watched[season]||[]);
    const displayItem=dialog._episodeDisplayItem||item;
    const episodes=[...new Set([...(releases[season]||[]).map(Number),...(dialog._confirmedUpcomingEpisodes?.get(season)||[])])].sort((a,b)=>a-b);
    renderSeasonEpisodes(container,displayItem,season,episodes,done,episodeScheduleIndex(displayItem),dialog._confirmedUpcomingEpisodes?.get(season));
    container.dataset.seasonLoaded='true';
    paintTrackerArtwork(node,dialog._trackerArtwork||{});
  }
  // Keep a single accessible summary and watch control as the poster compacts.
  function updateSeriesHeaders(){
    if(!dialog?.open)return;
    const header=dialog.querySelector('.gallery-detail-header'),titleNode=dialog.querySelector('.gallery-art-title');
    if(!header||!titleNode)return;
    const edge=header.getBoundingClientRect().bottom;
    const titleBottom=titleNode.getBoundingClientRect().bottom;
    const pinned=[...dialog.querySelectorAll('.gallery-season[open]')].map(node=>[
      node,node.querySelector('summary').getBoundingClientRect().top<=edge+1
    ]);
    dialog.classList.toggle('has-title-scroll',titleBottom<=edge);
    for(const [node,compact] of pinned)node.classList.toggle('is-pinned',compact);
  }
  function toggleSeasonDetails(node){
    const expanded=!(node._seasonDesired??node.open),container=node.querySelector('.gallery-season-episodes');
    const summary=node.querySelector('summary');
    // Restore the whole projecting poster below the title bar after a pinned collapse.
    let anchorTop=Math.max(summary.getBoundingClientRect().top,
      dialog.querySelector('.gallery-detail-header').getBoundingClientRect().bottom+parseFloat(getComputedStyle(node).paddingTop));
    node._seasonMotion?.cancel();node._seasonMotion=null;
    node._seasonDesired=expanded;
    node.open=true;dialog._populateSeason(node);
    updateSeriesHeaders();
    if(expanded){
      delete node._seasonReveal;
      const first=container.querySelector('[data-gallery-episode]');
      if(first&&first.getBoundingClientRect().bottom>dialog.getBoundingClientRect().bottom){
        const headerBottom=dialog.querySelector('.gallery-detail-header').getBoundingClientRect().bottom;
        const before=dialog.scrollTop;
        // Leave the projecting poster and progress label clear of the sticky threshold.
        const lift=parseFloat(getComputedStyle(node).paddingTop)||0;
        dialog.scrollTop+=Math.max(0,summary.getBoundingClientRect().top-headerBottom-lift-8);
        node._seasonReveal={before,after:dialog.scrollTop};
      }
    }else{
      const reveal=node._seasonReveal;
      delete node._seasonReveal;
      if(reveal&&Math.abs(dialog.scrollTop-reveal.after)<2){
        dialog.scrollTop=reveal.before;
        anchorTop=summary.getBoundingClientRect().top;
      }
    }
    if(!container.animate||window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){
      node.open=expanded;delete node._seasonDesired;container.classList.remove('is-animating');
      if(!expanded)dialog.scrollTop+=summary.getBoundingClientRect().top-anchorTop;
      return;
    }
    const anchorScroll=dialog.scrollTop;
    container.classList.add('is-animating');
    const frames=expanded
      ?[{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'translateY(0)'}]
      :[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-4px)'}];
    const motion=container.animate(frames,{duration:expanded?190:130,easing:'cubic-bezier(.2,.75,.25,1)'});
    node._seasonMotion=motion;
    void motion.finished.catch(()=>{}).finally(()=>{
      if(node._seasonMotion!==motion)return;
      // A scroll or opening Notes during the collapse supersedes its anchor.
      const restoreAnchor=!expanded&&node.isConnected&&dialog.scrollTop===anchorScroll;
      node.open=expanded;node._seasonMotion=null;delete node._seasonDesired;container.classList.remove('is-animating');
      if(restoreAnchor)dialog.scrollTop+=summary.getBoundingClientRect().top-anchorTop;
    });
  }
  function refreshEpisodeSummary(section,fresh,total,done){
    const info=section.querySelector('.watch-summary');
    if(info){
      const opened=info.querySelector('details').open;
      info.outerHTML=viewingSummary(fresh,total,done);bindHistory(fresh);
      if(opened)section.querySelector('.watch-history').open=true;
    }
    const progress=section.querySelector('.gallery-episodes-progress');
    if(progress){progress.setAttribute('aria-label',`${done} of ${total} released episodes watched`);progress.style.setProperty('--watched-progress',`${total?Math.round(done/total*100):0}%`);}
  }
  function viewingSummary(item,total,done){
    if(!total||typeof viewingMinutes!=='function')return '';
    const left=total-done;
    return `<div class="watch-summary"><div class="progress-heading"><b>Episode progress</b><b>${Math.round(done/total*100)}%</b></div><span>${done} / ${total} watched · ${left} left${left?' · ~'+durationLabel(left*viewingMinutes(item)):''}</span>
      <details class="watch-history"><summary>Watch history</summary><div></div></details>${episodeMeter(done,total)}</div>`;
  }
  function bindHistory(item){
    const history=dialog.querySelector('.watch-history');
    if(!history)return;
    history.addEventListener('toggle',()=>{
      if(!history.open||history.lastElementChild.childElementCount)return;
      const rows=(Array.isArray(item.episodeHistory)?item.episodeHistory:[]).filter(row=>row&&Number(row.season)>0&&Number(row.episode)>0).reverse();
      history.lastElementChild.innerHTML=rows.map(row=>{
        const time=new Date(row.watchedAt);
        return `<p>S${Number(row.season)} E${Number(row.episode)} · ${row.kind==='unmark'?'Unmarked':'Watched'} <time>${Number.isFinite(time.getTime())?time.toLocaleString('en-GB',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'}):'Date unknown'}</time></p>`;
      }).join('')||'<p>No dated episode activity recorded.</p>';
    });
  }
  async function changeProgress(item,button,save){
    const section=dialog.querySelector('.gallery-season-list'),scrollTop=dialog.scrollTop;
    const selector=button.hasAttribute('data-gallery-watch-next')?'[data-gallery-watch-next]':button.hasAttribute('data-gallery-season')?`[data-gallery-season="${button.dataset.gallerySeason}"]`:`[data-gallery-toggle-episode="${button.dataset.galleryToggleEpisode}"]`;
    dialog.querySelectorAll('[data-gallery-season],[data-gallery-toggle-episode],[data-gallery-watch-next]').forEach(control=>{control.disabled=true;});
    try{
      const saving=Promise.resolve(save());
      const optimistic=api.items().find(row=>String(row.id)===String(item.id));
      if(optimistic&&section&&dialog.open&&dialog.dataset.item===String(item.id)){
        const optimisticReleases=api.released?.(optimistic)||optimistic.releasedEpisodes||{};
        const optimisticWatched=api.watched?.(optimistic,optimisticReleases)||optimistic.watchedEpisodes||{};
        const {total,done}=episodeCounts(optimisticReleases,optimisticWatched);
        refreshEpisodeSummary(section,optimistic,total,done);
        if(button.hasAttribute('data-gallery-watch-next')){
          const [markedSeason,markedEpisode]=String(button.dataset.galleryWatchNext||'').split(':').map(Number);
          const optimisticNext=api.next?.(optimistic,optimisticReleases,optimisticWatched);
          if(optimisticNext){
            button.dataset.galleryWatchNext=`${optimisticNext.season}:${optimisticNext.episode}`;
            button.setAttribute('aria-label',`Mark S${optimisticNext.season} E${optimisticNext.episode} watched`);
            button.textContent=`Mark S${optimisticNext.season} E${optimisticNext.episode} watched`;
          }else{
            button.removeAttribute('aria-label');
            button.textContent=`✓ S${markedSeason} E${markedEpisode} marked watched`;
          }
        }
      }
      await saving;
    }
    finally{
      const fresh=api.items().find(row=>String(row.id)===String(item.id));
      if(fresh&&dialog.open&&section===dialog.querySelector('.gallery-season-list')&&dialog.dataset.item===String(item.id)){
        // Keep the existing list, artwork and focused control mounted while saving.
        // Rebuilding the dialog briefly collapses every season and clamps its scroll.
        const releases=api.released?.(fresh)||fresh.releasedEpisodes||{},watched=api.watched?.(fresh,releases)||fresh.watchedEpisodes||{};
        let total=0,done=0;
        dialog._episodeReleases=releases;
        dialog._populateSeason=node=>populateSeason(node,fresh,releases,watched);
        for(const node of section.querySelectorAll('.gallery-season')){
          const season=Number(node.dataset.season),episodes=releases[season]||[],seen=new Set(watched[season]||[]),count=episodes.filter(episode=>seen.has(episode)).length;
          total+=episodes.length;done+=count;
          if(!episodes.length)continue;
          node.querySelector('.gallery-season-label small').textContent=`${count} of ${episodes.length} episodes watched`;
          const control=node.querySelector('[data-gallery-season]'),complete=episodes.length>0&&count===episodes.length;
          if(complete&&control.getAttribute('aria-pressed')!=='true'&&node.open&&typeof viewerPrefs!=='undefined'&&viewerPrefs.collapse){
            node._seasonMotion?.cancel();node._seasonMotion=null;delete node._seasonDesired;node.open=false;
            node.querySelector('.gallery-season-episodes').classList.remove('is-animating');
          }
          control.setAttribute('aria-pressed',String(complete));control.setAttribute('aria-label',`Mark all Season ${season} episodes ${complete?'unwatched':'watched'}`);
          control.querySelector('.gallery-season-check').textContent=complete?'✓':'';
          for(const control of node.querySelectorAll('[data-gallery-toggle-episode]')){
            const episode=Number(control.dataset.galleryToggleEpisode.split(':')[1]),complete=seen.has(episode);
            const row=control.closest('.gallery-episode-row');
            row.dataset.unwatched=String(!complete);
            if(typeof viewerPrefs!=='undefined'&&viewerPrefs.spoilerFree){
              row.classList.toggle('is-spoiler-masked',!complete);
              const subtitle=row.querySelector('.gallery-episode-title');
              const title=episodeTitle(dialog._trackerArtwork?.episodeTitles?.[season]?.[episode]||fresh.episodeTitles?.[season]?.[episode]);
              if(title)subtitle.textContent=complete?title:'Tap to reveal title';
            }
            control.setAttribute('aria-pressed',String(complete));control.setAttribute('aria-label',`Mark S${season} E${episode} ${complete?'unwatched':'watched'}`);
            control.querySelector('.gallery-episode-check').textContent=complete?'✓':'';
          }
        }
        refreshEpisodeSummary(section,fresh,total,done);
        const summary=dialog.querySelector('[data-gallery-watch-summary]'),last=api.last(fresh,watched),next=api.next?.(fresh,releases,watched);
        const badge=dialog.querySelector('.hero-status');
        if(badge){badge.value=viewingStatus(fresh);badge.dataset.status=viewingStatus(fresh);}
        summary.querySelector('strong').textContent=fresh.status||'Planned';
        summary.querySelector('[data-gallery-watched-to]').textContent=`Watched to: ${last?`S${last.season} E${last.episode}`:'Not started'}`;
        renderWatchPreviews(fresh,releases,watched,next);
        let nextButton=dialog.querySelector('[data-gallery-watch-next]');
        if(next){
          summary.querySelector('.gallery-caught-up')?.remove();
          if(!nextButton){
            nextButton=document.createElement('button');nextButton.type='button';nextButton.className='btn btn-primary gallery-watch-next';nextButton.dataset.galleryWatchNext='';
            section.before(nextButton);
          }
          nextButton.dataset.galleryWatchNext=`${next.season}:${next.episode}`;
          nextButton.setAttribute('aria-label',`Mark S${next.season} E${next.episode} watched`);
          nextButton.textContent=`Mark S${next.season} E${next.episode} watched`;
        }else{
          nextButton?.remove();
          if(Object.keys(releases).length&&!summary.querySelector('.gallery-caught-up')){const caughtUp=document.createElement('p');caughtUp.className='gallery-caught-up';caughtUp.setAttribute('role','status');caughtUp.textContent='All released episodes watched';summary.prepend(caughtUp);}
        }
        dialog.querySelectorAll('[data-gallery-season],[data-gallery-toggle-episode],[data-gallery-watch-next]').forEach(control=>{control.disabled=false;});
        refreshDetailReminder();
        dialog.scrollTop=scrollTop;
        (dialog.querySelector(selector)||dialog.querySelector('.gallery-episodes-heading h3'))?.focus({preventScroll:true});
      }
    }
  }
  async function loadTitleDetails(item){
    const target=dialog.querySelector('[data-gallery-details]');
    target.setAttribute('aria-busy','true');
    target.textContent='Loading details…';
    // Saved facts are still usable if verified catalogue details are offline.
    const details=await Promise.resolve().then(()=>api.titleDetails?.(item)).catch(()=>null)||{};
    if(target!==dialog.querySelector('[data-gallery-details]'))return;
    const decoder=document.createElement('textarea');
    decoder.innerHTML=String(details.description||'').replace(/<[^>]*>/g,' ');
    const description=decoder.value.replace(/[^\S\n]+/g,' ').trim();
    const released=api.released?.(item)||item.releasedEpisodes||{};
    const releasedCount=Object.values(released).filter(episodes=>Array.isArray(episodes)&&episodes.length>0).length;
    const releasedSeasons=releasedCount||item.episodeScheduleVerified===true?releasedCount:(details.releasedSeasons??'Unconfirmed');
    const premiere=item.type==='Film'?(item.filmReleaseDate||details.premiered||''):(details.premiered||item.seriesReleaseDate||'');
    item=api.items().find(row=>String(row.id)===String(item.id))||item;
    const genres=[...(Array.isArray(details.genres)?details.genres:Array.isArray(item.genres)?item.genres:[])]
      .map(g=>String(g?.name||g||'').trim()).filter(Boolean).slice(0,8);
    const imdbId=!isFilm(item)&&/^tt\d{5,12}$/.test(String(item.imdbId||details.imdbId||''))?String(item.imdbId||details.imdbId):'';
    const facts=[
      ['Release date',premiere?api.date(new Date(premiere.slice(0,10)+'T12:00:00Z')):details.year||item.releaseYear||''],
      ['Released seasons',isFilm(item)?'':releasedSeasons],
      ['Status',details.status||item.seriesStatus||dialog._trackerArtwork?.details?.status||'Unconfirmed'],
      ['Platform',String(item.platform||'').trim()||'Not specified'],
      ...(!isFilm(item)&&imdbId?[['IMDb id:',imdbId]]:[])
    ].filter(([,value])=>value!=='');
    const genrePills=genres.length?`<div class="detail-genres" aria-label="Genres">${genres.map(g=>`<span class="detail-genre-pill">${esc(g)}</span>`).join('')}</div>`:'';
    const detailFacts=`<dl>${facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${label==='IMDb id:'?'<a class="detail-platform-imdb" href="https://www.imdb.com/title/'+encodeURIComponent(value)+'/'+'" target="_blank" rel="noopener noreferrer">'+esc(value)+'</a>':esc(value)}</dd></div>`).join('')}</dl>`;
    const retry=!description?'<button type="button" class="btn btn-secondary" data-gallery-retry-details>Retry</button>':'';
    const synopsis=description||'A verified description is temporarily unavailable.';
    if(!isFilm(item)){
      const expansion=dialog._detailExpansion||{synopsis:false,metadata:false};
      target.innerHTML=`<div class="detail-kicker">Synopsis</div><button type="button" class="gallery-synopsis-toggle" data-gallery-synopsis aria-expanded="${Boolean(expansion.synopsis)}"><span class="gallery-synopsis-copy">${esc(synopsis)}</span><span class="gallery-synopsis-label" aria-hidden="true">${expansion.synopsis?'Show less':'Show more'}</span></button>${retry}<details class="gallery-more-details" data-gallery-more-details${expansion.metadata?' open':''}><summary><span class="gallery-more-label">More details</span><span class="gallery-less-label">Fewer details</span></summary><div class="gallery-metadata">${genrePills}${detailFacts}</div></details>`;
      const synopsisToggle=target.querySelector('[data-gallery-synopsis]'),metadata=target.querySelector('[data-gallery-more-details]');
      synopsisToggle.addEventListener('click',()=>{
        if(!synopsisToggle.isConnected)return;
        const expanded=synopsisToggle.getAttribute('aria-expanded')!=='true';
        expansion.synopsis=expanded;synopsisToggle.setAttribute('aria-expanded',String(expanded));
        synopsisToggle.querySelector('.gallery-synopsis-label').textContent=expanded?'Show less':'Show more';
      });
      metadata.addEventListener('toggle',()=>{if(metadata.isConnected)expansion.metadata=metadata.open;});
    }else target.innerHTML=`<div class="detail-kicker">Synopsis</div><h3>${esc(item.title)}</h3>${genrePills}${descriptionMarkup(synopsis)}${detailFacts}${retry}`;
    target.setAttribute('aria-busy','false');
    if(isFilm(item))wireDescriptions(target);
  }
  let episodeDescriptionDialog=null,episodeDescriptionSequence=0;
  function descriptionText(value){
    const decoder=document.createElement('textarea');
    decoder.innerHTML=String(value||'').replace(/<[^>]*>/g,' ');
    return decoder.value.replace(/\s+/g,' ').trim();
  }
  let descriptionId=0,descriptionObserver=null;
  const descriptionNodes=new Set();
  function descriptionMarkup(text){
    const id='title-description-'+(++descriptionId);
    return `<div class="description-text"><p id="${id}">${esc(text)}</p><button type="button" class="description-toggle" data-description-toggle aria-controls="${id}" aria-expanded="false" hidden>More</button></div>`;
  }
  function wireDescriptions(root){
    for(const node of descriptionNodes)if(!node.isConnected){descriptionObserver?.unobserve(node);descriptionNodes.delete(node);}
    const measure=node=>{const p=node?.querySelector('p'),button=node?.querySelector('[data-description-toggle]');if(!p||!button||!p.getClientRects().length)return;button.hidden=!node.classList.contains('expanded')&&p.scrollHeight<=p.clientHeight+1;};
    if(!descriptionObserver&&typeof ResizeObserver!=='undefined')descriptionObserver=new ResizeObserver(entries=>{for(const entry of entries)measure(entry.target.parentElement);});
    for(const node of root.querySelectorAll('.description-text')){
      const p=node.querySelector('p'),button=node.querySelector('[data-description-toggle]');
      if(!descriptionNodes.has(p))button.addEventListener('click',()=>{const expanded=node.classList.toggle('expanded');button.textContent=expanded?'Less':'More';button.setAttribute('aria-expanded',String(expanded));measure(node);});
      if(!descriptionNodes.has(p)){descriptionNodes.add(p);descriptionObserver?.observe(p);}
      requestAnimationFrame(()=>measure(node));
    }
  }
  async function showEpisodeDescription(item,season,episode,trigger){
    if(!episodeDescriptionDialog){
      episodeDescriptionDialog=document.createElement('dialog');
      episodeDescriptionDialog.className='episode-description';
      episodeDescriptionDialog.setAttribute('aria-labelledby','episode-description-title');
      document.body.append(episodeDescriptionDialog);
      episodeDescriptionDialog.addEventListener('click',event=>{
        const bounds=episodeDescriptionDialog.getBoundingClientRect();
        const outside=event.target===episodeDescriptionDialog&&(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom);
        if(outside||event.target.closest('[data-episode-description-close]'))episodeDescriptionDialog.close();
      });
      episodeDescriptionDialog.addEventListener('close',()=>{episodeDescriptionSequence++;});
    }
    const target=episodeDescriptionDialog,sequence=++episodeDescriptionSequence;
    const currentItem=api?.items?.().find(row=>String(row.id)===String(item.id))||item;
    const releases=dialog._episodeReleases||api?.released?.(currentItem)||currentItem.releasedEpisodes||{};
    const watchedMap=api?.watched?.(currentItem,releases)||currentItem.watchedEpisodes||{};
    const isWatched=(watchedMap[season]||[]).map(Number).includes(Number(episode));
    const spoilerMasked=!isWatched&&typeof viewerPrefs!=='undefined'&&Boolean(viewerPrefs.spoilerFree);
    const title=episodeTitle(dialog._trackerArtwork?.episodeTitles?.[season]?.[episode]||item.episodeTitles?.[season]?.[episode]);
    target.innerHTML=`<header><h3 id="episode-description-title">Episode ${episode}${title&&!spoilerMasked?' · '+esc(title):''}</h3><button type="button" class="close-btn" data-episode-description-close aria-label="Close episode description">×</button></header><div data-episode-description-copy><p role="status">${spoilerMasked?'Spoiler-free mode is on for this unwatched episode.':'Loading episode description…'}</p>${spoilerMasked?'<button type="button" class="btn btn-secondary" data-spoiler-reveal>Reveal title &amp; description</button>':''}</div>`;
    target.showModal();
    target.addEventListener('close',()=>{if(trigger.isConnected)trigger.focus({preventScroll:true});},{once:true});
    const loadAndRender=async()=>{
      let summary=dialog._trackerArtwork?.episodeDescriptions?.[season]?.[episode]||item.episodeDescriptions?.[season]?.[episode];
      if(!summary){
        try{
          const artwork=await api.trackerArtwork?.(item);
          summary=artwork?.episodeDescriptions?.[season]?.[episode];
        }catch(_){}
      }
      if(sequence!==episodeDescriptionSequence||!target.open)return;
      const heading=target.querySelector('#episode-description-title');
      if(heading&&title)heading.textContent=`Episode ${episode} · ${title}`;
      target.querySelector('[data-episode-description-copy]').innerHTML=descriptionMarkup(descriptionText(summary)||'An episode description is temporarily unavailable.');
      const preview=dialog._trackerArtwork?.previews?.[season+':'+episode];
      if(preview){
        const link=document.createElement('a');
        link.href=preview.source;link.target='_blank';link.rel='noopener noreferrer';
        link.textContent='Episode preview and photos · Bleeding Cool';
        target.querySelector('[data-episode-description-copy]').append(link);
      }
      wireDescriptions(target);
    };
    if(spoilerMasked){
      const revealBtn=target.querySelector('[data-spoiler-reveal]');
      revealBtn?.addEventListener('click',()=>{
        revealBtn.disabled=true;revealBtn.textContent='Loading…';
        void loadAndRender();
      },{once:true});
      return;
    }
    await loadAndRender();
  }
  function bindSheetDismiss(sheet,close,mayClose=()=>true){
    let start=null,settling=null;
    const reset=()=>{
      start=null;
      clearTimeout(settling);settling=null;
      sheet.classList.remove('sheet-dragging','sheet-settling');
      sheet.style.removeProperty('--sheet-travel');
    };
    const move=distance=>sheet.style.setProperty('--sheet-travel',Math.max(0,distance)+'px');
    const settle=(dismiss,height)=>{
      start=null;
      if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){
        if(dismiss)close();
        reset();return;
      }
      sheet.classList.add('sheet-settling');
      move(dismiss?height:0);
      // The timeout also cleans up when transitionend is suppressed.
      settling=setTimeout(()=>{if(dismiss&&sheet.open)close();reset();},200);
    };
    const begin=(kind,id,x,y)=>{
      if(settling!==null||start||!sheet.open)return;
      const bounds=sheet.getBoundingClientRect();
      start={kind,id,x,y,height:bounds.height,exitDistance:Math.max(bounds.height,window.innerHeight-bounds.top),dragging:false};
    };
    const advance=(x,y,touchEvent=null)=>{
      const dx=Math.abs(x-start.x),dy=y-start.y;
      if(!start.dragging){
        const slop=touchEvent?4:12;
        if(dy < -slop || (dx > slop && dx >= Math.max(0,dy))){start=null;return;}
        if(dy<(touchEvent?4:8)||dy<dx*1.5)return;
        // Never take over a native scroll the browser has already committed.
        if(touchEvent&&(!touchEvent.cancelable||sheet.scrollTop>1)){start=null;return;}
        // Finish an interrupted entrance once, without replaying it on release.
        for(const motion of sheet.getAnimations?.()||[]){
          if(motion.animationName==='detail-arrive')motion.finish();
        }
        start.dragging=true;
        sheet.classList.add('sheet-dragging');
      }
      if(touchEvent?.cancelable)touchEvent.preventDefault();
      move(dy);
    };
    const finish=y=>{
      const {y:origin,height,exitDistance,dragging}=start;
      start=null;
      if(!dragging||!sheet.open)return;
      settle(y-origin>height/2&&mayClose(),exitDistance);
    };
    const cancel=()=>{
      if(start?.dragging)settle(false,0);
      else start=null;
    };
    const matchesPointer=event=>start?.kind==='handle'&&start.id===event.pointerId;
    const cancelPointer=event=>{if(matchesPointer(event))cancel();};
    sheet.addEventListener('pointerdown',event=>{
      if(!event.isPrimary){if(start?.kind==='handle')cancel();return;}
      if(event.pointerType!=='touch'||!event.target.closest('.sheet-handle'))return;
      // Touch pointers are implicitly captured by the handle until release.
      begin('handle',event.pointerId,event.clientX,event.clientY);
    });
    sheet.addEventListener('pointermove',event=>{if(matchesPointer(event))advance(event.clientX,event.clientY);});
    sheet.addEventListener('pointerup',event=>{if(matchesPointer(event))finish(event.clientY);});
    sheet.addEventListener('pointercancel',cancelPointer);
    sheet.addEventListener('lostpointercapture',cancelPointer);
    sheet.addEventListener('touchstart',event=>{
      if(event.touches.length>1&&start)cancel();
    },{passive:true});
    sheet.addEventListener('close',reset);
    return artwork=>{
      if(!artwork)return;
      // Limit swipe starts to dedicated non-interactive surfaces. Upward
      // swipes, horizontal gestures and controls remain native interactions.
      artwork.addEventListener('touchstart',event=>{
        if(sheet.scrollTop>1||event.touches.length!==1||event.target.closest('button,a,input,textarea,select,summary,[role="button"],[contenteditable]'))return;
        const touch=event.changedTouches[0];if(touch)begin('artwork',touch.identifier,touch.clientX,touch.clientY);
      },{passive:true});
      const artworkTouch=event=>start?.kind==='artwork'&&Array.from(event.changedTouches).find(touch=>touch.identifier===start.id);
      artwork.addEventListener('touchmove',event=>{
        const touch=artworkTouch(event);if(!touch)return;
        if(event.touches.length!==1){cancel();return;}
        advance(touch.clientX,touch.clientY,event);
      },{passive:false});
      artwork.addEventListener('touchend',event=>{
        const touch=artworkTouch(event);if(touch)finish(touch.clientY);
      },{passive:true});
      artwork.addEventListener('touchcancel',event=>{if(artworkTouch(event))cancel();},{passive:true});
    };
  }
  function mayCloseDetail(){
    const notes=dialog?.querySelector('[data-gallery-notes-field]'),editing=dialog?.querySelector('[data-gallery-notes-editor]:not(.hidden)');
    return !editing||(notes.value.trim()===dialog._savedNotes&&!dialog._personalDirty?.())||confirm('Discard unsaved notes?');
  }
  function closeDetail(){
    if(!mayCloseDetail())return false;
    dialog?.close();return true;
  }
  function refreshDetailReminder(){
    clearTimeout(reminderTimer);reminderTimer=null;
    if(!dialog?.open||document.visibilityState==='hidden')return;
    const item=api.items().find(row=>String(row.id)===dialog.dataset.item),bar=dialog.querySelector('.gallery-watch-panel>.reminder');
    if(!item||!bar)return;
    const markup=api.reminder(item,isFilm(item));
    if(bar.outerHTML!==markup)bar.outerHTML=markup;
    const release=Number(dialog.querySelector('.reminder[data-reminder-release-at]')?.dataset.reminderReleaseAt),now=Date.now();
    if(release>now)reminderTimer=setTimeout(refreshDetailReminder,Math.min(2147483647,release-now+10));
  }
  function refreshCurrent(){
    if(!dialog?.open||dialog.querySelector('[data-gallery-notes-editor]:not(.hidden)')||dialog.querySelector('[data-gallery-toggle-episode]:disabled,[data-gallery-season]:disabled,[data-gallery-viewing-status]:disabled'))return false;
    const fresh=api.items().find(row=>String(row.id)===dialog.dataset.item);
    if(!fresh){dialog.close();return true;}
    if(dialog._renderedItem&&typeof sameSyncValue==='function'&&sameSyncValue(dialog._renderedItem,fresh)){
      const releases=isFilm(fresh)?{}:api.released?.(fresh)||fresh.releasedEpisodes||{};
      const reverse=typeof viewerPrefs!=='undefined'&&Boolean(viewerPrefs.reverse);
      if(sameSyncValue(dialog._episodeReleases,releases)&&dialog._episodeReverse===reverse){refreshDetailReminder();return false;}
    }
    const scroll=dialog.scrollTop,expanded=[...dialog.querySelectorAll('.gallery-season')].filter(node=>node._seasonDesired??node.open).map(node=>node.dataset.season);
    const synopsis=dialog.querySelector('[data-gallery-synopsis]'),metadata=dialog.querySelector('[data-gallery-more-details]');
    const expansion={synopsis:synopsis?synopsis.getAttribute('aria-expanded')==='true':dialog._detailExpansion?.synopsis,metadata:metadata?.open??dialog._detailExpansion?.metadata};
    detail(fresh,expansion);
    for(const node of dialog.querySelectorAll('.gallery-season')){node.open=expanded.includes(node.dataset.season);if(node.open)dialog._populateSeason(node);}
    dialog.scrollTop=scroll;return true;
  }
  function detail(item,existingExpansion=null){
    if(!dialog){
      dialog=document.createElement('dialog');dialog.className='gallery-detail';dialog.setAttribute('aria-label','Title details');document.body.append(dialog);
      dialog.addEventListener('click',event=>{if(event.target===dialog||event.target.closest('[data-gallery-close]'))closeDetail();});
      let seriesHeaderFrame=0,positionTimer;
      const flushPosition=()=>{
        if(!positionTimer)return;
        clearTimeout(positionTimer);positionTimer=null;
        if(dialog.open&&typeof saveNavigationPosition==='function')saveNavigationPosition();
      };
      dialog.addEventListener('scrollend',flushPosition);
      dialog.addEventListener('close',flushPosition);
      window.addEventListener('pagehide',flushPosition);
      dialog.addEventListener('scroll',()=>{
        if(!seriesHeaderFrame){
          if(typeof requestAnimationFrame==='function'){
            seriesHeaderFrame=requestAnimationFrame(()=>{seriesHeaderFrame=0;updateSeriesHeaders();});
          }else updateSeriesHeaders();
        }
        // History writes serialize the whole navigation state. Keep them off
        // the scroll path and periodically checkpoint on older WebKit.
        if(!positionTimer)positionTimer=setTimeout(flushPosition,250);
      },{passive:true});
      dialog.addEventListener('cancel',event=>{event.preventDefault();closeDetail();});
      dialog._bindDismissArtwork=bindSheetDismiss(dialog,()=>dialog.close(),mayCloseDetail);
      dialog.addEventListener('close',()=>{const toast=dialog.querySelector('#app-toast');if(toast)document.body.append(toast);clearTimeout(reminderTimer);reminderTimer=null;if(dialog._authPaused)return;if(typeof applyPendingAppUpdate==='function')setTimeout(applyPendingAppUpdate,0);window.WatchLogNavigation?.titleClosed?.();const target=returnFocus?.isConnected?returnFocus:host?.querySelector(`[data-gallery-item="${CSS.escape(dialog.dataset.item||'')}"]`);target?.focus({preventScroll:true});});
      document.addEventListener('visibilitychange',refreshDetailReminder);
      window.addEventListener('focus',refreshDetailReminder);
    }
    dialog.classList.remove('has-title-scroll');
    dialog.dataset.item=String(item.id);
    dialog._detailExpansion={synopsis:Boolean(existingExpansion?.synopsis),metadata:Boolean(existingExpansion?.metadata)};
    const show=!isFilm(item),inTheatre=isCinemaViewing(item);
    const releases=show?(api.released?.(item)||item.releasedEpisodes||{}):{};
    const watched=show?(api.watched?.(item,releases)||item.watchedEpisodes||{}):{};
    dialog._renderedItem=typeof cloneLibrarySnapshot==='function'?cloneLibrarySnapshot([item])[0]:null;
    dialog._episodeReleases=releases;
    dialog._episodeReverse=typeof viewerPrefs!=='undefined'&&Boolean(viewerPrefs.reverse);
    dialog._episodeDisplayItem=null;dialog._confirmedUpcomingEpisodes=null;
    const last=api.last(item,watched);
    dialog.classList.toggle('gallery-series-detail',show);
    const watchedTo=last?`S${last.season} E${last.episode}`:'Not started';
    let savedNotes=String(item.notes||'').trim();
    dialog._savedNotes=savedNotes;
    let rating=Number(item.personalRating)||0,rewatches=Number(item.rewatchCount)||0;
    const notesSummary=()=>[rating?'Rating: '+rating+'/10':'',rewatches?'Rewatch: '+rewatches:''].filter(Boolean).join(' · ');
    const seasons=Object.keys(releases).map(Number).filter(number=>Number.isInteger(number)&&number>0&&releases[number]?.length).sort((left,right)=>left-right);
    if(typeof viewerPrefs!=='undefined'&&viewerPrefs.reverse)seasons.reverse();
    const episodeTotal=seasons.reduce((sum,season)=>sum+(releases[season]||[]).length,0);
    const watchedTotal=seasons.reduce((sum,season)=>{
      const seen=new Set(watched[season]||[]);
      for(const episode of releases[season]||[])if(seen.has(episode))sum++;
      return sum;
    },0);
    const next=show?api.next?.(item,releases,watched):null;
    const premiere=(show?item.seriesReleaseDate:item.filmReleaseDate)||item.releaseYear||'';
    const facts=[/^\d{4}-\d{2}-\d{2}/.test(premiere)?api.date(new Date(premiere.slice(0,10)+'T12:00:00Z')):premiere,
      seasons.length?seasons.length+(seasons.length===1?' season':' seasons'):''].filter(Boolean);
    const status=esc(viewingStatus(item));
    const overview=`<div class="series-overview">
      <div class="hero-facts"><span class="hero-status-wrap"><select class="hero-status" data-gallery-viewing-status data-status="${status}" aria-label="Viewing status">${['Watched','Watching','Planned','Paused','Dropped'].map(value=>`<option value="${value}"${value===viewingStatus(item)?' selected':''}>${value}</option>`).join('')}</select><span class="hero-status-chevron" aria-hidden="true">⌄</span></span>
        <p>${esc([show?'Series':'Film',...facts].join(' · '))}</p>
      </div>
      <button type="button" class="btn btn-primary" data-series-edit aria-label="Edit viewing status"><span>Edit viewing status</span></button>
    </div>`;
    const infoPanel=`<section id="gallery-info-panel" class="gallery-info-panel" aria-label="Synopsis and title details">
        <div data-gallery-details aria-live="polite" aria-busy="true">Loading details…</div></section>`;
    const watchPanel=`<section id="gallery-watch-panel" class="gallery-watch-panel" aria-label="${show?'Episodes':'Overview'}">
        ${api.reminder(item,isFilm(item))}
        ${show?'<section class="series-next" hidden></section>':''}
        ${show&&next?`<button type="button" class="btn btn-primary gallery-watch-next" data-gallery-watch-next="${next.season}:${next.episode}" aria-label="Mark S${next.season} E${next.episode} watched">Mark S${next.season} E${next.episode} watched</button>`:''}
        ${show?`<section class="gallery-season-list"><div class="gallery-episodes-heading"><h3 tabindex="-1">All Episodes</h3>${episodeTotal?`<span class="gallery-episodes-progress" role="img" aria-label="${watchedTotal} of ${episodeTotal} released episodes watched" style="--watched-progress:${Math.round(watchedTotal/episodeTotal*100)}%"></span>`:''}</div>${viewingSummary(item,episodeTotal,watchedTotal)}${seasons.map(season=>seasonRow(item,season,releases,watched)).join('')||'<div class="gallery-empty" data-gallery-episodes-empty><p>No episode details available yet.</p><button type="button" class="btn btn-secondary" data-gallery-retry-episodes>Refresh episodes</button></div>'}</section>`:''}
        <div class="gallery-detail-copy" data-gallery-watch-summary>${show?(!next&&seasons.length?'<p class="gallery-caught-up" role="status">All released episodes watched</p>':''):''}<strong>${esc(item.status||'Planned')}</strong>${show?`<p data-gallery-watched-to>Watched to: ${esc(watchedTo)}</p>`:''}<p>${inTheatre?'Watched in theatre':`Watched on: ${esc(item.platform||'Not specified')}`}</p></div>
      </section>`;
    const mountedToast=dialog.querySelector('#app-toast');
    if(mountedToast)document.body.append(mountedToast);
    dialog.innerHTML=`<header class="gallery-detail-header"><span class="sheet-handle" aria-hidden="true"></span>${show?'<button type="button" class="gallery-back" data-gallery-close aria-label="Back to Library">‹</button>':''}<h2>${esc(item.title)}</h2><div class="gallery-detail-header-actions">
      <button type="button" class="gallery-menu-button" data-gallery-edit aria-label="Edit ${show?'show':'film'}">
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 21l4.8-1.2L20.4 7.2a2.55 2.55 0 0 0 0-3.6 2.55 2.55 0 0 0-3.6 0L4.2 16.2 3 21Zm11.8-15.4 3.6 3.6"/>
        </svg>
      </button>
      <button type="button" class="gallery-menu-button" data-gallery-menu aria-label="Title actions" aria-expanded="false">•••</button>
      ${show?'':'<button type="button" class="gallery-back" data-gallery-close aria-label="Close details">×</button>'}</div></header>
      <div class="gallery-detail-body">${art(item,overview)}
      <section class="gallery-notes-preview${savedNotes||notesSummary()?'':' hidden'}" data-gallery-notes-preview><h3>Notes</h3><p>${esc(savedNotes)}</p><div class="notes-meta">${esc(notesSummary())}</div></section>
      <section class="gallery-notes-editor hidden" data-gallery-notes-editor aria-labelledby="gallery-notes-label">
        <h3 id="gallery-notes-label">Notes</h3><textarea class="gallery-notes" data-gallery-notes-field aria-label="Notes" placeholder="Personal notes about this show or film">${esc(savedNotes)}</textarea>
        <div class="notes-fields">
          <label>Rating<select data-notes-rating><option value="0">Unrated</option>${Array.from({length:10},(_,i)=>`<option value="${i+1}">${i+1}/10</option>`).join('')}</select></label>
          <label>Rewatch<input type="number" min="0" max="999" inputmode="numeric" data-notes-rewatch></label>
        </div>
        <div class="gallery-notes-actions"><button class="btn btn-primary" type="button" data-gallery-save-notes>Save notes</button><button class="btn btn-secondary" type="button" data-gallery-cancel-notes>Cancel</button></div>
        <p data-gallery-notes-status role="status" aria-live="polite"></p>
      </section>
      ${show?infoPanel+watchPanel:watchPanel+infoPanel}
      <div class="gallery-action-menu hidden" data-gallery-action-menu><button type="button" data-gallery-notes>Notes</button><button type="button" data-gallery-favourite>${item.favorite?'Remove favourite':'Add to favourites'}</button><button type="button" data-gallery-lists>Custom lists</button><button type="button" data-gallery-archive>${item.archived?'Unarchive':'Archive'}</button><button type="button" class="danger" data-gallery-delete>Delete show or film</button></div>
      </div>`;
    if(mountedToast)dialog.append(mountedToast);
    dialog._bindDismissArtwork(dialog.querySelector(".gallery-detail-body > .gallery-art"));
    for(const surface of dialog.querySelectorAll('.gallery-episodes-heading, [data-gallery-watch-summary], .series-next')){
      dialog._bindDismissArtwork(surface);
    }
    const editTitle=()=>{if(closeDetail())api.edit(item.id);};
    dialog.querySelector('[data-gallery-edit]').addEventListener('click',editTitle);
    const menu=dialog.querySelector('[data-gallery-action-menu]'),notes=dialog.querySelector('[data-gallery-notes-field]'),saveNotes=dialog.querySelector('[data-gallery-save-notes]');
    const editor=dialog.querySelector('[data-gallery-notes-editor]'),preview=dialog.querySelector('[data-gallery-notes-preview]'),notesStatus=dialog.querySelector('[data-gallery-notes-status]'),cancelNotes=dialog.querySelector('[data-gallery-cancel-notes]');
    const rate=editor.querySelector('[data-notes-rating]'),count=editor.querySelector('[data-notes-rewatch]');
    dialog._personalDirty=()=>Number(rate.value)!==rating||Number(count.value)!==rewatches;
    const menuButton=dialog.querySelector('[data-gallery-menu]');
    menuButton.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();menu.classList.toggle('hidden');menuButton.setAttribute('aria-expanded',String(!menu.classList.contains('hidden')));});
    dialog.querySelector('[data-gallery-notes]').addEventListener('click',()=>{
      menu.classList.add('hidden');menuButton.setAttribute('aria-expanded','false');
      rate.value=String(rating);count.value=String(rewatches);
      notes.value=savedNotes;notesStatus.textContent='';preview.classList.add('hidden');editor.classList.remove('hidden');
      editor.scrollIntoView({block:'start',behavior:'instant'});notes.focus({preventScroll:true});
    });
    cancelNotes.addEventListener('click',()=>{notes.value=savedNotes;editor.classList.add('hidden');preview.classList.toggle('hidden',!savedNotes&&!notesSummary());refreshCurrent();dialog.querySelector('[data-gallery-menu]')?.focus({preventScroll:true});if(typeof schedulePendingAppUpdate==='function')schedulePendingAppUpdate();});
    saveNotes.addEventListener('click',async()=>{
      if(!count.reportValidity())return;
      saveNotes.disabled=true;cancelNotes.disabled=true;saveNotes.textContent='Saving…';notesStatus.textContent='';
      try{
        const value=notes.value.trim();
        const changes={};
        if(Number(rate.value)!==rating)changes.personalRating=Number(rate.value)||null;
        if(Number(count.value)!==rewatches)changes.rewatchCount=Number(count.value);
        // An open editor keeps its draft while other devices sync. Never
        // submit stale text with a change to just the rating or rewatch count.
        const textChanged=value!==savedNotes;
        if(textChanged){
          const current=api.items().find(row=>String(row.id)===String(item.id));
          const latest=String(current?.notes||'').trim();
          if(latest!==savedNotes&&latest!==value&&!confirm('These notes changed on another device. Replace the newer text with your draft?'))return;
        }
        if((textChanged||Object.keys(changes).length)&&!await api.saveNotes?.(item.id,textChanged?value:undefined,changes))throw new Error('Save failed');
        const updated=api.items().find(row=>String(row.id)===String(item.id));
        rating=Number(updated?.personalRating)||0;rewatches=Number(updated?.rewatchCount)||0;
        preview.querySelector('.notes-meta').textContent=notesSummary();
        savedNotes=String(updated?.notes||'').trim();dialog._savedNotes=savedNotes;preview.querySelector('p').textContent=savedNotes;preview.classList.toggle('hidden',!savedNotes&&!notesSummary());editor.classList.add('hidden');
        if(savedNotes)preview.scrollIntoView({block:'start'});menuButton.focus({preventScroll:true});if(typeof schedulePendingAppUpdate==='function')schedulePendingAppUpdate();
      }catch(_){notesStatus.textContent='Notes could not be saved. Your text is still here; please retry.';}
      finally{saveNotes.disabled=false;cancelNotes.disabled=false;saveNotes.textContent='Save notes';}
    });
    {
      preview.tabIndex=0;preview.setAttribute('role','button');preview.setAttribute('aria-label','View or edit notes');
      preview.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();preview.click();}});
    }
    const statusSelect=dialog.querySelector('[data-gallery-viewing-status]');
    statusSelect.addEventListener('change',async()=>{
      const requested=statusSelect.value,current=api.items().find(row=>String(row.id)===String(item.id));
      if(!current||requested===viewingStatus(current)){statusSelect.dataset.status=viewingStatus(current||item);return;}
      statusSelect.disabled=true;statusSelect.dataset.status=requested;
      try{await api.saveStatus?.(item.id,requested);}finally{
        if(statusSelect.isConnected){
          const fresh=api.items().find(row=>String(row.id)===String(item.id));
          statusSelect.disabled=false;
          if(fresh){
            statusSelect.value=viewingStatus(fresh);statusSelect.dataset.status=viewingStatus(fresh);
            const summary=dialog.querySelector('[data-gallery-watch-summary] strong');
            if(summary)summary.textContent=viewingStatus(fresh);
          }
          const focused=document.activeElement===statusSelect;
          if(refreshCurrent()&&focused)dialog.querySelector('[data-gallery-viewing-status]')?.focus({preventScroll:true});
        }
      }
    });
    void loadTitleDetails(item);
    dialog.querySelector('[data-gallery-delete]').addEventListener('click',async()=>{
      if(!confirm(`Delete ${item.title} from your library?`))return;
      const button=dialog.querySelector('[data-gallery-delete]');button.disabled=true;
      if(await api.remove?.(item.id))dialog.close();else{button.disabled=false;button.textContent='Delete failed — retry';}
    });
    const retryEpisodes=dialog.querySelector('[data-gallery-retry-episodes]');
    if(retryEpisodes)retryEpisodes.addEventListener('click',async()=>{
      retryEpisodes.disabled=true;retryEpisodes.textContent='Checking episode sources…';
      try{await api.refreshEpisodes?.(item,true);}catch(_){/* Leave retry available when offline. */}
      if(retryEpisodes.isConnected){retryEpisodes.disabled=false;retryEpisodes.textContent='Retry episode lookup';}
    });
    const markNext=watchNext=>{
      const current=api.items().find(row=>String(row.id)===String(item.id));if(!current)return;
      const candidate=api.next?.(current);if(!candidate){refreshCurrent();return;}
      return changeProgress(current,watchNext,()=>api.toggleEpisode?.(current.id,candidate.season,candidate.episode));
    };
    bindHistory(item);
    dialog._populateSeason=node=>populateSeason(node,item,releases,watched);
    const list=dialog.querySelector('.gallery-season-list');
    list?.addEventListener('toggle',event=>{
      if(event.target.matches('.gallery-season[open]'))dialog._populateSeason(event.target);
      updateSeriesHeaders();
    },true);
    // This body is replaced on each render. Delegate once for this title,
    // including buttons inserted after metadata or progress updates.
    dialog.querySelector('.gallery-detail-body').addEventListener('click',event=>{
      const target=event.target;
      if(target.closest('[data-series-edit]'))return editTitle();
      if(target.closest('[data-gallery-lists]'))return api.lists?.(item.id);
      if(target.closest('[data-gallery-retry-details]'))return loadTitleDetails(item);
      if(target.closest('[data-gallery-notes-preview]'))return dialog.querySelector('[data-gallery-notes]').click();
      const nextButton=target.closest('[data-gallery-watch-next]');
      if(nextButton&&!nextButton.disabled)return markNext(nextButton);
      const heading=event.target.closest('.gallery-season>summary');
      if(heading&&!event.target.closest('button')){
        event.preventDefault();toggleSeasonDetails(heading.parentElement);return;
      }
      const description=event.target.closest('[data-episode-description],[data-preview-episode]');
      if(description){const [season,episode]=(description.dataset.episodeDescription||description.dataset.previewEpisode).split(':').map(Number);void showEpisodeDescription(item,season,episode,description);return;}
      const button=event.target.closest('[data-gallery-toggle-episode],[data-gallery-season]');if(!button)return;
      event.preventDefault();event.stopPropagation();
      if(button.disabled)return;
      if(button.hasAttribute('data-gallery-toggle-episode')){
        const [season,episode]=button.dataset.galleryToggleEpisode.split(':').map(Number);
        return changeProgress(item,button,()=>api.toggleEpisode?.(item.id,season,episode));
      }
      return changeProgress(item,button,()=>api.toggleSeason?.(item.id,Number(button.dataset.gallerySeason)));
    });
    for(const [selector,field,on,off] of [['[data-gallery-favourite]','favorite','Remove favourite','Add to favourites'],['[data-gallery-archive]','archived','Unarchive','Archive']]){
      const button=dialog.querySelector(selector);
      button.addEventListener('click',async()=>{const current=api.items().find(row=>String(row.id)===String(item.id));if(!current)return;button.disabled=true;const value=!current[field];try{if(await api.organise?.(item.id,{[field]:value}))button.textContent=value?on:off;}finally{button.disabled=false;}});
    }
    observe(dialog,[item]);if(!dialog.open)dialog.showModal();dialog.scrollTop=0;refreshDetailReminder();void loadTrackerArtwork(item);
    if(show){requestAnimationFrame(updateSeriesHeaders);void api.refreshEpisodes?.(item);}
  }
  function open(id,trigger=document.activeElement){
    const item=api?.items?.().find(row=>String(row.id)===String(id));
    if(!item)return false;
    window.WatchLogNavigation?.beforeTitle?.();returnFocus=trigger;detail(item);window.WatchLogNavigation?.titleOpened?.();return true;
  }
  function back(){
    if(dialog?.open){closeDetail();return true;}
    if(category){if(window.WatchLogNavigation?.back?.())return true;category='';api?.render?.();api?.navigate?.();return true;}
    return false;
  }
  let showsFilter='All',showsFavourites=false,showsFiltersOpen=false;
  function showSections(items,callbacks,now=Date.now(),progress,recentLimit=15){
    const rows=items.filter(item=>!isFilm(item)),recent=[],watchlist=[],queue=[],seasons=[];
    for(const item of rows){
      const event=callbacks.upcoming(item,now);
      if(event.rank>0)watchlist.push({item,event});
      const releases=callbacks.released(item),watched=callbacks.watched(item,releases),next=callbacks.next(item,releases,watched);
      if(progress)progress.set(item,episodeCounts(releases,watched));
      recent.push({item,event:event.rank>0?event:next?{kind:'episode',season:next.season,number:next.episode}:{},recent:true});
      const started=Object.values(watched).some(episodes=>Array.isArray(episodes)&&episodes.length>0)||Number(item.curEp)>0||Number(item.watchedSeasons)>0||Number(item.curSeason)>1;
      if(next&&!started)queue.push({item,event:{kind:'episode',season:next.season,number:next.episode}});
      const date=String(item.nextSeasonDate||''),time=date?Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(date)?date+'T12:00:00Z':date):Infinity;
      const released=Math.max(0,...Object.keys(releases).filter(season=>(releases[season]||[]).length).map(Number));
      if(Number(item.nextSeasonNum)>released&&time>now)seasons.push({item,event:{kind:'season',number:Number(item.nextSeasonNum),time,rank:Number.isFinite(time)?2:1}});
    }
    const upcoming=(callbacks.showEvents?.(rows)?.events||[]).filter(event=>!event.dateOnly&&event.date.getTime()>now&&event.date.getTime()<=now+7*86400000).map(event=>({item:event.item,event:{kind:'episode',season:event.season,number:event.episode||event.number,time:event.date.getTime(),rank:2}}));
    const order=(a,b)=>(a.event.time||Infinity)-(b.event.time||Infinity)||String(a.item.title).localeCompare(String(b.item.title));
    recent.sort((a,b)=>(callbacks.added?.(b.item)||0)-(callbacks.added?.(a.item)||0)||String(a.item.title||'').localeCompare(String(b.item.title||'')));
    return {recent:recent.slice(0,recentLimit),watchlist:watchlist.sort(order),hasWatchlist:watchlist.length>0,queue,upcoming:upcoming.sort(order),seasons:seasons.sort(order)};
  }
  function showCountdown(event,now){
    if(!Number.isFinite(event.time))return 'Date TBA';
    if(new Date(event.time).toISOString().slice(0,10)===new Date(now).toISOString().slice(0,10))return 'Today';
    const days=Math.max(0,Math.ceil((event.time-now)/86400000));
    return days===0?'Today':days===1?'1 day':days<28?days+' days':Math.max(1,Math.round(days/30))+' months';
  }
  function showPoster({item,event,recent=false},now,queued,progress){
    const label=event.kind==='season'?'Season '+String(event.number).padStart(2,'0'):event.kind==='episode'?'S'+String(event.season||'?').padStart(2,'0')+' · E'+String(event.number||'?').padStart(2,'0'):item.type||'Series';
    const caption=event.kind==='viewed'?new Date(event.time).toLocaleDateString('en-GB',{timeZone:'UTC'}):recent?(item.status==='Saved'?'Planned':item.status||'Planned'):queued?'Ready to watch':showCountdown(event,now);
    return `<button type="button" class="shows-poster-card" data-shows-item="${esc(item.id)}" aria-label="Open ${esc(item.title)} ${esc(label)}">${art(item)}<span class="shows-poster-copy"><strong>${esc(item.title)}</strong><span>${esc(label)}</span><small${recent?` class="badge ${esc(viewingStatus(item).toLowerCase())}"`:''}>${esc(caption)}</small>${progress.has(item)?progressCaption(progress.get(item)):showProgress(item)}</span></button>`;
  }
  function showsSection(progress,label,rows,now,empty,queued=false){
    return `<section class="shows-section" data-shows-section="${esc(label)}"><h3><span aria-hidden="true">◈</span> ${label==='Recents'?'Recent Shows':esc(label)}</h3>${rows.length?`<div class="shows-poster-row">${rows.map(row=>showPoster(row,now,queued,progress)).join('')}</div>`:`<div class="shows-empty"><strong><span aria-hidden="true">✓</span> ${esc(empty[0])}</strong><p>${esc(empty[1])}</p></div>`}</section>`;
  }
  function mountShows(root,rows){
    const now=Date.now(),items=rows.filter(item=>!isFilm(item)&&(showsFilter==='All'||showsFilter==='Recent'||(item.status==='Saved'?'Planned':item.status||'Planned')===showsFilter)&&(!showsFavourites||item.favorite)&&(!api.includes||api.includes(item)));
    // Share counts only within this render. Later edits and release times must be rechecked.
    const progress=new Map(),groups=showSections(items,api,now,progress,showsFilter==='Recent'?items.length:15);
    const viewed=items.map(item=>({item,event:{kind:'viewed',time:lastViewed(item)}}))
      .filter(({item,event})=>!isFilm(item)&&event.time>0&&(progress.get(item)?.done>0||
        Object.values(item.watchedEpisodes||{}).some(episodes=>Array.isArray(episodes)&&episodes.length)))
      .sort((a,b)=>b.event.time-a.event.time).slice(0,20);
    const years=new Map();
    for(const row of groups.seasons){const year=Number.isFinite(row.event.time)?new Date(row.event.time).getUTCFullYear():null,current=new Date(now).getUTCFullYear(),label=year===null?'Date to be announced':year===current?'This year':year===current+1?'Next year':String(year);if(!years.has(label))years.set(label,[]);years.get(label).push(row);}
    const controls=`<header class="shows-controls"><select data-shows-status aria-label="Show status">${['All','Recent','Watching','Planned','Watched','Paused','Dropped'].map(value=>`<option value="${value}"${showsFilter===value?' selected':''}>${value==='All'?'All Shows':value}</option>`).join('')}</select><button type="button" data-shows-filter aria-label="Filter shows" aria-expanded="${showsFiltersOpen}">☷</button></header>${showsFiltersOpen?`<div class="shows-filter-options"><label><input type="checkbox" data-shows-favourites${showsFavourites?' checked':''}> Favourites only</label></div>`:''}`;
    const markup=controls+(showsFilter==='Recent'
      ? showsSection(progress,'Recents',groups.recent,now,['No recently added shows.','Shows you add to your library will appear here.'])
      : `${showsSection(progress,'Upcoming Episodes',groups.upcoming,now,['No upcoming episodes.','Episodes airing in the next 7 days will show up here when available.'])}<section class="shows-section upcoming-seasons" data-shows-section="Upcoming Seasons"><h3><span aria-hidden="true">◈</span> Upcoming Seasons</h3>${years.size?[...years].map(([label,rows])=>`<h4 class="shows-year">${esc(label)}</h4><div class="shows-poster-row">${rows.map(row=>showPoster(row,now,false,progress)).join('')}</div>`).join(''):'<div class="shows-empty"><strong>No upcoming seasons.</strong><p>Announced seasons will appear here.</p></div>'}</section>${showsSection(progress,'Recents',groups.recent,now,['No recently added shows.','Shows you add to your library will appear here.'])}${showsSection(progress,'Recently Watched',viewed,now,['No episodes watched yet.','Shows appear here when you mark an episode watched.'])}${groups.hasWatchlist?showsSection(progress,'Watchlist',groups.watchlist,now,['No shows on your watchlist.','Your saved shows with upcoming releases will appear here.']):''}${showsSection(progress,'Episode Queue',groups.queue,now,["You're all caught up!",'Unstarted shows with released episodes will appear here.'],true)}<button type="button" class="view-full-library" data-full-library>View all shows &amp; films</button>`);
    if(root._galleryMarkup!==markup||!root.firstChild){root.innerHTML=markup;root._galleryMarkup=markup;}
    observe(root,items);
  }
  function mount(element,rows,callbacks){
    host=element;api=callbacks;rows=!api.preparedRows&&api.includes?rows.filter(api.includes):rows;host.classList.add('gallery-active');
    const showsRoot=api.showsRoot;
    if(showsRoot){
      const showsVisible=api.showsOverview===true;
      showsRoot.classList.toggle('hidden',!showsVisible);
      if(!showsRoot._galleryShowEvents){
        showsRoot._galleryShowEvents=true;
        showsRoot.addEventListener('click',event=>{
          if(event.target.closest('[data-shows-filter]')){showsFiltersOpen=!showsFiltersOpen;api.render();return;}
          const target=event.target.closest('[data-shows-item]');
          if(target)open(target.dataset.showsItem,target);
        });
        showsRoot.addEventListener('change',event=>{
          if(event.target.matches('[data-shows-status]'))showsFilter=event.target.value;
          else if(event.target.matches('[data-shows-favourites]'))showsFavourites=event.target.checked;
          else return;
          api.render();
        });
      }
      if(showsVisible){
        const library=api.items();
        try{mountShows(showsRoot,library);}
        catch(error){
          console.warn('Shows overview unavailable',error);
          const available=library.filter(item=>item?.title&&!isFilm(item)&&(!api.includes||api.includes(item)));
          showsRoot._galleryMarkup=null;
          showsRoot.innerHTML='<p class="dashboard-note" role="status">Showing saved titles while the overview is unavailable.</p><div class="gallery-grid">'+available.map(item=>`<button type="button" class="gallery-tile" data-shows-item="${item.id==null?'':esc(item.id)}">${art(item)}<strong>${esc(item.title)}</strong></button>`).join('')+'</div>';
          observe(showsRoot,available);
        }
      }
      else if(showsRoot.firstChild)showsRoot.replaceChildren();
    }
    if(api.dashboardOnly){
      if(api.features){
        const progress=document.getElementById('continue-watching');
        if(progress&&host.contains(progress))api.features.append(progress);
        if(host.contains(api.features))host.before(api.features);
      }
      if(host.childNodes.length)host.replaceChildren();
      host._galleryMarkup=null;return;
    }
    if(!host._galleryEvents){host._galleryEvents=true;host.addEventListener('click',event=>{
      const manage=event.target.closest('[data-gallery-manage]');
      if(manage){api.manage?.(JSON.parse(manage.dataset.galleryManageIds||'[]'),manage.dataset.galleryManage);return;}
      const target=event.target.closest('[data-gallery-item]');if(target)open(target.dataset.galleryItem,target);
    });}
    const items=api.preparedRows?rows:rows.filter(item=>!category||category==='All'||(category==='Film'?isFilm(item):!isFilm(item)));
    const tracked=api.items().filter(item=>(!category||category==='All'||(category==='Film'?isFilm(item):!isFilm(item)))&&(!api.includes||api.includes(item)));
    const label=category==='Film'?'Movies':category==='Series'?'Series':'Library';
    const markup=`<div class="gallery-library-summary"><span class="gallery-caption">${api.filter==='Recent'?'Newest additions first':items.length+' title'+(items.length===1?'':'s')}</span><span class="gallery-heading-actions"><span class="gallery-count" data-gallery-total-count aria-label="${tracked.length} tracked titles">${tracked.length}</span>${manageButton(tracked,label)}</span></div><div class="gallery-grid">${items.map(item=>tile(item)).join('')}</div>${items.length?'':'<div class="gallery-empty"><strong>No matching titles</strong><p>Try another filter or find something to add.</p><button class="btn btn-primary" type="button" data-find-title>Search for a title</button></div>'}`;
    if(host._galleryMarkup!==markup){
      // Keep live collection/progress controls, listeners and disclosure state.
      if(api.features&&host.contains(api.features)){
        const progress=document.getElementById('continue-watching');
        if(progress&&host.contains(progress))api.features.append(progress);
        host.before(api.features);
      }
      host.innerHTML=markup;host._galleryMarkup=markup;
    }
    if(api.features){
      const heading=host.querySelector('.gallery-nav');
      if(heading&&api.features.previousElementSibling!==heading)heading.after(api.features);
      const progress=document.getElementById('continue-watching');
      if(heading&&progress){
        const anchor=host.querySelector('[data-gallery-section="Upcoming"]')||api.features;
        if(progress.previousElementSibling!==anchor)anchor.after(progress);
      }
    }
    observe(host,rows);
  }
  function observeScheduleArtwork(root,items){
    observe(root,items);
  }
  function patchItem(item){
    if(!api||!host||item?.id==null||!globalThis.CSS?.escape)return false;
    const selector=`[data-gallery-item="${CSS.escape(String(item.id))}"]`;
    const nodes=host.querySelectorAll(selector);
    if(!nodes.length)return false;
    const badgeMarkup=stateBadge(item),progressMarkup=showProgress(item);
    for(const node of nodes){
      const badge=node.querySelector('.gallery-tile-status');
      if(badge)badge.outerHTML=badgeMarkup;
      const nextRunBadge=runStatusBadge(item);
      const oldRunBadge=node.querySelector('.gallery-run-status');
      if(oldRunBadge)oldRunBadge.remove();
      if(nextRunBadge)node.querySelector('.gallery-tile-status')?.insertAdjacentHTML('afterend',nextRunBadge);
      node.querySelectorAll('.watch-meter,.meter-caption').forEach(el=>el.remove());
      if(progressMarkup)node.insertAdjacentHTML('beforeend',progressMarkup);
    }
    return true;
  }
  function clearArtwork(){observer?.disconnect();artTargets.clear();queue.length=0;pending.clear();cache.clear();runStatusCache.clear();}
  return {mount,open,patchItem,bindSheetDismiss,poster:art,sections,showSections,showCountdown,descriptionMarkup,wireDescriptions,observeScheduleArtwork,releaseGroups,back,refreshCurrent,clearArtwork,getCategory:()=>category,setCategory:value=>{category=['Film','Series','All'].includes(value)?value:'';},hasCategory:()=>Boolean(category)};
})();
