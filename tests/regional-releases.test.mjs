import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../assets/js/regional-releases.js',import.meta.url),'utf8');
function engine(){const c=vm.createContext({Intl,Date,URL,AbortSignal});vm.runInContext(source,c);return c.WatchLogRegionalReleases;}
test('NCIS: Origins provisional S3E9 is suppressed across UTC rollover, offsets and title formatting',()=>{
 const api=engine();
 const item={type:'Series',title:'NCIS: Origins',platform:'CBS',broadcastPlatform:'CBS'};
 for(const raw of ['2026-12-15T22:00:00-05:00','2026-12-16T03:00:00.000Z','2026-12-16T03:00:00Z']){
  const event=api.resolveEvent(item,{season:3,number:9,title:'TBA',raw},{country:'GB'});
  assert.equal(event.suppressCalendarEvent,true,raw);
  assert.equal(event.raw,'',raw);
 }
 const formatted=api.resolveEvent({...item,title:' NCIS :  Origins '},{season:3,number:9,title:'TBA',raw:'2026-12-16T03:00:00Z'},{country:'GB'});
 assert.equal(formatted.suppressCalendarEvent,true);
 const other=api.resolveEvent({...item,title:'NCIS'}, {season:3,number:9,raw:'2026-12-16T03:00:00Z'},{country:'GB'});
 assert.notEqual(other.suppressCalendarEvent,true);
});
test('Noon UTC sentinels remain date-only unless the source confirms a release time',()=>{
 const api=engine();
 const item={type:'Series',title:'Example',platform:'Disney+',broadcastPlatform:'Disney+'};
 const dateOnly=api.resolveEvent(item,{season:1,number:2,raw:'2026-12-11T12:00:00.000Z'},{country:'GB'});
 assert.equal(dateOnly.raw,'2026-12-11');
 assert.equal(dateOnly.streamingUnconfirmed,true);
 assert.equal(dateOnly.releaseSchedule,null);
 const confirmed=api.resolveEvent(item,{season:1,number:3,raw:'2026-12-11T12:00:00.000Z',releaseTimeConfirmed:true},{country:'GB'});
 assert.equal(confirmed.raw,'2026-12-11T12:00:00.000Z');
 assert.equal(confirmed.streamingUnconfirmed,false);
 const paramount=api.resolveEvent({...item,platform:'Paramount+',broadcastPlatform:'CBS'},
  {season:2,number:9,raw:'2026-12-11T12:00:00.000Z'},{country:'GB'});
 assert.equal(paramount.raw,'2026-12-11');
 assert.equal(paramount.streamingUnconfirmed,true);
 assert.equal(paramount.releaseSourceMismatch,true);
});
test('Catalogue defaults match verified UK streaming identities and preserve explicit choices and other regions',()=>{
 const api=engine(),item={title:'Marshals',format:'Series',tvmazeId:'84526',platform:'CBS'};
 assert.equal(api.catalogueItem(item,{country:'GB'}).platform,'Paramount+');
 assert.equal(item.platform,'CBS');
 for(const row of [{...item,tvmazeId:'1'},{...item,imdbId:'tt0000000'},{...item,format:'Film'},{...item,platform:'Prime Video'}])assert.equal(api.catalogueItem(row,{country:'GB'}),row);
 assert.equal(api.catalogueItem(item,{country:'US'}),item);
 assert.equal(api.resolve(item,{country:'GB'}).platform,'CBS','saved broadcast entries are never silently reassigned');
});
// Regression: stale provider rows must not override the official Paramount Press Express episode record.
test('Official Sheriff Country episode release overrides conflicting broadcast/provider dates everywhere',()=>{
 const api=engine(),item={type:'Series',title:'Sheriff Country',tvmazeShowId:'76568',imdbId:'tt32268630',platform:'Paramount+',broadcastPlatform:'CBS',
  airingSeason:2,nextEpisodeNum:7,nextEpisodeDate:'2026-12-05T01:00:00Z',
  scheduledEpisodeReleases:[{season:2,number:7,title:'Stand Your Ground',raw:'2026-12-05T01:00:00Z'}],
  recurringWeeklySchedule:{episodes:[{season:2,number:7,title:'Stand Your Ground',raw:'2026-12-05T01:00:00Z'}]}};
 const result=api.resolve(item,{country:'GB'});
 assert.equal(result.nextEpisodeDate,'2026-12-12');
 assert.equal(result.scheduledEpisodeReleases[0].raw,'2026-12-12');
 assert.equal(result.scheduledEpisodeReleases[0].broadcastRaw,undefined);
 assert.equal(result.recurringWeeklySchedule.episodes[0].raw,'2026-12-12');
 assert.equal(result.scheduledEpisodeReleases[0].officialRelease,true);
 assert.equal(result.scheduledEpisodeReleases[0].releaseDateConfirmed,true);
 assert.equal(result.scheduledEpisodeReleases[0].releaseTimeConfirmed,false,'the official source confirms next-day availability, not the exact UK hour');
 assert.match(result.scheduledEpisodeReleases[0].releaseSource,/paramountpressexpress\.com/);
 const page=api.resolveEvent(result,{season:2,number:7,raw:'2026-12-05T01:00:00Z'},{country:'GB'});
 assert.equal(page.raw,result.nextEpisodeDate);
 assert.equal(page.streamingUnconfirmed,true);
 const nextWeek=api.resolveEvent(result,{season:2,number:8,raw:'2026-12-12T01:00:00Z'},{country:'GB'});
 assert.equal(nextWeek.raw,'2026-12-19');
 assert.equal(nextWeek.officialRelease,true);
 assert.equal(nextWeek.releaseDateConfirmed,true);
});
test('Airtimes stay unchanged across titles, countries and daylight-saving dates',()=>{
 const api=engine();
 for(const title of ['FBI','CIA','Marshals'])for(const region of ['GB','US','CA'])for(const raw of ['2026-11-03T01:00:00Z','2026-11-03T02:01:00Z','2026-03-30T00:30:00+01:00']){
  const item={title,type:'Series',platform:'CBS',broadcastPlatform:'CBS',nextEpisodeDate:raw},event={season:2,number:5,raw};
  assert.equal(api.resolve(item,{country:region}).nextEpisodeDate,raw);
  const result=api.resolveEvent(item,event,{country:region});
  assert.equal(result.raw,raw);assert.equal(result.streamingUnconfirmed,false);assert.equal(result.releaseSchedule.key,'provider-airtime');
  assert.equal(event.raw,raw);assert.equal(api.resolveEvent(item,result).raw,raw,'resolving twice never adds a delay');
 }
});
test('A regional refresh never requests or substitutes a different streaming time',async()=>{
 let calls=0;await engine().refresh([{type:'Series',tvmazeShowId:'59'}],{country:'GB'},()=>{calls++;});assert.equal(calls,0);
});
test('Previously adjusted events recover the original provider timestamp without preserving an invented streaming clock',()=>{
 const api=engine(),item={type:'Series',platform:'Paramount+',broadcastPlatform:'CBS',releaseSchedule:{key:'marshals-gb-paramount-8'},nextEpisodeDate:'2026-11-02T08:00:00Z',scheduledEpisodeReleases:[{season:2,number:4,raw:'2026-11-02T08:00:00Z',broadcastRaw:'2026-11-02T01:00:00Z'}]};
 const before=JSON.stringify(item),result=api.resolve(item);
 assert.equal(result.nextEpisodeDate,'2026-11-02T01:00:00Z');assert.equal(result.platform,'Paramount+');assert.equal(result.releaseSchedule,null);assert.equal(JSON.stringify(item),before);
 assert.equal(api.resolveEvent(result,result.scheduledEpisodeReleases[0]).streamingUnconfirmed,true);
 assert.equal(api.resolveEvent(item,item.scheduledEpisodeReleases[0]).raw,'2026-11-02T01:00:00Z');
});
test('A date without an airtime never gains an invented clock',()=>{
 const event=engine().resolveEvent({type:'Series'},{raw:'2026-11-03',season:1,number:2});assert.equal(event.raw,'2026-11-03');assert.equal(event.streamingUnconfirmed,true);
});
test('Changing a streaming platform never silently selects the old broadcaster or confirms its clock',()=>{
 const api=engine(),raw='2026-11-16T01:00:00Z';
 const item={type:'Series',title:'Marshals',tvmazeShowId:'84526',platform:'Prime Video',broadcastPlatform:'CBS',nextEpisodeDate:raw};
 const result=api.resolve(item,{country:'GB'}),event=api.resolveEvent(result,{raw},{country:'GB'});
 assert.equal(result.platform,'Prime Video');assert.equal(event.platform,'Prime Video');
 assert.equal(event.streamingUnconfirmed,true);assert.equal(event.releaseSchedule,null);
 const broadcast=api.resolveEvent({...item,platform:'CBS'},{raw},{country:'GB'});
 assert.equal(broadcast.raw,raw);assert.equal(broadcast.streamingUnconfirmed,false);
 const streaming=api.resolveEvent({...item,platform:'Paramount+'},event,{country:'GB'});
 assert.equal(streaming.raw,raw);assert.equal(streaming.releaseSourceMismatch,true);assert.equal(streaming.streamingUnconfirmed,true);
});
test('Equivalent platform names match the same provider without changing release instants',()=>{
 const api=engine(),raw='2027-01-12T20:00:00Z';
 for(const [selected,broadcast] of [['Disney+','Disney Plus'],['Apple TV+','Apple TV Plus'],['Prime Video','Amazon Prime Video'],['Paramount+','Paramount Plus']]){
  const event=api.resolveEvent({type:'Series',title:'Example',platform:selected,broadcastPlatform:broadcast},
   {season:1,number:2,raw},{country:'GB'});
  assert.equal(event.raw,raw,selected+'/'+broadcast);
  assert.equal(event.streamingUnconfirmed,false,selected+'/'+broadcast);
  assert.equal(event.releaseSourceMismatch,false,selected+'/'+broadcast);
 }
});
test('Device language does not turn France or Ireland into the UK and an explicit viewing region wins',()=>{
 const api=engine();assert.equal(api.country({timeZone:'Europe/Paris',locale:'en-GB'}),'FR');assert.equal(api.country({timeZone:'Europe/Dublin',locale:'en-GB'}),'IE');assert.equal(api.country({timeZone:'Europe/London',locale:'en-US'}),'GB');assert.equal(api.country({country:'US',timeZone:'Europe/London'}),'US');
});
test('Browser and deployed reminder worker share identical airtime rules',()=>assert.equal(source,fs.readFileSync(new URL('../supabase/functions/watchlog-reminders/regional-releases.js',import.meta.url),'utf8')));

test('Film alerts still require a verified release source as well as a clock time',()=>{
 const event={raw:'2026-11-03T01:00:00Z'},api=engine();
 assert.equal(api.resolveEvent({type:'Film'},event).streamingUnconfirmed,true);
 assert.equal(api.resolveEvent({type:'Film',filmReleaseSource:'Manual'},event).streamingUnconfirmed,false);
});

test('Unknown Paramount+ UK schedules never inherit an assumed 08:00 release time',()=>{
 const api=engine();
 for(const title of ['Marshals','New Paramount title']){
  const raw='2026-11-13T20:00:00Z',item={title,type:'Series',platform:'Paramount+',broadcastPlatform:'CBS',nextEpisodeDate:raw,latestEpisodeDate:raw,nextSeasonDate:raw,
   scheduledEpisodeReleases:[{season:2,number:3,raw}],recurringWeeklySchedule:{episodes:[{season:2,number:3,raw}]}};
  const result=api.resolve(item,{country:'GB'});
  assert.equal(result.nextEpisodeDate,raw);
  assert.equal(result.latestEpisodeDate,raw);
  assert.equal(result.nextSeasonDate,raw);
  assert.equal(result.scheduledEpisodeReleases[0].raw,raw);
  assert.equal(result.recurringWeeklySchedule.episodes[0].raw,raw);
  const event=api.resolveEvent(item,{season:2,number:3,raw},{country:'GB'});
  assert.equal(event.raw,raw);
  assert.equal(event.streamingUnconfirmed,true);
  assert.equal(event.releaseSourceMismatch,true);
  assert.equal(event.releaseSchedule,null);
 }
});
test('Sheriff Country official release dates do not invent an unconfirmed clock',()=>{
 const api=engine(),item={title:'Sheriff Country',type:'Series',tvmazeShowId:'76568',imdbId:'tt32268630',platform:'Paramount+',broadcastPlatform:'CBS',
  airingSeason:2,nextEpisodeNum:7,nextEpisodeDate:'2026-12-05T01:00:00Z',
  scheduledEpisodeReleases:[{season:2,number:7,raw:'2026-12-05T01:00:00Z'},{season:2,number:8,raw:'2026-12-12T01:00:00Z'}]};
 const result=api.resolve(item,{country:'GB'});
 assert.equal(result.nextEpisodeDate,'2026-12-12');
 assert.equal(result.scheduledEpisodeReleases[0].raw,'2026-12-12');
 assert.equal(result.scheduledEpisodeReleases[0].releaseDateConfirmed,true);
 assert.equal(result.scheduledEpisodeReleases[0].releaseTimeConfirmed,false);
 assert.equal(result.scheduledEpisodeReleases[0].streamingUnconfirmed,true);
 const event=api.resolveEvent(result,{season:2,number:7,raw:'2026-12-05T01:00:00Z'},{country:'GB'});
 assert.equal(event.raw,'2026-12-12');
 assert.equal(event.streamingUnconfirmed,true);
 assert.equal(event.releaseDateConfirmed,true);
 assert.equal(event.releaseTimeConfirmed,false);
});
test('Sheriff Country episode titles never leak into other Paramount+ series',()=>{
 const api=engine(),item={type:'Series',title:'Marshals',tvmazeShowId:'84526',imdbId:'tt36849871',platform:'Paramount+',broadcastPlatform:'CBS'};
 const event=api.resolveEvent(item,{season:2,number:7,raw:'2026-12-05T01:00:00Z',title:''},{country:'GB'});
 assert.equal(event.raw,'2026-12-05T01:00:00Z');
 assert.equal(event.streamingUnconfirmed,true);
 assert.equal(event.title,'');
 assert.equal(event.officialRelease,undefined);
 const sheriff=api.resolveEvent({...item,title:'Sheriff Country',tvmazeShowId:'76568',imdbId:'tt32268630'},
  {season:2,number:7,raw:'2026-12-05T01:00:00Z'},{country:'GB'});
 assert.equal(sheriff.raw,'2026-12-12');
 assert.equal(sheriff.title,'Stand Your Ground');
 assert.equal(sheriff.officialRelease,true);
 assert.equal(sheriff.releaseTimeConfirmed,false);
 assert.equal(sheriff.streamingUnconfirmed,true);
});
test('Sheriff Country episode metadata requires a matching title and non-conflicting catalogue identities',()=>{
 const api=engine();
 const unrelated=[
  {title:'Lioness',tvmazeShowId:'76568',imdbId:'tt32268630'},
  {title:'Marshals',tvmazeShowId:'76568',imdbId:'tt36849871'},
  {title:'NCIS: Sydney',tvmazeShowId:'84526',imdbId:'tt32268630'},
  {title:'Sheriff Country',tvmazeShowId:'84526',imdbId:'tt32268630'},
  {title:'Sheriff Country',tvmazeShowId:'76568',imdbId:'tt36849871'}
 ];
 for(const item of unrelated){
  const result=api.resolveEvent({...item,type:'Series',platform:'Paramount+',broadcastPlatform:'CBS'},
   {season:2,number:7,raw:'2026-12-12T01:00:00Z',title:''},{country:'GB'});
  assert.equal(result.title,'','wrong official episode title leaked to '+item.title+' ('+item.tvmazeShowId+'/'+item.imdbId+')');
  assert.equal(result.officialRelease,undefined);
  assert.equal(result.raw,'2026-12-12T01:00:00Z');
  assert.equal(result.streamingUnconfirmed,true);
 }
 const valid=api.resolveEvent({title:'Sheriff Country',type:'Series',tvmazeShowId:'76568',imdbId:'tt32268630',platform:'Paramount+'},
  {season:2,number:7,raw:'2026-12-12T01:00:00Z'},{country:'GB'});
 assert.equal(valid.title,'Stand Your Ground');
 assert.equal(valid.raw,'2026-12-12');
 assert.equal(valid.officialRelease,true);
 assert.equal(valid.releaseTimeConfirmed,false);
 assert.equal(valid.streamingUnconfirmed,true);
});

test('Release lists reuse clocks and keep CBS and UK slots separate',()=>{
 let builds=0;
 class CountingClock extends Intl.DateTimeFormat {
  constructor(...args){super(...args);builds++;}
 }
 const context=vm.createContext({Intl:{DateTimeFormat:CountingClock},Date});
 vm.runInContext(source,context);
 const api=context.WatchLogRegionalReleases;
 const item={type:'Series',title:'Sample',platform:'CBS',broadcastPlatform:'CBS'};
 const resolve=(input,raw)=>api.resolveEvent(input,{raw,season:1,number:1},{country:'GB'}).raw;
 const raw='2026-07-01T18:00:00Z';
 for(let i=0;i<100;i++)assert.equal(resolve(item,raw),raw);
 assert.equal(builds,0);
 const uk={...item,platform:'Paramount+'};
 for(let i=0;i<100;i++){
   assert.equal(resolve(uk,raw),raw);
  assert.equal(resolve({...uk,broadcastPlatform:'Paramount+'},raw),raw);
  assert.equal(resolve(uk,'2026-01-01T18:00:00Z'),'2026-01-01T18:00:00Z');
 }
 assert.equal(builds,0);
});

test('Harry Potter HBO weekly schedule overrides the US calendar date and date-only noon sentinel for UK viewers',()=>{
 const api=engine(),sourceUrl='https://press.wbd.com/us/media-release/hbo-original-series-harry-potter-and-philosophers-stone-debut-around-world-christmas';
 const item={type:'Series',title:'Harry Potter',platform:'HBO Max',airingSeason:1,nextEpisodeNum:3,nextEpisodeDate:'2027-01-03T12:00:00.000Z',
  scheduledEpisodeReleases:[
   {season:1,number:3,raw:'2027-01-03T12:00:00.000Z'},
   {season:1,number:4,raw:'2027-01-10T12:00:00.000Z'},
   {season:1,number:5,raw:'2027-01-17T12:00:00.000Z'},
   {season:1,number:6,raw:'2027-01-24T12:00:00.000Z'},
   {season:1,number:7,raw:'2027-01-31T12:00:00.000Z'},
   {season:1,number:8,raw:'2027-02-07T12:00:00.000Z'}
  ]};
 const result=api.resolve(item,{country:'GB'});
 for(const title of ["Harry Potter and the Philosopher's Stone",'Harry Potter and the Philosophers Stone']){
  const fullTitle=api.resolve({...item,title},{country:'GB'});
  assert.equal(fullTitle.nextEpisodeDate,'2027-01-04T01:00:00Z',title);
  assert.equal(fullTitle.scheduledEpisodeReleases[0].raw,'2027-01-04T01:00:00Z',title);
 }
 assert.equal(result.nextEpisodeDate,'2027-01-04T01:00:00Z');
 assert.deepEqual(Array.from(result.scheduledEpisodeReleases,row=>row.raw),[
  '2027-01-04T01:00:00Z','2027-01-11T01:00:00Z','2027-01-18T01:00:00Z',
  '2027-01-25T01:00:00Z','2027-02-01T01:00:00Z','2027-02-08T01:00:00Z'
 ]);
 assert.equal(result.scheduledEpisodeReleases[0].officialRelease,true);
 assert.equal(result.scheduledEpisodeReleases[0].releaseTimeConfirmed,true);
 assert.equal(result.scheduledEpisodeReleases[0].releaseSource,sourceUrl);
 assert.equal(api.resolveEvent(item,{season:1,number:3,raw:'2027-01-03T12:00:00Z'},{country:'US'}).raw,'2027-01-03');
 assert.equal(api.resolveEvent({...item,type:'Film'},{season:1,number:3,raw:'2027-01-03T12:00:00Z'},{country:'GB'}).raw,'2027-01-03');
});
