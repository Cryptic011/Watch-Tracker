/* Library dashboard. Uses the same released/watched episode rules as the tracker. */
function nextWatchEpisode(item,releases=releasedEpisodeMap(item),watched=watchedEpisodeMap(item,releases)){
  if(!isEpisodeTrackable(item))return null;
  for(const season of Object.keys(releases).map(Number).sort((a,b)=>a-b)){
    const seen=new Set(watched[season]||[]);
    for(const episode of releases[season]){
      if(!seen.has(episode))return{season,episode};
    }
  }
  return null;
}

function scheduleEpisodeAirTimes(item,releases=releasedEpisodeMap(item)){
  if(typeof regionalScheduleItem==="function")item=regionalScheduleItem(item);
  const times=new Map(),latestSeason=Number(item.airingSeason)||Math.max(0,...Object.keys(releases).map(Number));
  const rows=[
    {season:latestSeason,number:item.latestEpisodeNum,raw:item.latestEpisodeDate,releaseTimeConfirmed:item.latestEpisodeTimeConfirmed===true},
    ...(Array.isArray(item.recurringWeeklySchedule?.episodes)?item.recurringWeeklySchedule.episodes:[]),
    ...(Array.isArray(item.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[])
  ];
  for(const originalRow of rows){
    const row=typeof regionalScheduleEvent==="function"?regionalScheduleEvent(item,originalRow):originalRow;
    const season=Number(row?.season),episode=Number(row?.number),raw=typeof row?.raw==="string"?row.raw:"";
    if(!Number.isInteger(season)||season<1||!Number.isInteger(episode)||episode<1||!raw)continue;
    const dateOnly=isDateOnlyReleaseValue(raw,row?.releaseTimeConfirmed===true);
    const time=new Date(dateOnly?raw.slice(0,10)+"T12:00:00Z":raw).getTime();
    if(Number.isFinite(time))times.set(season+":"+episode,time);
  }
  return times;
}

function scheduleBehindLevel(item,now=new Date()){
  if(!isEpisodeTrackable(item))return "";
  const releases=releasedEpisodeMap(item),watched=watchedEpisodeMap(item,releases);
  if(item.episodeScheduleVerified!==true&&!Object.keys(releases).length)return "";
  const times=scheduleEpisodeAirTimes(item,releases);
  let behind=0;
  for(const [season,episodes] of Object.entries(releases)){
    const seen=new Set(watched[season]||[]);
    for(const episode of episodes){
      if(seen.has(episode))continue;
      const airTime=times.get(season+":"+episode);
      if(airTime!==undefined&&airTime+86400000>now.getTime())continue;
      if(++behind>2)return "red";
    }
  }
  return behind?"amber":"green";
}

function scheduleProgressMarker(item,markers=new Map()){
  if(markers.has(item.id))return markers.get(item.id);
  const level=scheduleBehindLevel(item);
  const marker=level?`<span class="release-progress-dot" data-behind-level="${level}" role="img" aria-label="${level==="green"?"Up to date":level==="red"?"More than two released episodes behind":"One or two released episodes behind"}"></span>`:"";
  markers.set(item.id,marker);return marker;
}

function watchStatistics(items){
  const rows=Array.isArray(items)?items:[];
  let filmsWatched=0,episodesWatched=0,showsInProgress=0,showsCompleted=0;
  for(const item of rows){
    if(item?.type==='Film'){
      if(String(item.status||'').toLowerCase()==='watched')filmsWatched++;
      continue;
    }
    if(!isEpisodeTrackable(item))continue;
    const releases=releasedEpisodeMap(item),map=watchedEpisodeMap(item,releases);
    episodesWatched+=Object.values(map).reduce((sum,episodes)=>sum+(Array.isArray(episodes)?episodes.length:0),0);
    const next=nextWatchEpisode(item,releases,map);
    if(next)showsInProgress++;
    else if(Object.values(map).some(episodes=>Array.isArray(episodes)&&episodes.length))showsCompleted++;
  }
  return{libraryCount:rows.length,filmsWatched,episodesWatched,showsInProgress,showsCompleted};
}

const DASHBOARD_WEEKDAY_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",weekday:"long"});
const DASHBOARD_DATE_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",day:"numeric",month:"short"});
const DASHBOARD_TIME_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",hour:"2-digit",minute:"2-digit"});
const DASHBOARD_PRIOR_DATE_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",weekday:"short",day:"numeric",month:"short"});
const DASHBOARD_DAY_HEADING_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",weekday:"long",day:"numeric",month:"short",year:"numeric"});
let selectedCalendarRange='upcoming',selectedScheduleView='';
function homeSchedulesVisible(){
  return Boolean(currentUser&&currentTab==='library'&&(typeof calendarOnlyPage==='undefined'||calendarOnlyPage));
}
function openScheduleView(view){
  if(!['recurring','calendar'].includes(view))return;
  goToTabHome(view==='calendar'?'calendar':'recurring');
}
function closeScheduleView(){goToTabHome('calendar');}
function renderScheduleNavigation(refreshSources=true,ensureActiveOpen=false){
  let root=document.getElementById('library-schedule-navigation');
  if(!root){
    root=document.createElement('div');root.id='library-schedule-navigation';
    root.className='home-schedules';
    document.getElementById('library-shows').after(root);
    root.addEventListener('click',event=>{const button=event.target.closest('[data-schedule-open]');if(button)openScheduleView(button.dataset.scheduleOpen);});
    for(const [key,label] of [['calendar','Calendar'],['recurring','Recurring shows']]){
      const panel=document.createElement('details');panel.className='home-schedule-panel';panel.dataset.homeSection=key;panel.open=key==='calendar';
      const summary=document.createElement('summary');summary.innerHTML='<h2>'+label+'</h2><span class="home-section-chevron" aria-hidden="true">⌄</span>';
      panel.append(summary);root.append(panel);
      panel.addEventListener('toggle',()=>{if(panel._skipNextToggle){panel._skipNextToggle=false;return;}if(homeSchedulesVisible())renderDashboard();});
    }
  }
  const account=String(currentUser?.id||'');
  if(root._account!==account){root._account=account;for(const panel of root.querySelectorAll('[data-home-section]'))panel.open=true;}
  const visible=homeSchedulesVisible();root.classList.toggle('hidden',!visible);
  const recurring=selectedScheduleView==='recurring';
  const recurringDashboard=document.getElementById('recurring-weekly-dashboard');
  if(recurringDashboard)recurringDashboard.classList.toggle('hidden',!visible||!recurring);
  if(ensureActiveOpen){
    const activePanel=root.querySelector(`[data-home-section="${recurring?'recurring':'calendar'}"]`);
    if(activePanel&&!activePanel.open){activePanel._skipNextToggle=true;activePanel.open=true;}
  }
  for(const panel of root.querySelectorAll('[data-home-section]'))panel.classList.toggle('hidden',!visible||(panel.dataset.homeSection==='recurring')!==recurring);
  const calendar=document.getElementById('library-dashboard');
  const calendarPanel=root.querySelector('[data-home-section="calendar"]');
  if(calendar&&calendar.parentElement!==calendarPanel)calendarPanel.append(calendar);
  if(refreshSources&&typeof refreshRegionalReleaseSources==='function')refreshRegionalReleaseSources();
}
function calendarRange(_range,now=new Date()){
  const today=new Date(now);today.setUTCHours(0,0,0,0);
  const weekStart=new Date(today);weekStart.setUTCDate(weekStart.getUTCDate()-(weekStart.getUTCDay()+6)%7);
  return{start:today,days:14,label:'Next 14 days',priorStart:weekStart,priorDays:(today.getUTCDay()+6)%7};
}
function calendarWindowEvents(items,range='upcoming',now=new Date()){
  const window=calendarRange(range,now),midnight=window.start.getTime();
  // The old implementation scanned the entire library twice: once for the
  // next 14 days and again for the current Monday-to-Sunday prior window.
  // One combined pass gives both views and keeps date-only releases together.
  const result=calendarEvents(items,window.priorStart,window.priorDays+window.days,now,window.start);
  const events=[],priorEvents=[],unconfirmed=new Map();
  for(const event of result.events){
    if(event.dateOnly&&event.item.type==='Series'){
      unconfirmed.set(event.item.id+'|'+event.label+'|'+event.raw,event);
    }else if(event.date.getTime()<midnight)priorEvents.push(event);
    else events.push(event);
  }
  return {...window,...result,start:window.start,days:window.days,events,priorEvents,
    unconfirmedTimes:[...unconfirmed.values()]};
}
function calendarEvents(items,now=new Date(),days=7,referenceNow=now,unknownFrom=now){
  const start=new Date(now);start.setUTCHours(0,0,0,0);
  const end=new Date(start);end.setUTCDate(end.getUTCDate()+days);
  const events=[],unknown=[],seen=new Set();
  const unknownStart=new Date(unknownFrom);unknownStart.setUTCHours(0,0,0,0);
  const nowTime=referenceNow.getTime(),unknownFromTime=unknownStart.getTime();
  let nextRefreshAt=0;
  const considerRefreshAt=time=>{
    if(time>nowTime&&(!nextRefreshAt||time<nextRefreshAt))nextRefreshAt=time;
  };
  for(const original of items){
    const item=typeof regionalScheduleItem==="function"?regionalScheduleItem(original):original;
    if(item.hideFromWeeklyReleases===true)continue;
    const trackable=isEpisodeTrackable(item);
    // Normalize release progress once per title. The result is also used by
    // the active-season guard and announcement builder below.
    const releases=trackable?releasedEpisodeMap(item):{};
    let candidates=[];
    if(item.type==='Film')candidates=[{raw:item.filmReleaseDate,label:'Film release',releaseTimeConfirmed:item.filmReleaseTimeConfirmed===true}];
    else if(trackable){
      candidates=[...(Array.isArray(item.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[]),...(Array.isArray(item.recurringWeeklySchedule?.episodes)?item.recurringWeeklySchedule.episodes:[]),{season:item.airingSeason,number:item.latestEpisodeNum,raw:item.latestEpisodeDate,title:item.latestEpisodeTitle,releaseTimeConfirmed:item.latestEpisodeTimeConfirmed===true}].filter(ep=>ep?.season&&ep.number).map(ep=>({raw:ep.raw,label:`S${ep.season} E${ep.number}`,title:ep.title||ep.name||item.episodeTitles?.[ep.season]?.[ep.number]||'',season:Number(ep.season),episode:Number(ep.number),releaseTimeConfirmed:ep.releaseTimeConfirmed===true}));
      if(item.nextEpisodeNum){
        const scheduled=(Array.isArray(item.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[]).find(ep=>Number(ep.number)===Number(item.nextEpisodeNum)&&String(ep.raw||"")===String(item.nextEpisodeDate||""));
        const activeSeason=Number(item.airingSeason||item.curSeason||0);
        const episodeSeason=Number(item.nextEpisodeNum)>1&&activeSeason?activeSeason:(item.nextSeasonNum||activeSeason||item.curSeason||0);
        const nextEpisodeSeason=Number(scheduled?.season||episodeSeason);
        candidates.push({title:item.nextEpisodeTitle||item.episodeTitles?.[nextEpisodeSeason]?.[item.nextEpisodeNum]||'',raw:item.nextEpisodeDate,label:`S${nextEpisodeSeason||'?'} E${item.nextEpisodeNum}`,season:nextEpisodeSeason,episode:Number(item.nextEpisodeNum),releaseTimeConfirmed:scheduled?.releaseTimeConfirmed===true||item.nextEpisodeTimeConfirmed===true});
      }
      const activeSeason=Number(item.airingSeason||item.curSeason||0);
      const activeSeasonContinues=activeSeason>0&&Number(item.nextSeasonNum)>activeSeason&&Number(item.nextEpisodeNum)>1&&(Boolean(item.nextEpisodeDate)||Boolean((releases||{})[activeSeason]?.length));
      if(item.nextSeasonNum&&!activeSeasonContinues&&!candidates.some(e=>e.season===Number(item.nextSeasonNum)&&e.episode===1))candidates.push({raw:item.nextSeasonDate,label:`Season ${item.nextSeasonNum}`,kind:'season',season:Number(item.nextSeasonNum),number:Number(item.nextSeasonNum),releaseTimeConfirmed:item.nextSeasonTimeConfirmed===true});
    }
    // The explicit provider schedule is first. A stale next pointer or
    // recurring snapshot cannot create another release for the same episode.
    const episodes=new Map();
    for(const candidate of candidates){
      const identity=candidate.episode?`${candidate.season}:${candidate.episode}`:candidate.kind==='season'?`${candidate.season}:1`:candidate.label;
      const previous=episodes.get(identity);
      // Conflicting dates must be resolved by the regional official-release
      // resolver before candidates reach the calendar. Do not let either UI
      // pointer or a stale schedule row arbitrarily override the other.
      if(!previous||(!Number.isFinite(Date.parse(previous.raw))&&Number.isFinite(Date.parse(candidate.raw))))episodes.set(identity,candidate);
      else if(!previous.title&&candidate.title)previous.title=candidate.title;
    }
    candidates=[...episodes.values()];
    const undated=[];let streamingUnconfirmed=false;
    for(const originalCandidate of candidates){
      const candidate=typeof regionalScheduleEvent==="function"?regionalScheduleEvent(item,originalCandidate):originalCandidate;
      if(candidate.suppressCalendarEvent)continue;
      if(!candidate.raw){undated.push(candidate);continue;}
      // Apply midnight only to the calendar projection. The saved film date
      // stays unconfirmed for showtimes and timed reminders.
      const sourceDateOnly=isDateOnlyReleaseValue(candidate.raw,candidate.releaseTimeConfirmed===true);
      const dateOnly=sourceDateOnly&&item.type!=='Film';
      const raw=sourceDateOnly&&item.type==='Film'?String(candidate.raw).slice(0,10)+'T00:00:00Z':candidate.raw;
      const date=new Date(dateOnly?String(raw).slice(0,10)+'T12:00:00Z':raw);
      if(!Number.isFinite(date.getTime()))continue;
      const eventTime=date.getTime();
      // Schedule the next calendar refresh from the same candidate scan.
      // This includes dates that have not entered the 14-day window yet.
      considerRefreshAt(eventTime-14*86400000);
      considerRefreshAt(eventTime);
      considerRefreshAt(eventTime+86400000);
      if(date<start||date>=end)continue;
      if(candidate.streamingUnconfirmed&&(!sourceDateOnly||candidate.releaseSourceMismatch)){
        if(date.getTime()>=unknownFromTime)streamingUnconfirmed=true;
        continue;
      }
      // Cross-device duplicates should never produce two identical release
      // cards while their records are being reconciled.
      const key=[String(item.title||"").toLowerCase().trim(),String(item.platform||"").toLowerCase().trim(),
        candidate.label,localISODate(date),date.getTime()].join("|");
      if(seen.has(key))continue;seen.add(key);
      events.push({...candidate,raw,item:candidate.releaseSchedule?{...item,platform:candidate.platform,releaseSchedule:candidate.releaseSchedule}:item,date,dateOnly});
    }
    // Watch status describes the user's intent, never release availability.
    // Only an explicit unreleased episode/season or a future release year
    // supports an announcement. Missing metadata alone is not a TBA release.
    const announcements=undated.filter(candidate=>{
      if(item.type==='Film')return false;
      if(candidate.episode)return !(releases[candidate.season]||[]).includes(candidate.episode);
      return !Object.keys(releases).some(season=>Number(season)>=Number(item.nextSeasonNum));
    }).map(candidate=>candidate.label);
    if(!announcements.length&&Number(item.releaseYear)>referenceNow.getUTCFullYear()&&
      !Object.values(releases).some(episodes=>episodes.length)&&
      !(item.type==='Film'?item.filmReleaseDate:item.seriesReleaseDate)&&
      !candidates.some(candidate=>candidate.raw))announcements.push(item.type==='Film'?'Film release':'Series premiere');
    if(streamingUnconfirmed)announcements.push('Streaming availability to be confirmed');
    if(announcements.length)unknown.push({...item,streamingPending:streamingUnconfirmed,announcement:[...new Set(announcements)].join(' / ')});
  }
  return{start,end,events:events.sort((a,b)=>a.date-b.date||a.item.title.localeCompare(b.item.title)),unknown,nextRefreshAt};
}
function pendingStreamingMarkup(items,attribute){
  if(!items.length)return '';
  return `<section class="release-pending" aria-label="Streaming dates awaiting confirmation"><h3>Streaming dates awaiting confirmation <span>${items.length}</span></h3><p>These shows have upcoming episode listings. Their availability in your viewing region is still being checked.</p><div class="release-tba-list">${items.map(item=>`<button type="button" class="release-tba-item" ${attribute}="${esc(item.id)}"><strong>${esc(item.title)}</strong><span>${esc(item.platform||'Streaming service to be confirmed')} · Date and time unconfirmed</span><span class="release-chevron" aria-hidden="true">›</span></button>`).join('')}</div></section>`;
}

function updateDashboardMarkup(root,markup){
  // Keep focus and expanded sections when a save/metadata refresh changes nothing.
  if(root._dashboardMarkup===markup)return;
  const expanded=new Set([...root.querySelectorAll('details[data-dashboard-section][open]')].map(node=>node.dataset.dashboardSection));
  root.innerHTML=markup;root._dashboardMarkup=markup;
  for(const node of root.querySelectorAll('details[data-dashboard-section]'))node.open=expanded.has(node.dataset.dashboardSection);
}

let recurringWeeklyTimer=null;
function recurringWeeklyShows(items,now=new Date()){
  const result=[],horizon=now.getTime()+14*86400000;
  let nextRefreshAt=0;
  const considerRefreshAt=time=>{
    if(time>now.getTime()&&(!nextRefreshAt||time<nextRefreshAt))nextRefreshAt=time;
  };
  for(const original of Array.isArray(items)?items:[]){
    const item=typeof regionalScheduleItem==="function"?regionalScheduleItem(original):original;
    if(!isEpisodeTrackable(item)||item.hideFromWeeklyReleases===true)continue;
    const stored=item.recurringWeeklySchedule;
    const scheduled=Array.isArray(item.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[];
    const activeSeason=Number(item.airingSeason||item.curSeason||0);
    const nextMatch=scheduled.find(row=>Number(row.number)===Number(item.nextEpisodeNum)&&row.raw===item.nextEpisodeDate);
    const nextSeason=Number(nextMatch?.season||(Number(item.nextEpisodeNum)===1?item.nextSeasonNum:activeSeason)||activeSeason);
    const rows=[
      {season:activeSeason,number:item.latestEpisodeNum,raw:item.latestEpisodeDate,releaseTimeConfirmed:item.latestEpisodeTimeConfirmed===true},
      {season:nextSeason,number:item.nextEpisodeNum,raw:item.nextEpisodeDate,releaseTimeConfirmed:item.nextEpisodeTimeConfirmed===true},
      {season:Number(item.nextSeasonNum),number:1,raw:item.nextSeasonDate,releaseTimeConfirmed:item.nextSeasonTimeConfirmed===true},
      ...(Array.isArray(stored?.episodes)?stored.episodes:[]),...scheduled];
    const pattern=weeklyReleasePattern(rows);
    const days=[...new Set((Array.isArray(stored?.days)?stored.days:pattern?.days||[]).filter(day=>Number.isInteger(day)&&day>=0&&day<7))];
    const episodes=[...new Map((pattern?.episodes||rows).filter(row=>row&&Number.isInteger(Number(row.season))&&Number(row.season)>0&&Number.isInteger(Number(row.number))&&Number(row.number)>0).map(row=>[row.season+":"+row.number,row])).values()];
    // Resolve all dated source rows once during this per-title pass. The
    // visible cards still use the deduplicated pattern rows below, while the
    // refresh deadline also accounts for dates not yet inside the 14-day view.
    const refreshRows=rows.filter(row=>row&&Number.isInteger(Number(row.season))&&Number(row.season)>0&&Number.isInteger(Number(row.number))&&Number(row.number)>0);
    const refreshEpisodes=refreshRows.map(row=>typeof regionalScheduleEvent==='function'?regionalScheduleEvent(item,row):row);
    for(const row of refreshEpisodes){
      if(!row?.raw||row.suppressCalendarEvent)continue;
      const dateOnly=isDateOnlyReleaseValue(row.raw,row.releaseTimeConfirmed===true);
      const time=new Date(dateOnly?String(row.raw).slice(0,10)+"T12:00:00Z":row.raw).getTime();
      if(!Number.isFinite(time))continue;
      considerRefreshAt(time-14*86400000);
      considerRefreshAt(time);
      considerRefreshAt(time+86400000);
    }
    const timelineItem=typeof releaseTimelineItem==='function'?releaseTimelineItem(original):original;
    if(timelineItem?.nextEpisodeDate){
      const raw=String(timelineItem.nextEpisodeDate),dateOnly=isDateOnlyReleaseValue(raw,timelineItem.nextEpisodeTimeConfirmed===true);
      const time=new Date(dateOnly?raw.slice(0,10)+"T12:00:00Z":raw).getTime();
      if(Number.isFinite(time)){
        considerRefreshAt(time-14*86400000);
        considerRefreshAt(time);
        considerRefreshAt(time+86400000);
      }
    }
    const regionalEpisodes=episodes.map(row=>typeof regionalScheduleEvent==='function'?regionalScheduleEvent(item,row):row);
    const dated=regionalEpisodes.filter(row=>!row.streamingUnconfirmed&&!row.suppressCalendarEvent)
      .map(row=>({...row,date:new Date(isDateOnlyReleaseValue(row.raw,row.releaseTimeConfirmed===true)?String(row.raw).slice(0,10)+"T12:00:00Z":row.raw)}))
      .filter(row=>Number.isFinite(row.date.getTime())).sort((left,right)=>left.date-right.date);
    // A dated announcement is enough; a second weekly occurrence is not required.
    days.splice(0,days.length,...new Set(dated.map(row=>row.date.getUTCDay())));
    for(const day of days){
      const releases=dated.filter(row=>row.date.getUTCDay()===day);
      const next=releases.find(row=>row.date.getTime()+86400000>now.getTime());
      // A previous broadcast weekday never establishes an unannounced return.
      // Only confirmed releases within the next two weeks occupy a day.
      if(!next||next.date.getTime()>horizon)continue;
      const batch=releases.filter(row=>row.date.getTime()===next.date.getTime());
      result.push({item:next.releaseSchedule?{...item,platform:next.platform,releaseSchedule:next.releaseSchedule}:item,day,date:next.date,episodes:batch,state:next.date>now?"upcoming":"released"});
    }
  }
  // Suppress duplicate schedule cards even before asynchronous cloud cleanup
  // finishes. Keep the entry with the stronger provider metadata.
  const unique=new Map();
  const quality=item=>Number(Boolean(item.tvmazeShowId))*5+Number(Boolean(item.imdbId))*3+
    Object.values(item.releasedEpisodes||{}).reduce((total,episodes)=>total+(Array.isArray(episodes)?episodes.length:0),0);
  for(const row of result){
    const key=[String(row.item.title||"").toLowerCase().trim(),String(row.item.platform||"").toLowerCase().trim(),
      row.day,row.date?.getTime()||"tba",row.episodes.map(ep=>`${ep.season}:${ep.number}`).sort().join(",")].join("|");
    const existing=unique.get(key);
    if(!existing||quality(row.item)>quality(existing.item))unique.set(key,row);
  }
  // Sort each weekday by the displayed local broadcast clock (01:00 before
  // 17:00), not by which future week has the first known episode. A date-only
  // announcement has no broadcast time and belongs after timed releases.
  const clockMinutes=row=>row.date&&row.episodes.length&&!/^\d{4}-\d{2}-\d{2}$/.test(String(row.episodes[0].raw||""))
    ?row.date.getUTCHours()*60+row.date.getUTCMinutes():Infinity;
  const sorted=[...unique.values()].sort((left,right)=>(left.day+6)%7-(right.day+6)%7||
    clockMinutes(left)-clockMinutes(right)||
    left.date.getTime()-right.date.getTime()||
    String(left.item.title).localeCompare(String(right.item.title)));
  Object.defineProperty(sorted,"nextRefreshAt",{value:nextRefreshAt,enumerable:false});
  return sorted;
}
function recurringWeekMarkup(rows,progressMarkers=new Map()){
  const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  return [1,2,3,4,5,6,0].map(day=>{
    const shows=rows.filter(row=>row.day===day&&!/^\d{4}-\d{2}-\d{2}$/.test(String(row.episodes[0]?.raw||'')));
    const cards=shows.map(row=>{
      const item=row.item,episodes=row.episodes.map(ep=>`S${ep.season} E${ep.number}${ep.title||item.episodeTitles?.[ep.season]?.[ep.number]?' · '+(ep.title||item.episodeTitles[ep.season][ep.number]):''}`).join(' / ');
      const key=`${item.type}:${item.imdbId||item.tvmazeShowId||item.id}`;
      return `<button type="button" class="release-card" data-recurring-open="${esc(item.id)}" data-release-at="${esc(row.episodes[0]?.raw||'')}"><span class="calendar-poster"><span class="calendar-poster-fallback" aria-hidden="true">${esc(item.title.slice(0,1))}</span><img hidden alt="" data-art="${esc(key)}" decoding="async"></span><span class="release-card-copy"><strong class="release-show-title"><span>${esc(item.title)}</span>${scheduleProgressMarker(item,progressMarkers)}</strong><span class="release-episode">${esc(episodes)}</span><span class="release-time">${esc(DASHBOARD_TIME_FORMATTER.format(row.date))}${item.platform?' on '+esc(item.platform):''}</span></span></button>`;
    }).join('');
    return `<section class="recurring-weekday release-day${shows.length?' has-releases':''}" data-recurring-day="${day}" aria-label="${weekdays[day]}"><header class="release-day-heading"><span class="release-day-name">${weekdays[day]}</span>${!shows.length?'<span class="recurring-empty-label">No recurring shows</span>':''}</header>${cards}</section>`;
  }).join('');
}
function renderRecurringWeeklySchedule(){
  clearTimeout(recurringWeeklyTimer);recurringWeeklyTimer=null;
  if(document.visibilityState==="hidden")return;
  let root=document.getElementById("recurring-weekly-dashboard");
  if(!root){
    const library=document.getElementById("library-view");if(!library)return;
    root=document.createElement("div");root.id="recurring-weekly-dashboard";
    document.querySelector('[data-home-section="recurring"]').append(root);
    root.addEventListener("click",event=>{
      const button=event.target.closest("[data-recurring-open]");if(button)openMediaRow(button.dataset.recurringOpen,button);
    });
  }
  const available=Boolean(currentUser&&currentTab==='library'&&calendarOnlyPage&&selectedScheduleView==='recurring');
  root.classList.toggle("hidden",!available);
  if(!available){if(!currentUser){root.replaceChildren();root._dashboardMarkup=null;}return;}
  const now=new Date(),items=mediaItems.filter(item=>isEpisodeTrackable(item)&&item.hideFromWeeklyReleases!==true);
  const rows=recurringWeeklyShows(items,now);
  const progressMarkers=new Map();
  const days=recurringWeekMarkup(rows,progressMarkers);
  updateDashboardMarkup(root,`<section class="dashboard-section weekly-releases recurring-weekly-releases calendar-agenda" aria-label="Recurring weekly shows"><p class="calendar-period"><span>Monday–Sunday · GMT</span><button type="button" class="schedule-status-button" data-schedule-open="calendar">‹ Calendar</button></p><div class="release-week-list">${days}</div></section>`);
  window.WatchLogGallery?.observeScheduleArtwork?.(root,items);

  if(document.visibilityState==="visible"){
    recurringWeeklyTimer=setTimeout(render,recurringScheduleDelay([],now,[],rows.nextRefreshAt));
  }
}
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"){
    if(homeSchedulesVisible())renderDashboard();
    else if(typeof homeIsVisible==="function"&&homeIsVisible())renderHomeDashboard();
  }
  else{clearTimeout(recurringWeeklyTimer);recurringWeeklyTimer=null;}
});

function recurringScheduleDelay(rows,now=new Date(),items=[],precomputedNextRefreshAt){
  const midnight=new Date(now);midnight.setUTCHours(24,0,0,0);
  let deadline=midnight.getTime();
  for(const row of rows){
    if(!row.date)continue;
    for(const time of [row.date.getTime(),row.date.getTime()+86400000]){
      if(time>now.getTime())deadline=Math.min(deadline,time);
    }
  }
  if(precomputedNextRefreshAt!==undefined){
    const next=Number(precomputedNextRefreshAt);
    if(Number.isFinite(next)&&next>now.getTime())deadline=Math.min(deadline,next);
    return Math.max(1,deadline-now.getTime());
  }
  for(const original of items){
    const item=typeof releaseTimelineItem==='function'?releaseTimelineItem(original):original;
    if(!isEpisodeTrackable(item))continue;
    const airTimes=[...scheduleEpisodeAirTimes(original).values()];
    if(item.nextEpisodeDate)airTimes.push(new Date(isDateOnlyReleaseValue(item.nextEpisodeDate,item.nextEpisodeTimeConfirmed===true)?item.nextEpisodeDate.slice(0,10)+"T12:00:00Z":item.nextEpisodeDate).getTime());
    for(const airTime of airTimes){
      // Hidden releases enter the two-week window without requiring a reload.
      for(const time of [airTime-14*86400000,airTime,airTime+86400000])if(time>now.getTime())deadline=Math.min(deadline,time);
    }
  }
  return Math.max(1,deadline-now.getTime());
}

function profileStatusCounts(items){
  let watching=0,watchedCount=0,shows=0;
  for(const item of items){
    if(isEpisodeTrackable(item)){
      shows++;
      if(item.status==='Watching')watching++;
    }
    if(item.status==='Watched')watchedCount++;
  }
  return {watching,watchedCount,shows};
}

let settingsWatchStatsDirty=true;
function renderWatchStatistics(){
  if(!currentUser||currentTab!=="settings")return;
  const now=Date.now(),account=String(currentUser.id);
  const statsTarget=document.getElementById('settings-watch-statistics');
  if(!statsTarget||statsTarget.closest('.hidden'))return;
  if(!settingsWatchStatsDirty&&statsTarget._watchStatsAccount===account&&now-(statsTarget._watchStatsAt||0)<60000)return;
  const items=mediaItems.filter(item=>!item.archived);
  const today=new Date(now);
  const upcomingCount=releasesInNextWeek(calendarEvents(items,today,8,today).events,today).length;
  const {watching,watchedCount,shows}=profileStatusCounts(items);
  const stats=watchStatistics(mediaItems);
  const minutes=mediaItems.reduce((sum,item)=>sum+viewerProgress(item).done*viewingMinutes(item),0);
  // Compare the displayed totals, not a proxy based on aggregate episode counts.
  const watchSig=JSON.stringify([account,stats,minutes,watching,watchedCount,shows,items.length,upcomingCount]);
  const ring=(n,total)=>`<i class="stat-ring" aria-hidden="true" style="--share:${Math.round(n*100/(total||1))}%"></i>`;
  if(statsTarget._watchStatsSig!==watchSig||!statsTarget.firstChild)updateDashboardMarkup(statsTarget,`
    <header class="watch-statistics-heading"><h2 id="watch-statistics-title">Viewing statistics</h2></header>
    <div class="home-stats">
    <div class="watch-stat stat-active"><strong>${watching}</strong>${ring(watching,shows)}<span>Active shows</span></div>
    <div class="watch-stat stat-watched"><strong>${watchedCount}</strong>${ring(watchedCount,items.length)}<span>Total watched</span></div>
    <div class="watch-stat stat-episodes"><b>${stats.episodesWatched}</b><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="3"/><path d="m9 10 2 2 4-4M8 21h8"/></svg><span>Episodes logged</span></div>
    <button type="button" class="watch-stat stat-releases" data-open-agenda><b>${upcomingCount}</b><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-11 5h4m-2-2v4"/></svg><span>Upcoming releases</span><small>Next 7 days</small></button>
    </div>
    <div class="watch-statistics-grid">
      <div class="watch-stat"><strong>${durationLabel(minutes)}</strong><span>Estimated watch time</span></div>
      <div class="watch-stat"><strong>${stats.libraryCount}</strong><span>Library items</span></div>
      <div class="watch-stat"><strong>${stats.filmsWatched}</strong><span>Films watched</span></div>
      <div class="watch-stat"><strong>${stats.showsInProgress}</strong><span>Shows in progress</span></div>
      <div class="watch-stat"><strong>${stats.showsCompleted}</strong><span>Shows completed</span></div>
    </div>
    <p class="dashboard-note">When runtime is unknown, estimates use 45 minutes per episode and 110 minutes per film.</p>
    <button type="button" class="stats-heading-button" data-open-stats aria-haspopup="dialog">Stats &amp; Year in Review <span aria-hidden="true">›</span></button>`);
  statsTarget._watchStatsAccount=account;statsTarget._watchStatsAt=now;statsTarget._watchStatsSig=watchSig;settingsWatchStatsDirty=false;
}

function releaseAgendaDays({events,start,days:daysToShow},openAttribute='data-dashboard-open',progressMarkers=new Map()){
  const eventsByDay=new Map();
  for(const event of events){const key=localISODate(event.date);if(!eventsByDay.has(key))eventsByDay.set(key,[]);eventsByDay.get(key).push(event);}
  let days='';
  for(let offset=0;offset<daysToShow;offset++){
    const date=new Date(start);date.setUTCDate(date.getUTCDate()+offset);
    const key=localISODate(date),rows=eventsByDay.get(key)||[];
    if(!rows.length)continue;
    const dayLabel=DASHBOARD_DAY_HEADING_FORMATTER.format(date);
    // Group episodes of the same title airing at the same time into one compact card.
    const grouped=[],groupsByKey=new Map();
    for(const event of rows){
      const time=event.dateOnly?'Time TBA':DASHBOARD_TIME_FORMATTER.format(event.date);
      const groupKey=[event.item.id,time,event.item.platform||'',event.dateOnly?'date':'time'].join('|');
      let group=groupsByKey.get(groupKey);
      if(!group){group={key:groupKey,item:event.item,time,dateOnly:event.dateOnly,events:[],labels:new Set()};groupsByKey.set(groupKey,group);grouped.push(group);}
      if(!group.labels.has(event.label)){group.labels.add(event.label);group.events.push(event);}
    }
    days+=`<section data-release-day="${key}" class="release-day has-releases" aria-label="${esc(dayLabel)}">
      <header class="release-day-heading"><div><span class="release-day-name">${esc(dayLabel)}</span></div></header>
      ${grouped.length?grouped.map(group=>{
        const labels=group.events.map(event=>event.label);
        const episodeLabel=labels.length>1&&labels.every(label=>/^S\d+ E\d+$/.test(label))
          ?labels[0].match(/^S(\d+) E/)[0].replace(' E','')+' E'+labels.map(label=>Number(label.match(/E(\d+)/)[1])).join(', ')
          :labels.join(' · ');
        const location=isCinemaViewing(group.item)?' in theatre':group.item.platform?' on '+esc(group.item.platform):'';
        const episodeCopy=group.events.some(event=>event.title)?group.events.map(event=>event.label+(event.title?' · '+event.title:'')).join(' / '):episodeLabel;
        return `<button type="button" class="release-card" ${openAttribute}="${esc(group.item.id)}" data-release-at="${esc(group.events[0].raw)}">
          <span class="calendar-poster"><span class="calendar-poster-fallback" aria-hidden="true">${esc(group.item.title.slice(0,1))}</span><img hidden alt="" data-art="${esc(`${group.item.type}:${group.item.imdbId||group.item.tvmazeShowId||group.item.id}`)}" decoding="async"></span>
          <span class="release-card-copy"><strong class="release-show-title"><span>${esc(group.item.title)}</span>${scheduleProgressMarker(group.item,progressMarkers)}</strong><span class="release-episode">${esc(episodeCopy)}</span><span class="release-time">${esc(group.time)}${location}${group.dateOnly?'':`<span data-countdown="${group.events[0].date.getTime()}"></span>`}</span></span>
        </button>`;
      }).join(''):'<p class="release-empty">Nothing listed for this day</p>'}
    </section>`;
  }
  return days||'<p class="release-empty">No releases in this date range</p>';
}
function releaseAgendaPrior(priorEvents,openAttribute='data-dashboard-open',progressMarkers=new Map()){
  return `<details class="release-tba prior-releases" data-dashboard-section="prior"><summary><span>Prior Releases</span><span class="release-tba-count">${priorEvents.length}</span></summary><div class="release-tba-list">${priorEvents.map(event=>{
    const season=Number(event.season),episode=Number(event.episode);
    const trackable=Boolean(season>0&&episode>0&&typeof isEpisodeTrackable==='function'&&isEpisodeTrackable(event.item));
    const releases=trackable&&typeof releasedEpisodeMap==='function'?releasedEpisodeMap(event.item):{};
    const canCheck=Boolean(trackable&&(releases[season]||[]).includes(episode));
    const watched=canCheck&&typeof watchedEpisodeMap==='function'?(watchedEpisodeMap(event.item,releases)[season]||[]).includes(episode):false;
    const busy=canCheck&&typeof episodeLogBusy!=='undefined'&&episodeLogBusy.has(String(event.item.id));
    const openBtn=`<button type="button" class="release-tba-item" ${openAttribute}="${esc(event.item.id)}"><strong class="release-show-title"><span>${esc(event.item.title)}</span>${scheduleProgressMarker(event.item,progressMarkers)}</strong><span>${esc(event.label)} · ${esc(DASHBOARD_PRIOR_DATE_FORMATTER.format(event.date))}${event.dateOnly?' · Date only':' · '+esc(DASHBOARD_TIME_FORMATTER.format(event.date))}</span></button>`;
    if(!canCheck)return openBtn;
    return `<div class="prior-release-row">${openBtn}<button type="button" class="prior-quick-check${watched?' is-watched':''}" data-prior-toggle="${esc(event.item.id)}" data-season="${season}" data-episode="${episode}" aria-pressed="${watched}" aria-label="Mark ${esc(event.item.title)} ${esc(event.label)} ${watched?'unwatched':'watched'}"${busy?' disabled':''}>✓</button></div>`;
  }).join('')}${!priorEvents.length?'<p class="release-empty">No releases earlier this week</p>':''}</div></details>`;
}
function releaseAgendaDateOnly(events){
  if(!events.length)return '';
  const rows=events.map(event=>`<button type="button" class="release-tba-item" data-dashboard-open="${esc(event.item.id)}"><strong class="release-show-title">${esc(event.item.title)}</strong><span>${esc(event.label)} · ${esc(DASHBOARD_PRIOR_DATE_FORMATTER.format(event.date))}</span></button>`).join('');
  return `<details class="release-tba" data-dashboard-section="date-only"><summary><span>Dates without a confirmed time</span><span class="release-tba-count">${events.length}</span></summary><div class="release-tba-list">${rows}</div></details>`;
}
let monthStart=null,monthDay=0,countdownTimer=null;
function renderReleaseMonth(now){
  const start=monthStart,year=start.getUTCFullYear(),month=start.getUTCMonth();
  const days=new Date(Date.UTC(year,month+1,0)).getUTCDate(),offset=(start.getUTCDay()+6)%7;
  const {events}=calendarEvents(mediaItems,start,days,now);
  const counts=new Map();
  for(const event of events){
    const day=event.date.getUTCDate();counts.set(day,(counts.get(day)||0)+1);
  }
  const label=start.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
  const cells=Array.from({length:days},(_,i)=>{
    const day=i+1,count=counts.get(day)||0;
    return `<button type="button" data-month-day="${day}" aria-pressed="${day===monthDay}" aria-label="${day} ${label}, ${count} releases" ${day===1?'style="grid-column:'+(offset+1)+'"':''}>${day}<small>${count||''}</small></button>`;
  }).join('');
  const rows=monthDay?events.filter(event=>event.date.getUTCDate()===monthDay):events;
  return `<section class="dashboard-section calendar-agenda weekly-releases">
    <div class="watch-switch"><button data-month-step="-1" aria-label="Previous month">‹</button><strong>${label}</strong><button data-month-step="1" aria-label="Next month">›</button><button data-calendar-mode>Agenda</button></div>
    <div class="watch-month">${['M','T','W','T','F','S','S'].map(d=>'<span>'+d+'</span>').join('')}${cells}</div>
    <div class="release-week-list">${releaseAgendaDays({events:rows,start,days})}</div></section>`;
}
function tickReleaseCountdowns(){
  clearTimeout(countdownTimer);
  const root=document.getElementById('library-dashboard');
  if(document.visibilityState==='hidden'||!root||root.classList.contains('hidden')||currentTab!=='library'||!calendarOnlyPage)return;
  let delay=Infinity;
  for(const node of root.querySelectorAll('[data-countdown]')){
    const left=Number(node.dataset.countdown)-Date.now(),minutes=Math.ceil(left/60000);
    const label=left>0&&left<=86400000?' · in '+durationLabel(minutes):'';
    if(node.textContent!==label)node.textContent=label;
    if(left>0)delay=Math.min(delay,left>86400000?left-86400000:left-(minutes-1)*60000);
  }
  if(Number.isFinite(delay))countdownTimer=setTimeout(tickReleaseCountdowns,Math.min(delay+20,2147483647));
}
document.addEventListener('visibilitychange',tickReleaseCountdowns);
function renderDashboard(){
  // Schedule pages must not rebuild Home's feature shelves during navigation.
  renderScheduleNavigation();
  renderRecurringWeeklySchedule();
  const root=document.getElementById('library-dashboard');if(!root)return;
  renderWatchStatistics();
  const visible=Boolean(currentUser&&currentTab==='library'&&calendarOnlyPage&&selectedScheduleView!=='recurring');
  root.classList.toggle('hidden',!visible);if(!visible){if(!currentUser){root.replaceChildren();root._dashboardMarkup=null;}return;}
  const now=new Date(),progressMarkers=new Map();
  if(monthStart)updateDashboardMarkup(root,renderReleaseMonth(now));
  else{
  const schedule=calendarWindowEvents(mediaItems,'upcoming',now);
  updateDashboardMarkup(root,`<section class="dashboard-section weekly-releases calendar-agenda" aria-label="Release calendar"><p class="calendar-period"><span>Next 14 days · GMT</span><button type="button" class="schedule-status-button" data-calendar-mode>Month</button><button type="button" class="schedule-status-button" data-schedule-open="recurring">Recurring shows</button></p><div class="release-week-list">${releaseAgendaDays(schedule,'data-dashboard-open',progressMarkers)}</div>${releaseAgendaDateOnly(schedule.unconfirmedTimes)}${releaseAgendaPrior(schedule.priorEvents,'data-dashboard-open',progressMarkers)}</section>`);
  if(!recurringWeeklyTimer&&document.visibilityState==='visible')recurringWeeklyTimer=setTimeout(renderDashboard,recurringScheduleDelay([],now,[],schedule.nextRefreshAt));
  }
  window.WatchLogGallery?.observeScheduleArtwork?.(root,mediaItems);
  tickReleaseCountdowns();
}
document.getElementById('library-dashboard').addEventListener('click',event=>{
  const action=event.target.closest('[data-calendar-mode],[data-month-step],[data-month-day]');
  if(action){
    const now=new Date();
    if(action.hasAttribute('data-calendar-mode')){
      monthStart=monthStart?null:new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));monthDay=0;
    }else if(action.dataset.monthStep){
      monthStart=new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth()+Number(action.dataset.monthStep),1));monthDay=0;
    }else monthDay=monthDay===Number(action.dataset.monthDay)?0:Number(action.dataset.monthDay);
    renderDashboard();return;
  }
  const watch=event.target.closest('[data-dashboard-watch]');
  if(watch){
    const item=mediaItems.find(row=>String(row.id)===watch.dataset.dashboardWatch),next=item&&nextWatchEpisode(item);
    if(next&&next.season===Number(watch.dataset.season)&&next.episode===Number(watch.dataset.episode))void toggleEpisodeWatched(item.id,next.season,next.episode);
    return;
  }
  const priorToggle=event.target.closest('[data-prior-toggle]');
  if(priorToggle&&!priorToggle.disabled){void toggleEpisodeWatched(priorToggle.dataset.priorToggle,Number(priorToggle.dataset.season),Number(priorToggle.dataset.episode));return;}
  const open=event.target.closest('[data-dashboard-open]');if(open)openMediaRow(open.dataset.dashboardOpen,open);
});

async function refreshPrivateReminderHistory(){
  const panel=document.getElementById('private-reminder-history'),body=document.getElementById('reminder-history-body');
  const token=cloudSessionToken,accountId=currentUser?.id;
  if(!token||!accountId){panel.classList.add('hidden');return;}
  if(token!==cloudSessionToken||accountId!==currentUser?.id){panel.classList.add('hidden');return;}
  panel.classList.remove('hidden');
  try{
    const result=await reminderApi('private_history',{},token);
    if(token!==cloudSessionToken||accountId!==currentUser?.id)return;
    const status=row=>row.status==='sent'?'Accepted by push service':['retry','expired'].includes(row.status)&&row.attempts>=5?'Failed — retries exhausted':({retry:'Retry pending',pending:'Pending',expired:'Expired',failed:'Failed'}[row.status]||row.status);
    const history=(result.history||[]).map(row=>`<div class="dashboard-row"><div><strong>${esc(row.title||'Removed title')}</strong><small>${esc(row.label||'Reminder')} · ${esc(status(row))}</small><small>${esc(formatLocalDateTime(row.sent_at||row.scheduled_for))} · ${Number(row.attempts)||0} attempt(s)</small>${row.last_error?`<small>${esc(row.last_error)}</small>`:''}</div></div>`).join('');
    const upcoming=(result.upcoming||[]).map(row=>`<div class="dashboard-row"><div><strong>${esc(row.title)}</strong><small>${esc(row.label)} · ${esc(formatLocalDateTime(row.scheduled_for))}</small></div></div>`).join('');
    const suppressed=(result.suppressed||[]).map(row=>`<div class="dashboard-row"><div><strong>${esc(row.title)}</strong><small>${esc(row.label)} · Suppressed</small></div></div>`).join('');
    body.innerHTML=`<p class="dashboard-note">${result.enabledDevices} enabled device(s). A successful send means the push service accepted it; phone delivery is not confirmed.</p><h3>Upcoming reminders · Scheduled</h3>${upcoming||'<p>No scheduled reminders for enabled devices in the next seven days.</p>'}<h3>Suppressed</h3>${suppressed||'<p>No reminders suppressed.</p>'}<h3>Recent activity</h3>${history||'<p>No reminder attempts recorded yet.</p>'}`;
  }catch(error){if(token===cloudSessionToken&&accountId===currentUser?.id)body.textContent=error.message||'Could not load reminder history.';}
}
document.getElementById('refresh-reminder-history').addEventListener('click',async()=>{const dialog=document.getElementById('reminder-history-dialog'),body=document.getElementById('reminder-history-body');body.textContent='Loading reminders…';dialog.showModal();await refreshPrivateReminderHistory();});
document.getElementById('close-reminder-history').addEventListener('click',()=>document.getElementById('reminder-history-dialog').close());

// The timeline and the seven-day count share Calendar's verified events.
// Include day-only releases, without turning a placeholder into a showtime.
function airingSoonTimeline(events){
  const day=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
  const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'UTC'});
  const rows=[],shown=new Set();
  for(const {item,date,label,dateOnly} of events){
    if(shown.has(item.id))continue;
    shown.add(item.id);
    rows.push(`<button type="button" class="airing-row" data-home-item="${esc(item.id)}">
      <time datetime="${dateOnly?date.toISOString().slice(0,10):date.toISOString()}">${esc(day.format(date))}<span>${dateOnly?'Time TBA':clock.format(date)}</span></time>
      <span class="airing-title"><b>${esc(item.title)}</b><small>${esc([label,item.platform].filter(Boolean).join(' · '))}</small></span>
      <span aria-hidden="true">›</span></button>`);
    if(rows.length===3)break;
  }
  return rows.length?`<section class="home-section airing-soon"><header><h2>Airing soon</h2><button type="button" data-open-agenda>Calendar <span aria-hidden="true">›</span></button></header>
    <div class="airing-list">${rows.join('')}</div></section>`:'';
}

function collectWatchYears(items){
  const years=new Set();
  const add=value=>{
    const time=typeof value==='number'?value:Date.parse(String(value||''));
    if(!Number.isFinite(time))return;
    const year=new Date(time).getUTCFullYear();
    if(year>=1900&&year<=2100)years.add(year);
  };
  for(const item of Array.isArray(items)?items:[]){
    if(!item)continue;
    for(const event of Array.isArray(item.episodeHistory)?item.episodeHistory:[]){
      if(event&&event.kind!=='unmark')add(event.watchedAt);
    }
    if(item.type==='Film'&&item.status==='Watched')add(item.date||item.updatedAt||item.createdAt);
    add(item.createdAt);
  }
  return [...years].sort((a,b)=>b-a);
}

function buildYearStats(items,yearFilter='all'){
  const rows=Array.isArray(items)?items:[];
  const targetYear=yearFilter==='all'?null:Number(yearFilter);
  const monthlyEpisodes=Array(12).fill(0),monthlyFilms=Array(12).fill(0);
  const genreMap=new Map(),platformMap=new Map();
  const statusCounts={Watched:0,Watching:0,Planned:0,Paused:0,Dropped:0};
  let episodesLogged=0,filmsWatched=0,totalMinutes=0,totalRewatches=0,ratingSum=0,ratingCount=0;
  let totalReleasedEpisodes=0,totalWatchedEpisodes=0;
  const topRated=[],mostRewatched=[];
  const yearOf=value=>{
    const time=typeof value==='number'?value:Date.parse(String(value||''));
    if(!Number.isFinite(time))return null;
    const d=new Date(time);
    return {year:d.getUTCFullYear(),month:d.getUTCMonth()};
  };
  for(const item of rows){
    if(!item)continue;
    const normStatus=item.status==='Saved'?'Planned':(item.status||'Planned');
    if(Object.prototype.hasOwnProperty.call(statusCounts,normStatus))statusCounts[normStatus]++;
    const mins=typeof viewingMinutes==='function'?viewingMinutes(item):(item.type==='Film'?110:45);
    const rewatches=Math.max(0,Math.floor(Number(item.rewatchCount)||0));
    totalRewatches+=rewatches;
    if(rewatches>0)mostRewatched.push({id:item.id,title:item.title,count:rewatches,type:item.type});
    const rating=Number(item.personalRating);
    if(Number.isFinite(rating)&&rating>0){
      const clamped=Math.min(10,Math.max(1,rating));
      ratingSum+=clamped;ratingCount++;
      topRated.push({id:item.id,title:item.title,rating:clamped,type:item.type});
    }
    const platformName=String(item.platform||'').trim()||'Unspecified';
    if(!platformMap.has(platformName))platformMap.set(platformName,{name:platformName,titles:0,watched:0,active:0,minutes:0});
    const plat=platformMap.get(platformName);
    plat.titles++;
    if(normStatus==='Watching')plat.active++;
    if(normStatus==='Watched')plat.watched++;
    const rawGenres=item.genres?.length?item.genres:item.verifiedDetails?.genres||item.genre||'';
    const genreList=(Array.isArray(rawGenres)?rawGenres:String(rawGenres).split(/[,|]/)).map(g=>String(g?.name||g||'').trim()).filter(Boolean);
    let itemCounted=0;
    if(item.type==='Film'){
      if(normStatus==='Watched'){
        const d=yearOf(item.date||item.updatedAt||item.createdAt);
        if(targetYear===null||(d&&d.year===targetYear)){
          filmsWatched++;totalMinutes+=mins;plat.minutes+=mins;itemCounted=1;
          if(d)monthlyFilms[d.month]++;
        }
      }
      totalReleasedEpisodes+=1;
      if(normStatus==='Watched')totalWatchedEpisodes+=1;
    }else if(isEpisodeTrackable(item)){
      const releases=releasedEpisodeMap(item),watched=watchedEpisodeMap(item,releases);
      for(const eps of Object.values(releases))if(Array.isArray(eps))totalReleasedEpisodes+=eps.length;
      let watchedTotal=0;
      for(const eps of Object.values(watched))if(Array.isArray(eps))watchedTotal+=eps.length;
      totalWatchedEpisodes+=watchedTotal;
      if(targetYear===null){
        episodesLogged+=watchedTotal;
        const m=watchedTotal*mins;totalMinutes+=m;plat.minutes+=m;itemCounted=watchedTotal;
        for(const event of Array.isArray(item.episodeHistory)?item.episodeHistory:[]){
          if(!event||event.kind==='unmark')continue;
          const d=yearOf(event.watchedAt);
          if(d)monthlyEpisodes[d.month]++;
        }
      }else{
        const seenEvents=new Set();
        let yearEps=0;
        for(const event of Array.isArray(item.episodeHistory)?item.episodeHistory:[]){
          if(!event||event.kind==='unmark')continue;
          const d=yearOf(event.watchedAt);
          if(!d||d.year!==targetYear)continue;
          const ek=event.season+':'+event.episode;
          if(seenEvents.has(ek))continue;
          seenEvents.add(ek);
          yearEps++;monthlyEpisodes[d.month]++;
        }
        episodesLogged+=yearEps;
        const m=yearEps*mins;totalMinutes+=m;plat.minutes+=m;itemCounted=yearEps;
      }
    }
    if(targetYear===null||itemCounted>0){
      for(const genre of genreList){
        if(!genreMap.has(genre))genreMap.set(genre,{name:genre,count:0,minutes:0});
        const g=genreMap.get(genre);g.count++;g.minutes+=itemCounted*mins;
      }
    }
  }
  const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const monthly=monthlyEpisodes.map((episodes,i)=>({month:monthNames[i],episodes,films:monthlyFilms[i],total:episodes+monthlyFilms[i]}));
  const busiest=monthly.reduce((best,cur)=>cur.total>(best?.total||0)?cur:best,null);
  const genres=[...genreMap.values()].sort((a,b)=>b.count-a.count||b.minutes-a.minutes).slice(0,8);
  const platforms=[...platformMap.values()].sort((a,b)=>b.minutes-a.minutes||b.titles-a.titles).slice(0,10);
  topRated.sort((a,b)=>b.rating-a.rating||String(a.title).localeCompare(String(b.title)));
  mostRewatched.sort((a,b)=>b.count-a.count||String(a.title).localeCompare(String(b.title)));
  const completionRate=totalReleasedEpisodes?Math.round((totalWatchedEpisodes/totalReleasedEpisodes)*100):0;
  return {
    year:yearFilter,libraryCount:rows.length,episodesLogged,filmsWatched,totalMinutes,
    completionRate,totalRewatches,avgRating:ratingCount?ratingSum/ratingCount:0,ratingCount,
    statusCounts,monthly,busiestMonth:busiest?.total?busiest:null,genres,platforms,
    topRated:topRated.slice(0,5),mostRewatched:mostRewatched.slice(0,5)
  };
}

document.getElementById('settings-watch-statistics')?.addEventListener('click',event=>{
  if(event.target.closest('[data-open-stats]'))openStatsDialog();
  else if(event.target.closest('[data-open-agenda]'))switchTab('calendar');
});
let statsDialog=null;
function renderStatsDialogBody(year='all'){
  if(!statsDialog)return;
  const years=collectWatchYears(mediaItems);
  const data=buildYearStats(mediaItems,year);
  const maxMonth=Math.max(1,...data.monthly.map(m=>m.total));
  const maxGenre=Math.max(1,...data.genres.map(g=>g.count));
  const maxPlat=Math.max(1,...data.platforms.map(p=>p.minutes||p.titles));
  const yearOptions=`<option value="all"${year==='all'?' selected':''}>All time</option>`+years.map(y=>`<option value="${y}"${String(year)===String(y)?' selected':''}>${y}</option>`).join('');
  const monthsHTML=data.monthly.map(m=>`<div class="stats-month-col" title="${m.month}: ${m.episodes} ep, ${m.films} film(s)"><div class="stats-month-track"><span class="stats-month-bar" style="--pct:${Math.round(m.total*100/maxMonth)}%"></span></div><small>${m.month}</small></div>`).join('');
  const genreHTML=data.genres.length?data.genres.map(g=>`<div class="stats-bar-row"><div class="stats-bar-label"><span>${esc(g.name)}</span><b>${g.count}</b></div><div class="stats-bar-track"><span class="stats-bar-fill" style="--pct:${Math.round(g.count*100/maxGenre)}%"></span></div></div>`).join(''):'<p class="dashboard-note">Genre data appears as title details are refreshed.</p>';
  const platHTML=data.platforms.length?data.platforms.map(p=>{
    const pct=Math.round(((p.minutes||p.titles)/maxPlat)*100);
    const hours=p.minutes?durationLabel(p.minutes):'0m';
    return `<div class="stats-bar-row"><div class="stats-bar-label"><span>${esc(p.name)}</span><b>${p.titles} title${p.titles===1?'':'s'} · ${hours}</b></div><div class="stats-bar-track"><span class="stats-bar-fill stats-bar-platform" style="--pct:${pct}%"></span></div></div>`;
  }).join(''):'<p class="dashboard-note">Add platforms to titles to see streaming service usage.</p>';
  const ratedHTML=data.topRated.length?`<ul class="stats-highlight-list">${data.topRated.map(row=>`<li><button type="button" data-stats-open="${esc(row.id)}"><span>${esc(row.title)}</span><b>★ ${row.rating}/10</b></button></li>`).join('')}</ul>`:'<p class="dashboard-note">Rate shows and films (1–10) to see your top picks.</p>';
  const rewatchHTML=data.mostRewatched.length?`<ul class="stats-highlight-list">${data.mostRewatched.map(row=>`<li><button type="button" data-stats-open="${esc(row.id)}"><span>${esc(row.title)}</span><b>${row.count}×</b></button></li>`).join('')}</ul>`:'<p class="dashboard-note">Increment rewatch counts on favourite films or series to track them here.</p>';
  const statusHTML=Object.entries(data.statusCounts).map(([label,count])=>`<span class="badge ${label.toLowerCase()}">${label}: ${count}</span>`).join('');
  statsDialog.querySelector('[data-stats-body]').innerHTML=`
    <div class="stats-toolbar"><label for="stats-year-select">Period</label><select id="stats-year-select">${yearOptions}</select></div>
    <div class="stats-kpis">
      <div class="watch-stat"><strong>${durationLabel(data.totalMinutes)}</strong><span>Estimated watch time</span></div>
      <div class="watch-stat"><strong>${data.completionRate}%</strong><span>Completion rate</span></div>
      <div class="watch-stat"><strong>${data.episodesLogged}</strong><span>Episodes logged</span></div>
      <div class="watch-stat"><strong>${data.filmsWatched}</strong><span>Films watched</span></div>
      <div class="watch-stat"><strong>${data.ratingCount?data.avgRating.toFixed(1)+'/10':'—'}</strong><span>Avg personal rating</span></div>
      <div class="watch-stat"><strong>${data.totalRewatches}×</strong><span>Total rewatches</span></div>
    </div>
    <section class="stats-panel"><h3>Status breakdown</h3><div class="stats-status-row">${statusHTML}</div></section>
    <section class="stats-panel"><h3>Monthly activity${data.busiestMonth?` · Peak ${data.busiestMonth.month} (${data.busiestMonth.total})`:''}</h3><div class="stats-month-chart" role="img" aria-label="Monthly watch activity bar chart">${monthsHTML}</div></section>
    <section class="stats-panel"><h3>Streaming service usage</h3><div class="stats-bar-list">${platHTML}</div></section>
    <section class="stats-panel"><h3>Top genres</h3><div class="stats-bar-list">${genreHTML}</div></section>
    <section class="stats-panel"><h3>Top rated</h3>${ratedHTML}</section>
    <section class="stats-panel"><h3>Most rewatched</h3>${rewatchHTML}</section>`;
}

function openStatsDialog(year='all'){
  if(!statsDialog){
    statsDialog=document.createElement('dialog');
    statsDialog.id='stats-dialog';
    statsDialog.className='changelog-dialog stats-dialog';
    statsDialog.setAttribute('aria-labelledby','stats-dialog-title');
    statsDialog.innerHTML='<header class="changelog-heading"><h2 id="stats-dialog-title">Stats &amp; Year in Review</h2><button class="close-btn" type="button" data-stats-close aria-label="Close statistics">×</button></header><div class="changelog-body" data-stats-body></div>';
    document.body.append(statsDialog);
    statsDialog.addEventListener('click',event=>{
      if(event.target===statsDialog||event.target.closest('[data-stats-close]')){statsDialog.close();return;}
      const openBtn=event.target.closest('[data-stats-open]');
      if(openBtn){statsDialog.close();openMediaRow(openBtn.dataset.statsOpen,openBtn);}
    });
    statsDialog.addEventListener('change',event=>{
      if(event.target.id==='stats-year-select')renderStatsDialogBody(event.target.value);
    });
  }
  renderStatsDialogBody(year);
  if(!statsDialog.open)statsDialog.showModal();
}
