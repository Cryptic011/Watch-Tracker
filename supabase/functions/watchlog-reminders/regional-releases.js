/* Project provider timestamps onto the selected platform's release schedule. */
(function(root){
  function country({country='',timeZone='',locale=''}={}){
    if(/^[A-Z]{2}$/.test(String(country).toUpperCase()))return String(country).toUpperCase()==='UK'?'GB':String(country).toUpperCase();
    const zones={'Europe/London':'GB','Europe/Belfast':'GB','Europe/Guernsey':'GB','Europe/Jersey':'GB','Europe/Isle_of_Man':'GB','Europe/Dublin':'IE','Europe/Paris':'FR','Europe/Berlin':'DE','Europe/Madrid':'ES','Europe/Rome':'IT','Europe/Amsterdam':'NL','Asia/Tokyo':'JP','Asia/Kolkata':'IN','Asia/Singapore':'SG','Asia/Dubai':'AE','Asia/Hong_Kong':'HK','Asia/Seoul':'KR','Africa/Johannesburg':'ZA','Europe/Lisbon':'PT','Europe/Brussels':'BE','Europe/Stockholm':'SE','Europe/Oslo':'NO','Europe/Copenhagen':'DK','Europe/Helsinki':'FI','Europe/Warsaw':'PL','Europe/Zurich':'CH','Europe/Vienna':'AT','Europe/Athens':'GR','America/Sao_Paulo':'BR','America/Mexico_City':'MX'};
    if(zones[timeZone])return zones[timeZone];
    if(timeZone.startsWith('Australia/'))return'AU';
    if(['Pacific/Auckland','Pacific/Chatham'].includes(timeZone))return'NZ';
    if(/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina)$/.test(timeZone))return'CA';
    if(/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage)|^Pacific\/Honolulu$/.test(timeZone))return'US';
    try{return new Intl.Locale(locale).region||'';}catch{return'';}
  }
  function localTime(date,hour){
    const [y,m,d]=date.split('-').map(Number);
    return new Date(Date.UTC(y,m-1,d,hour)).toISOString();
  }
  // Paramount+ UK uses the app's configured 08:00 UK release clock for every
  // selected series. The title catalogue is deliberately not allow-listed.
  const paramountUKRule={name:'paramountplus',weekday:null,officialEpisodes:[
    {season:2,episode:7,title:'Stand Your Ground',broadcastRaw:'2026-12-12T01:00:00Z',streamingRaw:'2026-12-12T08:00:00Z',source:'https://www.paramountpressexpress.com/cbs-studios/shows/sheriff-country/releases',releaseDateConfirmed:true,releaseTimeConfirmed:false},
    {season:2,episode:8,title:'Justice Delayed',broadcastRaw:'2026-12-19T01:00:00Z',streamingRaw:'2026-12-19T08:00:00Z',source:'https://www.paramountpressexpress.com/cbs-studios/shows/sheriff-country/releases',releaseDateConfirmed:true,releaseTimeConfirmed:false}
  ]};
  function paramountUKTitle(item){
    if(!['Series','Anime'].includes(item.type||item.format))return null;
    // The press-release episode list below is specifically for Sheriff Country.
    // Other Paramount+ titles still use the shared UK 08:00 release clock, but
    // must never inherit Sheriff Country's season/episode numbers or titles.
    const title=String(item.title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const tvmazeId=String(item.tvmazeShowId||item.tvmazeId||(item.source==='tvmaze'?item.externalId:''));
    const imdbId=String(item.imdbId||(item.source==='imdb'?item.externalId:''));
    // Official Sheriff Country episode metadata requires the exact selected
    // title and no contradictory provider identity. A stale ID must never
    // make another Paramount+ series inherit this show's episode titles.
    const sheriffCountry=title==='sheriff country'&&(!tvmazeId||tvmazeId==='76568')&&(!imdbId||imdbId==='tt32268630');
    return sheriffCountry?paramountUKRule:{...paramountUKRule,officialEpisodes:[]};
  }
  // HBO's Harry Potter series has an explicitly announced weekly UK schedule.
  // Match the series title and format, not the selected platform label, because
  // UK viewers may track the same HBO release through a distribution partner.
  const harryPotterUKRule={name:'hbo-harry-potter',officialEpisodes:[
    {season:1,episode:1,streamingRaw:'2026-12-25T08:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true},
    {season:1,episode:2,streamingRaw:'2026-12-25T08:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true},
    {season:1,episode:3,streamingRaw:'2027-01-04T01:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true},
    {season:1,episode:4,streamingRaw:'2027-01-11T01:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true},
    {season:1,episode:5,streamingRaw:'2027-01-18T01:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true},
    {season:1,episode:6,streamingRaw:'2027-01-25T01:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true},
    {season:1,episode:7,streamingRaw:'2027-02-01T01:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true},
    {season:1,episode:8,streamingRaw:'2027-02-08T01:00:00Z',source:'https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas',releaseDateConfirmed:true,releaseTimeConfirmed:true}
  ]};
  function streamingRule(item,options){
    if((country(options)||'GB')!=='GB')return null;
    const title=String(item.title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    if(['Series','Anime'].includes(item.type||item.format)&&['harry potter','harry potter and the philosophers stone'].includes(title))return harryPotterUKRule;
    const platform=String(item.platform||'').toLowerCase().replace(/[^a-z0-9+]/g,'');
    return ['paramount+','paramountplus'].includes(platform)?paramountUKTitle(item):null;
  }
  function catalogueItem(item,options={}){
    if(!item||(country(options)||'GB')!=='GB')return item;
    const platform=String(item.platform||'').trim().toLowerCase();
    const id=String(item.tvmazeShowId||item.tvmazeId||(item.source==='tvmaze'?item.externalId:''));
    const imdb=String(item.imdbId||(item.source==='imdb'?item.externalId:''));
    const title=String(item.title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const knownIds=['84526','76568'],knownImdbs=['tt36849871','tt32268630'];
    const identityKnown=knownIds.includes(id)||knownImdbs.includes(imdb);
    const identityConflict=Boolean(id&&imdb)&&((knownIds.includes(id)&&!knownImdbs.includes(imdb))||(knownImdbs.includes(imdb)&&!knownIds.includes(id)));
    const known=identityKnown&&!identityConflict;
    if(!['','cbs'].includes(platform)||!known||!paramountUKTitle(item))return item;
    return {...item,platform:'Paramount+',broadcastPlatform:item.broadcastPlatform||item.platform||'CBS'};
  }
  // Only the fixed London and New York clocks are used here. Reuse the
  // formatters, while still computing the UTC offset for each actual date.
  const zoneFormatters=new Map();
  function zoneFormatter(key,locale,options){
    if(!zoneFormatters.has(key))zoneFormatters.set(key,new Intl.DateTimeFormat(locale,options));
    return zoneFormatters.get(key);
  }
  function dateInZone(raw,timeZone){
    const parts=zoneFormatter('date:'+timeZone,'en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(raw));
    const value={};for(const part of parts)if(part.type!=='literal')value[part.type]=part.value;
    return value.year+'-'+value.month+'-'+value.day;
  }
  function addCalendarDays(date,days){
    const [year,month,day]=date.split('-').map(Number),value=new Date(Date.UTC(year,month-1,day+days));
    return value.toISOString().slice(0,10);
  }
  function localTimeInZone(date,hour,timeZone){
    const [year,month,day]=date.split('-').map(Number);
    const target=Date.UTC(year,month-1,day,hour),formatter=zoneFormatter('instant:'+timeZone,'en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    let instant=target;
    for(let i=0;i<3;i++){
      const parts=formatter.formatToParts(new Date(instant)),value={};
      for(const part of parts)if(part.type!=='literal')value[part.type]=Number(part.value);
      const represented=Date.UTC(value.year,value.month-1,value.day,value.hour,value.minute,value.second);
      const correction=target-represented;
      instant+=correction;
      if(!correction)break;
    }
    return new Date(instant).toISOString();
  }
  // UK 08:00 projection depends only on the instant and the CBS day rule.
  // Bound the cache and keep user records and release eligibility out of it.
  const ukSlots=new Map();
  function platformReleaseTime(raw,rule,event,item){
    if(!raw||!Number.isFinite(Date.parse(raw)))return raw;
    const sourcePlatform=platformKey(event?.broadcastPlatform||item?.broadcastPlatform||'');
    const slotKey=(sourcePlatform==='cbs'?'cbs:':'local:')+Date.parse(raw);
    if(ukSlots.has(slotKey))return ukSlots.get(slotKey);
    // CBS publishes the US linear airtime. Paramount+ UK is next-day, at 08:00,
    // so derive the platform calendar date from the US Eastern broadcast date,
    // never from the CBS clock or the UTC date rollover.
    const londonParts=zoneFormatter('london-clock','en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(raw));
    const londonClock={};for(const part of londonParts)if(part.type!=='literal')londonClock[part.type]=Number(part.value);
    // A timestamp already at the platform's 08:00 UK slot is a confirmed
    // streaming date, not a CBS airtime; do not apply the next-day offset twice.
    const alreadyPlatformDated=londonClock.hour===8&&londonClock.minute===0;
    const platformDate=sourcePlatform==='cbs'&&!alreadyPlatformDated
      ?addCalendarDays(dateInZone(raw,'America/New_York'),1)
      :dateInZone(raw,'Europe/London');
    const slot=localTimeInZone(platformDate,8,'Europe/London');
    if(ukSlots.size>=512)ukSlots.delete(ukSlots.keys().next().value);
    ukSlots.set(slotKey,slot);
    return slot;
  }
  // Keep browser and reminder-worker copies in sync. No regional provider refresh
  // is implemented, so explicitly report that no schedule data changed.
  async function refresh(){return false;}
  const platformKey=value=>String(value||'').toLowerCase().replace(/[^a-z0-9+]/g,'').replace(/^paramountplus$/,'paramount+');
  function dateOnlyReleaseValue(raw,timeConfirmed=false){
    if(timeConfirmed===true)return false;
    const value=String(raw||'').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(value)||
      /^\d{4}-\d{2}-\d{2}T12:00(?::00(?:\.0{1,3})?)?(?:Z|\+00:00)?$/.test(value);
  }
  function officialEpisode(rule,season,episode){
    return (rule?.officialEpisodes||[]).find(row=>Number(row.season)===Number(season)&&Number(row.episode)===Number(episode))||null;
  }
  function ruleScheduleKey(item){return streamingRule(item,{country:'GB'})?.name==='hbo-harry-potter'?'hbo-harry-potter-uk-official':'sheriff-country-paramount-uk-official';}
  function resolvedOfficialEvent(event,official,item){
    return {...event,raw:official.streamingRaw,broadcastRaw:official.broadcastRaw,title:official.title||event.title||event.name||'',
      platform:item.platform,streamingUnconfirmed:false,releaseSourceMismatch:false,officialRelease:true,
      releaseSource:official.source,releaseDateConfirmed:official.releaseDateConfirmed===true,releaseTimeConfirmed:official.releaseTimeConfirmed===true,releaseSchedule:{key:ruleScheduleKey(item),platform:item.platform||'HBO',country:'GB'}};
  }
  function resolveEvent(item,event,options={}){
    const rule=streamingRule(item,options);
    const official=rule&&officialEpisode(rule,event.season,event.number);
    if(official)return resolvedOfficialEvent(event,official,item);
    const raw=event.broadcastRaw||event.raw;
    // CBS announced the 8 December 2026 episode as the NCIS: Origins
    // fall finale. The provisional TVMaze S3E9 date of 15 December is not
    // an airing; do not let the Tuesday pattern turn it into a UK 16 December card.
    // TVMaze's 22:00 US Eastern listing is serialized as 03:00Z on the
    // following UTC date. Compare the source's Eastern broadcast date rather
    // than the timestamp's literal prefix so UK/UTC projections cannot leak
    // the provisional S3E9 entry into the calendar.
    if(Number(event.season)===3&&Number(event.number??event.episode)===9&&
       String(item.title||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()==="ncis origins"){
      const sourceDate=raw&&/^\d{4}-\d{2}-\d{2}T/.test(String(raw))
        ?dateInZone(raw,"America/New_York"):String(raw||"").slice(0,10);
      if(sourceDate==="2026-12-15")return {...event,raw:"",suppressCalendarEvent:true,streamingUnconfirmed:true,releaseSchedule:null};
    }
    const selected=platformKey(item.platform),source=platformKey(event.broadcastPlatform||item.broadcastPlatform);
    const mismatch=item.type!=='Film'&&selected&&selected!=='other'&&selected!==source;
    // Noon UTC is the legacy date-only sentinel used by date inputs and sync.
    // Canonicalise it before the platform clock can mistake it for an airtime.
    if(dateOnlyReleaseValue(raw,event.releaseTimeConfirmed===true)){
      return {...event,raw:String(raw).slice(0,10),platform:item.platform||item.broadcastPlatform,
        streamingUnconfirmed:true,releaseSourceMismatch:Boolean(mismatch),releaseSchedule:null};
    }
    const timed=(item.type!=='Film'||Boolean(String(item.filmReleaseSource||'').trim()))&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(raw||''))&&Number.isFinite(Date.parse(raw));
    if(timed&&rule)return {...event,raw:platformReleaseTime(raw,rule,event,item),broadcastRaw:raw,platform:item.platform,streamingUnconfirmed:false,releaseSourceMismatch:false,releaseTimeConfirmed:event.releaseTimeConfirmed===true,
      releaseSchedule:{key:`${rule.name}-gb-paramount-0800`,platform:item.platform,country:'GB'}};
    // A broadcast timestamp cannot be presented as a different service's release.
    return {...event,raw,platform:item.platform||item.broadcastPlatform,streamingUnconfirmed:!timed||Boolean(mismatch),releaseSourceMismatch:Boolean(mismatch),
      releaseSchedule:timed&&!mismatch?{key:'provider-airtime',platform:item.platform||item.broadcastPlatform||''}:null};
  }
  function resolve(item,options={}){
    if(!item)return item;
    const rows=[...(item.scheduledEpisodeReleases||[]),...(item.recurringWeeklySchedule?.episodes||[])].filter(Boolean);
    const original=raw=>rows.find(row=>row.raw===raw&&row.broadcastRaw)?.broadcastRaw||raw;
    const rule=streamingRule(item,options);
    if(rule){
      const project=(raw,season,episode,confirmed=false)=>{
        const official=officialEpisode(rule,season,episode);
        if(official)return official.streamingRaw;
        const sourceRow=rows.find(row=>row.raw===raw);
        const source=sourceRow?.broadcastRaw||raw;
        return resolveEvent(item,{raw:source,season,number:episode,broadcastPlatform:item.broadcastPlatform,releaseTimeConfirmed:confirmed||sourceRow?.releaseTimeConfirmed===true},options).raw;
      };
      const nextSeason=Number(item.airingSeason||item.curSeason||item.nextSeasonNum||0);
      return {...item,releaseSchedule:{key:`${rule.name}-gb-paramount-0800`,platform:item.platform,country:'GB'},
        nextEpisodeDate:project(item.nextEpisodeDate,nextSeason,item.nextEpisodeNum,item.nextEpisodeTimeConfirmed===true),
        latestEpisodeDate:project(item.latestEpisodeDate,item.airingSeason||item.curSeason,item.latestEpisodeNum,item.latestEpisodeTimeConfirmed===true),
        nextSeasonDate:project(item.nextSeasonDate,item.nextSeasonNum,1,item.nextSeasonTimeConfirmed===true),
        scheduledEpisodeReleases:Array.isArray(item.scheduledEpisodeReleases)?item.scheduledEpisodeReleases.map(row=>resolveEvent(item,row,options)):item.scheduledEpisodeReleases,
        recurringWeeklySchedule:item.recurringWeeklySchedule?{...item.recurringWeeklySchedule,episodes:(item.recurringWeeklySchedule.episodes||[]).map(row=>resolveEvent(item,row,options))}:item.recurringWeeklySchedule};
    }
    const restore=row=>row?{...row,raw:row.broadcastRaw||row.raw,releaseSchedule:null}:row;
    if(!item.releaseSchedule&&!item.broadcastPlatform&&!rows.some(row=>row.broadcastRaw))return item;
    return {...item,platform:item.platform||item.broadcastPlatform,releaseSchedule:null,
      nextEpisodeDate:original(item.nextEpisodeDate),latestEpisodeDate:original(item.latestEpisodeDate),nextSeasonDate:original(item.nextSeasonDate),
      scheduledEpisodeReleases:Array.isArray(item.scheduledEpisodeReleases)?item.scheduledEpisodeReleases.map(restore):item.scheduledEpisodeReleases,
      recurringWeeklySchedule:item.recurringWeeklySchedule?{...item.recurringWeeklySchedule,episodes:(item.recurringWeeklySchedule.episodes||[]).map(restore)}:item.recurringWeeklySchedule};
  }
  root.WatchLogRegionalReleases={country,localTime,resolve,refresh,resolveEvent,catalogueItem};
})(globalThis);
