import test from "node:test";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const source=fs.readFileSync(path.join(root,"supabase/functions/watchlog-reminders/index.ts"),"utf8");
function extract(name){
  const start=source.indexOf(`function ${name}(`);assert.notEqual(start,-1,`Missing ${name}`);
  const bodyStart=source.indexOf("{",start);let depth=0;
  for(let i=bodyStart;i<source.length;i++){if(source[i]==="{")depth++;else if(source[i]==="}"&&--depth===0)return source.slice(start,i+1);}
  throw new Error(`Could not extract ${name}`);
}

test("server refresh advances to the next true episode and keeps UTC timestamps",()=>{
  const context=vm.createContext({Date,Number,Array,Set,String,Object});
  vm.runInContext(["episodeUtcValue","episodeReleaseTime","buildServerEpisodeSchedule"].map(extract).join("\n")+"\nthis.build=buildServerEpisodeSchedule;",context);
  const item={id:"show",type:"Series",watchedEpisodes:{1:[1]},tvmazeShowId:"1"};
  const episodes=[
    {season:1,number:1,name:"One",airstamp:"2026-09-01T20:00:00+01:00"},
    {season:1,number:2,name:"Two",airstamp:"2026-09-10T20:00:00+01:00"},
    {season:1,number:3,name:"Three",airstamp:"2026-09-03T20:00:00+01:00"},
  ];
  const result=context.build(item,episodes,new Date("2026-09-06T12:00:00Z").getTime());
  assert.deepEqual(JSON.parse(JSON.stringify(result.releasedEpisodes)),{1:[1,3]});
  assert.equal(result.latestEpisodeNum,3);
  assert.equal(result.latestEpisodeDate,"2026-09-03T19:00:00.000Z");
  assert.equal(result.nextEpisodeNum,2);
  assert.equal(result.nextEpisodeDate,"2026-09-10T19:00:00.000Z");
  assert.deepEqual(result.watchedEpisodes,{1:[1]});
});

test("Weekly Releases opt-out disables episode reminders and re-enabling restores them", () => {
  const context = vm.createContext({ Date, Number, Array, Set, String, Object });
  vm.runInContext(
    ["plannedEvent", "reminderEvents"].map(name => extract(name).replace(/: Record<string, unknown>/g, "")).join("\n") + "\nthis.reminderEvents = reminderEvents;",
    context,
  );
  const show = {
    id: "show-1",
    type: "Series",
    status: "Watching",
    hideFromWeeklyReleases: false,
    nextEpisodeDate: "2026-11-01T20:00:00.000Z",
    nextEpisodeNum: 4,
    scheduledEpisodeReleases: [{ season: 2, number: 4, raw: "2026-11-01T20:00:00.000Z" }],
  };

  assert.equal(context.reminderEvents(show).length, 1, "enabled show has a reminder event");
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.reminderEvents({ ...show, hideFromWeeklyReleases: true }))),
    [],
    "excluded show has no reminder events, including known scheduled episodes",
  );
  assert.equal(
    context.reminderEvents({ ...show, hideFromWeeklyReleases: false }).length,
    1,
    "re-including the show restores reminder eligibility without changing its schedule",
  );
});

test('Release alerts survive an empty schedule, advancing next pointer and provider refresh failure',()=>{
 const c=vm.createContext({Date,Number,Array,Set,String,Object,Map});
 vm.runInContext(['plannedEvent','reminderEvents'].map(name=>extract(name).replace(/: Record<string, unknown>/g,'')).join('\n'),c);
 const raw='2026-10-26T00:00:00Z',later='2026-11-02T00:00:00Z';
 const item={type:'Series',status:'Watched',airingSeason:3,latestEpisodeNum:4,latestEpisodeDate:raw,nextEpisodeNum:5,nextEpisodeDate:later,scheduledEpisodeReleases:[],recurringWeeklySchedule:{episodes:[{season:3,number:4,raw},{season:3,number:5,raw:later}]}};
 const original=JSON.stringify(item),events=c.reminderEvents(item);
 assert.equal(events.length,2);assert.equal(events[0].raw,raw);assert.equal(events[1].raw,later);
 assert.equal(c.reminderEvents({...item,recurringWeeklySchedule:null,latestEpisodeDate:''}).length,1);
 assert.equal(c.reminderEvents({...item,scheduledEpisodeReleases:[null,{season:3,number:5,raw:'2026-11-03T00:00:00Z'}]})[1].raw,'2026-11-03T00:00:00Z');
 assert.equal(c.reminderEvents({...item,hideFromWeeklyReleases:true}).length,0);
 assert.equal(c.reminderEvents({type:'Series',nextEpisodeNum:2,nextEpisodeDate:raw})[0].raw,raw,'a missing season number does not suppress a known episode date');
 assert.equal(JSON.stringify(item),original);
});

test('Release processing sends at-release alerts for Planned seasons, films and watched episodes',async()=>{
 const now=Date.parse('2026-10-26T20:00:00Z'),raw=new Date(now).toISOString(),sent=[];
 class Clock extends Date {static now(){return now;}}
 const c=vm.createContext({Date:Clock,Number,Array,Set,String,Object,Map,TextEncoder,crypto,Response,URL,AbortSignal,console,Deno:{env:{get:()=>''},serve(){}},createClient:()=>({})});
 vm.runInContext(fs.readFileSync(path.join(root,'assets/js/regional-releases.js'),'utf8'),c);
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const items=[{id:'season',title:'Season premiere',type:'Series',status:'Planned',nextSeasonNum:2,nextSeasonDate:new Date(now-4*60000).toISOString()},{id:'film',title:'Film premiere',type:'Film',status:'Planned',filmReleaseDate:raw,filmReleaseSource:'Manual'},{id:'show',title:'Returning series',type:'Series',status:'Watched',airingSeason:2,nextEpisodeNum:3,nextEpisodeDate:new Date(now-4*60000).toISOString(),scheduledEpisodeReleases:[]}];
 c.readLibraries=async()=>[{account_id:'account',items}];c.refreshServerEpisodeSchedules=async rows=>rows;
 c.claimDelivery=async()=>({id:'delivery',attempts:1});c.finishDelivery=async()=>{};c.sendPush=async(row,config,payload)=>sent.push(payload);
 const result=await c.processPlannedReminders([{account_id:'account',time_zone:'Europe/London'}],{});
 assert.equal(result.sent,3);assert.equal(result.failed,0);
 assert.deepEqual(sent.map(p=>p.title),['Season premiere','Film premiere','Returning series']);
 assert.ok(sent.every(p=>/is available/i.test(p.body)),'release alerts must not be replaced with late advance reminders');
});

test('Worker sends Marshals and other shows at their source airtime without availability delays',async()=>{
 let clock=Date.parse('2026-10-26T00:00:00Z');const sent=[],claimed=new Set();
 class Clock extends Date {static now(){return clock;}}
 const c=vm.createContext({Date:Clock,Number,Array,Set,String,Object,Map,Intl,TextEncoder,crypto,Response,URL,AbortSignal,console,Deno:{env:{get:()=>''},serve(){}},createClient:()=>({})});
 vm.runInContext(fs.readFileSync(path.join(root,'assets/js/regional-releases.js'),'utf8'),c);
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const item={id:'marshals',title:'Marshals',type:'Series',status:'Watching',tvmazeShowId:'84526',imdbId:'tt36849871',platform:'CBS',broadcastPlatform:'CBS',airingSeason:2,nextEpisodeNum:4,nextEpisodeDate:'2026-10-26T00:00:00Z',scheduledEpisodeReleases:[{season:2,number:4,raw:'2026-10-26T00:00:00Z'}]};
 c.readLibraries=async()=>[{account_id:'account',items:[item,{...item,id:'unverified',tvmazeShowId:'99999',imdbId:'tt9999999',title:'Unverified streaming'}]}];c.refreshServerEpisodeSchedules=async rows=>rows;
 c.claimDelivery=async(row,account,id,key)=>{if(claimed.has(key))return null;claimed.add(key);return{id:'delivery',attempts:1};};c.finishDelivery=async()=>{};c.sendPush=async(row,config,payload)=>sent.push(payload);
 const subscriptions=[{account_id:'account',locale:'en-GB',time_zone:'Europe/London'}];
 await c.processPlannedReminders(subscriptions,{});
 assert.equal(sent.length,2);assert.ok(sent.every(p=>/is available/i.test(p.body)));
 assert.ok(sent.every(p=>/2026-10-26T00:00:00Z:lead-0h$/.test(p.data.eventKey)));
 sent.length=0;clock=Date.parse('2026-10-26T04:00:00Z');
 await c.processPlannedReminders(subscriptions,{});assert.equal(sent.length,0,'no second alert at the removed four-hour offset');
 sent.length=0;clock=Date.parse('2026-10-26T08:00:00Z');
 await c.processPlannedReminders(subscriptions,{});assert.equal(sent.length,0,'no fixed 08:00 override');
 assert.equal((await c.processPlannedReminders(subscriptions,{})).sent,0);
});


test('Paramount+ reminders use the 08:00 streaming release for Marshals and Sheriff Country',async()=>{
 for(const [title,tvmazeShowId,raw,release] of [
  ['Marshals','84526','2026-11-16T01:00:00Z','2026-11-16T08:00:00Z'],
  ['Sheriff Country','76568','2026-11-14T01:00:00Z','2026-11-14T08:00:00Z']
 ]){
  let clock=Date.parse(raw);const sent=[],claimed=new Set();
  class Clock extends Date {static now(){return clock;}}
  const c=vm.createContext({Date:Clock,Number,Array,Set,String,Object,Map,Intl,TextEncoder,crypto,Response,URL,AbortSignal,console,Deno:{env:{get:()=>''},serve(){}},createClient:()=>({})});
  vm.runInContext(fs.readFileSync(path.join(root,'assets/js/regional-releases.js'),'utf8'),c);
  vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
  const item={id:'show',title,tvmazeShowId,type:'Series',platform:'Paramount+',status:'Watching',airingSeason:2,nextEpisodeNum:4,nextEpisodeDate:raw,scheduledEpisodeReleases:[{season:2,number:4,raw}]};
  const before=JSON.stringify(item);
  c.readLibraries=async()=>[{account_id:'account',items:[item]}];c.refreshServerEpisodeSchedules=async rows=>rows;
  c.claimDelivery=async(_row,_account,_id,key)=>{if(claimed.has(key))return null;claimed.add(key);return{id:'delivery',attempts:1};};
  c.finishDelivery=async()=>{};c.sendPush=async(_row,_config,payload)=>sent.push(payload);
  const subscriptions=[{account_id:'account'}];
  await c.processPlannedReminders(subscriptions,{});assert.equal(sent.length,0,'the broadcast does not trigger an early streaming notification');
  clock=Date.parse(release)-6*3600000;await c.processPlannedReminders(subscriptions,{});
  assert.equal(sent.length,1);assert.match(sent[0].body,/airs in 6 hours · 08:00/);
  sent.length=0;clock=Date.parse(release)-1;await c.processPlannedReminders(subscriptions,{});assert.equal(sent.length,0);
  clock=Date.parse(release);await c.processPlannedReminders(subscriptions,{});
  assert.equal(sent.length,1);assert.equal(sent[0].body,'New episode is available · S2 E4');
  assert.match(sent[0].data.eventKey,/08:00:00\.000Z:lead-0h$/);
  assert.equal((await c.processPlannedReminders(subscriptions,{})).sent,0);
  assert.equal(JSON.stringify(item),before);
 }
});
test('Changing the selected platform suppresses broadcasts as streaming alerts while retaining broadcast reminders',async()=>{
 const clock=Date.parse('2026-11-16T01:00:00Z'),sent=[];
 class Clock extends Date {static now(){return clock;}}
 const c=vm.createContext({Date:Clock,Number,Array,Set,String,Object,Map,Intl,TextEncoder,crypto,Response,URL,AbortSignal,console,Deno:{env:{get:()=>''},serve(){}},createClient:()=>({})});
 vm.runInContext(fs.readFileSync(path.join(root,'assets/js/regional-releases.js'),'utf8'),c);
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const item={id:'show',title:'Marshals',tvmazeShowId:'84526',type:'Series',platform:'Prime Video',broadcastPlatform:'CBS',status:'Watching',scheduledEpisodeReleases:[{season:2,number:6,raw:'2026-11-16T01:00:00Z'}]};
 c.readLibraries=async()=>[{account_id:'account',items:[item]}];c.refreshServerEpisodeSchedules=async rows=>rows;
 c.claimDelivery=async()=>({id:'delivery',attempts:1});c.finishDelivery=async()=>{};c.sendPush=async(_row,_config,payload)=>sent.push(payload);
 assert.equal((await c.processPlannedReminders([{account_id:'account'}],{})).sent,0);
 assert.equal(sent.length,0,'a broadcast cannot confirm availability on the new streaming platform');
 item.platform='CBS';
 assert.equal((await c.processPlannedReminders([{account_id:'account'}],{})).sent,1);
 assert.equal(sent[0].body,'New episode is available · S2 E6');
});

test('Server resolves legacy show identity before refreshing its missing episode schedule',async()=>{
 const now=Date.parse('2026-10-27T12:00:00Z'),calls=[],writes=[];
 const c=vm.createContext({Date,Number,Array,Set,String,Object,Map,TextEncoder,crypto,Response,URL,AbortSignal,console,Deno:{env:{get:()=>''},serve(){}},createClient:()=>({rpc:async(name,args)=>{writes.push(args);return {data:{ok:true,revision:2}};}}),fetch:async url=>{
  calls.push(url);return {ok:true,json:async()=>url.includes('/search/shows')?[{show:{id:59,name:'Chicago Fire',premiered:'2012-10-10',externals:{imdb:'tt2261391'}}}]:[{season:15,number:4,airstamp:'2026-10-29T01:00:00Z'},{season:15,number:5,airstamp:'2026-11-08T01:00:00Z'}]};
 }});
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 c.db={rpc:async(name,args)=>{writes.push(args);return {data:{ok:true,revision:2}};}};
 const result=await c.refreshServerEpisodeSchedules([{account_id:'account',revision:1,items:[{id:'legacy',title:'Chicago Fire',type:'Series',status:'Watched',watchedEpisodes:{14:[1,2]}}]}],now);
 assert.equal(result[0].items[0].tvmazeShowId,'59');assert.equal(result[0].items[0].scheduledEpisodeReleases.length,2,'the complete two-week window is saved');
 assert.equal(JSON.stringify(result[0].items[0].watchedEpisodes),JSON.stringify({14:[1,2]}));assert.equal(writes.length,1);
 assert.ok(calls[0].includes('/search/shows'));assert.ok(calls[1].includes('/shows/59/episodes'));
 c.fetch=async()=>({ok:true,json:async()=>[{show:{id:1,name:'Chicago Fire'}},{show:{id:2,name:'Chicago Fire'}}]});
 const ambiguous=await c.refreshServerEpisodeSchedules([{account_id:'account',revision:1,items:[{id:'unknown',title:'Chicago Fire',type:'Series'}]}],now);
 assert.equal(ambiguous[0].items[0].tvmazeShowId,undefined,'ambiguous identities cannot invent a schedule');
 assert.equal(writes.length,2,'an ambiguous match may persist only its retry cooldown');
 assert.equal(ambiguous[0].items[0].scheduledEpisodeReleases,undefined,'ambiguous identities never write an episode schedule');
 assert.ok(ambiguous[0].items[0].serverScheduleRetryAfter,'ambiguous identities are not looked up every minute');
});

test('FBI and CIA advance reminders retain their 61-minute gap and expire instead of batching late',async()=>{
 let clock=Date.parse('2026-11-02T19:00:00Z');const sent=[];
 class Clock extends Date {static now(){return clock;}}
 const c=vm.createContext({Date:Clock,Number,Array,Set,String,Object,Map,Intl,TextEncoder,crypto,Response,URL,AbortSignal,console,Deno:{env:{get:()=>''},serve(){}},createClient:()=>({})});
 vm.runInContext(fs.readFileSync(path.join(root,'assets/js/regional-releases.js'),'utf8'),c);
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const items=[{id:'fbi',title:'FBI',type:'Series',status:'Watching',scheduledEpisodeReleases:[{season:9,number:5,raw:'2026-11-03T01:00:00Z'}]},{id:'cia',title:'CIA',type:'Series',status:'Watching',scheduledEpisodeReleases:[{season:2,number:5,raw:'2026-11-03T02:01:00Z'}]}];
 c.readLibraries=async()=>[{account_id:'account',items}];c.refreshServerEpisodeSchedules=async rows=>rows;
 c.claimDelivery=async()=>({id:'delivery',attempts:1});c.finishDelivery=async()=>{};c.sendPush=async(_row,_config,payload)=>sent.push(payload);
 const subscriptions=[{account_id:'account'}];
 await c.processPlannedReminders(subscriptions,{});assert.deepEqual(sent.map(p=>p.title),['FBI']);assert.equal(sent[0].body,'New episode airs in 6 hours · 01:00 (03/11) · S9 E5');
 sent.length=0;clock=Date.parse('2026-11-02T20:01:00Z');
 await c.processPlannedReminders(subscriptions,{});assert.deepEqual(sent.map(p=>p.title),['CIA']);assert.equal(sent[0].body,'New episode airs in 6 hours · 02:01 (03/11) · S2 E5');
 assert.equal(sent[0].expiresAt-clock,15*60000);
 sent.length=0;clock=Date.parse('2026-11-02T23:00:00Z');await c.processPlannedReminders(subscriptions,{});assert.equal(sent.length,0,'missed advance reminders are never replayed hours late');
});

test('Schedule refresh retains names and fills titles missing from old saved schedules',()=>{
 const c=vm.createContext({Date,Number,Array,Set,String,Object});
 vm.runInContext('const EPISODE_SCHEDULE_REFRESH_MS=21600000;\n'+['episodeUtcValue','episodeReleaseTime','buildServerEpisodeSchedule','zonedLocalToUtc','scheduledEventTime','serverScheduleRefreshDue'].map(name=>stripTypeScriptTypes(extract(name))).join('\n'),c);
 const now=Date.parse('2026-11-03T00:00:00Z'),item={type:'Series',title:'CIA',serverScheduleUpdatedAt:new Date(now).toISOString(),nextEpisodeDate:'2026-11-10T02:00:00Z',scheduledEpisodeReleases:[{season:2,number:6,raw:'2026-11-10T02:00:00Z'}]};
 assert.equal(c.serverScheduleRefreshDue(item,now),true);
 const updated=c.buildServerEpisodeSchedule(item,[{season:2,number:6,name:'Legacy',airstamp:'2026-11-10T02:00:00Z'}],now);
 assert.equal(updated.scheduledEpisodeReleases[0].title,'Legacy');assert.equal(c.serverScheduleRefreshDue(updated,now),false);
});

test('Chicago Fire is not replayed hours after release when a phone registers in the morning',async()=>{
 let clock=Date.parse('2026-11-05T10:51:02Z');const sent=[],claims=[];
 class Clock extends Date {static now(){return clock;}}
 const c=vm.createContext({Date:Clock,Number,Array,Set,String,Object,Map,TextEncoder,crypto,Response,URL,AbortSignal,console,Deno:{env:{get:()=>''},serve(){}},createClient:()=>({})});
 vm.runInContext(fs.readFileSync(path.join(root,'assets/js/regional-releases.js'),'utf8'),c);
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const raw='2026-11-05T02:00:00.000Z',item={id:'chicago',title:'Chicago Fire',type:'Series',status:'Watching',scheduledEpisodeReleases:[{season:15,number:5,raw}]};
 c.readLibraries=async()=>[{account_id:'account',items:[item]}];c.refreshServerEpisodeSchedules=async rows=>rows;
 c.claimDelivery=async(...args)=>{claims.push(args);return {id:'delivery',attempts:1};};c.finishDelivery=async()=>{};c.sendPush=async(_row,_config,payload)=>sent.push(payload);
 const registered={account_id:'account',created_at:'2026-11-05T10:50:32Z'};
 assert.equal((await c.processPlannedReminders([registered],{})).sent,0);
 assert.equal(claims.length,0,'an old release never enters the delivery queue');
 clock=Date.parse('2026-11-05T02:00:03Z');
 assert.equal((await c.processPlannedReminders([{...registered,created_at:'2026-11-05T02:00:02Z'}],{})).sent,0,'new registrations do not replay already-due alerts within the retry window either');
 assert.equal((await c.processPlannedReminders([{...registered,created_at:'2026-11-05T01:59:00Z'}],{})).sent,1,'a phone registered before release still receives its due alert');
 assert.equal(sent[0].body,'New episode is available · S15 E5');
 assert.equal(sent[0].expiresAt,Date.parse(raw)+15*60000,'the push service cannot queue the release alert for 24 hours');
 sent.length=0;clock=Date.parse('2026-11-05T02:15:00Z');
 assert.equal((await c.processPlannedReminders([{account_id:'account'}],{})).sent,0,'all devices stop catching up at the expiry boundary');
 sent.length=0;clock=Date.parse('2026-11-05T20:00:03Z');
 item.scheduledEpisodeReleases=[{season:15,number:6,raw:'2026-11-06T02:00:00Z'}];
 assert.equal((await c.processPlannedReminders([registered],{})).sent,1,'new registrations retain future recurring episode reminders');
 assert.equal(sent[0].body,'New episode airs in 6 hours · 02:00 (06/11) · S15 E6');
});


test('Server schedule refresh backs off failed and title-incomplete provider responses',async()=>{
 const now=Date.parse('2026-12-10T12:00:00Z'),writes=[];
 const c=vm.createContext({Date,Number,Array,Set,String,Object,Map,TextEncoder,crypto,Response,URL,AbortSignal,console,
  Deno:{env:{get:()=>''},serve(){}},
  createClient:()=>({rpc:async(name,args)=>{writes.push({name,args});return {data:{ok:true,revision:2}};}}),
  fetch:async()=>({ok:false,json:async()=>null})});
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const stale={id:'stale',title:'Stale series',type:'Series',status:'Watching',tvmazeShowId:'59',nextEpisodeDate:'2026-12-11T00:00:00Z',
  scheduledEpisodeReleases:[{season:1,number:2,raw:'2026-12-11T00:00:00Z',title:'Episode'}],
  serverScheduleUpdatedAt:new Date(now-7*3600000).toISOString()};
 const result=await c.refreshServerEpisodeSchedules([{account_id:'account',revision:1,items:[stale]}],now);
 const updated=result[0].items[0];
 assert.equal(updated.serverScheduleRetryAfter,new Date(now+15*60000).toISOString());
 assert.equal(c.serverScheduleRefreshDue(updated,now+14*60000),false,'a failed provider request must not be retried on every minute scan');
 assert.equal(c.serverScheduleRefreshDue(updated,now+15*60000),true,'the failed refresh becomes eligible after its retry delay');
 assert.equal(writes.length,1,'the retry marker is persisted with the library revision');
});

test('A server schedule refresh does not repeatedly fetch an unchanged incomplete episode title',()=>{
 const c=vm.createContext({Date,Number,Array,Set,String,Object});
 vm.runInContext('const EPISODE_SCHEDULE_REFRESH_MS=21600000;\n'+['episodeUtcValue','episodeReleaseTime','buildServerEpisodeSchedule','zonedLocalToUtc','scheduledEventTime','serverScheduleRefreshDue'].map(name=>stripTypeScriptTypes(extract(name)) ).join('\n'),c);
 const now=Date.parse('2026-12-10T12:00:00Z');
 const item={type:'Series',title:'Series',serverScheduleUpdatedAt:new Date(now).toISOString(),serverScheduleRetryAfter:new Date(now+6*3600000).toISOString(),
  nextEpisodeDate:'2026-12-11T00:00:00Z',scheduledEpisodeReleases:[{season:1,number:2,raw:'2026-12-11T00:00:00Z'}]};
 assert.equal(c.serverScheduleRefreshDue(item,now),false,'an episode title that the provider still omits is retried after the backoff');
 assert.equal(c.serverScheduleRefreshDue(item,now+6*3600000),true,'title enrichment is retried after the backoff expires');
});


test('Bounded server schedule refresh batches rotate fairly across catalogues',()=>{
 const c=vm.createContext({});
 const worker=fs.readFileSync(path.join(root,'supabase/functions/watchlog-reminders/index.ts'),'utf8');
 const start=worker.indexOf('function rotateServerScheduleRefreshQueue');
 const end=worker.indexOf('function serverScheduleRefreshDue',start);
 vm.runInContext(stripTypeScriptTypes(worker.slice(start,end)),c);
 const due=Array.from({length:20},(_,index)=>index);
 const first=c.rotateServerScheduleRefreshQueue(due,0,12);
 const second=c.rotateServerScheduleRefreshQueue(due,60000,12);
 assert.deepEqual(JSON.parse(JSON.stringify(first)),Array.from({length:12},(_,index)=>index));
 assert.deepEqual(JSON.parse(JSON.stringify(second)),[12,13,14,15,16,17,18,19,0,1,2,3]);
 assert.equal(new Set([...first,...second]).size,20,'no title is starved when the queue is larger than one batch');
});

test('Bounded schedule scans only cool down titles they actually attempted',async()=>{
 const now=Date.parse('2026-12-10T12:00:00Z'),writes=[];
 const c=vm.createContext({Date,Number,Array,Set,String,Object,Map,TextEncoder,crypto,Response,URL,AbortSignal,console,
  Deno:{env:{get:()=>''},serve(){}},
  createClient:()=>({rpc:async(_name,args)=>{writes.push(args);return {data:{ok:true,revision:2}};}}),
  fetch:async()=>({ok:false,json:async()=>null})});
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const items=Array.from({length:20},(_,index)=>({id:String(index+1),tvmazeShowId:String(index+1),title:'Series '+index,type:'Series'}));
 const refreshed=await c.refreshServerEpisodeSchedules([{account_id:'account',revision:1,items}],now);
 assert.equal(writes[0].p_changes.length,12);
 const notAttempted=refreshed[0].items.filter(item=>!item.serverScheduleRetryAfter);
 assert.equal(notAttempted.length,8);
 assert.ok(notAttempted.every(item=>c.serverScheduleRefreshDue(item,now+60000)));
});

test('Same-name series from different years keep distinct schedules and clear expired retry markers',async()=>{
 const now=Date.parse('2026-12-10T12:00:00Z'),writes=[];
 const c=vm.createContext({Date,Number,Array,Set,String,Object,Map,TextEncoder,crypto,Response,URL,AbortSignal,console,
  Deno:{env:{get:()=>''},serve(){}},
  createClient:()=>({rpc:async(_name,args)=>{writes.push(args);return {data:{ok:true,revision:2}};}}),
  fetch:async url=>({ok:true,json:async()=>url.includes('/search/shows')
   ? [{show:{id:1,name:'Same Name',premiered:'2001-01-01'}},{show:{id:2,name:'Same Name',premiered:'2026-01-01'}}]
   : [{season:1,number:1,name:'Episode',airstamp:url.includes('/shows/1/')?'2026-12-11T20:00:00Z':'2026-12-12T20:00:00Z'}]})});
 vm.runInContext(stripTypeScriptTypes(source.replace(/^import[\s\S]*?from "npm:web-push-neo@0\.1\.2";\n/m,'')),c);
 const items=['2001','2026'].map(releaseYear=>({id:releaseYear,title:'Same Name',releaseYear,type:'Series',serverScheduleRetryAfter:new Date(now-60000).toISOString()}));
 const refreshed=await c.refreshServerEpisodeSchedules([{account_id:'account',revision:1,items}],now);
 assert.deepEqual(Array.from(refreshed[0].items,item=>item.tvmazeShowId),['1','2']);
 assert.notEqual(refreshed[0].items[0].nextEpisodeDate,refreshed[0].items[1].nextEpisodeDate);
 assert.ok(writes[0].p_changes.every(change=>change.unset.includes('serverScheduleRetryAfter')));
});
