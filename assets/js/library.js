  function isEpisodeTrackable(item){return item?.type==="Series"||item?.type==="Anime";}
  function positiveEpisodeMap(value){
    const counts={};
    for(const [season,count] of Object.entries(value||{})){
      const s=Number(season),n=Math.max(0,Number(count||0));
      if(Number.isInteger(s)&&s>0&&Number.isFinite(n)&&n>0)counts[s]=Math.floor(n);
    }
    return counts;
  }
  function normalizeReleasedEpisodeMap(value){
    // Cache only the numeric sort. Regional availability and watched history
    // are evaluated on every read, including at the exact release instant.
    const cache=normalizeReleasedEpisodeMap.cache??=new WeakMap();
    const result={};
    for(const [seasonValue,source] of Object.entries(value||{})){
      const season=Number(seasonValue);
      if(!Number.isInteger(season)||season<=0||!Array.isArray(source)||!source.length)continue;
      // Imports and sync can update a season in place. Never share a mutable
      // result with callers or key the cache solely by the title's identity.
      let entry=cache.get(source);
      if(!entry||entry.input.length!==source.length||!entry.input.every((v,i)=>v===source[i])){
        const episodes=[...new Set(source.map(Number).filter(n=>Number.isInteger(n)&&n>0))].sort((a,b)=>a-b);
        entry={input:source.slice(),episodes};
        cache.set(source,entry);
      }
      if(entry.episodes.length)result[season]=entry.episodes.slice();
    }
    return result;
  }
  function releasedEpisodeMap(item){
    if(!isEpisodeTrackable(item))return{};
    const available=map=>typeof releaseAvailableEpisodeMap==='function'?releaseAvailableEpisodeMap(item,map):map;
    if(item?.episodeScheduleVerified===true&&Object.prototype.hasOwnProperty.call(item,"releasedEpisodes"))return available(normalizeReleasedEpisodeMap(item.releasedEpisodes));
    const verified=positiveEpisodeMap(item.airedEpisodeCounts);
    if(item?.episodeScheduleVerified===true||Object.keys(verified).length)return available(Object.fromEntries(Object.entries(verified).map(([season,count])=>[season,Array.from({length:count},(_,index)=>index+1)])));

    // Never treat announced/total episode counts as released episodes. For an
    // unverified schedule, expose only seasons/episodes supported by concrete
    // release evidence already stored on the title.
    const totals=positiveEpisodeMap(item.episodeCounts),counts={};
    const completed=Math.max(0,Number(item.verifiedCompletedSeasons||0));
    for(const [seasonValue,totalValue] of Object.entries(totals)){
      const season=Number(seasonValue);
      if(season<=completed)counts[season]=Number(totalValue);
    }

    const now=Date.now(),activeSeason=Number(item.airingSeason||item.curSeason||0);
    const latest=Number(item.latestEpisodeNum||0),latestTime=toMillis(item.latestEpisodeDate);
    const nextEpisode=Number(item.nextEpisodeNum||0),nextTime=toMillis(item.nextEpisodeDate);
    let activeReleased=0;
    if(activeSeason>0&&latest>0&&latestTime>0&&latestTime<=now)activeReleased=latest;
    if(activeSeason>0&&nextEpisode>1&&nextTime>now)activeReleased=Math.max(activeReleased,nextEpisode-1);
    if(activeSeason>0&&activeReleased>0)counts[activeSeason]=totals[activeSeason]?Math.min(Number(totals[activeSeason]),activeReleased):activeReleased;

    for(const season of Object.keys(counts))if(!Number.isFinite(counts[season])||counts[season]<=0)delete counts[season];
    return available(Object.fromEntries(Object.entries(counts).map(([season,count])=>[season,Array.from({length:count},(_,index)=>index+1)])));
  }
  function releasedEpisodeCounts(item){
    return Object.fromEntries(Object.entries(releasedEpisodeMap(item)).map(([season,episodes])=>[season,Math.max(0,...episodes)]));
  }
  function normalizeWatchedEpisodeMap(value,counts){
    const result={};
    for(const [seasonValue,episodeValue] of Object.entries(value||{})){
      const season=Number(seasonValue);if(!Number.isInteger(season)||season<=0)continue;
      const source=Array.isArray(episodeValue)?episodeValue:Object.entries(episodeValue||{}).filter(([,watched])=>Boolean(watched)).map(([episode])=>episode);
      const allowed=Array.isArray(counts?.[season])?new Set(counts[season].map(Number)):null,maximum=allowed?0:Math.max(0,Number(counts?.[season]||0));
      const episodes=[...new Set(source.map(Number).filter(episode=>Number.isInteger(episode)&&episode>0&&(!counts||(allowed?allowed.has(episode):(maximum>0&&episode<=maximum)))))].sort((a,b)=>a-b);
      if(episodes.length)result[season]=episodes;
    }
    return result;
  }
  function legacyWatchedEpisodeMap(item,counts=releasedEpisodeMap(item)){
    const result={},fully=Math.max(0,Number(item?.watchedSeasons||0)),current=Math.max(0,Number(item?.curSeason||0)),currentEpisode=Math.max(0,Number(item?.curEp||0));
    for(const [seasonValue,countValue] of Object.entries(counts)){
      const season=Number(seasonValue),available=Array.isArray(countValue)?countValue:Array.from({length:Math.max(0,Number(countValue||0))},(_,index)=>index+1);
      const episodes=season<=fully?available:season===current?available.filter(episode=>episode<=currentEpisode):[];
      if(episodes.length)result[season]=episodes;
    }
    for(const event of (Array.isArray(item?.episodeHistory)?item.episodeHistory:[])){
      const season=Number(event?.season),episode=Number(event?.episode),available=Array.isArray(counts[season])?counts[season]:[];
      if(!Number.isInteger(season)||season<=0||!Number.isInteger(episode)||episode<=0||!available.includes(episode))continue;
      const episodes=new Set(result[season]||[]);
      if(event.kind==="unmark")episodes.delete(episode);else episodes.add(episode);
      if(episodes.size)result[season]=[...episodes].sort((a,b)=>a-b);else delete result[season];
    }
    return normalizeWatchedEpisodeMap(result,counts);
  }
  function watchedEpisodeMap(item,counts=releasedEpisodeMap(item)){
    if(Object.prototype.hasOwnProperty.call(item||{},"watchedEpisodes"))return normalizeWatchedEpisodeMap(item.watchedEpisodes,counts);
    return legacyWatchedEpisodeMap(item,counts);
  }
  // History is ordered oldest first. Only the final action for each episode
  // counts, and a merged watch map can remove an episode independently.
  function forEachCurrentMark(item,visit){
    const history=item.episodeHistory;
    if(!Array.isArray(history)||!history.length)return;
    const seen=new Set(),seasons=new Map();
    for(let i=history.length-1;i>=0;i--){
      const event=history[i];
      if(!event)continue;
      const season=Number(event.season),episode=Number(event.episode);
      if(season>0&&episode>0){
        const key=season+':'+episode;
        if(seen.has(key))continue;
        seen.add(key);
        if(item.watchedEpisodes){
          const saved=item.watchedEpisodes[season];
          if(!saved)continue;
          if(Array.isArray(saved)){
            if(!seasons.has(season))seasons.set(season,new Set(saved.map(Number)));
            if(!seasons.get(season).has(episode))continue;
          }else if(!saved[episode])continue;
        }
      }
      if(event.kind!=='unmark')visit(event);
    }
  }
  function episodeActivityTime(item){
    if(!Array.isArray(item.episodeHistory)||!item.episodeHistory.length){
      if(item.watchedEpisodes&&!Object.values(item.watchedEpisodes).some(rows=>Array.isArray(rows)?rows.length:Object.values(rows||{}).some(Boolean)))return 0;
      return toMillis(item.lastEpisodeWatchedAt);
    }
    let latest=0;
    forEachCurrentMark(item,event=>{latest=Math.max(latest,toMillis(event.watchedAt));});
    return latest;
  }
  function highestWatchedEpisode(map){
    let highest=null;
    for(const [seasonValue,episodes] of Object.entries(map||{}))for(const episodeValue of episodes||[]){
      const season=Number(seasonValue),episode=Number(episodeValue);
      if(!highest||season>highest.season||(season===highest.season&&episode>highest.episode))highest={season,episode};
    }
    return highest;
  }
  function lastLoggedEpisode(item,watched){
    if(isEpisodeTrackable(item)){
      const highest=highestWatchedEpisode(watched??watchedEpisodeMap(item));
      if(highest)return{...highest,watchedAt:item?.lastEpisodeWatchedAt||""};
      if(Object.hasOwn(item,"watchedEpisodes"))return null;
    }
    const history=Array.isArray(item?.episodeHistory)?item.episodeHistory:[],recent=[...history].reverse().find(event=>event?.kind!=="unmark");
    const season=Number(item?.lastWatchedSeason??recent?.season??0),episode=Number(item?.lastWatchedEpisode??recent?.episode??0);
    if(!Number.isInteger(season)||season<=0||!Number.isInteger(episode)||episode<=0)return null;
    return{season,episode,watchedAt:item?.lastEpisodeWatchedAt||recent?.watchedAt||""};
  }
  function fullyWatchedSeasonCount(item,map,counts){
    const totals=positiveEpisodeMap(item?.episodeCounts),completedLimit=Math.max(0,Number(item?.verifiedCompletedSeasons||0),Number(item?.watchedSeasons||0));let total=0;
    for(const season of Object.keys(counts).map(Number)){
      if(season>completedLimit)continue;
      const maximum=Math.max(0,Number(totals[season]||counts[season]||0)),watched=new Set(map[season]||[]);
      if(maximum>0&&Array.from({length:maximum},(_,index)=>index+1).every(episode=>watched.has(episode)))total++;
    }
    return total;
  }
  // A one-time viewing change, never a rule for future episode releases.
  function completePlannedShow(item,previousStatus,watchedAt){
    if(previousStatus!=="Planned"||item.status!=="Watched"||!isEpisodeTrackable(item))return;
    if(item.airingSeason||item.nextEpisodeNum||Date.parse(item.nextEpisodeDate)>Date.now())return;
    const released=releasedEpisodeMap(item),latest=highestWatchedEpisode(released);
    if(!latest)return;
    // A future season is fine. An upcoming episode in a started season is not.
    if((item.scheduledEpisodeReleases||[]).some(row=>released[row.season]&&Date.parse(row.raw)>Date.now()))return;
    const saved=Object.hasOwn(item,"watchedEpisodes")?normalizeWatchedEpisodeMap(item.watchedEpisodes):legacyWatchedEpisodeMap(item,released);
    item.watchedEpisodes=mergeEpisodeSetChanges({},released,saved);
    item.watchedSeasons=Math.max(Number(item.watchedSeasons)||0,Object.keys(released).length);
    item.curSeason=item.lastWatchedSeason=latest.season;
    item.curEp=item.lastWatchedEpisode=latest.episode;
    item.currentSeasonEpisodeCount=latest.episode;
    item.currentSeasonTotalEpisodes=Number(item.episodeCounts?.[latest.season])||latest.episode;
    item.lastEpisodeWatchedAt=watchedAt;
  }
  function applyEpisodeToggle(item,season,episode,markWatched,event,includeEarlier=true){
    const releases=releasedEpisodeMap(item),counts=releasedEpisodeCounts(item),map=Object.hasOwn(item,"watchedEpisodes")?normalizeWatchedEpisodeMap(item.watchedEpisodes):watchedEpisodeMap(item,releases),episodes=new Set(map[season]||[]);
    if(!releases[season]?.includes(episode))return item;
    if(markWatched){for(const number of releases[season])if(number===episode||(includeEarlier&&number<episode))episodes.add(number);}else episodes.delete(episode);
    if(episodes.size)map[season]=[...episodes].sort((a,b)=>a-b);else delete map[season];
    const watchedEpisodes=normalizeWatchedEpisodeMap(map),highest=highestWatchedEpisode(watchedEpisodes);
    let curSeason=Math.max(0,Number(item.curSeason||0)),curEp=Math.max(0,Number(item.curEp||0));
    const currentOrder=curSeason*10000+curEp,targetOrder=season*10000+episode;
    if(markWatched&&targetOrder>currentOrder){curSeason=season;curEp=episode;}
    else if(!markWatched&&targetOrder===currentOrder){curSeason=highest?.season||0;curEp=highest?.episode||0;}
    const status=markWatched&&(item.status==="Planned"||item.status==="Saved")?"Watching":(item.status||"Watching");
    const episodeHistory=[...(Array.isArray(item.episodeHistory)?item.episodeHistory:[]),event].slice(-500);
    const updated={
      ...item,status,curSeason:curSeason||null,curEp:curEp||null,watchedEpisodes,
      watchedSeasons:fullyWatchedSeasonCount(item,watchedEpisodes,counts),
      currentSeasonEpisodeCount:curSeason?Number(counts[curSeason]||0)||null:null,
      episodeHistory,lastEpisodeWatchedAt:highest?event.watchedAt:"",lastWatchedSeason:highest?.season||null,lastWatchedEpisode:highest?.episode||null,
      date:item.date||localISODate(),updatedAt:event.watchedAt
    };
    return updated;
  }
  function applySeasonToggle(item,season,markWatched,events){
    const releases=releasedEpisodeMap(item),available=releases[season]||[];
    if(!available.length||events.length!==available.length)return item;
    const watched=Object.hasOwn(item,"watchedEpisodes")?normalizeWatchedEpisodeMap(item.watchedEpisodes):watchedEpisodeMap(item,releases);
    const other=(watched[season]||[]).filter(number=>!available.includes(number));
    const next=markWatched?[...other,...available]:other;
    if(next.length)watched[season]=next;else delete watched[season];
    const base={...item,watchedEpisodes:watched,episodeHistory:[...(Array.isArray(item.episodeHistory)?item.episodeHistory:[]),...events.slice(0,-1)].slice(-500)};
    if(!markWatched&&Number(item.curSeason)===season&&available.includes(Number(item.curEp))){
      const highest=highestWatchedEpisode(watched);
      base.curSeason=highest?.season||null;base.curEp=highest?.episode||null;
    }
    // Reuse the same progress summary and persistence rules, once for the
    // entire season instead of rebuilding every episode map for every tick.
    return applyEpisodeToggle(base,season,available[available.length-1],markWatched,events[events.length-1],false);
  }
  async function toggleEpisodeWatched(id,season,episode,{offerUndo=true,restoreSeasonEpisodes=null}={}){
    const key=String(id);if(episodeLogBusy.has(key))return;
    const index=mediaItems.findIndex(item=>String(item.id)===key),item=mediaItems[index];if(index<0||!item)return;
    const releases=releasedEpisodeMap(item),available=releases[season]||[];if(!available.includes(episode))return;
    const wasWatched=(watchedEpisodeMap(item,releases)[season]||[]).includes(episode),markWatched=!wasWatched,event={id:uuid(),kind:markWatched?"mark":"unmark",season,episode,watchedAt:nowISO()};
    const generation=persistenceGeneration;
    const original=item;episodeLogBusy.add(key);episodeLogFeedback={itemId:key,eventId:event.id,season,episode,label:`Saving S${season} E${episode}…`,saving:true};
    mediaItems[index]=Array.isArray(restoreSeasonEpisodes)?available.reduce((current,number)=>{
      const restoreWatched=restoreSeasonEpisodes.includes(number),isWatched=(watchedEpisodeMap(item,releases)[season]||[]).includes(number);
      return restoreWatched===isWatched?current:applyEpisodeToggle(current,season,number,restoreWatched,{...event,id:uuid(),episode:number,kind:restoreWatched?"mark":"unmark"},false);
    },item):applyEpisodeToggle(item,season,episode,markWatched,event);
    window.WatchLogGallery?.patchItem?.(mediaItems[index]);render();
    let saved=false;
    try{
      await persistLibrary(mediaItems,{background:true,precleaned:true});
      episodeLogFeedback={itemId:key,eventId:event.id,season,episode,label:markWatched?`✓ S${season} E${episode} marked watched`:`S${season} E${episode} unmarked`,saving:false};saved=true;
    }catch(error){
      console.error(error);const currentIndex=mediaItems.findIndex(row=>String(row.id)===key);if(currentIndex>=0)mediaItems[currentIndex]=original;
      episodeLogFeedback=null;alert("That episode could not be saved. Please try again.");
    }finally{
      episodeLogBusy.delete(key);render();
      if(saved&&offerUndo)showAppToast(markWatched?`S${season} E${episode} watched`:`S${season} E${episode} unwatched`,"success",6000,async()=>{
        if(generation!==persistenceGeneration)return;
        const current=mediaItems.find(row=>String(row.id)===key);
        const latest=current?.episodeHistory?.filter(row=>row.season===season).at(-1);
        if(!current||latest?.id!==event.id){showAppToast("This episode has changed since. Open it to update its progress.","warn");return;}
        if(await toggleEpisodeWatched(id,season,episode,{offerUndo:false,restoreSeasonEpisodes:watchedEpisodeMap(original,releases)[season]||[]})){
          window.WatchLogGallery?.refreshCurrent?.();showAppToast("Episode change undone.");
        }
      });
      if(saved)setTimeout(()=>{if(episodeLogFeedback?.eventId===event.id){episodeLogFeedback=null;render();}},1500);
    }
    return saved;
  }
  async function toggleSeasonWatched(id,season){
    const key=String(id);if(episodeLogBusy.has(key))return;
    const index=mediaItems.findIndex(item=>String(item.id)===key),item=mediaItems[index];if(index<0||!item)return;
    const releases=releasedEpisodeMap(item),episodes=releases[season]||[];if(!episodes.length)return;
    const watched=watchedEpisodeMap(item,releases)[season]||[],markWatched=!episodes.every(episode=>watched.includes(episode));
    const original=item;episodeLogBusy.add(key);
    const events=episodes.map(episode=>({id:uuid(),kind:markWatched?"mark":"unmark",season,episode,watchedAt:nowISO()}));
    mediaItems[index]=applySeasonToggle(item,season,markWatched,events);
    window.WatchLogGallery?.patchItem?.(mediaItems[index]);render();
    try{await persistLibrary(mediaItems,{background:true,precleaned:true});}
    catch(error){console.error(error);const currentIndex=mediaItems.findIndex(row=>String(row.id)===key);if(currentIndex>=0)mediaItems[currentIndex]=original;alert("That season could not be saved. Please try again.");}
    finally{episodeLogBusy.delete(key);render();}
  }
  async function saveTitleViewingStatus(id,status){
    if(!["Watched","Watching","Planned","Paused","Dropped"].includes(status))return false;
    const key=String(id);if(episodeLogBusy.has(key)){showAppToast("Wait for the episode change to finish.","warn");return false;}
    const index=mediaItems.findIndex(row=>String(row.id)===key),previous=mediaItems[index];if(!previous)return false;
    const previousStatus=previous.status==="Saved"?"Planned":previous.status||"Planned";
    if(previousStatus===status)return true;
    const generation=persistenceGeneration,updatedAt=nowISO(),updated={...previous,status,updatedAt,date:status==="Watched"?localISODate():(previous.date||localISODate())};
    completePlannedShow(updated,previousStatus,updatedAt);
    episodeLogBusy.add(key);mediaItems[index]=updated;
    try{await persistLibrary(mediaItems,{background:true,precleaned:true});if(generation===persistenceGeneration){render();showAppToast(`Viewing status changed to ${status}.`,"success");}return true;}
    catch(error){if(generation===persistenceGeneration){const currentIndex=mediaItems.findIndex(row=>String(row.id)===key);if(currentIndex>=0&&mediaItems[currentIndex]===updated)mediaItems[currentIndex]=previous;render();showAppToast("Viewing status could not be saved. Please retry.","warn");}return false;}
    finally{episodeLogBusy.delete(key);}
  }
  async function saveTitleNotes(id,notes,changes={}){
    const index=mediaItems.findIndex(row=>String(row.id)===String(id));if(index<0)return false;
    const previous=mediaItems[index],updated={...previous,...changes,updatedAt:nowISO()};
    if(notes!==undefined)updated.notes=notes;
    mediaItems[index]=updated;
    try{await persistLibrary(mediaItems,{background:true,precleaned:true});render();return true;}
    catch(error){const currentIndex=mediaItems.findIndex(row=>String(row.id)===String(id));if(currentIndex>=0&&mediaItems[currentIndex]===updated)mediaItems[currentIndex]=previous;return false;}
  }
  function closeEpisodeTrackerSheet(){activeEpisodeTrackerId="";activeEpisodeTrackerSeason=0;episodeTrackerModal.classList.add("hidden");setTimeout(applyPendingAppUpdate,0);}
  function openEpisodeTracker(id){
    const item=mediaItems.find(row=>String(row.id)===String(id));if(!isEpisodeTrackable(item))return;
    const releases=releasedEpisodeMap(item),seasons=Object.keys(releases).map(Number).sort((a,b)=>a-b),current=Number(item.curSeason||0);
    activeEpisodeTrackerId=String(id);activeEpisodeTrackerSeason=seasons.includes(current)?current:(seasons[seasons.length-1]||0);episodeTrackerModal.classList.remove("hidden");updateEpisodeTracker();
    if(episodeMetadataNeedsRefresh(item)){
      episodeTrackerRelease.textContent=`${episodeTrackerRelease.textContent} · Checking for new episodes…`;
      void scheduleMetadataRefresh(item);
      updateEpisodeTracker();
    }
    setTimeout(()=>{(activeEpisodeTrackerSeason?episodeTrackerSeason:closeEpisodeTracker).focus();},0);
  }
  function episodeTrackerEmptyState(item){
    if(metadataRefreshInFlight.has(String(item.id)))return {summary:"Checking episode schedule…",message:"Loading episode details. Please wait."};
    if(item.episodeScheduleVerified===true){
      const previouslyAired=Object.keys(positiveEpisodeMap(item.airedEpisodeCounts)).length>0||Number(item.curSeason||0)>0||Number(item.curEp||0)>0;
      if(previouslyAired)return {summary:"Episode list needs refreshing",message:"Previously released episodes could not be verified. Refresh this series; saved watch progress is retained."};
      return {summary:"No released episodes yet",message:"No released episodes are available for this series yet."};
    }
    return {summary:"Episode schedule unavailable",message:"The episode schedule could not be verified. Open Edit show details to check the selected series and refresh its details."};
  }
  function updateEpisodeTracker(){
    if(!activeEpisodeTrackerId||episodeTrackerModal.classList.contains("hidden"))return;
    const item=mediaItems.find(row=>String(row.id)===String(activeEpisodeTrackerId));if(!item){closeEpisodeTrackerSheet();return;}
    const releases=releasedEpisodeMap(item),counts=releasedEpisodeCounts(item),releasedSeasons=Object.keys(releases).map(Number).sort((a,b)=>a-b),latestSeason=releasedSeasons[releasedSeasons.length-1]||0;
    const watchedMap=watchedEpisodeMap(item,releases),highest=highestWatchedEpisode(watchedMap),feedback=episodeLogFeedback?.itemId===String(item.id)?episodeLogFeedback:null;
    if(!releasedSeasons.includes(activeEpisodeTrackerSeason))activeEpisodeTrackerSeason=releasedSeasons.includes(Number(item.curSeason||0))?Number(item.curSeason):latestSeason;
    const emptySchedule=episodeTrackerEmptyState(item);
    episodeTrackerTitle.textContent=item.title||"Show";
    episodeTrackerProgress.textContent=highest?`S${highest.season} E${highest.episode}`:"Not started";
    episodeTrackerRelease.textContent=latestSeason?`Released through S${latestSeason} E${counts[latestSeason]}`:emptySchedule.summary;
    episodeTrackerSeason.innerHTML=releasedSeasons.length?releasedSeasons.map(season=>`<option value="${season}"${season===activeEpisodeTrackerSeason?" selected":""}>Season ${season}</option>`).join(""):'<option value="">No seasons</option>';
    episodeTrackerSeason.disabled=!releasedSeasons.length;
    const available=releases[activeEpisodeTrackerSeason]||[],watched=new Set(watchedMap[activeEpisodeTrackerSeason]||[]),busy=episodeLogBusy.has(String(item.id));
    episodeTrackerSeasonSummary.textContent=available.length?`${watched.size} of ${available.length} released watched`:"";
    const next=nextWatchEpisode(item),nextButton=document.getElementById("episode-watch-next");
    nextButton.hidden=!next;nextButton.disabled=busy;
    nextButton.textContent=next?`Watch next · S${next.season} E${next.episode}`:"All caught up";
    episodeTrackerGrid.innerHTML=available.length?available.map(episode=>{
      const isWatched=watched.has(episode),isSaving=busy&&feedback?.season===activeEpisodeTrackerSeason&&feedback?.episode===episode;
      return`<button class="episode-tick${isWatched?" watched":""}" type="button" data-season="${activeEpisodeTrackerSeason}" data-episode="${episode}" aria-pressed="${isWatched}" aria-label="Season ${activeEpisodeTrackerSeason} episode ${episode}, ${isWatched?"watched":"not watched"}"${busy?" disabled":""}><span>Episode ${episode}</span><span class="episode-state">${isSaving?"Saving…":isWatched?"✓ Watched":"Mark watched"}</span></button>`;
    }).join(""):`<div class="episode-tracker-grid-empty">${esc(emptySchedule.message)}</div>`;
    const watchedTotal=Object.values(watchedMap).reduce((total,episodes)=>total+episodes.length,0);
    episodeTrackerLast.classList.toggle("unmarked",!watchedTotal&&!feedback);
    episodeTrackerLast.textContent=feedback?.label||(watchedTotal?`✓ ${watchedTotal} episode${watchedTotal===1?"":"s"} marked watched`:"No episodes have been marked watched yet.");
  }
  document.getElementById("episode-watch-next").addEventListener('click',()=>{
    const item=mediaItems.find(row=>String(row.id)===activeEpisodeTrackerId),next=item&&nextWatchEpisode(item);
    if(next)void toggleEpisodeWatched(item.id,next.season,next.episode);
  });
  closeEpisodeTracker.addEventListener('click',closeEpisodeTrackerSheet);
  episodeTrackerModal.addEventListener("click",event=>{if(event.target===episodeTrackerModal)closeEpisodeTrackerSheet();});
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!episodeTrackerModal.classList.contains("hidden"))closeEpisodeTrackerSheet();});
  episodeTrackerSeason.addEventListener('change',()=>{activeEpisodeTrackerSeason=Number(episodeTrackerSeason.value||0);updateEpisodeTracker();});
  episodeTrackerGrid.addEventListener("click",event=>{const button=event.target.closest("button[data-season][data-episode]");if(!button||!activeEpisodeTrackerId)return;toggleEpisodeWatched(activeEpisodeTrackerId,Number(button.dataset.season),Number(button.dataset.episode));});
  episodeTrackerEdit.addEventListener('click',()=>{const id=activeEpisodeTrackerId;closeEpisodeTrackerSheet();if(id)openEdit(id);});
  function recentAdditionTime(item){
    const time=Date.parse(item?.createdAt||'');
    return Number.isFinite(time)?time:0;
  }
  function sortMediaRows(rows){
    const list=[...rows],groups=new Map(),now=Date.now();
    if(typeof activeFilter!=='undefined'&&activeFilter==='Recent'){
      const added=new Map(list.map(item=>[item,recentAdditionTime(item)]));
      list.sort((a,b)=>added.get(b)-added.get(a)||titleCollator.compare(a.title||'',b.title||''));
      return{rows:list,groups};
    }
    if(['latest','lastViewed','completion'].includes(activeSort)){
      const ranks=new Map(list.map(item=>[item,viewerRank(item,activeSort)]));
      list.sort((a,b)=>ranks.get(b)-ranks.get(a)||titleCollator.compare(a.title||'',b.title||''));
      return {rows:list,groups};
    }
    // Keys live for this sort only: progress edits and release rollovers must
    // always be reflected on the next render, including in-place edits.
    const currentInfo=new Map(),releaseInfo=new Map();
    const currentSort=!["release","title","platform","watched","shows"].includes(activeSort);
    if(currentSort)for(const item of list)currentInfo.set(item,currentSortInfo(item,now));
    if(activeSort==="recent"||activeSort==="release")for(const item of list)releaseInfo.set(item,releaseSortInfo(item,now));
    if(activeSort==="current")list.sort((a,b)=>compareCurrentOrder(a,b,now,currentInfo));
    else if(activeSort==="recent")list.sort((a,b)=>compareRecentOrder(a,b,now,currentInfo,releaseInfo));
    else if(activeSort==="release")list.sort((a,b)=>compareReleaseRecency(a,b,now,releaseInfo));
    else if(activeSort==="title")list.sort((a,b)=>titleCollator.compare(a.title||"",b.title||""));
    else if(activeSort==="platform")list.sort((a,b)=>{
      const ap=String(a.platform||"").trim(),bp=String(b.platform||"").trim();
      if(!ap&&!bp)return titleCollator.compare(a.title||"",b.title||"");
      if(!ap)return 1;if(!bp)return-1;
      return titleCollator.compare(ap,bp)||titleCollator.compare(a.title||"",b.title||"");
    });
    else if(activeSort==="watched")list.sort((a,b)=>watchedSortTime(b)-watchedSortTime(a)||titleCollator.compare(a.title||"",b.title||""));
    else if(activeSort==="shows"){
      /* Calculate each family once. The old comparator recalculated the whole
         NCIS/FBI family scan for every comparison. */
      const context=createShowGroupContext(list);
      for(const item of list)groups.set(String(item.id),showGroupInfo(item,context));
      list.sort((a,b)=>{
        const ag=groups.get(String(a.id)),bg=groups.get(String(b.id));
        return titleCollator.compare(ag?.key||"",bg?.key||"")||titleCollator.compare(a.title||"",b.title||"");
      });
    }else list.sort((a,b)=>compareCurrentOrder(a,b,now,currentInfo));
    return{rows:list,groups};
  }
  function categoryControlsVisible(){return currentTab==="library"&&libraryOnlyPage&&Boolean(window.WatchLogGallery?.hasCategory?.());}
  function savedTitleControlsVisible(){return categoryControlsVisible()&&(savedShows||window.WatchLogGallery.getCategory()!=="Series");}
  function updateLibraryPageShell(){
    const category=window.WatchLogGallery?.getCategory?.()||"",controls=categoryControlsVisible();
    const featuresVisible=Boolean(currentUser&&savedTitleControlsVisible());
    if(featuresVisible)for(const button of pillBtns){
      button.setAttribute('aria-pressed',String(button.dataset.filter===activeFilter));
    }
    $("home-view").classList.toggle("hidden",libraryOnlyPage||calendarOnlyPage);
    const dashboard=$("library-dashboard"),showDashboard=Boolean(currentUser&&currentTab==="library"&&calendarOnlyPage&&selectedScheduleView!=="recurring");
    dashboard.classList.toggle("hidden",!showDashboard);
    if(showDashboard&&!dashboard.childElementCount){dashboard.innerHTML='<p class="dashboard-note" role="status">Loading calendar…</p>';dashboard._dashboardMarkup=null;}
    $("library-category-header").classList.toggle("hidden",!controls);
    const overview=controls&&category==="Series"&&!savedShows;
    const film=controls&&category==="Film";
    $('list-toolbar').classList.toggle('films-toolbar',film);
    $('film-controls').classList.toggle('hidden',!film);
    if(film){
      $('film-status').value=activeFilter;
      $('film-favourites').checked=libraryScope==='favourites';
    }else $('film-filter').setAttribute('aria-expanded','false');
    document.querySelector('[data-saved-shows]').classList.toggle("hidden",!overview);
    document.querySelector('[data-library-back]').setAttribute("aria-label",savedShows?"Back to Shows":"Back to Library");
    $("library-entry").classList.toggle("hidden",!libraryOnlyPage);
    $("library-collections").classList.toggle("hidden",!featuresVisible);
    $("library-features").classList.toggle("hidden",!featuresVisible);
    $("continue-watching").classList.add("hidden");
    updateLibraryTypeSelection(category);
    $("library-category-title").textContent=category==="All"?"All titles":category==="Film"?"Films":savedShows?"Saved shows":"Shows";
  }
  function updatePageShell(){
    renderLibraryMaintenance();
    updateLibraryPageShell();
    const heading=document.querySelector(".top-nav h1");
    if(currentTab==="library")heading.textContent=calendarOnlyPage?(selectedScheduleView==='recurring'?'Recurring shows':'Calendar'):libraryOnlyPage?"Library":"Home";
    heading.classList.toggle("hidden",currentTab!=="library"||categoryControlsVisible());
  }
  const PRIMARY_TAB_ORDER=["library","collection","calendar","search","settings"];
  const bottomTabs=document.querySelector(".bottom-tabs"),tabIndicator=document.querySelector(".tab-indicator");
  const tabBtns=[...bottomTabs.querySelectorAll(".tab-btn")].filter(button=>{
    if(PRIMARY_TAB_ORDER.includes(button.dataset.tab))return true;
    button.remove();return false;
  });
  bottomTabs.style.setProperty("--tab-count",tabBtns.length);
  const navigationMotionPreference=window.matchMedia("(prefers-reduced-motion: reduce)");
  let libraryTypeAnimation=null;
  function updateLibraryTypeSelection(category,forceMotion=false){
    const dock=$('library-entry'),indicator=dock.querySelector('.library-type-indicator');
    const index=category==='Series'?0:category==='Film'?1:-1;
    indicator.hidden=index<0;
    for(const button of dock.querySelectorAll('[data-gallery-category]')){
      const selected=button.dataset.galleryCategory===category;button.classList.toggle('active',selected);
      if(selected)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    }
    if(index<0||(!forceMotion&&dock.dataset.selection===String(index)))return;
    libraryTypeAnimation?.cancel();
    indicator.style.transform=`translateX(${index*100}%)`;
    dock.dataset.selection=String(index);
  }
  const libraryTypeDock=$('library-entry'),libraryTypeIndicator=libraryTypeDock.querySelector('.library-type-indicator');
  const libraryTypeButtons=[...libraryTypeDock.querySelectorAll('[data-gallery-category]')];
  libraryTypeDock.classList.toggle('native-type-motion',typeof libraryTypeIndicator.animate==='function');
  let libraryTypeDrag=null,suppressLibraryTypeClick=false,libraryTypeClickTimer=null;
  libraryTypeDock.addEventListener('pointerdown',event=>{
    const button=event.target.closest('[data-gallery-category]');
    if(libraryTypeDrag||event.isPrimary===false||event.button!==0||!button)return;
    suppressLibraryTypeClick=false;
    const first=libraryTypeButtons[0].getBoundingClientRect(),selected=libraryTypeIndicator.hidden?libraryTypeButtons.indexOf(button):Number(libraryTypeDock.dataset.selection)||0;
    libraryTypeDrag={id:event.pointerId,x:event.clientX,y:event.clientY,step:first.width,offset:libraryTypeIndicator.hidden?selected*first.width:libraryTypeIndicator.getBoundingClientRect().left-first.left,moved:false};
  });
  libraryTypeDock.addEventListener('pointermove',event=>{
    const drag=libraryTypeDrag;if(!drag||drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.moved){
      if(Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>8){libraryTypeDrag=null;return;}
      if(Math.abs(dx)<6)return;
      drag.moved=true;libraryTypeAnimation?.cancel();libraryTypeIndicator.hidden=false;
      libraryTypeDock.classList.add('is-dragging');libraryTypeDock.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    drag.position=Math.max(0,Math.min(drag.step,drag.offset+dx));
    libraryTypeIndicator.style.transform=`translateX(${drag.position}px)`;
    const preview=Math.round(drag.position/drag.step);
    if(drag.preview===preview)return;
    drag.preview=preview;
    libraryTypeButtons.forEach((button,index)=>button.classList.toggle('drag-preview',index===preview));
  });
  function finishLibraryTypeDrag(event,cancelled=false){
    const drag=libraryTypeDrag;if(!drag||drag.id!==event.pointerId)return;
    libraryTypeDrag=null;if(!drag.moved)return;
    suppressLibraryTypeClick=true;clearTimeout(libraryTypeClickTimer);
    libraryTypeClickTimer=setTimeout(()=>{suppressLibraryTypeClick=false;},250);
    libraryTypeDock.classList.remove('is-dragging');libraryTypeButtons.forEach(button=>button.classList.remove('drag-preview'));
    const current=window.WatchLogGallery?.getCategory?.()||'';
    const destination=cancelled?current:libraryTypeButtons[Math.round((drag.position??drag.offset)/drag.step)].dataset.galleryCategory;
    updateLibraryTypeSelection(destination,true);
    if(!cancelled&&destination!==current){goToTabHome('collection',destination);$('library-category-title').focus({preventScroll:true});}
    if(libraryTypeDock.hasPointerCapture(event.pointerId))libraryTypeDock.releasePointerCapture(event.pointerId);
  }
  libraryTypeDock.addEventListener('pointerup',event=>finishLibraryTypeDrag(event));
  libraryTypeDock.addEventListener('pointercancel',event=>finishLibraryTypeDrag(event,true));
  libraryTypeDock.addEventListener('lostpointercapture',event=>{if(event.target===libraryTypeDock&&!libraryTypeDock.hasPointerCapture(event.pointerId))finishLibraryTypeDrag(event,true);});
  libraryTypeDock.addEventListener('click',event=>{if(suppressLibraryTypeClick){suppressLibraryTypeClick=false;event.preventDefault();event.stopImmediatePropagation();}},true);
  navigationMotionPreference.addEventListener("change",()=>libraryTypeAnimation?.cancel());

  function updateTabSelection(tab){
    const index=tabBtns.findIndex(button=>button.dataset.tab===tab);
    if(index<0)return false;
    tabBtns.forEach(button=>{
      const selected=button.dataset.tab===tab;
      button.classList.toggle("active",selected);
      if(selected)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
    });
    // The indicator shares the active grid track throughout dock resizing.
    bottomTabs.style.setProperty("--tab-position",index);
    tabIndicator.style.transform="";
    return true;
  }

  updateTabSelection("library");
  let navigationDrag=null,suppressNavigationClick=false,navigationClickTimer=0;
  bottomTabs.addEventListener("pointerdown",event=>{
    if(navigationDrag||!event.isPrimary||event.button!==0||!event.target.closest(".tab-btn"))return;
    // Suppress the click generated by a drag, never the next deliberate tap.
    suppressNavigationClick=false;
    const first=tabBtns[0].getBoundingClientRect();
    navigationDrag={id:event.pointerId,x:event.clientX,y:event.clientY,step:first.width,
      offset:tabIndicator.getBoundingClientRect().left-first.left,moved:false};
  });
  bottomTabs.addEventListener("pointermove",event=>{
    const drag=navigationDrag;if(!drag||drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.moved){
      if(Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>8){navigationDrag=null;return;}
      if(Math.abs(dx)<6)return;
      drag.moved=true;
      bottomTabs.classList.add("is-dragging");bottomTabs.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    drag.position=Math.max(0,Math.min((tabBtns.length-1)*drag.step,drag.offset+dx));
    tabIndicator.style.transform="translateX("+drag.position+"px)";
    const preview=Math.round(drag.position/drag.step);
    if(drag.preview===preview)return;
    drag.preview=preview;
    tabBtns.forEach((button,index)=>button.classList.toggle("drag-preview",index===preview));
  });
  function finishNavigationDrag(event,cancelled=false){
    const drag=navigationDrag;if(!drag||drag.id!==event.pointerId)return;
    navigationDrag=null;
    if(!drag.moved)return;
    suppressNavigationClick=true;clearTimeout(navigationClickTimer);
    navigationClickTimer=setTimeout(()=>{suppressNavigationClick=false;},250);
    bottomTabs.classList.remove("is-dragging");
    tabBtns.forEach(button=>button.classList.remove("drag-preview"));
    const releaseX=Number.isFinite(event.clientX)?event.clientX:drag.x+(drag.position??drag.offset)-drag.offset;
    const index=tabBtns.reduce((closest,button,i)=>Math.abs(button.getBoundingClientRect().left+button.getBoundingClientRect().width/2-releaseX)<Math.abs(tabBtns[closest].getBoundingClientRect().left+tabBtns[closest].getBoundingClientRect().width/2-releaseX)?i:closest,0);
    const destination=cancelled?bottomTabs.dataset.activeTab:tabBtns[index].dataset.tab;
    updateTabSelection(destination);
    if(!cancelled)goToTabHome(destination);
    if(bottomTabs.hasPointerCapture(event.pointerId))bottomTabs.releasePointerCapture(event.pointerId);
  }
  bottomTabs.addEventListener("pointerup",event=>finishNavigationDrag(event));
  bottomTabs.addEventListener("pointercancel",event=>finishNavigationDrag(event,true));
  bottomTabs.addEventListener("lostpointercapture",event=>{
    // Touch starts with implicit capture on the button. Moving capture to the
    // bar releases that button first; its bubbling event is not a cancellation.
    if(event.target!==bottomTabs||bottomTabs.hasPointerCapture(event.pointerId))return;
    finishNavigationDrag(event,true);
  });
  bottomTabs.addEventListener("click",event=>{
    if(!suppressNavigationClick)return;
    suppressNavigationClick=false;event.preventDefault();event.stopImmediatePropagation();
  },true);

  function switchTab(tab){
    if(!PRIMARY_TAB_ORDER.includes(tab)&&tab!=="recurring")tab="library";
    if(typeof saveNavigationPosition==="function")saveNavigationPosition();
    if(tab==='calendar'&&!navigationApplying&&typeof monthStart!=='undefined'){monthStart=null;monthDay=0;scheduleRenderDirty=true;}
    selectedScheduleView=tab==='recurring'?'recurring':'';
    libraryOnlyPage=tab==="collection";calendarOnlyPage=tab==="calendar"||tab==='recurring';
    if(libraryOnlyPage&&!navigationApplying){activeFilter="Recent";pillBtns.forEach(button=>button.classList.toggle("active",button.dataset.filter===activeFilter));}
    const primaryTab=calendarOnlyPage?"calendar":tab;
    currentTab=libraryOnlyPage||calendarOnlyPage?"library":tab;
    updateTabSelection(primaryTab);
    bottomTabs.dataset.activeTab=primaryTab;
    const search=tab==="search",settings=tab==="settings";
    libraryView.classList.toggle("hidden",settings||search);
    settingsView.classList.toggle("hidden",!settings);
    $("discovery-view").classList.toggle("hidden",!search);
    document.body.classList.toggle("library-only-page",libraryOnlyPage);
    document.body.classList.toggle("calendar-only-page",calendarOnlyPage);
    updatePageShell();
    if(!search&&typeof pauseTitleSearch==='function'){
      try{pauseTitleSearch();}catch(error){console.warn('Could not close search',error);}
    }
    if(typeof setTitleSearchSheetOpen==='function')setTitleSearchSheetOpen(search);
    if(typeof renderScheduleNavigation==="function")renderScheduleNavigation(false,calendarOnlyPage);
    if(search){
      activateTitleSearch();if(typeof recordAppNavigation==="function")recordAppNavigation();return;
    }
    if(settings){
      showSettingsMenu();
    }
    else{
      $("list-label").textContent="Titles";
      scheduleNavigationRender();
    }
    if(typeof recordAppNavigation==="function")recordAppNavigation();
  }
  let lastSearchTap=-Infinity;
  bottomTabs.addEventListener('click',event=>{
    const button=event.target.closest('[data-tab]');
    if(!button||!tabBtns.includes(button))return;
    const tab=button.dataset.tab;
    const searchTap=tab==='search'&&event.detail>0;
    if(searchTap&&currentTab==='search'&&event.timeStamp-lastSearchTap<=400){
      lastSearchTap=-Infinity;
      // Keep focus inside the user gesture so iOS can open the keyboard.
      discoveryInput.focus({preventScroll:true});
      return;
    }
    lastSearchTap=searchTap?event.timeStamp:-Infinity;
    goToTabHome(tab,tab==='collection'?'Series':'');
  });
  libraryView.addEventListener('click',event=>{
    const category=event.target.closest('[data-gallery-category]');
    if(category){
      goToTabHome('collection',category.dataset.galleryCategory);
      $('library-category-title').focus({preventScroll:true});
      return;
    }
    if(event.target.closest('[data-find-title]')){goToTabHome('search');return;}
    if(event.target.closest('[data-full-library]')){goToTabHome('collection','All');return;}
    if(event.target.closest('[data-saved-shows]')){
      goToTabHome('collection','Series',true);
      $('library-category-title').focus({preventScroll:true});
      return;
    }
    if(event.target.closest('[data-library-back]')){
      if(savedShows){
        goToTabHome('collection','Series');
        document.querySelector('[data-saved-shows]').focus({preventScroll:true});
        return;
      }
      const type=window.WatchLogGallery.getCategory();
      goToTabHome('collection');
      document.querySelector('[data-gallery-category="'+type+'"]')?.focus({preventScroll:true});
    }
  });
  pillBtns.forEach(b=>b.addEventListener('click',()=>{pillBtns.forEach(x=>x.classList.remove("active"));b.classList.add("active");if(typeof saveNavigationPosition==="function")saveNavigationPosition();activeFilter=b.dataset.filter;render();if(typeof recordAppNavigation==="function")recordAppNavigation();}));
  $('film-status').addEventListener('change',event=>{
    [...pillBtns].find(button=>button.dataset.filter===event.target.value)?.click();
  });
  $('film-filter').addEventListener('click',event=>{
    const button=event.currentTarget;
    button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true'));
  });
  $('film-favourites').addEventListener('change',event=>{
    const select=$('library-collection-select');
    select.value=event.target.checked?'favourites':'';
    select.dispatchEvent(new Event('change'));
  });
  sortMode.addEventListener('change',e=>{activeSort=e.target.value;safeWriteJSON(SORT_KEY,activeSort);render();if(typeof recordAppNavigation==="function")recordAppNavigation();});

  const mediaSearchTextCache=new WeakMap();
  let renderFrame=0;
  let homeRenderDirty=true,libraryRenderDirty=true,scheduleRenderDirty=true;
  let homeRenderKey="",libraryRenderKey="",scheduleRenderKey="";
  function mediaSearchInfo(item){
    let value=mediaSearchTextCache.get(item);
    if(value===undefined){const title=normalizeTitle(item?.title),platform=normalizeTitle(item?.platform),aliases=[item?.alternateTitles,item?.alternate_titles,item?.titleAliases,item?.otherTitles,item?.metadata?.alternateTitles,item?.aliases,item?.originalTitle,item?.original_title,item?.aka].flatMap(value=>Array.isArray(value)?value:[value]).filter(value=>typeof value==="string").map(normalizeTitle);value={title,platform,aliases,text:[title,platform,...aliases].join(" ").trim()};mediaSearchTextCache.set(item,value);}
    return value;
  }
  function librarySearchScore(item,query,queryTokens){
    if(!query)return 1;
    const {title,platform,aliases,text}=mediaSearchInfo(item);
    if(title===query)return 1200;
    if(title.startsWith(query))return 1000-Math.min(100,title.length-query.length);
    if(title.includes(query))return 820;
    if(queryTokens.length&&queryTokens.every(token=>title.includes(token)))return 700;
    if(aliases.some(alias=>alias===query))return 680;
    if(aliases.some(alias=>alias.startsWith(query)))return 640;
    if(aliases.some(alias=>alias.includes(query)))return 580;
    if(platform===query)return 620;
    if(platform.includes(query))return 520;
    if(queryTokens.length&&queryTokens.every(token=>text.includes(token)))return 440;
    const length=Math.max(title.length,query.length);
    if(query.length>=3&&Math.abs(title.length-query.length)<=Math.max(2,Math.floor(length*.25))){
      const similarity=1-levenshteinNormalized(title,query)/length;
      if(similarity>=.72)return 300+Math.round(similarity*100);
    }
    return 0;
  }
  function itemMatchesCurrentView(item,query,queryTokens,now,scoreById=null){
    if(!item?.title)return false;
    if(currentTab==="watchlist"){
      if(upcomingSortInfo(item,now).rank===0)return false;
    }else if(currentTab==="history"&&item.status!=="Watched")return false;
    if(categoryControlsVisible()&&!["All","Recent"].includes(activeFilter)&&!(activeFilter==="Planned"&&(item.status==="Planned"||item.status==="Saved"))&&item.status!==activeFilter)return false;
    const score=librarySearchScore(item,query,queryTokens);
    if(scoreById)scoreById.set(String(item.id),score);
    return score>0;
  }
  function currentVisibleMediaRows(category="",includes=null){
    const query=normalizeTitle(searchQuery),queryTokens=query.split(" ").filter(Boolean),now=Date.now(),rows=[],scoreById=query?new Map():null;
    renderedLibrarySearch=query;
    for(const item of mediaItems){
      if(!item)continue;
      if(category==="Film"&&item.type!=="Film"||category==="Series"&&item.type==="Film")continue;
      if(includes&&!includes(item))continue;
      if(itemMatchesCurrentView(item,query,queryTokens,now,scoreById))rows.push(item);
    }
    const result=sortMediaRows(rows);
    if(query&&(typeof activeFilter==='undefined'||activeFilter!=='Recent'))result.rows.sort((a,b)=>(scoreById.get(String(b.id))||0)-(scoreById.get(String(a.id))||0));
    return result;
  }
  function reminderMarkup(item,isFilm,now=Date.now()){
    const upcoming=upcomingSortInfo(item,now);
    if(upcoming.rank===0)return"";
    const timed=upcoming.rank===2&&!upcoming.dateOnly&&!upcoming.streamingUnconfirmed&&Number.isFinite(upcoming.time),released=timed&&upcoming.time<=now;
    const attributes=`class="reminder${released?' released':''}"${timed?` data-reminder-release-at="${upcoming.time}"`:''} role="status"`;
    const text=upcoming.releaseSourceMismatch?"Availability to be confirmed":upcoming.rank===2?(upcoming.dateOnly?formatLocalWeekdayDate(new Date(upcoming.time)):formatLocalDateTime(new Date(upcoming.time))):"Date TBA";
    if(isFilm&&upcoming.kind==="film")return`<div ${attributes}><span>🎬 Film ${released?'Released':'Release'}</span><small>${esc(text)}</small></div>`;
    if(upcoming.kind==="episode"){
      const season=upcoming.season||item.nextSeasonNum||item.airingSeason||item.curSeason||"",label=`${season?`S${season} `:""}E${upcoming.number||"Next"}`;
      return`<div ${attributes}><span>📺 ${esc(label)} ${released?'Released':'Next Episode'}</span><small>${esc(text)}</small></div>`;
    }
    if(upcoming.kind==="season")return`<div ${attributes}><span>🔔 Season ${esc(upcoming.number||"Next")} ${released?'Released':'Premiere'}</span><small>${esc(text)}</small></div>`;
    return"";
  }
  function titleCardMarkup(item){
    const isFilm=item.type==="Film",trackable=isEpisodeTrackable(item),id=esc(item.id),title=esc(item.title);
    const poster=window.WatchLogGallery.poster(item);
    const release=isFilm&&item.filmReleaseDate?`${new Date(/^\d{4}-\d{2}-\d{2}$/.test(item.filmReleaseDate)?`${item.filmReleaseDate}T12:00:00Z`:item.filmReleaseDate).getTime()>Date.now()?"Releases":"Released"} ${(/^\d{4}-\d{2}-\d{2}$/.test(item.filmReleaseDate)?formatLocalDate(item.filmReleaseDate):formatLocalDateTime(item.filmReleaseDate))}`:"";
    const progress=!isFilm&&Number(item.curSeason)===0?"Not started":(!isFilm&&item.curSeason?`S${item.curSeason}${item.curEp!==null&&item.curEp!==undefined&&item.curEp!==""?` E${item.curEp}`:""}`:"");
    const known=!isFilm?knownSeasonTotal(item):0,summary=!isFilm?`${item.watchedSeasons??0} of ${known} seasons fully watched`:"",season=isFilm?release:[progress,summary].filter(Boolean).join(" • ");
    const pct=known?Math.round(Math.min(100,Math.max(0,(Number(item.watchedSeasons||0)/known)*100))):0;
    const status=item.status==="Saved"?"Planned":(item.status||"Planned"),last=trackable?lastLoggedEpisode(item):null;
    const tracking=trackable?`<div class="show-track-status${last?" marked":""}">${last?`✓ S${last.season} E${last.episode} watched · Track episodes`:"Track episodes"}</div>`:"";
    const rawRun=trackable?String(item.seriesStatus||item.showStatus||"").trim().toLowerCase():"";
    const runKey=rawRun==="ended"?"ended":rawRun.includes("cancel")?"cancelled":(rawRun.includes("hiatus")||rawRun.includes("to be determined")||rawRun==="tbd")?"hiatus":"";
    const runBadge=runKey?`<span class="gallery-run-status" data-run-status="${runKey}">${runKey==="ended"?"Ended":runKey==="cancelled"?"Cancelled":"Hiatus"}</span>`:"";
    const edit=trackable?`<button type="button" class="show-edit-button" data-edit-item="${id}" title="Edit ${title}" aria-label="Edit ${title}">✎</button>`:"";
    return`<div class="title-item" data-item-id="${id}" role="button" tabindex="0" aria-label="${trackable?`Track episodes for ${title}`:`Edit ${title}`}"><div class="item-row"><div class="item-icon">${poster}</div><div class="item-main"><span class="item-name">${title}</span><div class="item-sub"><span class="item-kind">${esc(item.type||"Series")}</span>${season?`<span class="item-progress-copy">${esc(season)}</span>`:""}</div><div class="platform"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg><span>${esc(item.platform||item.type||"")}</span></div>${!isFilm?`<div class="progress-line"><div class="progress"><div style="width:${pct}%"></div></div><span>${pct}%</span></div>`:""}${tracking}</div><div class="item-right"><div class="badge ${esc(status.toLowerCase())}">${esc(status)}</div>${runBadge}<span class="item-date">${esc(formatLocalDate(item.date))}</span>${edit}</div><span class="chevron">›</span></div>${reminderMarkup(item,isFilm)}</div>`;
  }
  let galleryCallbacksReady=false;
  function galleryOptions(overview,dashboardOnly=false){
    return{dashboardOnly,preparedRows:true,showsOverview:overview,showsRoot:$("library-shows"),showEvents:items=>calendarWindowEvents(items),added:recentAdditionTime,features:$("library-features"),filter:activeFilter,includes:typeof libraryScopeIncludes==="function"?libraryScopeIncludes:null,organise:typeof saveTitleOrganisation==="function"?saveTitleOrganisation:null,lists:typeof openTitleLists==="function"?openTitleLists:null,navigate:typeof recordAppNavigation==="function"?recordAppNavigation:null,manage:openBulkManage,upcoming:upcomingSortInfo,next:nextWatchEpisode,last:(item,watched)=>isEpisodeTrackable(item)?lastLoggedEpisode(item,watched):null,released:item=>releasedEpisodeMap(item),watched:watchedEpisodeMap,toggleEpisode:toggleEpisodeWatched,toggleSeason:toggleSeasonWatched,refreshEpisodes:(item,force=false)=>{
      if(!currentUser||!navigator.onLine||!isEpisodeTrackable(item)||(!force&&!episodeMetadataNeedsRefresh(item)))return Promise.resolve(false);
      return scheduleMetadataRefresh(item).then(updated=>{if(updated){render();window.WatchLogGallery?.refreshCurrent?.();}return updated;});
    },trackerArtwork:fetchOfficialTrackerArtwork,saveNotes:saveTitleNotes,saveStatus:saveTitleViewingStatus,
    titleDetails:fetchOfficialTitleDetails,sourceLinks:titleDetailsSourceLinks,remove:async(id)=>{const i=mediaItems.findIndex(row=>String(row.id)===String(id));if(i<0)return false;const old=mediaItems[i];confirmedLibraryDeletes.add(String(id));mediaItems.splice(i,1);try{await persistLibrary(mediaItems,{background:true,precleaned:true});render();return true;}catch(error){mediaItems.splice(i,0,old);return false;}},date:formatLocalDate,dateTime:formatLocalDateTime,reminder:reminderMarkup,edit:openEdit,track:openEpisodeTracker,render,back:()=>{if(currentTab!=="library")switchTab("library");},artwork:async item=>(await pinApi("catalog_search",{query:item.imdbId||item.title,country:"gb",artwork:true})).results,items:()=>mediaItems};
  }
  function render(navigationOnly=false){
    // A queued data refresh must win over a same-frame tab change.
    if(renderFrame){cancelAnimationFrame(renderFrame);renderFrame=0;navigationOnly=false;}
    if(!navigationOnly){
      homeRenderDirty=libraryRenderDirty=scheduleRenderDirty=true;
      settingsWatchStatsDirty=true;
      if(typeof refreshTitleSearchBadges==="function")refreshTitleSearchBadges();
      updatePageShell();
    }
    if(currentTab!=="library"){updateEpisodeTracker();return;}
    if(!currentUser){
      renderDashboard();$("library-shows")?.replaceChildren();window.WatchLogGallery?.clearArtwork?.();
      const features=$("library-features"),progress=$("continue-watching");
      if(features&&progress&&mediaList.contains(progress))features.append(progress);
      if(mediaList.contains(features))mediaList.before(features);
      mediaList.replaceChildren();mediaList._galleryMarkup=null;emptyState.classList.add("hidden");return;
    }
    if(calendarOnlyPage){
      $("list-toolbar").classList.add("hidden");mediaList.classList.add("hidden");emptyState.classList.add("hidden");$("library-shows")?.classList.add("hidden");
      const key=[currentUser.id,selectedScheduleView,selectedCalendarRange].join(":");
      if(!navigationOnly||scheduleRenderDirty||scheduleRenderKey!==key)renderDashboard();
      scheduleRenderDirty=false;scheduleRenderKey=key;updateEpisodeTracker();return;
    }
    if(libraryOnlyPage){
      const category=window.WatchLogGallery?.getCategory?.()||"";
      const key=[currentUser.id,category,savedShows,activeFilter,activeSort,searchQuery,libraryScope].join(":");
      const savedTitlesVisible=Boolean(savedTitleControlsVisible());
      const overview=categoryControlsVisible()&&category==="Series"&&!savedShows;
      $("list-toolbar").classList.toggle("hidden",!savedTitlesVisible);
      if(typeof sortMode!=="undefined")sortMode.disabled=libraryOnlyPage&&activeFilter==="Recent";
      mediaList.classList.toggle("hidden",!savedTitlesVisible);
      emptyState.classList.toggle("hidden",!savedTitlesVisible);
      $("library-shows").classList.toggle("hidden",!overview);
      const missingOverview=overview&&$("library-shows").childElementCount===0;
      if(!navigationOnly||libraryRenderDirty||libraryRenderKey!==key||missingOverview){
        if(typeof renderLibraryFeatures==="function")renderLibraryFeatures();
        const rows=savedTitlesVisible?currentVisibleMediaRows(category,typeof libraryScopeIncludes==="function"?libraryScopeIncludes:null).rows:[];
        emptyState.classList.toggle("hidden",!savedTitlesVisible||rows.length>0);
        if(window.WatchLogGallery){
          emptyState.classList.add("hidden");
          window.WatchLogGallery.mount(mediaList,rows,galleryOptions(overview,!savedTitlesVisible));galleryCallbacksReady=true;
        }
        mediaList.classList.toggle("hidden",!savedTitlesVisible);libraryRenderKey=key;libraryRenderDirty=false;
      }
      updateEpisodeTracker();return;
    }
    $("list-toolbar").classList.add("hidden");mediaList.classList.add("hidden");emptyState.classList.add("hidden");$("library-shows")?.classList.add("hidden");
    const key=String(currentUser.id);
    if(!navigationOnly||homeRenderDirty||homeRenderKey!==key||$("home-view").childElementCount===0){
      try{
        if(typeof renderHomeDashboard==="function")renderHomeDashboard();
      }catch(error){
        console.warn('Home shelves unavailable',error);
        const root=$("home-view");
        root._homeMarkup=null;
        const recent=mediaItems.filter(item=>item?.title&&!item.archived).sort((a,b)=>recentAdditionTime(b)-recentAdditionTime(a)).slice(0,12);
        root.innerHTML='<section class="home-section"><h2>Recently Added</h2><div class="home-carousel">'+recent.map(item=>'<button type="button" class="home-mark" data-home-item="'+esc(item.id)+'">'+esc(item.title)+'</button>').join('')+'</div><p role="status">Some sections are unavailable. Refresh to retry.</p></section>';
      }
      if(!galleryCallbacksReady&&window.WatchLogGallery){window.WatchLogGallery.mount(mediaList,[],galleryOptions(false,true));galleryCallbacksReady=true;}
      homeRenderKey=key;homeRenderDirty=false;
    }
    updateEpisodeTracker();return;
  }
  const bulkDialog=document.createElement("dialog");bulkDialog.className="changelog-dialog bulk-dialog";bulkDialog.setAttribute("aria-labelledby","bulk-manage-title");bulkDialog.innerHTML='<header class="changelog-heading"><h2 id="bulk-manage-title">Manage titles</h2><button class="close-btn" type="button" aria-label="Close bulk actions">×</button></header><p>Select one or more titles. Mark watched ticks all released episodes only for planned shows that are not currently airing.</p><div id="bulk-title-options" class="bulk-title-options"></div><div class="notification-actions"><button type="button" data-bulk-action="watched" class="btn btn-secondary">Mark watched</button><button type="button" data-bulk-action="planned" class="btn btn-secondary">Plan</button><button type="button" data-bulk-action="hide" class="btn btn-secondary">Hide from Weekly Releases</button><button type="button" data-bulk-action="include" class="btn btn-secondary">Re-enable Weekly Releases</button><button type="button" data-bulk-action="remove" class="btn btn-danger">Remove selected</button></div>';
  document.body.appendChild(bulkDialog);
  const bulkOptions=bulkDialog.querySelector("#bulk-title-options"),bulkStatus=document.createElement("p");
  bulkStatus.id="bulk-manage-status";bulkStatus.setAttribute("role","status");bulkStatus.setAttribute("aria-live","polite");bulkOptions.after(bulkStatus);
  function openBulkManage(ids,label="Library"){
    const scope=new Set(ids.map(String)),rows=mediaItems.filter(item=>scope.has(String(item.id)));
    if(!rows.length)return;
    bulkDialog.querySelector("#bulk-manage-title").textContent=`Manage ${label.toLowerCase()} titles`;
    bulkOptions.innerHTML=rows.map(item=>`<label><input type="checkbox" value="${esc(item.id)}"><span>${esc(item.title)}</span></label>`).join("");
    bulkStatus.textContent="";bulkDialog.showModal();
  }
  bulkDialog.querySelector(".close-btn").addEventListener("click",()=>bulkDialog.close());
  bulkDialog.addEventListener("click",async event=>{
    const action=event.target.closest("[data-bulk-action]")?.dataset.bulkAction;if(!action)return;
    const ids=[...bulkOptions.querySelectorAll("input:checked")].map(input=>input.value);if(!ids.length){document.getElementById("bulk-manage-status").textContent="Select at least one title.";return;}
    if(action==="remove"&&!confirm(`Remove ${ids.length} selected title(s)? This cannot be undone.`))return;
    const selected=new Set(ids),updatedAt=nowISO();
    if(action==="remove"){
      for(const id of ids)confirmedLibraryDeletes.add(id);
      mediaItems=mediaItems.filter(item=>!selected.has(String(item.id)));
    }else for(const item of mediaItems){
      if(!selected.has(String(item.id)))continue;
      item.updatedAt=updatedAt;
      if(action==="planned")item.status="Planned";
      if(action==="hide")item.hideFromWeeklyReleases=true;
      if(action==="include")item.hideFromWeeklyReleases=false;
      if(action!=="watched")continue;
      const previousStatus=item.status;
      item.status="Watched";
      completePlannedShow(item,previousStatus,updatedAt);
    }
    const buttons=[...bulkDialog.querySelectorAll('[data-bulk-action]')];buttons.forEach(button=>{button.disabled=true;});
    render();bulkStatus.textContent='Saving changes…';
    try{await persistLibrary(mediaItems,{background:true,precleaned:true});bulkDialog.close();showAppToast(`Updated ${ids.length} title(s) on this device. Cloud sync will complete automatically.`,"success");}
    catch(error){bulkStatus.textContent='Saving needs attention. Your changes remain open and will retry automatically.';}
    finally{buttons.forEach(button=>{button.disabled=false;});}
  });
  let navigationRenderFrame=0;
  function scheduleNavigationRender(){
    if(navigationRenderFrame||renderFrame)return;
    navigationRenderFrame=requestAnimationFrame(()=>{
      navigationRenderFrame=0;
      render(true);
    });
  }
  function scheduleRender(){if(renderFrame)return;renderFrame=requestAnimationFrame(()=>{renderFrame=0;render();});}
  function openMediaRow(id,trigger=document.activeElement){
    const item=mediaItems.find(row=>String(row.id)===String(id));if(!item)return;
    const previous=typeof beginTitleNavigation==="function"?beginTitleNavigation():false;
    try{if(currentTab!=="library"&&currentTab!=="search")switchTab("library");if(!window.WatchLogGallery?.open?.(item.id,trigger))void openEdit(item.id);}
    finally{if(typeof endTitleNavigation==="function")endTitleNavigation(previous);}
  }
  mediaList.addEventListener("click",event=>{
    const edit=event.target.closest("[data-edit-item]");if(edit){event.stopPropagation();openEdit(edit.dataset.editItem);return;}
    const row=event.target.closest(".title-item[data-item-id]");if(row)openMediaRow(row.dataset.itemId,row);
  });
  mediaList.addEventListener("keydown",event=>{
    if(event.target.closest("[data-edit-item]"))return;
    const row=event.target.closest(".title-item[data-item-id]");
    if(row&&(event.key==="Enter"||event.key===" ")){event.preventDefault();openMediaRow(row.dataset.itemId,row);}
  });
