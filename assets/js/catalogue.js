  function toLocalInput(v){if(!v)return"";if(/^\d{4}-\d{2}-\d{2}$/.test(String(v)))return`${v}T12:00`;const d=new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(String(v))?v+"Z":v);if(Number.isNaN(d.getTime()))return"";const p=n=>String(n).padStart(2,"0");return`${d.getUTCFullYear()}-${p(d.getUTCMonth()+1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;}
  function storedDateFromInput(value,previous=""){
    if(!value)return"";
    if(previous&&value===toLocalInput(previous))return previous;
    const time=new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value)?value+"Z":value).getTime();
    return Number.isFinite(time)?new Date(time).toISOString():"";
  }
  function setReleaseInput(input,item,raw,event){
    const field=event.kind==='season'?'nextSeasonDate':'nextEpisodeDate';
    const source=typeof regionalScheduleItem==='function'?regionalScheduleItem({...item,[field]:raw}):item;
    const resolved=typeof regionalScheduleEvent==='function'?regionalScheduleEvent(source,{...event,raw:source[field]??raw}):{raw};
    input.value=resolved.releaseSourceMismatch?"":resolved.raw?toLocalInput(resolved.raw):"";
    input.dataset.releaseDisplay=input.value;
    input.dataset.releaseSource=resolved.releaseSourceMismatch?"":raw||"";
    input.dataset.releaseTimeConfirmed=resolved.releaseTimeConfirmed===true?"true":"false";
    delete input.dataset.releaseDelay;
  }
  function storedReleaseInput(input,previous=""){
    if(input.dataset&&input.value===input.dataset.releaseDisplay)return input.dataset.releaseSource||"";
    return storedDateFromInput(input.value,previous);
  }
  function storedReleaseTimeConfirmed(input,previous=""){
    if(!input?.value)return false;
    if(input.dataset&&input.value===input.dataset.releaseDisplay)return input.dataset.releaseTimeConfirmed==="true";
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(input.value));
  }
  function catalogueReleaseItem(result){
    return {type:$("type").value||"Series",title:$("title").value,tvmazeShowId:result.resolvedShowId||$("tvmaze-id").value,
      imdbId:result.imdbId||$("imdb-id").value,releaseYear:$("release-year").value,
      platform:$("platform").value,broadcastPlatform:result.broadcastPlatform||"",
      latestEpisodeTimeConfirmed:result.latestEpisodeTimeConfirmed===true,
      nextEpisodeTimeConfirmed:result.nextEpisodeTimeConfirmed===true,
      nextSeasonTimeConfirmed:result.nextSeasonTimeConfirmed===true,
      scheduledEpisodeReleases:result.scheduledEpisodeReleases||[]};
  }
  function dateOnlyInput(value){
    const raw=String(value||"").trim();
    const day=raw.slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(raw))return "";
    const date=new Date(day+"T12:00:00Z");
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day?day+"T12:00":"";
  }
  async function imdbVerify(title,season,premiereDate){if(!IMDB_VERIFY_ENDPOINT)return{confirmed:null};try{const u=new URL(IMDB_VERIFY_ENDPOINT,location.href);u.searchParams.set("title",title);u.searchParams.set("season",String(season));if(premiereDate)u.searchParams.set("premiereDate",premiereDate);return await fetchJSONWithTimeout(u.toString());}catch(_){return{confirmed:null};}}

  const METADATA_CACHE_TTL_MS=6*60*60*1000;
  function cachedMetadataRequest(cache,key,task){
    const existing=cache.get(key);
    if(existing&&existing.expiresAt>Date.now())return existing.promise;
    if(existing)cache.delete(key);
    const entry={expiresAt:Date.now()+METADATA_CACHE_TTL_MS,promise:null};
    entry.promise=Promise.resolve().then(task).catch(error=>{if(cache.get(key)===entry)cache.delete(key);throw error;});
    cache.set(key,entry);
    while(cache.size>60)cache.delete(cache.keys().next().value);
    return entry.promise;
  }

  function episodeAirTime(episode){
    if(!episode)return 0;
    const stamped=episode.airstamp?new Date(episode.airstamp).getTime():0;
    if(Number.isFinite(stamped)&&stamped>0)return stamped;
    const dated=episode.airdate?new Date(`${episode.airdate}T23:59:59Z`).getTime():0;
    return Number.isFinite(dated)?dated:0;
  }

  function episodeLocalInput(episode){
    if(!episode)return"";
    if(episode.airstamp)return toLocalInput(episode.airstamp);
    return episode.airdate?dateOnlyInput(episode.airdate):"";
  }
  function episodeReleaseTimestamp(episode){
    if(!episode)return"";
    if(episode.airstamp){const time=new Date(episode.airstamp);if(!Number.isNaN(time.getTime()))return time.toISOString();}
    return episode.airdate||"";
  }

  function weeklyReleasePattern(episodes,broadcastDays=[]){
    const unique=new Map();
    for(const row of Array.isArray(episodes)?episodes:[]){
      const season=Number(row?.season),number=Number(row?.number),raw=String(row?.raw||"");
      const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+"T12:00:00Z":raw);
      if(!Number.isInteger(season)||season<1||!Number.isInteger(number)||number<1||!Number.isFinite(date.getTime()))continue;
      unique.set(season+":"+number,{season,number,raw,date,...(row.title?{title:row.title}:{}),...(row.releaseTimeConfirmed===true?{releaseTimeConfirmed:true}:{})});
    }
    const rows=[...unique.values()].sort((left,right)=>left.date-right.date);
    if(!rows.length)return null;
    const current=rows.filter(row=>row.season===rows.at(-1).season).slice(-40),days=[];
    for(let day=0;day<7;day++){
      const matches=current.filter(row=>row.date.getUTCDay()===day);
      if(matches.some((row,index)=>matches.slice(index+1).some(next=>next.date-row.date>=6*86400000&&next.date-row.date<=8*86400000)))days.push(day);
    }
    const officialDays=(Array.isArray(broadcastDays)?broadcastDays:[]).filter(day=>["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].includes(day));
    if(!days.length&&officialDays.length){
      const counts=new Map();
      for(const row of current)counts.set(row.date.getUTCDay(),(counts.get(row.date.getUTCDay())||0)+1);
      days.push(...[...counts].sort((left,right)=>right[1]-left[1]).slice(0,officialDays.length).map(([day])=>day));
    }
    return days.length?{days,episodes:rows.slice(-100).map(({season,number,raw,title,releaseTimeConfirmed})=>({season,number,raw,...(title?{title}:{}),...(releaseTimeConfirmed?{releaseTimeConfirmed:true}:{})}))}:null;
  }

  function analyzeTVSchedule(seasonsRaw,episodesRaw,show,now=Date.now()){
    const seasons=(Array.isArray(seasonsRaw)?seasonsRaw:[])
      .filter(s=>Number.isFinite(Number(s?.number))&&Number(s.number)>0)
      .map(s=>({...s,number:Number(s.number)})).sort((a,b)=>a.number-b.number);
    const embedded=providerEpisodes([show?._embedded?.nextepisode])[0];
    const episodes=providerEpisodes(episodesRaw,embedded&&episodeAirTime(embedded)>now?embedded:null);
    const known=new Set(seasons.map(s=>s.number));
    episodes.forEach(ep=>known.add(ep.season));
    const highest=known.size?Math.max(...known):null;
    const episodeCounts={},airedEpisodeCounts={},releasedEpisodes={};
    for(const ep of episodes){
      episodeCounts[ep.season]=Math.max(episodeCounts[ep.season]||0,ep.number);
      const t=episodeAirTime(ep);
      if(t>0&&t<=now){airedEpisodeCounts[ep.season]=Math.max(airedEpisodeCounts[ep.season]||0,ep.number);(releasedEpisodes[ep.season]||(releasedEpisodes[ep.season]=[])).push(ep.number);}
    }
    const aired=episodes.filter(ep=>{const t=episodeAirTime(ep);return t>0&&t<=now;}).sort((a,b)=>episodeAirTime(a)-episodeAirTime(b));
    const future=episodes.filter(ep=>episodeAirTime(ep)>now).sort((a,b)=>episodeAirTime(a)-episodeAirTime(b)||a.season-b.season||a.number-b.number);
    const nextEpisode=future[0]||null;
    const latestEpisode=aired.length?aired[aired.length-1]:null;
    const latestAired=latestEpisode?Number(latestEpisode.season):null;
    let activeSeason=latestAired;
    if(nextEpisode&&aired.some(ep=>ep.season===Number(nextEpisode.season)))activeSeason=Number(nextEpisode.season);
    const activeAired=activeSeason===null?[]:aired.filter(ep=>ep.season===activeSeason);
    const currentEpisode=activeAired.length?Math.max(...activeAired.map(ep=>ep.number)):null;
    const currentEpisodeRow=currentEpisode===null?null:activeAired.filter(ep=>ep.number===currentEpisode).sort((a,b)=>episodeAirTime(b)-episodeAirTime(a))[0]||null;
    const activeNext=nextEpisode&&activeSeason!==null&&Number(nextEpisode.season)===activeSeason?nextEpisode:null;
    const airing=activeSeason!==null&&activeNext?{season:activeSeason,latestEpisode:currentEpisode,latestEpisodeTitle:currentEpisodeRow?.name||"",episodeCount:episodeCounts[activeSeason]||currentEpisode||null,nextEpisode:activeNext}:null;
    const seasonMap=new Map(seasons.map(s=>[s.number,s]));
    const completion=new Map();
    for(const n of Array.from(known).sort((a,b)=>a-b)){
      const seasonEpisodes=episodes.filter(ep=>ep.season===n);
      const hasAired=seasonEpisodes.some(ep=>{const t=episodeAirTime(ep);return t>0&&t<=now;});
      const hasFuture=seasonEpisodes.some(ep=>episodeAirTime(ep)>now);
      const endDate=seasonMap.get(n)?.endDate;
      const endPassed=endDate?new Date(`${endDate}T23:59:59Z`).getTime()<now:false;
      completion.set(n,Boolean(hasAired&&!hasFuture&&(n<(activeSeason||Infinity)||endPassed||String(show?.status||"").toLowerCase()==="ended")));
    }
    let completedSeasons=0;
    while(completion.get(completedSeasons+1))completedSeasons++;
    let upcomingSeason=null;
    if(nextEpisode&&Number(nextEpisode.season)>(latestAired||0)){
      upcomingSeason=seasonMap.get(Number(nextEpisode.season))||{number:Number(nextEpisode.season),premiereDate:nextEpisode.airdate||null};
    }
    if(!upcomingSeason){
      upcomingSeason=seasons.filter(s=>s.number>(latestAired||0)&&s.premiereDate&&new Date(`${s.premiereDate}T23:59:59Z`).getTime()>now).sort((a,b)=>a.number-b.number)[0]||null;
    }
    for(const season of Object.keys(releasedEpisodes))releasedEpisodes[season]=[...new Set(releasedEpisodes[season])].sort((a,b)=>a-b);
    return {seasons,episodes,known,highest,latestAired,currentEpisode,currentEpisodeRow,nextEpisode,airing,upcomingSeason,episodeCounts,airedEpisodeCounts,releasedEpisodes,completedSeasons};
  }

  function officialEpisodeImageMap(episodes,showImage={}){
    const images={};
    const posters=new Set([showImage?.original,showImage?.medium].filter(value=>typeof value==="string").map(url=>url.split("/").at(-1).split("?")[0]));
    for(const episode of Array.isArray(episodes)?episodes:[]){
      const season=Number(episode?.season),number=Number(episode?.number);
      const url=[episode?.image?.original,episode?.image?.medium].find(value=>typeof value==="string"&&/^https:\/\/static\.tvmaze\.com\//.test(value)&&!posters.has(value.split("/").at(-1).split("?")[0]));
      if(!Number.isInteger(season)||season<=0||!Number.isInteger(number)||number<=0||!url)continue;
      (images[season]||(images[season]={}))[number]=url;
    }
    return images;
  }

  function officialSeasonImageMap(seasons){
    const images={};
    for(const season of Array.isArray(seasons)?seasons:[]){
      const number=Number(season?.number),url=[season?.image?.original,season?.image?.medium].find(value=>typeof value==="string"&&/^https:\/\/static\.tvmaze\.com\//.test(value));
      if(Number.isInteger(number)&&number>0&&url)images[number]=url;
    }
    return images;
  }

  // Reconcile the episode list and optional next-episode record before
  // deriving release counts, calendar events, or the dates beside artwork.
  function providerEpisodes(rows,embedded){
    const byNumber=new Map();
    const validDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
    for(const row of [...(Array.isArray(rows)?rows:[]),embedded]){
      if(!row)continue;
      const season=Number(row?.season),number=Number(row?.number);
      if(!Number.isInteger(season)||season<1||!Number.isInteger(number)||number<1)continue;
      const stamp=String(row.airstamp||"").trim();
      const airdate=validDay(row.airdate)?row.airdate:"";
      const timed=validDay(stamp.slice(0,10))&&/T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(stamp)&&Number.isFinite(Date.parse(stamp));
      const episode={...row,season,number,airdate,airstamp:timed?stamp:""};
      const key=season+":"+number,prior=byNumber.get(key);
      if(!prior){byNumber.set(key,episode);continue;}
      // Never let an older embedded pointer undo a reschedule in the list.
      if(!prior.airstamp&&(!prior.airdate||(prior.airdate===airdate&&timed))){
        byNumber.set(key,{...prior,airdate,airstamp:episode.airstamp});
      }
    }
    return [...byNumber.values()];
  }

  const trackerArtworkCache=new Map();
  function fetchOfficialTrackerArtwork(item,onPartial){
    const policy="posters-with-verified-episode-stills-v4",publisherPolicy="publisher-labelled-posters-v2",metadataPolicy="tvmaze-tmdb-episode-metadata-v1",storageKey="watchlog_tracker_artwork_v4";
    const publisherPoster=url=>typeof url==="string"&&/^https:\/\/(?:static\.nbc\.com|www\.nbc\.com|wwwimage-us\.pplusstatic\.com|wwwimage-intl\.pplusstatic\.com|ichef\.bbci\.co\.uk|[^./:@]+\.mzstatic\.com)\//.test(url);
    const episodeStill=url=>typeof url==="string"&&(/^https:\/\/static\.tvmaze\.com\//.test(url)||/^https:\/\/image\.tmdb\.org\/t\/p\/w500\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(url));
    const completeEpisodeDescription=value=>{
      const description=String(value||"").replace(/<[^>]*>/g," ").replace(/&hellip;|&#8230;|&#x2026;/gi,"…").replace(/\s+/g," ").trim();
      return description.length>=20&&!/(?:\.{3}|…)\s*$/.test(description);
    };
    const key=JSON.stringify([item.tvmazeShowId||"",item.imdbId||"",item.title,item.releaseYear||""]);
    const cleanArtwork=value=>{
      const images={},fallbacks={};
      if(value?.episodePosterPolicy===policy)for(const [season,rows] of Object.entries(value.episodeImages||{}))for(const [episode,url] of Object.entries(rows||{})){
        if(!value.episodeTitles?.[season]?.[episode])continue;
        const fallback=value.episodeImageFallbacks?.[season]?.[episode];
        if(episodeStill(fallback))(fallbacks[season]||(fallbacks[season]={}))[episode]=fallback;
        if(publisherPoster(url)||(episodeStill(url)&&url===fallback))(images[season]||(images[season]={}))[episode]=url;
      }
      return {...value,episodePosterPolicy:policy,episodeImages:images,episodeImageFallbacks:fallbacks};
    };
    return cachedMetadataRequest(trackerArtworkCache,key,async()=>{
      let savedTrackerArtwork=[];
      try{const saved=JSON.parse(localStorage.getItem(storageKey)||"[]");if(Array.isArray(saved))savedTrackerArtwork=saved;}catch(_){}
      // Old caches predate the identity-checked poster/frame fallback policy.
      try{localStorage.removeItem?.("watchlog_tracker_details_v1");}catch(_){}
      try{localStorage.removeItem?.("watchlog_tracker_artwork_v3");}catch(_){}
      const offlineArtwork=savedTrackerArtwork.find(row=>row?.key===key);
      if(typeof navigator!=="undefined"&&navigator.onLine===false){
        trackerArtworkCache.delete(key);
        return cleanArtwork(offlineArtwork?.artwork);
      }
      const showId=String(item.tvmazeShowId||"").trim(),imdbId=String(item.imdbId||"").trim();
      let show=null;
      if(/^\d+$/.test(showId))show=await fetchJSONWithTimeout(`https://api.tvmaze.com/shows/${encodeURIComponent(showId)}`,{credentials:"omit"});
      else if(/^tt\d+$/.test(imdbId))show=await fetchJSONWithTimeout(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(imdbId)}`,{credentials:"omit"});
      else{
        const rows=await fetchJSONWithTimeout(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(item.title||"")}`,{credentials:"omit"});
        const matches=(Array.isArray(rows)?rows:[]).map(row=>row.show).filter(candidate=>normalizeTitle(candidate?.name)===normalizeTitle(item.title)&&(!item.releaseYear||String(candidate?.premiered||"").slice(0,4)===String(item.releaseYear)));
        if(matches.length===1)show=matches[0];
      }
      // A saved TVMaze identity plus exact name/year can verify a show even
      // when providers retain different IMDb IDs. Never use a title alone.
      const anchored=Boolean(showId&&String(show?.id)===showId&&item.releaseYear&&
        String(show?.premiered||"").slice(0,4)===String(item.releaseYear)&&
        normalizeTitle(show?.name)===normalizeTitle(item.title));
      const wrongSeries=!imdbId&&showId&&((item.releaseYear&&show?.premiered&&String(item.releaseYear)!==show.premiered.slice(0,4))||
        (show?.name&&item.title&&normalizeTitle(show.name)!==normalizeTitle(item.title)));
      if(wrongSeries||!show?.id||(showId&&String(show.id)!==showId)||(imdbId&&show.externals?.imdb!==imdbId&&!anchored)){trackerArtworkCache.delete(key);return {};}
      const publisherTask=typeof pinApi==="function"?pinApi("episode_artwork",{tvmazeShowId:String(show.id),imdbId:show.externals?.imdb||"",title:show.name,year:item.releaseYear||""},undefined,"",AbortSignal.timeout(10000)).catch(()=>null):null;
      const results=await Promise.allSettled([
        fetchJSONWithTimeout(`https://api.tvmaze.com/shows/${encodeURIComponent(show.id)}/episodes`,{credentials:"omit"}),
        fetchJSONWithTimeout(`https://api.tvmaze.com/shows/${encodeURIComponent(show.id)}/seasons`,{credentials:"omit"})
      ]);
      const artwork={episodePosterPolicy:policy,episodeImages:{},posterUrl:show.image?.original||show.image?.medium||"",details:{
        description:String(show.summary||""),premiered:show.premiered||"",genres:Array.isArray(show.genres)?show.genres:[],
        status:show.status||"",rating:Number.isFinite(show.rating?.average)?show.rating.average:null,
        runtime:show.averageRuntime||show.runtime||null,language:show.language||"",source:"TVMaze",sourceUrl:`https://www.tvmaze.com/shows/${show.id}`,sources:[{name:"TVMaze",url:`https://www.tvmaze.com/shows/${show.id}`}],ratingSource:"TVMaze"
      }};
      if(results[0].status==="fulfilled"&&Array.isArray(results[0].value)){
        artwork.episodeTitles={};artwork.episodeDescriptions={};artwork.episodeReleaseDates={};
        const episodes=providerEpisodes(results[0].value);
        artwork.episodeImageFallbacks=officialEpisodeImageMap(episodes,show.image);
        artwork.episodeImages=Object.fromEntries(Object.entries(artwork.episodeImageFallbacks).map(([season,images])=>[season,{...images}]));
        for(const episode of episodes){
          const season=Number(episode?.season),number=Number(episode?.number),name=typeof episode?.name==="string"?episode.name.trim():"";
          if(Number.isInteger(season)&&season>0&&Number.isInteger(number)&&number>0){
            if(name)(artwork.episodeTitles[season]||(artwork.episodeTitles[season]={}))[number]=name;
            const release=episode.airstamp||episode.airdate;
            if(release)(artwork.episodeReleaseDates[season]||(artwork.episodeReleaseDates[season]={}))[number]=String(release);
            if(completeEpisodeDescription(episode.summary))(artwork.episodeDescriptions[season]||(artwork.episodeDescriptions[season]={}))[number]=String(episode.summary);
          }
        }
      }
      if(results[1].status==="fulfilled"&&Array.isArray(results[1].value)){
        artwork.seasonImages=officialSeasonImageMap(results[1].value);
        artwork.details.seasons=results[1].value.filter(season=>Number(season.number)>0).length;
      }
      // Episode metadata is usable before the optional publisher lookup finishes.
      if(typeof onPartial==="function")onPartial(artwork);
      const publisher=await publisherTask;
      // Only labelled publisher posters replace the matching episode frame.
      // Keep the frame separately so a broken poster can fall back immediately.
      const publisherImages=publisher?.state==="ready"&&publisher.artworkPolicy===publisherPolicy?publisher.episodeImages:
        cleanArtwork(offlineArtwork?.artwork).episodeImages;
      if(publisher?.episodeMetadataPolicy===metadataPolicy){
        for(const [season,episodes] of Object.entries(publisher.episodeDescriptions||{}))for(const [episode,description] of Object.entries(episodes||{})){
          if(!artwork.episodeDescriptions?.[season]?.[episode]&&completeEpisodeDescription(description))
            (artwork.episodeDescriptions[season]||(artwork.episodeDescriptions[season]={}))[episode]=String(description);
        }
        for(const [season,episodes] of Object.entries(publisher.episodeStills||{}))for(const [episode,url] of Object.entries(episodes||{})){
          if(!artwork.episodeTitles?.[season]?.[episode]||!episodeStill(url))continue;
          if(!artwork.episodeImageFallbacks?.[season]?.[episode])
            (artwork.episodeImageFallbacks[season]||(artwork.episodeImageFallbacks[season]={}))[episode]=url;
          if(!artwork.episodeImages[season]?.[episode])
            (artwork.episodeImages[season]||(artwork.episodeImages[season]={}))[episode]=url;
        }
      }
      for(const [season,images] of Object.entries(publisherImages||{}))for(const [episode,url] of Object.entries(images||{})){
        if(!artwork.episodeTitles?.[season]?.[episode]||!publisherPoster(url))continue;
        (artwork.episodeImages[season]||(artwork.episodeImages[season]={}))[episode]=url;
      }
      if(results.some(result=>result.status==="rejected"||!Array.isArray(result.value))||(publisherTask&&(publisher?.state!=="ready"||publisher.artworkPolicy!==publisherPolicy)))trackerArtworkCache.delete(key);
      // Optional publisher failures must not prevent storing usable offline details.
      if(results.every(result=>result.status==="fulfilled"&&Array.isArray(result.value))){
        try{
          const saved=savedTrackerArtwork.filter(row=>row?.key!==key);
          localStorage.setItem(storageKey,JSON.stringify([...saved,{key,artwork}].slice(-40)));
        }catch(_){}
      }
      return artwork;
    });
  }

  function completeTitleSynopsis(value){
    const description=String(value||'').replace(/<[^>]*>/g,' ').replace(/&hellip;|&#8230;|&#x2026;/gi,'…').trim();
    return description.length>=20&&!/^(?:no (?:description|overview|synopsis|summary)(?: is)? available|description unavailable|sign in to watch|subscribe to watch|watch now on)\b/i.test(description)
      &&!/(?:\.{3}|…)\s*$/.test(description)&&!/^(?:genre|release date|runtime|cast|rating|seasons?)\s*:/i.test(description)
      &&!(/\b(?:premieres?|season\s+\d+|episode\s+\d+|(?:new|current|upcoming|latest|final)\s+(?:season|episode))\b/i.test(description))
      &&!(/\b(?:watch|stream)\s+(?:full\s+)?episodes?\s+on\b/i.test(description));
  }
  const titleDetailsCache=new Map();
  const TITLE_DETAILS_STORAGE_KEY="watchlog_verified_title_details_v1";
  function readStoredTitleDetails(){
    try{
      const rows=JSON.parse(localStorage.getItem(TITLE_DETAILS_STORAGE_KEY)||"[]");
      return Array.isArray(rows)?rows.filter(row=>row&&typeof row.key==="string"&&Number.isFinite(row.expiresAt)&&row.expiresAt>Date.now()).slice(-60):[];
    }catch(_){return [];}
  }
  function storeTitleDetails(key,details){
    try{
      const rows=readStoredTitleDetails().filter(row=>row.key!==key);
      rows.push({key,expiresAt:Date.now()+METADATA_CACHE_TTL_MS,details});
      localStorage.setItem(TITLE_DETAILS_STORAGE_KEY,JSON.stringify(rows.slice(-60)));
    }catch(_){/* A private/full browser still keeps the in-memory cache. */}
  }
  async function fetchOfficialTitleDetails(item){
    const format=item.type||item.format;
    const payload={title:item.title,type:format==="Anime"?"Series":format,imdbId:item.imdbId||(item.source==="imdb"?item.externalId:""),tvmazeShowId:item.tvmazeShowId||item.tvmazeId,year:item.releaseYear||item.year,source:item.source,externalId:item.externalId,platform:item.platform||"",officialUrl:item.officialUrl||item.officialSite||"",country:typeof releaseViewingCountry==="function"?releaseViewingCountry()||"GB":"GB"};
    const key="watch-service-v4-programme:"+JSON.stringify(payload);
    const seriesFallback=async()=>{
      if(payload.type!=="Series"||typeof fetchOfficialTrackerArtwork!=="function")return null;
      try{
        const fallback=(await fetchOfficialTrackerArtwork({...item,imdbId:payload.imdbId,tvmazeShowId:payload.tvmazeShowId,releaseYear:payload.year}))?.details;
        if(!completeTitleSynopsis(fallback?.description))return null;
        return {...fallback,synopsisVersion:7,synopsisScope:"series",descriptionSource:"TVMaze",state:"ready"};
      }catch(_){return null;}
    };
    return cachedMetadataRequest(titleDetailsCache,key,async()=>{
      try{
        const permitted=source=>["TVMaze","IMDb","Apple TV","CBS","Paramount+","NBC","ABC","FOX","FX","HBO","Max","Disney+","Disney","Hulu","Netflix","Prime Video","Peacock","STARZ","Showtime","AMC","AMC+","The CW","PBS","BBC","ITV","ITVX","Channel 4","Sky","NOW","Crunchyroll","A&E","Freeform","Adult Swim","USA Network","BET","Warner Bros.","Universal","Paramount Pictures","Sony Pictures","20th Century Studios","Marvel","Lionsgate","Focus Features","Discovery+","TNT","TBS","Paramount Global Content","Paramount Press Express","Netflix Media Center","TMDb","JustWatch","Harry Potter","Star Wars","Lucasfilm","MGM","Amazon MGM Studios","Searchlight Pictures","Rakuten TV","Sky Store"].includes(String(source||""));
        const scope=payload.type==="Series"?"series":"film";
        const rejectedSource=details=>["source","descriptionSource","ratingSource"].some(field=>details[field]&&!permitted(details[field]));
        const current=details=>details.synopsisVersion===7&&details.synopsisScope===scope;
        const mismatched=details=>Boolean(payload.imdbId&&details.imdbId&&payload.imdbId!==details.imdbId)||
          Boolean(payload.tvmazeShowId&&details.tvmazeId&&String(payload.tvmazeShowId)!==String(details.tvmazeId))||
          Boolean(payload.year&&details.year&&String(payload.year)!==String(details.year)&&
            (scope==="film"||!payload.imdbId||payload.imdbId!==details.imdbId));
        let stored=readStoredTitleDetails().find(row=>row.key===key)?.details;
        if(stored&&(!completeTitleSynopsis(stored.description)||stored.state!=="ready"||!current(stored)||mismatched(stored)||rejectedSource(stored)))stored=null;
        const response=stored?{details:stored}:await pinApi("catalog_details",payload);
        // Revalidate persisted public metadata with the same identity and
        // whole-title rules as a fresh gateway response.
        const details=response.details||{},rejected=rejectedSource(details);
        if(mismatched(details)){titleDetailsCache.delete(key);const fallback=await seriesFallback();if(fallback){storeTitleDetails(key,fallback);return fallback;}return {state:"unmatched",sources:[]};}
        if(!rejected&&completeTitleSynopsis(details.description)&&current(details)){
          if(!stored)storeTitleDetails(key,details);
          return details;
        }
        titleDetailsCache.delete(key);
        if(!rejected&&details.sources?.length){
          const fallback=await seriesFallback();
          if(fallback){
            const combined={...fallback,premiered:fallback.premiered||details.premiered||"",status:fallback.status||details.status||""};
            storeTitleDetails(key,combined);return combined;
          }
          return {...details,description:"",descriptionSource:"",state:"partial"};
        }
      }catch(_) {titleDetailsCache.delete(key);}
      const fallback=await seriesFallback();
      if(fallback){storeTitleDetails(key,fallback);return fallback;}
      // Leave unavailable lookups retryable rather than caching empty details.
      return {state:"unavailable",sources:[],imdbUrl:/^tt\d+$/.test(payload.imdbId||"")?`https://www.imdb.com/title/${payload.imdbId}/`:""};
    });
  }
  function titleDetailsSourceLinks(details){
    const sources=[...(details.sources||[])];
    if(details.imdbUrl&&!sources.some(row=>row.url===details.imdbUrl))sources.push({name:"View on IMDb",url:details.imdbUrl});
    return sources.flatMap(row=>{
      try{const url=new URL(row.url);if(url.protocol!=="https:"||!['www.tvmaze.com','tvmaze.com','www.imdb.com','imdb.com','itunes.apple.com','tv.apple.com','www.cbs.com','cbs.com','www.paramountplus.com','www.nbc.com','www.abc.com','www.fox.com','www.fxnetworks.com','www.hbo.com','www.max.com','www.disneyplus.com','www.disney.com','www.hulu.com','www.netflix.com','www.primevideo.com','www.peacocktv.com','www.starz.com','www.showtime.com','www.amc.com','www.amcplus.com','www.thecw.com','www.pbs.org','www.bbc.co.uk','www.bbc.com','www.itv.com','www.itvx.com','www.channel4.com','www.sky.com','www.nowtv.com','www.crunchyroll.com','www.aetv.com','www.freeform.com','www.adultswim.com','www.usanetwork.com','www.bet.com','www.warnerbros.com','www.universalpictures.com','www.paramountpictures.com','www.sonypictures.com','www.20thcenturystudios.com','www.marvel.com','www.lionsgate.com','www.focusfeatures.com','www.discoveryplus.com','www.tntdrama.com','www.tbs.com','www.paramountglobalcontent.com','paramountglobalcontent.com','www.paramountpressexpress.com','paramountpressexpress.com','media.netflix.com','www.themoviedb.org','www.justwatch.com','www.harrypotter.com','harrypotter.com','movies.disney.com','www.starwars.com','starwars.com','www.lucasfilm.com','lucasfilm.com','www.mgm.com','mgm.com','www.amazonmgmstudios.com','amazonmgmstudios.com','www.searchlightpictures.com','searchlightpictures.com','www.intl.paramountplus.com','intl.paramountplus.com','watch.amazon.co.uk','www.amazon.co.uk','amazon.co.uk','www.rakuten.tv','rakuten.tv','www.skystore.com','skystore.com'].includes(url.hostname))return [];return [`<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(row.name)}</a>`];}catch{return [];}
    }).join(" · ");
  }

  function tvMazeShowMatchesSelection(show,title,{imdbId="",year=""}={}){
    if(!show?.name)return false;
    const candidateImdbId=String(show?.externals?.imdb||"");
    if(imdbId&&candidateImdbId&&candidateImdbId===String(imdbId))return true;
    const exactTitle=normalizeTitle(show.name)===normalizeTitle(title);
    if(!exactTitle)return false;
    const candidateYear=String(show?.premiered?.slice?.(0,4)||show?.premiereYear||"");
    if(year&&candidateYear&&candidateYear!==String(year))return false;
    // Permit repairing an old mismatched IMDb link only if the selected
    // TVMaze entry independently agrees on both the exact name and year.
    if(imdbId&&candidateImdbId&&candidateImdbId!==String(imdbId))
      return Boolean(year&&candidateYear&&candidateYear===String(year));
    return true;
  }

  async function fetchTVMazeSeasonSnapshot(showId,fallbackShow={}){
    const [seasonResult,showResult,episodeResult]=await Promise.allSettled([
      fetchJSONWithTimeout(`https://api.tvmaze.com/shows/${encodeURIComponent(showId)}/seasons`,{credentials:"omit"}),
      fetchJSONWithTimeout(`https://api.tvmaze.com/shows/${encodeURIComponent(showId)}?embed=nextepisode`,{credentials:"omit"}),
      fetchJSONWithTimeout(`https://api.tvmaze.com/shows/${encodeURIComponent(showId)}/episodes`,{credentials:"omit"})
    ]);
    const seasonsRaw=seasonResult.status==="fulfilled"&&Array.isArray(seasonResult.value)?seasonResult.value:[];
    let show=showResult.status==="fulfilled"?showResult.value:fallbackShow;
    let episodes=episodeResult.status==="fulfilled"&&Array.isArray(episodeResult.value)?episodeResult.value:[];
    const seasonAvailable=seasonResult.status==="fulfilled",showAvailable=showResult.status==="fulfilled";
    // TVMaze supports embedding its full episode list. Retry that verified
    // endpoint if the separate episode request failed or came back empty.
    if(!episodes.length){
      try{
        const embedded=await fetchJSONWithTimeout(`https://api.tvmaze.com/shows/${encodeURIComponent(showId)}?embed=episodes`,{credentials:"omit"},25000);
        if(String(embedded?.id)===String(showId)){
          if(!showAvailable&&embedded.name)show=embedded;
          if(Array.isArray(embedded?._embedded?.episodes)&&embedded._embedded.episodes.length)episodes=embedded._embedded.episodes;
        }
      }catch(error){console.warn("TVMaze embedded episode fallback unavailable",error);}
    }
    const started=Boolean(show?.premiered&&new Date(`${show.premiered}T00:00:00Z`).getTime()<Date.now());
    const episodeAvailable=episodes.length>0||(episodeResult.status==="fulfilled"&&Array.isArray(episodeResult.value)&&!started);
    return {
      tvAvailable:seasonAvailable||showAvailable||episodeAvailable,
      episodeScheduleAvailable:episodeAvailable,show,
      schedule:analyzeTVSchedule(seasonsRaw,episodes,show,Date.now())
    };
  }

  function tvMazeSeasonResult(resolvedShowId,show,schedule,{imdbId="",tvAvailable=false,episodeScheduleAvailable=false}={}){
    const ended=tvAvailable&&String(show?.status||"").toLowerCase()==="ended"&&!schedule.nextEpisode;
    const upcoming=!ended&&schedule.upcomingSeason?{
      number:Number(schedule.upcomingSeason.number),
      premiereDate:schedule.upcomingSeason.premiereDate||schedule.nextEpisode?.airdate||null,
      timeConfirmed:Boolean(schedule.nextEpisode?.airstamp&&Number(schedule.nextEpisode.season)===Number(schedule.upcomingSeason.number)),
      source:"TVMaze",
      raw:schedule.upcomingSeason
    }:null;
    return {
      highest:schedule.highest,latestAired:schedule.latestAired,currentEpisode:schedule.currentEpisode,
      latestEpisodeDate:episodeReleaseTimestamp(schedule.currentEpisodeRow),latestEpisodeTimeConfirmed:Boolean(schedule.currentEpisodeRow?.airstamp),
      genres:Array.isArray(show?.genres)?show.genres:[],runtime:Number(show?.averageRuntime||show?.runtime)||null,
      seriesReleaseDate:show?.premiered||"",
      completedSeasons:schedule.completedSeasons,upcoming,nextEpisode:schedule.nextEpisode,
      nextEpisodeTimeConfirmed:Boolean(schedule.nextEpisode?.airstamp),nextSeasonTimeConfirmed:upcoming?.timeConfirmed===true,
      airing:schedule.airing,episodeImages:officialEpisodeImageMap(schedule.episodes,show?.image),episodeImagesSource:"TVMaze",seasonImages:officialSeasonImageMap(schedule.seasons),seasonImagesSource:"TVMaze",
      scheduledEpisodeReleases:schedule.episodes.filter(ep=>episodeAirTime(ep)>Date.now()-86400000).map(ep=>({season:ep.season,number:ep.number,raw:episodeReleaseTimestamp(ep),...(ep.name?{title:ep.name}:{}),...(ep.airstamp?{releaseTimeConfirmed:true}:{})})),
      recurringWeeklySchedule:ended?null:weeklyReleasePattern(schedule.episodes.map(ep=>({season:ep.season,number:ep.number,raw:episodeReleaseTimestamp(ep),...(ep.name?{title:ep.name}:{}),...(ep.airstamp?{releaseTimeConfirmed:true}:{})})),show?.schedule?.days),
      episodeCounts:schedule.episodeCounts,airedEpisodeCounts:schedule.airedEpisodeCounts,releasedEpisodes:schedule.releasedEpisodes,known:new Set(schedule.known),
      sources:tvAvailable?["TVMaze"]:[],broadcastPlatform:show?.webChannel?.name||show?.network?.name||"",tvAvailable,episodeScheduleAvailable,resolvedShowId,
      imdbId:String(imdbId||show?.externals?.imdb||""),imdbConfirmed:false,show,ended,seriesStatus:String(show?.status||""),provisional:true
    };
  }

  async function verifiedSeasonData(showId,title,{imdbId="",year="",platform="",onProgress=null}={}){
    let resolvedShowId=String(showId||""),tvAvailable=false,episodeScheduleAvailable=false,show={},schedule=analyzeTVSchedule([],[],{},Date.now());
    const suppliedShowId=Boolean(resolvedShowId);
    if(!resolvedShowId){
      try{const match=await exactTVMazeShow(title,{imdbId,year,platform});if(match){resolvedShowId=String(match.id||"");show=match;}}catch(_){}
    }
    if(resolvedShowId){
      try{
        let snapshot=await fetchTVMazeSeasonSnapshot(resolvedShowId,show);
        if(suppliedShowId&&!tvMazeShowMatchesSelection(snapshot.show,title,{imdbId,year})){
          const match=await exactTVMazeShow(title,{imdbId,year,platform});
          if(!match||!tvMazeShowMatchesSelection(match,title,{imdbId,year})){
            snapshot=null;resolvedShowId="";
          }else if(String(match.id)!==resolvedShowId){
            resolvedShowId=String(match.id);
            snapshot=await fetchTVMazeSeasonSnapshot(resolvedShowId,match);
          }else snapshot={...snapshot,show:{...snapshot.show,...match,_embedded:snapshot.show?._embedded||match?._embedded}};
        }
        if(snapshot&&!tvMazeShowMatchesSelection(snapshot.show,title,{imdbId,year})){snapshot=null;resolvedShowId="";}
        if(snapshot){({tvAvailable,episodeScheduleAvailable,show,schedule}=snapshot);}
      }catch(e){console.warn("TVMaze episode verification unavailable",e);}
    }

    const tvHighest=schedule.highest,tvLatestAired=schedule.latestAired;
    const tvImdbId=String(show?.externals?.imdb||"");
    const expectedImdbId=String(imdbId||tvImdbId||"");
    if(tvAvailable&&typeof onProgress==="function"){
      try{onProgress(tvMazeSeasonResult(resolvedShowId,show,schedule,{imdbId:expectedImdbId,tvAvailable,episodeScheduleAvailable}));}
      catch(e){console.warn("TVMaze preview could not be displayed",e);}
    }
    const tvImdbIdentityConfirmed=Boolean(imdbId&&tvImdbId&&String(imdbId)===tvImdbId);
    const imdbPromise=tvImdbIdentityConfirmed
      ? Promise.resolve({available:true,confirmed:true,imdbId:expectedImdbId,match:null})
      : imdbSeriesCrossCheck(title,{imdbId:expectedImdbId,year:year||show?.premiered?.slice?.(0,4)||""}).catch(e=>{console.warn("IMDb series cross-check unavailable",e);return{available:false,confirmed:null,imdbId:expectedImdbId,match:null};});
    const imdb=await imdbPromise;

    const tvEnded=tvAvailable&&String(show?.status||"").toLowerCase()==="ended"&&!schedule.nextEpisode;
    const highest=tvHighest||null;
    const latestAired=tvAvailable?tvLatestAired:null;
    const currentEpisode=tvAvailable?schedule.currentEpisode:null;
    const known=new Set([...schedule.known].filter(n=>!tvEnded||!tvHighest||Number(n)<=tvHighest));
    let upcoming=!tvEnded&&schedule.upcomingSeason?{number:Number(schedule.upcomingSeason.number),premiereDate:schedule.upcomingSeason.premiereDate||schedule.nextEpisode?.airdate||null,timeConfirmed:Boolean(schedule.nextEpisode?.airstamp&&Number(schedule.nextEpisode.season)===Number(schedule.upcomingSeason.number)),source:"TVMaze",raw:schedule.upcomingSeason}:null;
    if(upcoming&&latestAired!==null&&upcoming.number<=latestAired)upcoming=null;
    if(upcoming){
      const endpointCheck=await imdbVerify(title,upcoming.number,upcoming.premiereDate||"");
      if(endpointCheck?.confirmed===false)upcoming=null;
      if(endpointCheck?.confirmed===true&&Number.isFinite(Number(endpointCheck.seasonNumber))&&Number(endpointCheck.seasonNumber)!==upcoming?.number)upcoming=null;
    }
    const sources=[];
    if(imdb?.confirmed===true)sources.push("IMDb");
    if(tvAvailable)sources.push("TVMaze");
    const resolvedImdbId=imdb?.imdbId||expectedImdbId||"";
    return {
      highest,latestAired,currentEpisode,latestEpisodeDate:episodeReleaseTimestamp(schedule.currentEpisodeRow),latestEpisodeTimeConfirmed:Boolean(schedule.currentEpisodeRow?.airstamp),
      genres:Array.isArray(show?.genres)?show.genres:[],runtime:Number(show?.averageRuntime||show?.runtime)||null,
      seriesReleaseDate:show?.premiered||"",completedSeasons:schedule.completedSeasons,upcoming,nextEpisode:schedule.nextEpisode,
      nextEpisodeTimeConfirmed:Boolean(schedule.nextEpisode?.airstamp),nextSeasonTimeConfirmed:upcoming?.timeConfirmed===true,
      airing:schedule.airing,episodeImages:officialEpisodeImageMap(schedule.episodes,show?.image),episodeImagesSource:"TVMaze",seasonImages:officialSeasonImageMap(schedule.seasons),seasonImagesSource:"TVMaze",
      scheduledEpisodeReleases:schedule.episodes.filter(ep=>episodeAirTime(ep)>Date.now()-86400000).map(ep=>({season:ep.season,number:ep.number,raw:episodeReleaseTimestamp(ep),...(ep.name?{title:ep.name}:{}),...(ep.airstamp?{releaseTimeConfirmed:true}:{})})),
      recurringWeeklySchedule:tvEnded?null:weeklyReleasePattern(schedule.episodes.map(ep=>({season:ep.season,number:ep.number,raw:episodeReleaseTimestamp(ep),...(ep.name?{title:ep.name}:{}),...(ep.airstamp?{releaseTimeConfirmed:true}:{})})),show?.schedule?.days),
      episodeCounts:schedule.episodeCounts,airedEpisodeCounts:schedule.airedEpisodeCounts,releasedEpisodes:schedule.releasedEpisodes,known,sources,broadcastPlatform:show?.webChannel?.name||show?.network?.name||"",tvAvailable,episodeScheduleAvailable,
      resolvedShowId,imdbId:resolvedImdbId,imdbConfirmed:imdb?.confirmed===true,show,ended:tvEnded,seriesStatus:String(show?.status||""),provisional:false
    };
  }

  let episodeCountsForForm={},releasedEpisodesForForm={};
  function refreshEpisodeOptions(requestedEpisode=$("cur-ep").value){
    const season=Number($("cur-season").value||0),available=season?(releasedEpisodesForForm[season]||[]):[];
    const episodeInput=$("cur-ep"),requested=Number(requestedEpisode)||0;
    episodeInput.innerHTML='<option value="0">0 — None watched</option>'+available.map(n=>`<option value="${n}">Episode ${n}</option>`).join("");
    episodeInput.value=String(available.includes(requested)?requested:0);
    episodeInput.disabled=available.length===0;
  }

  function configureProgressOptions(result,progress={season:$("cur-season").value,episode:$("cur-ep").value}){
    const verifiedEpisodes=result?.episodeScheduleAvailable===true;
    episodeCountsForForm=result?.airedEpisodeCounts||{};
    const releases=result?.releasedEpisodes;
    releasedEpisodesForForm=normalizeReleasedEpisodeMap(releases&&Object.keys(releases).length?releases:Object.fromEntries(Object.entries(episodeCountsForForm).map(([season,count])=>[season,Array.from({length:Math.max(0,Number(count)||0)},(_,i)=>i+1)])));
    // Retain saved progress while an older record's episode schedule is loading.
    const savedSeason=Number(progress.season)||0,savedEpisode=Number(progress.episode)||0;
    if(!verifiedEpisodes&&savedSeason>0&&savedEpisode>0&&!releasedEpisodesForForm[savedSeason]?.length)releasedEpisodesForForm[savedSeason]=[savedEpisode];
    const highest=Number(result?.highest||0);
    const seasons=Object.keys(releasedEpisodesForForm).map(Number).filter(n=>n>0&&releasedEpisodesForForm[n].length).sort((a,b)=>a-b);
    const latestReleased=Math.max(0,...seasons);
    const fullyReleased=verifiedEpisodes?Math.min(latestReleased,Math.max(0,Number(result?.completedSeasons||0))):highest;
    const seasonSelect=$("cur-season");
    seasonSelect.innerHTML='<option value="0">0 — Not started</option>'+seasons.map(n=>`<option value="${n}">Season ${n}</option>`).join("");
    seasonSelect.value=String(seasons.includes(savedSeason)?savedSeason:0);
    if(verifiedEpisodes){
      $("watched-seasons").max=String(fullyReleased);
    }else if(highest){
      $("watched-seasons").max=String(highest);
    }else{
      $("watched-seasons").removeAttribute("max");
    }
    refreshEpisodeOptions(savedEpisode);
    if(!progressVerifyNote)return;
    if(result?.airing){
      const a=result.airing,next=a.nextEpisode;
      progressVerifyNote.textContent=`Season ${a.season} is airing • Episodes 1–${a.latestEpisode||0} available${next?` • Next is E${next.number}`:""}. Your watched progress remains editable.`;
    }else if(result?.latestAired){
      const count=result.episodeCounts?.[result.latestAired]||result.currentEpisode||0;
      progressVerifyNote.textContent=`Latest released season: ${result.latestAired}${count?` • ${count} known episodes`:""}. Your watched progress remains editable.`;
    }else if(result?.upcoming){
      progressVerifyNote.textContent=`No episodes have been released yet. Keep Current Season and Episode at 0 until Season ${result.upcoming.number} begins.`;
    }else progressVerifyNote.textContent="Choose a show to load its released seasons and episodes. New shows start at 0 watched.";
  }

  function clearAiringFields(){
    airingSection.style.display="none";
    $("airing-season").value="";$("latest-episode").value="";$("latest-episode-num").value="";$("latest-episode-title").value="";
    $("next-episode").value="";$("next-episode-num").value="";$("next-episode-title").value="";$("next-episode-date").value="";
  }

  function updateAiringFields(result){
    const airing=result?.airing;
    if(!airing){clearAiringFields();return;}
    airingSection.style.display="flex";
    const latestNumber=airing.latestEpisode||"";
    $("airing-season").value=String(airing.season||"");
    $("latest-episode-num").value=String(latestNumber);
    $("latest-episode-title").value=airing.latestEpisodeTitle||"";
    $("latest-episode").value=latestNumber?`Episode ${latestNumber}${airing.latestEpisodeTitle?` • ${airing.latestEpisodeTitle}`:""}`:"None released yet";
    const next=airing.nextEpisode;
    $("next-episode-num").value=next?.number?String(next.number):"";
    $("next-episode-title").value=next?.name||"";
    $("next-episode").value=next?.number?`Episode ${next.number}${next.name?` • ${next.name}`:""}`:"Date TBA";
    setReleaseInput($("next-episode-date"),catalogueReleaseItem(result),episodeReleaseTimestamp(next),{kind:"episode",season:next?.season,number:next?.number,releaseTimeConfirmed:Boolean(next?.airstamp)});
    if(result?.provisional){airingNote.textContent="TVMaze episode schedule loaded. Cross-checking the remaining sources…";return;}
    const checked=result.imdbConfirmed?"Matched to IMDb; ":"";
    airingNote.textContent=`${checked}episode dates and season information checked with TVMaze.`;
  }

  function updateSeasonVerifyNote(result){
    if(!seasonVerifyNote)return;
    if(result?.provisional){
      const date=result.upcoming?.premiereDate?` Premiere: ${formatLocalDate(result.upcoming.premiereDate)}.`:"";
      seasonVerifyNote.textContent=result.upcoming
        ? `TVMaze confirms Season ${result.upcoming.number}.${date} Cross-checking IMDb…`
        : "TVMaze schedule loaded. Cross-checking IMDb…";
      return;
    }
    const checked=result?.imdbConfirmed?"IMDb identity matched. ":"";
    if(result?.upcoming){
      const date=result.upcoming.premiereDate?` Premiere: ${formatLocalDate(result.upcoming.premiereDate)}.`:" Premiere date has not been announced.";
      seasonVerifyNote.textContent=`${checked}Season ${result.upcoming.number} is announced.${date}`;
    }else seasonVerifyNote.textContent=`${checked}No later season announcement was confirmed by the available sources.`;
  }

  function applySeasonDataResult(r,{preserveProgress=false,remember=false}={}){
    const previous=typeof mediaItems==='undefined'?null:mediaItems.find(item=>String(item.id)===String($("item-id")?.value||""));
    const previousReleases=normalizeReleasedEpisodeMap(previous?.releasedEpisodes||{}),incomingReleases=normalizeReleasedEpisodeMap(r.releasedEpisodes||{});
    if(preserveProgress&&r.episodeScheduleAvailable&&Object.entries(previousReleases).some(([season,episodes])=>episodes.some(episode=>!incomingReleases[season]?.includes(episode))))return null;
    if(r.resolvedShowId)$("tvmaze-id").value=r.resolvedShowId;
    if(r.imdbId)$("imdb-id").value=r.imdbId;
    updateSeasonVerifyNote(r);
    $("total-seasons").value=r.highest??"";
    let season=Number($("cur-season").value)||0,episode=Number($("cur-ep").value)||0;
    if(!preserveProgress){
      const hasReleasedSeason=Boolean(r.airing?.season||r.latestAired);
      season=0;episode=0;
      $("watched-seasons").value="0";
      if(!hasReleasedSeason&&r.upcoming)$("status").value="Planned";
    }else if(r.episodeScheduleAvailable){
      const completedMax=Math.max(0,Number(r.completedSeasons||0)),latestMax=Math.max(0,Number(r.latestAired||0));
      const savedWatched=Math.max(0,Number($("watched-seasons").value||0));
      const correctedWatched=Math.min(savedWatched,completedMax);
      if(savedWatched!==correctedWatched)$("watched-seasons").value=String(correctedWatched);
      let savedSeason=season;
      if(savedSeason>latestMax){
        season=0;episode=0;
      }else{
        const released=(r.releasedEpisodes?.[savedSeason]||Array.from({length:Math.max(0,Number(r.airedEpisodeCounts?.[savedSeason]||0))},(_,i)=>i+1)),requested=Number($("cur-ep").value||0);
        episode=Math.max(0,...released.filter(episode=>episode<=requested));
      }
    }
    configureProgressOptions(r,{season,episode});
    updateAiringFields(r);
    if(!r.upcoming){
      $("next-season-num").value="";$("next-season-date").value="";
      if(remember)rememberEditorVerification("Series",r);
      return r;
    }
    $("next-season-num").value=String(r.upcoming.number);
    const seasonRaw=r.nextEpisode&&Number(r.nextEpisode.season)===r.upcoming.number?episodeReleaseTimestamp(r.nextEpisode):(r.upcoming.premiereDate||"");
    setReleaseInput($("next-season-date"),catalogueReleaseItem(r),seasonRaw,{kind:"season",season:r.upcoming.number,number:r.upcoming.number,releaseTimeConfirmed:r.nextSeasonTimeConfirmed===true});
    if(remember)rememberEditorVerification("Series",r);
    return r;
  }

  async function fillSeasonData(showId,title,{preserveProgress=false,imdbId="",year="",platform="",shouldApply=()=>true}={}){
    const canApply=typeof shouldApply==="function"?shouldApply:()=>true;
    if(!preserveProgress&&canApply()){
      $("watched-seasons").value="0";
      configureProgressOptions({}, {season:0,episode:0});
    }
    let pending=null;
    const promise=verifiedSeasonData(showId,title,{
      imdbId,year,platform,
      onProgress:preview=>{
        if(pending){pending.resolvedShowId=String(preview.resolvedShowId||"");pending.resolvedImdbId=String(preview.imdbId||"");}
        if(!canApply())return;
        if(preview.episodeScheduleAvailable===true||!preserveProgress)
          applySeasonDataResult(preview,{preserveProgress:true,remember:false});
      }
    });
    pending={type:"Series",title:normalizeTitle(title),imdbId:String(imdbId||""),showId:String(showId||""),resolvedImdbId:"",resolvedShowId:"",year:String(year||""),platform:normalizeTitle(platform),promise};
    editorVerificationInFlight=pending;
    try{
      const result=await promise;
      pending.resolvedShowId=String(result.resolvedShowId||pending.resolvedShowId||"");pending.resolvedImdbId=String(result.imdbId||pending.resolvedImdbId||"");
      // An outage or mismatched provider must not reset the editor's existing
      // season selection and saved watch progress.
      if(canApply()&&(result.episodeScheduleAvailable===true||!preserveProgress))
        applySeasonDataResult(result,{preserveProgress:true,remember:true});
      return result;
    }finally{
      if(editorVerificationInFlight===pending)editorVerificationInFlight=null;
    }
  }

  async function exactTVMazeShow(title,{imdbId="",year="",platform=""}={}){
    try{
      // Resolve the selected IMDb title directly before searching names.
      // This is safer for remakes, international titles and franchise variants.
      if(/^tt\d{5,12}$/.test(String(imdbId||""))){
        try{
          const identified=await fetchJSONWithTimeout(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(imdbId)}`,{credentials:"omit"});
          if(identified?.id&&tvMazeShowMatchesSelection(identified,title,{imdbId,year}))return identified;
        }catch(_){}
      }
      const rows=await searchTVMaze(title),norm=normalizeTitle(title),wantedPlatform=normalizeTitle(platform);
      let shows=(Array.isArray(rows)?rows:[]).map(item=>({id:item.tvmazeId||item.externalId,name:item.title,premiereYear:String(item.year||""),externals:{imdb:item.imdbId||""},network:item.platform?{name:item.platform}:null,webChannel:null,status:item.status||"",updated:item.updated||0}));
      if(imdbId){
        const exact=shows.find(show=>String(show?.externals?.imdb||"")===String(imdbId));
        if(exact)return exact;
        const titleAndYear=shows.filter(show=>year&&normalizeTitle(show.name)===norm&&show.premiereYear===String(year));
        if(titleAndYear.length===1)return titleAndYear[0];
        shows=shows.filter(show=>!show?.externals?.imdb);
        if(!shows.length)return null;
      }
      // Refuse fuzzy matches for metadata identity. Partial franchise matches
      // are search suggestions, not safe sources for episode/watched data.
      shows=shows.filter(show=>normalizeTitle(show.name||"")===norm&&(!year||!show.premiereYear||show.premiereYear===String(year)));
      if(!shows.length)return null;
      const candidates=shows.map(show=>{
        const candidateTitle=normalizeTitle(show.name||""),candidateImdb=String(show?.externals?.imdb||""),candidateYear=show.premiereYear;
        const candidatePlatform=normalizeTitle(show.network?.name||show.webChannel?.name||"");
        let score=0;
        if(candidateTitle===norm)score+=2400;else if(candidateTitle.includes(norm)||norm.includes(candidateTitle))score+=1100;
        const wantedTokens=titleTokens(title),got=new Set(titleTokens(show.name||""));score+=wantedTokens.filter(token=>got.has(token)).length*140;
        if(imdbId&&candidateImdb===imdbId)score+=10000;else if(imdbId&&candidateImdb&&candidateImdb!==imdbId)score-=2200;
        if(year&&candidateYear===String(year))score+=900;else if(year&&candidateYear&&candidateYear!==String(year))score-=250;
        if(wantedPlatform&&candidatePlatform===wantedPlatform)score+=900;else if(wantedPlatform&&candidatePlatform&&(candidatePlatform.includes(wantedPlatform)||wantedPlatform.includes(candidatePlatform)))score+=500;
        if(String(show.status||"").toLowerCase()==="running")score+=220;
        if(show.updated&&Date.now()/1000-Number(show.updated)<366*24*60*60)score+=90;
        return{show,score};
      }).sort((a,b)=>b.score-a.score);
      if(candidates.length>1&&candidates[0].score===candidates[1].score)return null;
      return candidates[0]?.score>=2400?candidates[0].show:null;
    }catch(_){return null;}
  }
  $("cur-season").addEventListener("change",()=>refreshEpisodeOptions(0));
  function isWeakFilmRecord(item){
    if(item?.type!=="Film")return false;
    const genericPlatform=["","film","movie"].includes(normalizeTitle(item.platform||""));
    return genericPlatform&&!item.imdbId&&!item.filmReleaseDate&&!item.releaseYear;
  }
  function migratePlannedStatuses(items){
    let changed=false;
    const rows=(Array.isArray(items)?items:[]).map(item=>{
      if(!item)return item;
      let row=item;
      if(row.status==="Saved"){
        row={...row,status:"Planned"};changed=true;
      }
      if(row.type!=="Film"&&(row.tvmazeShowId||row.imdbId)){
        const verifiedNext=Number(row.nextSeasonNum||0),premiereTime=row.nextSeasonDate?new Date(row.nextSeasonDate).getTime():0;
        const futureSeason=verifiedNext>0&&((Number.isFinite(premiereTime)&&premiereTime>Date.now())||(!premiereTime&&verifiedNext>Math.max(Number(row.curSeason||0),Number(row.airingSeason||0))));
        if(futureSeason&&Number(row.watchedSeasons||0)>=verifiedNext){
          const watchedSeasons=Math.max(0,verifiedNext-1);
          const repair={...row,watchedSeasons};
          if(Number(row.curSeason||0)>=verifiedNext){
            const curSeason=Math.min(watchedSeasons,verifiedNext-1);
            repair.curSeason=curSeason;
            repair.curEp=curSeason?Number(row.airedEpisodeCounts?.[curSeason]||row.episodeCounts?.[curSeason]||0):0;
          }
          row=repair;changed=true;
        }
        const storedTotal=Number(row.totalSeasons||0);
        const progressFloor=Math.max(Number(row.watchedSeasons||0),Number(row.curSeason||0),Number(row.airingSeason||0));
        if(verifiedNext>=progressFloor&&verifiedNext>0&&storedTotal>verifiedNext+1){
          row={...row,totalSeasons:Math.max(verifiedNext,progressFloor)};changed=true;
        }
      }
      const seasonTotal=knownSeasonTotal(row);
      if(row.type!=="Film"&&seasonTotal>Number(row.totalSeasons||0)){
        row={...row,totalSeasons:seasonTotal};changed=true;
      }
      if(row.autoPlanned){
        const restoredStatus=row.statusBeforeUpcoming==="Saved"?"Planned":(row.statusBeforeUpcoming||"Planned");
        row={...row,status:restoredStatus};delete row.autoPlanned;delete row.statusBeforeUpcoming;changed=true;
      }
      if(row.upcomingStatusOverride){
        row={...row};delete row.upcomingStatusOverride;changed=true;
      }
      return row;
    });
    return{rows,changed};
  }
  function cleanShadowTitleEntries(items){
    // Missing provider metadata does not make an explicitly saved film a
    // duplicate of its television adaptation.
    return Array.isArray(items)?items:[];
  }

  function normalizeTitle(value){
    return String(value||"")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu,"")
      .replace(/&/g," and ")
      .replace(/[^\p{L}\p{N}]+/gu," ")
      .trim();
  }

  function canonicalRecordJSON(value){
    const normalize=input=>{
      if(Array.isArray(input))return input.map(normalize);
      if(input&&typeof input==="object")return Object.keys(input).sort().reduce((result,key)=>{if(input[key]!==undefined)result[key]=normalize(input[key]);return result;},{});
      return input;
    };
    return JSON.stringify(normalize(value));
  }

  function sameRecordWithoutUpdateTime(a,b){
    if(!a||!b)return false;
    const left={...a},right={...b};delete left.updatedAt;delete right.updatedAt;
    return canonicalRecordJSON(left)===canonicalRecordJSON(right);
  }

  function mediaIdentityKind(item){
    const type=String(item?.type||"Series").toLowerCase();
    if(type==="film")return"film";
    if(type==="game")return"game";
    return"series";
  }

  function identityReleaseYear(item){
    const explicit=String(item?.releaseYear||"").match(/\b(19|20)\d{2}\b/)?.[0];
    return explicit||String(item?.filmReleaseDate||"").match(/^(19|20)\d{2}/)?.[0]||"";
  }

  function itemsAreDuplicate(a,b){
    if(!a?.title||!b?.title||mediaIdentityKind(a)!==mediaIdentityKind(b))return false;
    const aImdb=String(a.imdbId||"").trim().toLowerCase(),bImdb=String(b.imdbId||"").trim().toLowerCase();
    if(aImdb&&bImdb&&aImdb===bImdb)return true;
    if(mediaIdentityKind(a)==="series"){
      const aMaze=String(a.tvmazeShowId||"").trim(),bMaze=String(b.tvmazeShowId||"").trim();
      if(aMaze&&bMaze&&aMaze===bMaze)return true;
      if(aImdb&&bImdb||aMaze&&bMaze)return false;
    }
    if(aImdb&&bImdb)return false;
    const providerPairs=["tvdbId","traktId"].map(key=>[String(a[key]||""),String(b[key]||"")]).filter(([left,right])=>left&&right);
    if(providerPairs.some(([left,right])=>left!==right))return false;
    if(providerPairs.length)return true;
    if(normalizeTitle(a.title)!==normalizeTitle(b.title))return false;
    const aYear=identityReleaseYear(a),bYear=identityReleaseYear(b);
    if(aYear&&bYear&&aYear!==bYear)return false;
    return true;
  }

  function findTrackedDuplicate(candidate,items=mediaItems,ignoreId=""){
    return (Array.isArray(items)?items:[]).find(item=>String(item.id)!==String(ignoreId||"")&&itemsAreDuplicate(candidate,item))||null;
  }

  function mergeEpisodeCountMaps(a,b){
    const merged={...positiveEpisodeMap(a),...positiveEpisodeMap(b)};
    for(const [season,count] of Object.entries(positiveEpisodeMap(a)))merged[season]=Math.max(Number(merged[season]||0),Number(count||0));
    for(const [season,count] of Object.entries(positiveEpisodeMap(b)))merged[season]=Math.max(Number(merged[season]||0),Number(count||0));
    return merged;
  }

  function mergeEpisodeHistories(a,b){
    const events=[...(Array.isArray(a)?a:[]),...(Array.isArray(b)?b:[])],byKey=new Map();
    for(const event of events){
      if(!event)continue;
      const key=String(event.id||`${event.kind||"mark"}:${event.season||0}:${event.episode||0}:${event.watchedAt||""}`);
      const previous=byKey.get(key);
      if(!previous||toMillis(event.watchedAt)>=toMillis(previous.watchedAt))byKey.set(key,event);
    }
    return [...byKey.values()].sort((x,y)=>toMillis(x.watchedAt)-toMillis(y.watchedAt)).slice(-500);
  }

  function duplicateRecordQuality(item){
    let score=0;
    if(item?.imdbId)score+=20;if(item?.tvmazeShowId)score+=20;if(item?.releaseYear)score+=3;
    if(item?.filmReleaseDate)score+=8;if(item?.nextEpisodeNum||item?.nextSeasonNum)score+=8;
    score+=Object.keys(positiveEpisodeMap(item?.airedEpisodeCounts)).length*2;
    score+=Math.min(8,(Array.isArray(item?.episodeHistory)?item.episodeHistory.length:0));
    return score;
  }

  function mergeDuplicateItems(a,b){
    const aTime=toMillis(a.updatedAt||a.date),bTime=toMillis(b.updatedAt||b.date),recent=aTime>=bTime?a:b;
    const primary=duplicateRecordQuality(a)>duplicateRecordQuality(b)?a:duplicateRecordQuality(b)>duplicateRecordQuality(a)?b:recent;
    const secondary=primary===a?b:a,filled=(...values)=>values.find(value=>value!==null&&value!==undefined&&String(value).trim()!=="")??"";
    const aCreated=toMillis(a.createdAt),bCreated=toMillis(b.createdAt),keeper=aCreated&&bCreated?(aCreated<=bCreated?a:b):primary;
    const metadata=toMillis(a.metadataUpdatedAt||a.serverScheduleUpdatedAt)>=toMillis(b.metadataUpdatedAt||b.serverScheduleUpdatedAt)?a:b;
    const sharedMaze=mediaIdentityKind(a)==="series"&&a.tvmazeShowId&&String(a.tvmazeShowId)===String(b.tvmazeShowId);
    const identity=sharedMaze&&metadata.episodeScheduleVerified===true?metadata:primary;
    const episodeCounts=mergeEpisodeCountMaps(a.episodeCounts,b.episodeCounts),airedEpisodeCounts=mergeEpisodeCountMaps(a.airedEpisodeCounts,b.airedEpisodeCounts);
    // A fresh but empty duplicate must not erase already verified episodes.
    const verifiedRecords=[a,b].filter(row=>row.episodeScheduleVerified===true);
    const combinedReleases={};
    for(const row of verifiedRecords)for(const [season,episodes] of Object.entries(normalizeReleasedEpisodeMap(row.releasedEpisodes||{})))
      combinedReleases[season]=[...new Set([...(combinedReleases[season]||[]),...episodes])].sort((x,y)=>x-y);
    const hasVerifiedReleases=Object.keys(combinedReleases).length>0;
    const history=mergeEpisodeHistories(a.episodeHistory,b.episodeHistory);
    const statusRank={Saved:1,Planned:1,Watching:2,Watched:3};
    const status=(statusRank[a.status]||0)>(statusRank[b.status]||0)?a.status:(statusRank[b.status]||0)>(statusRank[a.status]||0)?b.status:(recent.status||"Planned");
    const aProgress=Number(a.curSeason||0)*10000+Number(a.curEp||0),bProgress=Number(b.curSeason||0)*10000+Number(b.curEp||0),progress=aProgress>=bProgress?a:b;
    const aUpcoming=upcomingSortInfo(a),bUpcoming=upcomingSortInfo(b);
    const upcoming=aUpcoming.rank>bUpcoming.rank?a:bUpcoming.rank>aUpcoming.rank?b:(aUpcoming.time<=bUpcoming.time?a:b);
    let merged={
      ...secondary,...primary,
      id:String(keeper.id||primary.id||secondary.id||uuid()),title:filled(primary.title,secondary.title),type:primary.type||secondary.type||"Series",status,
      imdbId:filled(identity.imdbId,primary.imdbId,secondary.imdbId),tvmazeShowId:filled(primary.tvmazeShowId,secondary.tvmazeShowId),releaseYear:filled(primary.releaseYear,secondary.releaseYear),
      notes:[...new Set([primary.notes,secondary.notes].flatMap(value=>String(value||"").split(/\n{2,}/).map(part=>part.trim())).filter(Boolean))].join("\n\n"),
      favorite:a.favorite===true||b.favorite===true,archived:a.archived===true&&b.archived===true,
      lists:[...new Set([...(Array.isArray(a.lists)?a.lists:[]),...(Array.isArray(b.lists)?b.lists:[])])],
      hideFromWeeklyReleases:a.hideFromWeeklyReleases===true||b.hideFromWeeklyReleases===true,
      seasonImages:{...(secondary.seasonImages||{}),...(primary.seasonImages||{})},
      episodeImages:Object.fromEntries([...new Set([...Object.keys(secondary.episodeImages||{}),...Object.keys(primary.episodeImages||{})])].map(season=>[season,{...(secondary.episodeImages?.[season]||{}),...(primary.episodeImages?.[season]||{})}])),
      recurringWeeklySchedule:metadata.recurringWeeklySchedule||primary.recurringWeeklySchedule||secondary.recurringWeeklySchedule||null,
      metadataUpdatedAt:filled(metadata.metadataUpdatedAt,primary.metadataUpdatedAt,secondary.metadataUpdatedAt),
      serverScheduleUpdatedAt:filled(metadata.serverScheduleUpdatedAt,primary.serverScheduleUpdatedAt,secondary.serverScheduleUpdatedAt),
      platform:filled(recent.platform,primary.platform,secondary.platform),
      totalSeasons:mediaIdentityKind(primary)==="film"?null:Math.max(Number(a.totalSeasons||0),Number(b.totalSeasons||0))||null,
      watchedSeasons:mediaIdentityKind(primary)==="film"?null:Math.max(Number(a.watchedSeasons||0),Number(b.watchedSeasons||0)),
      curSeason:mediaIdentityKind(primary)==="film"?null:(Number(progress.curSeason||0)||null),curEp:mediaIdentityKind(primary)==="film"?null:(Number(progress.curEp||0)||null),
      episodeCounts,airedEpisodeCounts,
      releasedEpisodes:hasVerifiedReleases?combinedReleases:(primary.releasedEpisodes||secondary.releasedEpisodes||{}),
      episodeScheduleVerified:hasVerifiedReleases||(verifiedRecords.length>0&&!Object.keys(positiveEpisodeMap(airedEpisodeCounts)).length),
      episodeHistory:history,
      createdAt:[a.createdAt,b.createdAt].filter(Boolean).sort((x,y)=>toMillis(x)-toMillis(y))[0]||primary.createdAt||nowISO(),
      updatedAt:aTime>=bTime?(a.updatedAt||a.date||nowISO()):(b.updatedAt||b.date||nowISO()),
      date:(statusRank[a.status]||0)>(statusRank[b.status]||0)?(a.date||b.date):(statusRank[b.status]||0)>(statusRank[a.status]||0)?(b.date||a.date):watchedSortTime(a)>=watchedSortTime(b)?(a.date||b.date):(b.date||a.date),
      latestEpisodeDate:filled(recent.latestEpisodeDate,primary.latestEpisodeDate,secondary.latestEpisodeDate),seriesReleaseDate:filled(primary.seriesReleaseDate,secondary.seriesReleaseDate),
      nextEpisodeNum:upcoming.nextEpisodeNum??null,nextEpisodeTitle:upcoming.nextEpisodeTitle||"",nextEpisodeDate:upcoming.nextEpisodeDate||"",
      nextSeasonNum:upcoming.nextSeasonNum||"",nextSeasonDate:upcoming.nextSeasonDate||"",
      filmReleaseDate:filled(recent.filmReleaseDate,primary.filmReleaseDate,secondary.filmReleaseDate),
      filmReleaseSource:filled(recent.filmReleaseSource,primary.filmReleaseSource,secondary.filmReleaseSource)
    };
    if(isEpisodeTrackable(merged)){
      const combined={};
      const verified=hasVerifiedReleases?combinedReleases:airedEpisodeCounts;
      for(const map of [a,b].map(item=>Object.hasOwn(item,"watchedEpisodes")?normalizeWatchedEpisodeMap(item.watchedEpisodes):watchedEpisodeMap(item,verified)))
        for(const [season,episodes] of Object.entries(map||{}))combined[season]=[...new Set([...(combined[season]||[]),...(episodes||[])])].sort((x,y)=>x-y);
      merged.watchedEpisodes=combined;
      const highest=highestWatchedEpisode(merged.watchedEpisodes);
      if(highest&&highest.season*10000+highest.episode>Number(merged.curSeason||0)*10000+Number(merged.curEp||0)){merged.curSeason=highest.season;merged.curEp=highest.episode;}
      merged.watchedSeasons=Math.max(Number(merged.watchedSeasons||0),fullyWatchedSeasonCount(merged,merged.watchedEpisodes,airedEpisodeCounts));
      merged.lastWatchedSeason=highest?.season??merged.lastWatchedSeason??null;merged.lastWatchedEpisode=highest?.episode??merged.lastWatchedEpisode??null;
      merged.lastEpisodeWatchedAt=[a.lastEpisodeWatchedAt,b.lastEpisodeWatchedAt].filter(Boolean).sort((x,y)=>toMillis(y)-toMillis(x))[0]||"";
    }
    return migratePlannedStatuses([merged]).rows[0];
  }

  function deduplicateLibrary(items){
    const merged=[],removedTitles=[],byImdb=new Map(),byMaze=new Map(),byTitle=new Map();
    const addIndex=(map,key,index)=>{if(!key)return;const values=map.get(key)||new Set();values.add(index);map.set(key,values);};
    const indexKeys=(item,index)=>{
      const kind=mediaIdentityKind(item),imdb=String(item?.imdbId||"").trim().toLowerCase(),maze=kind==="series"?String(item?.tvmazeShowId||"").trim():"",title=normalizeTitle(item?.title);
      addIndex(byImdb,imdb?`${kind}:${imdb}`:"",index);addIndex(byMaze,maze?`${kind}:${maze}`:"",index);addIndex(byTitle,title?`${kind}:${title}`:"",index);
    };
    for(const raw of (Array.isArray(items)?items:[])){
      if(!raw?.title)continue;
      const kind=mediaIdentityKind(raw),imdb=String(raw.imdbId||"").trim().toLowerCase(),maze=kind==="series"?String(raw.tvmazeShowId||"").trim():"",title=normalizeTitle(raw.title),candidates=new Set();
      for(const set of [byImdb.get(imdb?`${kind}:${imdb}`:""),byMaze.get(maze?`${kind}:${maze}`:""),byTitle.get(title?`${kind}:${title}`:"")])for(const index of set||[])candidates.add(index);
      const index=[...candidates].find(candidate=>itemsAreDuplicate(merged[candidate],raw));
      if(index===undefined){const next=merged.length;merged.push(raw);indexKeys(raw,next);}
      else{removedTitles.push(raw.title||merged[index].title);merged[index]=mergeDuplicateItems(merged[index],raw);indexKeys(merged[index],index);}
    }
    return{items:merged,removedCount:removedTitles.length,titles:[...new Set(removedTitles.map(String))]};
  }

function strictWatchedEpisodeMap(value,counts){
  const result={};
  for(const [seasonValue,episodeValue] of Object.entries(value||{})){
    const season=Number(seasonValue),maximum=Math.max(0,Number(counts?.[season]||0));
    if(!Number.isInteger(season)||season<=0||maximum<=0)continue;
    const source=Array.isArray(episodeValue)?episodeValue:Object.entries(episodeValue||{}).filter(([,watched])=>Boolean(watched)).map(([episode])=>episode);
    const episodes=[...new Set(source.map(Number).filter(episode=>Number.isInteger(episode)&&episode>0&&episode<=maximum))].sort((a,b)=>a-b);
    if(episodes.length)result[season]=episodes;
  }
  return result;
}

function progressWatchedEpisodeMap(releases,watchedSeasons,curSeason,curEp){
  const result={};
  for(const [seasonValue,available] of Object.entries(normalizeReleasedEpisodeMap(releases))){
    const season=Number(seasonValue),episodes=season<=watchedSeasons?available:(season===curSeason?available.filter(episode=>episode<=curEp):[]);
    if(episodes.length)result[season]=episodes;
  }
  return result;
}

function sanitizeUnreleasedEpisodeProgress(item){
  if(!isEpisodeTrackable(item)||!item)return item;
  const aired=positiveEpisodeMap(item.airedEpisodeCounts),releases=releasedEpisodeMap(item);
  if(item.episodeScheduleVerified!==true)return item;
  // A failed episode lookup must never delete previously saved watch progress.
  if(!Object.keys(releases).length&&(Object.keys(aired).length||Number(item.curSeason||0)>0||
      Number(item.curEp||0)>0||Object.keys(item.watchedEpisodes||{}).length))return item;
  const explicit=Object.hasOwn(item,"watchedEpisodes");
  const watchedEpisodes=explicit?normalizeWatchedEpisodeMap(item.watchedEpisodes):legacyWatchedEpisodeMap({...item,episodeScheduleVerified:true},releases);
  const highest=highestWatchedEpisode(watchedEpisodes);
  let curSeason=Math.max(0,Number(item.curSeason||0)),curEp=Math.max(0,Number(item.curEp||0));
  const currentAvailable=releases[curSeason]||[];
  if(highest&&explicit){curSeason=highest.season;curEp=highest.episode;}
  else if(curSeason>0&&currentAvailable.length)curEp=Math.max(0,...currentAvailable.filter(episode=>episode<=curEp));
  else if(curSeason>0){curSeason=highest?.season||0;curEp=highest?.episode||0;}
  if(curSeason===0)curEp=0;
  const episodeHistory=(Array.isArray(item.episodeHistory)?item.episodeHistory:[]).filter(event=>{
    const season=Number(event?.season),episode=Number(event?.episode);
    return Number.isInteger(season)&&season>0&&Number.isInteger(episode)&&episode>0;
  });
  const completedCap=Number.isFinite(Number(item.verifiedCompletedSeasons))?Math.max(0,Number(item.verifiedCompletedSeasons)):Math.max(0,...Object.keys(aired).map(Number));
  const watchedSeasons=Math.min(Math.max(0,Number(item.watchedSeasons||0)),completedCap);
  return {...item,watchedEpisodes,episodeHistory,watchedSeasons,curSeason:curSeason||null,curEp:curEp||null,currentSeasonEpisodeCount:curSeason?(Number(aired[curSeason]||0)||null):null,lastWatchedSeason:highest?.season||null,lastWatchedEpisode:highest?.episode||null,lastEpisodeWatchedAt:highest?(item.lastEpisodeWatchedAt||""):""};
}

function cleanLibraryRecords(items){
  const deduplicated=deduplicateLibrary(cleanShadowTitleEntries(items)),sanitized=deduplicated.items.map(sanitizeUnreleasedEpisodeProgress);
  let repairedCount=0;
  for(let i=0;i<sanitized.length;i++)if(JSON.stringify(sanitized[i])!==JSON.stringify(deduplicated.items[i]))repairedCount++;
  return{items:sanitized,removedCount:deduplicated.removedCount,repairedCount,titles:deduplicated.titles};
}

function duplicateCleanupMessage(cleanup){
    if(!cleanup?.removedCount)return"";
    const names=cleanup.titles.slice(0,3).map(title=>`“${title}”`).join(", "),more=cleanup.titles.length>3?` and ${cleanup.titles.length-3} more`:"";
    return cleanup.removedCount===1?`Removed a duplicate copy of ${names}. Your tracked details were kept.`:`Removed ${cleanup.removedCount} duplicate entries${names?` for ${names}${more}`:""}. Their tracked details were merged.`;
  }

  const TITLE_SEARCH_STOP_WORDS=new Set(["the","a","an","and","of","for","to","in","on","with"]);
  const TITLE_SEARCH_CURRENT_YEAR=new Date().getUTCFullYear();

  function titleTokens(value){
    return normalizeTitle(value).split(" ").filter(Boolean);
  }

  function levenshteinNormalized(a,b){
    if(a===b)return 0;
    if(!a.length)return b.length;
    if(!b.length)return a.length;
    const prev=Array.from({length:b.length+1},(_,i)=>i),cur=new Array(b.length+1);
    for(let i=1;i<=a.length;i++){
      cur[0]=i;
      for(let j=1;j<=b.length;j++){
        const cost=a[i-1]===b[j-1]?0:1;
        cur[j]=Math.min(cur[j-1]+1,prev[j]+1,prev[j-1]+cost);
      }
      for(let j=0;j<=b.length;j++)prev[j]=cur[j];
    }
    return prev[b.length];
  }

  function suggestionScore(item,query){
    const q=normalizeTitle(query),t=normalizeTitle(item.title);
    if(!q||!t)return 0;
    let score=0;
    if(t===q)score+=1600;
    else if(t.startsWith(q))score+=1100;
    else if(t.includes(q))score+=900;
    else if(q.includes(t))score+=650;

    const qTokens=q.split(" ").filter(Boolean),tTokens=t.split(" ").filter(Boolean),tSet=new Set(tTokens);
    const matched=qTokens.filter(token=>tSet.has(token)).length;
    score+=matched*120;
    if(qTokens.length&&matched===qTokens.length)score+=260;

    const meaningful=qTokens.filter(x=>!TITLE_SEARCH_STOP_WORDS.has(x));
    const meaningfulMatched=meaningful.filter(token=>tSet.has(token)).length;
    score+=meaningfulMatched*85;
    if(meaningful.length&&meaningfulMatched===meaningful.length)score+=220;

    const maxLen=Math.max(q.length,t.length);
    /* A length gap larger than 45% cannot reach the lowest similarity bonus,
       so avoid allocating the edit-distance matrix in that case. */
    if(maxLen&&1-Math.abs(q.length-t.length)/maxLen>=.55){
      const distance=levenshteinNormalized(q,t);
      const similarity=1-(distance/maxLen);
      if(similarity>=.85)score+=500;
      else if(similarity>=.7)score+=260;
      else if(similarity>=.55)score+=100;
    }

    const year=Number(item.year||0);
    if(year===TITLE_SEARCH_CURRENT_YEAR)score+=140;
    else if(year===TITLE_SEARCH_CURRENT_YEAR-1||year===TITLE_SEARCH_CURRENT_YEAR+1)score+=80;

    /* Apple is the authoritative film catalogue in this build. */
    if(item.source==="apple")score+=item.format==="Film"?260:60;
    if(item.source==="imdb")score+=110;
    if(item.source==="tvmaze")score+=item.format==="Series"?150:20;
    if(item.format==="Series"&&String(item.status||"").toLowerCase()==="running")score+=220;
    if(item.imdbId)score+=70;
    if(item.updated&&Date.now()/1000-Number(item.updated)<366*24*60*60)score+=80;
    return score;
  }

  const titleSearchCache=new Map();
  const titleSearchInFlight=new Map();
  const titleSourceSearchInFlight=new Map();
  const TITLE_SEARCH_CACHE_TTL_MS=10*60*1000;
  const TITLE_SEARCH_EMPTY_TTL_MS=60*1000;
  function cacheGetSearch(key){
    const v=titleSearchCache.get(key);
    if(!v)return null;
    if(Date.now()-v.time>(v.ttl||TITLE_SEARCH_CACHE_TTL_MS)){titleSearchCache.delete(key);return null;}
    titleSearchCache.delete(key);titleSearchCache.set(key,v);
    return v.value;
  }
  function cacheSetSearch(key,value,ttl=TITLE_SEARCH_CACHE_TTL_MS){
    titleSearchCache.delete(key);titleSearchCache.set(key,{time:Date.now(),ttl,value});
    if(titleSearchCache.size>80){
      const first=titleSearchCache.keys().next().value;
      titleSearchCache.delete(first);
    }
    return value;
  }
  function cancelledTitleSearch(){
    const error=new Error("Search cancelled");error.name="AbortError";error.code="cancelled";return error;
  }
  function checkTitleSearchSignal(signal){
    if(signal?.aborted)throw cancelledTitleSearch();
  }
  function runSharedTitleSearch(inFlight,key,task,signal=null,onProgress=null){
    if(signal?.aborted)return Promise.reject(cancelledTitleSearch());
    let entry=inFlight.get(key);
    if(!entry||entry.controller.signal.aborted){
      entry={controller:new AbortController(),consumers:new Set(),latest:null,promise:null};
      const current=entry;
      current.remove=()=>{if(inFlight.get(key)===current)inFlight.delete(key);};
      const publish=items=>{
        if(current.controller.signal.aborted||!items.length)return;
        current.latest=items;
        for(const consumer of current.consumers)try{consumer.onProgress?.(items);}catch(_){}
      };
      current.promise=Promise.resolve().then(()=>{
        checkTitleSearchSignal(current.controller.signal);
        return task(current.controller.signal,publish);
      }).finally(current.remove);
      inFlight.set(key,current);
    }
    const current=entry;
    return new Promise((resolve,reject)=>{
      const consumer={onProgress};let settled=false;
      const finish=(complete,value)=>{
        if(settled)return;settled=true;
        signal?.removeEventListener("abort",cancel);current.consumers.delete(consumer);complete(value);
      };
      const cancel=()=>{
        finish(reject,cancelledTitleSearch());
        if(!current.consumers.size){current.controller.abort();current.remove();}
      };
      current.consumers.add(consumer);
      signal?.addEventListener("abort",cancel,{once:true});
      current.promise.then(value=>finish(resolve,value),error=>finish(reject,error));
      if(current.latest)try{onProgress?.(current.latest);}catch(_){}
    });
  }
  function runSourceTitleSearch(key,task,signal=null){
    return runSharedTitleSearch(titleSourceSearchInFlight,key,task,signal);
  }

  function searchCatalogBatch(query,country="gb",signal=null){
    checkTitleSearchSignal(signal);
    const normalized=normalizeTitle(query),region=String(country||"gb").toLowerCase();
    const key=`catalog:${region}:${normalized}`;
    const cached=cacheGetSearch(key);if(cached)return cached;
    if(normalized.length<2)return[];
    return runSourceTitleSearch(key,async requestSignal=>{
      const result=await pinApi("catalog_search",{query:String(query||"").trim(),country:region},cloudSessionToken,"",requestSignal);
      checkTitleSearchSignal(requestSignal);
      const rows=Array.isArray(result?.results)?result.results:[];
      return cacheSetSearch(key,rows,rows.length?TITLE_SEARCH_CACHE_TTL_MS:TITLE_SEARCH_EMPTY_TTL_MS);
    },signal);
  }

  function searchTVMaze(query,signal=null){
    checkTitleSearchSignal(signal);
    const key=`tvmaze:${normalizeTitle(query)}`;
    const cached=cacheGetSearch(key);if(cached)return cached;
    return runSourceTitleSearch(key,async requestSignal=>{
      const rows=await searchCatalogBatch(query,"gb",requestSignal);
      checkTitleSearchSignal(requestSignal);
      const matches=(Array.isArray(rows)?rows:[]).filter(item=>item?.source==="tvmaze"&&item.title);
      return cacheSetSearch(key,matches,matches.length?TITLE_SEARCH_CACHE_TTL_MS:TITLE_SEARCH_EMPTY_TTL_MS);
    },signal);
  }

  function searchAppleMoviesOne(query,country,signal=null){
    checkTitleSearchSignal(signal);
    const normalized=normalizeTitle(query);
    const key=`apple:${country}:${normalized}`;
    const cached=cacheGetSearch(key);if(cached)return cached;
    if(normalized.length<2)return[];
    return runSourceTitleSearch(key,async requestSignal=>{
      const rows=await searchCatalogBatch(query,country,requestSignal);
      checkTitleSearchSignal(requestSignal);
      const matches=(Array.isArray(rows)?rows:[]).filter(item=>item?.source==="apple"&&item.title);
      return cacheSetSearch(key,matches,matches.length?TITLE_SEARCH_CACHE_TTL_MS:TITLE_SEARCH_EMPTY_TTL_MS);
    },signal);
  }

  function correctedCatalogueQuery(query){
    let q=normalizeTitle(query);
    q=q.replace(/\bmandolorian\b/g,"mandalorian");
    if(/\bmandalorian\b/.test(q))q=q.replace(/\bgorge\b/g,"grogu");
    q=q.replace(/\bsuper girl\b/g,"supergirl");
    if(/\bmandalorian\b|\bstar wars\b/.test(q))q=q.replace(/\b(gorge|gorgu|grogoo|grogou)\b/g,"grogu");
    return q;
  }

  function movieQueryVariants(query){
    const corrected=correctedCatalogueQuery(query);
    const tokens=titleTokens(corrected);
    const stop=new Set(["the","a","an","and","of","for","to","in","on","with"]);
    const strong=tokens.filter(t=>!stop.has(t)&&t.length>=3).join(" ");
    const variants=[corrected];
    if(strong&&strong!==corrected)variants.push(strong);

    /* Franchise-aware expansion. This is query expansion only: returned titles
       still have to come from one of the external catalogues. */
    if(tokens.includes("mandalorian")||tokens.includes("grogu")){
      variants.unshift("Star Wars The Mandalorian and Grogu");
      variants.push("The Mandalorian and Grogu");
      variants.push("Mandalorian Grogu");
      variants.push("Grogu");
    }
    return Array.from(new Set(variants.map(v=>String(v||"").trim()).filter(v=>v.length>=2))).slice(0,6);
  }

  function hasStrongMovieMatch(items,query){
    const q=normalizeTitle(query);
    const qTokens=titleTokens(q).filter(t=>!["the","a","an","and","of","for","to","in","on","with"].includes(t));
    return items.some(item=>{
      if(item.format!=="Film")return false;
      const t=normalizeTitle(item.title),set=new Set(titleTokens(t));
      if(t===q||t.includes(q)||q.includes(t))return true;
      if(qTokens.length&&qTokens.every(token=>set.has(token)))return true;
      return suggestionScore(item,q)>=1150;
    });
  }

  async function searchAppleMovies(query){
    const variants=movieQueryVariants(query);
    const exact=variants[0]||query,merged=[];
    merged.push(...await searchAppleMoviesOne(exact,"gb"));
    if(hasStrongMovieMatch(merged,query))return merged;
    const expanded=await Promise.allSettled([
      searchAppleMoviesOne(exact,"us"),
      ...(variants[1]?[searchAppleMoviesOne(variants[1],"gb")]:[])
    ]);
    merged.push(...expanded.flatMap(r=>r.status==="fulfilled"?r.value:[]));
    return merged;
  }

  function searchIMDbOne(query,signal=null){
    checkTitleSearchSignal(signal);
    const normalized=normalizeTitle(query);
    const key=`imdb:${normalized}`;
    const cached=cacheGetSearch(key);if(cached)return cached;
    if(normalized.length<2)return[];
    return runSourceTitleSearch(key,async requestSignal=>{
      const rows=await searchCatalogBatch(query,"gb",requestSignal);
      checkTitleSearchSignal(requestSignal);
      const matches=(Array.isArray(rows)?rows:[]).filter(item=>item?.source==="imdb"&&item.title);
      return cacheSetSearch(key,matches,matches.length?TITLE_SEARCH_CACHE_TTL_MS:TITLE_SEARCH_EMPTY_TTL_MS);
    },signal);
  }

  async function searchIMDbTitles(query){
    const variants=movieQueryVariants(query);
    const first=await searchIMDbOne(variants[0]||query);
    if(hasStrongMovieMatch(first,query))return first;
    const searches=await Promise.allSettled(variants.slice(1,2).map(variant=>searchIMDbOne(variant)));
    return first.concat(searches.flatMap(r=>r.status==="fulfilled"?r.value:[]));
  }
  function bestIMDbSeriesMatch(rows,title,{imdbId="",year=""}={}){
    const series=(rows||[]).filter(item=>item?.format==="Series"&&item.title);
    if(!series.length)return null;
    if(imdbId){const byId=series.find(item=>item.imdbId===imdbId||item.externalId===imdbId);if(byId)return byId;}
    const normalized=normalizeTitle(title);
    const exact=series.filter(item=>normalizeTitle(item.title)===normalized);
    const pool=exact.length?exact:series;
    return pool.sort((a,b)=>{
      let as=suggestionScore(a,title),bs=suggestionScore(b,title);
      if(year&&String(a.year)===String(year))as+=600;
      if(year&&String(b.year)===String(year))bs+=600;
      return bs-as;
    })[0]||null;
  }

  async function imdbSeriesCrossCheck(title,{imdbId="",year=""}={}){
    const rows=await searchIMDbOne(title);
    const match=bestIMDbSeriesMatch(rows,title,{imdbId,year});
    if(!match)return{available:Boolean(rows.length),confirmed:null,imdbId:imdbId||"",match:null};
    const matchedId=match.imdbId||match.externalId||"";
    const exactTitle=normalizeTitle(match.title)===normalizeTitle(title);
    const yearMatches=!year||!match.year||String(match.year)===String(year);
    const confirmed=imdbId?matchedId===imdbId:(exactTitle&&yearMatches);
    // Never assign the ID of the nearest IMDb suggestion to an unrelated
    // show. Unconfirmed suggestions must not poison future lookups or dedupe.
    return{available:true,confirmed:confirmed?true:null,imdbId:confirmed?matchedId:(imdbId||""),match:confirmed?match:null};
  }

  function isFutureDateOnly(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||"")))return false;
    const t=new Date(`${value}T23:59:59Z`).getTime();
    return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value&&t>Date.now();
  }

  function bestIMDbFilmMatch(rows,title,imdbId="",expectedYear=""){
    const films=(rows||[]).filter(row=>row?.format==="Film"&&row.title);
    if(imdbId)return films.find(row=>String(row.imdbId||row.externalId||"")===String(imdbId))||null;
    const exact=films.filter(row=>normalizeTitle(row.title)===normalizeTitle(title)&&(!expectedYear||String(row.year||"")===String(expectedYear)));
    const identities=new Map(exact.map(row=>[String(row.imdbId||row.externalId||row.year||""),row]));
    return identities.size===1?[...identities.values()][0]:null;
  }

  function bestAppleFilmMatch(rows,title,expectedYear=""){
    const films=(rows||[]).filter(row=>row?.format==="Film"&&normalizeTitle(row.title||"")===normalizeTitle(title)&&(!expectedYear||String(row.year||"")===String(expectedYear)));
    if(!expectedYear&&new Set(films.map(row=>String(row.year||""))).size>1)return null;
    return films.find(row=>row.country==="GB")||films[0]||null;
  }

  async function verifiedFilmReleaseData(title,{imdbId="",seedDate="",seedSource="",year="",seedTimeConfirmed=false}={}){
    // A UK cinema opening is independent of digital store availability.
    const cinemaResult=cinema=>{
      const timed=seedTimeConfirmed&&String(seedDate).startsWith(cinema.date+"T")&&Number.isFinite(Date.parse(seedDate));
      return {...cinema,year:cinema.date.slice(0,4),sources:[cinema.source],conflict:false,appleDate:"",
        ...(timed?{date:seedDate,source:seedSource||cinema.source,releaseTimeConfirmed:true}:{})};
    };
    const cinema=globalThis.ukCinemaRelease?.({title,format:"Film",imdbId,year});
    if(cinema)return cinemaResult(cinema);
    const [imdbResult,appleResult]=await Promise.allSettled([searchIMDbTitles(title),searchAppleMovies(title)]);
    const imdbRows=imdbResult.status==="fulfilled"?imdbResult.value:[];
    const appleRows=appleResult.status==="fulfilled"?appleResult.value:[];
    const imdbMatch=bestIMDbFilmMatch(imdbRows,title,imdbId,year);
    const resolvedImdbId=imdbId||imdbMatch?.imdbId||imdbMatch?.externalId||"";
    const expectedYear=String(year||imdbMatch?.year||"");
    if(!year&&imdbMatch){
      const identified=globalThis.ukCinemaRelease?.({title,format:"Film",imdbId:resolvedImdbId,year:expectedYear});
      if(identified)return cinemaResult(identified);
    }
    const appleMatch=imdbId&&!expectedYear?null:bestAppleFilmMatch(appleRows,title,expectedYear);

    const region=typeof releaseViewingCountry==="function"?releaseViewingCountry()||"GB":"GB";
    const localApple=appleMatch&&(!appleMatch.country||String(appleMatch.country).toUpperCase()===region);
    const pastDate=localApple&&!seedDate&&expectedYear&&appleMatch.releaseDate?.slice(0,4)===expectedYear&&
      /^\d{4}-\d{2}-\d{2}$/.test(appleMatch.releaseDate)&&Number.isFinite(Date.parse(appleMatch.releaseDate))&&
      new Date(appleMatch.releaseDate).toISOString().slice(0,10)===appleMatch.releaseDate;
    const appleDate=localApple&&(pastDate||isFutureDateOnly(appleMatch.releaseDate))?appleMatch.releaseDate:"";
    const seedFuture=isFutureDateOnly(seedDate)?seedDate:"";
    const sources=[];
    if(imdbMatch)sources.push("IMDb");
    if(localApple)sources.push("Apple Movies");

    const records=[
      appleDate?{date:appleDate,source:"Apple Movies",priority:30}:null,
      seedFuture?{date:seedFuture,source:seedSource||"Film catalogue",priority:10}:null
    ].filter(Boolean);
    const grouped=new Map();
    for(const record of records){
      const group=grouped.get(record.date)||{date:record.date,records:[],priority:0};
      group.records.push(record);
      group.priority=Math.max(group.priority,record.priority);
      grouped.set(record.date,group);
    }
    const ranked=Array.from(grouped.values()).sort((a,b)=>b.records.length-a.records.length||b.priority-a.priority||a.date.localeCompare(b.date));
    const winner=ranked[0];
    const date=winner?.date||"";
    let source=winner?Array.from(new Set(winner.records.map(record=>record.source))).join(" + "):"";
    const conflict=ranked.length>1;
    const retainTime=Boolean(date&&seedTimeConfirmed&&String(seedDate).startsWith(date+"T")&&Number.isFinite(Date.parse(seedDate)));

    return {
      date:retainTime?seedDate:date,
      source:retainTime?seedSource||source:source,
      ...(retainTime?{releaseTimeConfirmed:true}:{}),
      sources:Array.from(new Set(sources)),
      imdbId:resolvedImdbId||"",
      year:expectedYear,
      conflict,
      appleDate
    };
  }

