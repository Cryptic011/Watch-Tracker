process.env.TZ = "UTC";
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {readAppSource} from './app-source.mjs';
const html=readAppSource();
const suite=fs.readFileSync(new URL('./app-behavior.test.mjs',import.meta.url),'utf8');
const helper=suite.slice(suite.indexOf('function extractFunction'),suite.indexOf('test("Current'));
const {extractFunction}=new Function('html','assert','vm',helper+'\nreturn {extractFunction};')(html,assert,vm);
function functions(names,globals={}){
 const c=vm.createContext(globals);
 vm.runInContext(names.map(name=>extractFunction(html,name)).join('\n'),c);
 return c;
}
test('Quiet sync backs off to one minute but tracker activity and pending saves retain fast polling',()=>{
 let time=100000,tracker=null,pending=false;
 const c=functions(['cloudSyncPollDelay'],{Date:{now:()=>time},document:{querySelector:()=>tracker},cloudSyncLastActivity:0,cloudSyncIdleRounds:0,CLOUD_SYNC_INTERVAL_MS:10000,hasPending:()=>pending,localSyncPending:()=>false});
 for(const [round,delay] of [[0,10000],[1,20000],[2,40000],[3,60000],[99,60000]]){c.cloudSyncIdleRounds=round;assert.equal(c.cloudSyncPollDelay(),delay);}
 tracker={};assert.equal(c.cloudSyncPollDelay(),10000);tracker=null;
 pending=true;assert.equal(c.cloudSyncPollDelay(),10000);pending=false;
 c.cloudSyncLastActivity=time-1000;assert.equal(c.cloudSyncPollDelay(),10000);
});
test('Metadata maintenance and pending-reminder retries leave no recurring timer while hidden',()=>{
 for(const name of ['scheduleMetadataMaintenance','scheduleReminderStatusRetry']){
  const timers=new Map();let serial=0;
  const c=functions([name],{metadataMaintenanceTimer:null,backgroundReminderRetryTimer:null,backgroundReminderConnection:'pending',publicMaintenance:{enabled:false},currentUser:{id:'a'},navigator:{onLine:true},document:{visibilityState:'visible'},SERIES_RELEASE_CHECK_MS:60000,setTimeout:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;},clearTimeout:id=>timers.delete(id)});
  c[name]();assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,60000);
  c.document.visibilityState='hidden';c[name]();assert.equal(timers.size,0);
  c.document.visibilityState='visible';c.navigator.onLine=false;c[name]();assert.equal(timers.size,0);
  c.navigator.onLine=true;c.currentUser=null;c[name]();assert.equal(timers.size,0);
  if(name==='scheduleMetadataMaintenance'){c.publicMaintenance.enabled=true;c[name]();assert.equal(timers.size,1,'an open maintenance notice can recover without reloading');}
 }
});
const sortNames=['isEpisodeTrackable','currentSortInfo','releaseSortInfo','addedSortTime','watchedSortTime','compareCurrentOrder','compareRecentOrder','compareReleaseRecency','sortMediaRows'];
test('Timeline sorts calculate expensive keys once per title and retain existing order',()=>{
 const now=Date.now();
 const rows=Array.from({length:400},(_,i)=>({id:String(i),title:'Show '+i,type:i%4?'Series':'Film',latestEpisodeDate:new Date(now-(i%20)*86400000).toISOString(),nextEpisodeDate:new Date(now+(i%10)*86400000).toISOString(),filmReleaseDate:'2024-01-01',nextEpisodeNum:5,createdAt:new Date(now-i*1000).toISOString(),scheduledEpisodeReleases:Array.from({length:24},(_,j)=>({season:1,number:j+1,raw:new Date(now-j*86400000).toISOString()}))}));
 for(const [mode,compare] of [['current','compareCurrentOrder'],['recent','compareRecentOrder'],['release','compareReleaseRecency']]){
  const clock=class extends Date{static now(){return now;}};
  const c=functions(sortNames,{Date:clock,activeSort:mode,titleCollator:new Intl.Collator('en-GB',{numeric:true})});
  const expected=[...rows].sort((a,b)=>c[compare](a,b,now)).map(item=>item.id);
  let currentCalls=0,releaseCalls=0;
  const current=c.currentSortInfo,release=c.releaseSortInfo;
  c.currentSortInfo=(...args)=>{currentCalls++;return current(...args);};
  c.releaseSortInfo=(...args)=>{releaseCalls++;return release(...args);};
  const result=c.sortMediaRows(rows).rows;
  assert.deepEqual(Array.from(result,item=>item.id),expected,mode+' keeps the established timeline');
  assert.equal(currentCalls,mode==='release'?0:rows.length);
  assert.equal(releaseCalls,mode==='current'?0:rows.length);
  assert.equal(rows[0].id,'0','sorting does not rearrange the saved library');
  rows[0].latestEpisodeDate=new Date(now-1000).toISOString();
  const nextExpected=[...rows].sort((a,b)=>c[compare](a,b,now)).map(item=>item.id);
  assert.deepEqual(Array.from(c.sortMediaRows(rows).rows,item=>item.id),nextExpected,'in-place changes cannot reuse stale sort keys');
 }
});
test('Statistics normalize released and watched progress once per show',()=>{
 const names=['isEpisodeTrackable','positiveEpisodeMap','normalizeReleasedEpisodeMap','releasedEpisodeMap','normalizeWatchedEpisodeMap','legacyWatchedEpisodeMap','watchedEpisodeMap','nextWatchEpisode','watchStatistics'];
 const c=functions(names);
 let releases=0,watched=0;const released=c.releasedEpisodeMap,seen=c.watchedEpisodeMap;
 c.releasedEpisodeMap=(...args)=>{releases++;return released(...args);};
 c.watchedEpisodeMap=(...args)=>{watched++;return seen(...args);};
 const rows=Array.from({length:200},(_,id)=>({id,type:'Series',episodeScheduleVerified:true,releasedEpisodes:{1:[1,2,3]},watchedEpisodes:{1:[1,2]}}));
 const result=c.watchStatistics(rows);
 assert.equal(result.episodesWatched,400);assert.equal(result.showsInProgress,200);
 assert.equal(releases,rows.length);assert.equal(watched,rows.length);
});
test('Saves on Settings and Search do not sort or rebuild the hidden Library',()=>{
 let trackers=0;
 const c=functions(['render'],{renderFrame:0,currentUser:{id:'account'},currentTab:'settings',
  $:()=>({classList:{toggle(){}}}),savedTitleControlsVisible:()=>false,updateCounts(){},updatePageShell(){},renderDashboard(){},
  currentVisibleMediaRows(){throw Error('Hidden Library must not be sorted');},updateEpisodeTracker(){trackers++;}});
 c.render();c.currentTab='search';c.render();assert.equal(trackers,2);
});
test('Navigation reuses clean destination pages and data renders invalidate the cache',()=>{
 const calls={home:0,library:0,schedule:0,trackers:0},classes={add(){},toggle(){}},element={classList:classes};
 const c=functions(['render'],{
 renderFrame:0,homeRenderDirty:false,libraryRenderDirty:false,scheduleRenderDirty:false,galleryCallbacksReady:true,
 homeRenderKey:'account',libraryRenderKey:'account:Series:false:All:current::',
 scheduleRenderKey:'account:calendar:upcoming',selectedScheduleView:'calendar',selectedCalendarRange:'upcoming',selectedCalendarRange:'upcoming',
 currentUser:{id:'account'},currentTab:'library',
 calendarOnlyPage:false,libraryOnlyPage:false,savedShows:false,activeFilter:'All',activeSort:'current',
 searchQuery:'',libraryScope:'',sortMode:{},mediaList:element,emptyState:element,
 $:()=>element,window:{WatchLogGallery:{getCategory:()=> 'Series',mount(){}}},
 savedTitleControlsVisible:()=>true,categoryControlsVisible:()=>true,
 updateCounts(){},updatePageShell(){},
 renderHomeDashboard(){calls.home++;},renderLibraryFeatures(){calls.library++;},
 currentVisibleMediaRows(){throw Error('Clean Library should not be rebuilt');},
 renderDashboard(){calls.schedule++;},updateEpisodeTracker(){calls.trackers++;}
 });
 c.render(true);assert.deepEqual(calls,{home:0,library:0,schedule:0,trackers:1});
 c.calendarOnlyPage=true;c.render(true);assert.deepEqual(calls,{home:0,library:0,schedule:0,trackers:2});
 c.calendarOnlyPage=false;c.libraryOnlyPage=true;c.render(true);assert.deepEqual(calls,{home:0,library:0,schedule:0,trackers:3});
 c.libraryOnlyPage=false;c.render();assert.equal(calls.home,1,'data changes rebuild Home once');
 assert.equal(c.homeRenderDirty,false,'rendered Home is marked current after a data change');
});
test('Opening Recurring does not rebuild the hidden Home feature shelves',()=>{
 const root={classList:{toggle(){}}};
 const c=functions(['renderDashboard'],{
  document:{getElementById:()=>root},currentUser:{id:'account'},currentTab:'library',
  calendarOnlyPage:true,selectedScheduleView:'recurring',
  renderScheduleNavigation(){},renderRecurringWeeklySchedule(){},renderWatchStatistics(){},
  renderLibraryFeatures(){throw Error('Recurring navigation must not rebuild Home feature shelves');}
 });
 assert.doesNotThrow(()=>c.renderDashboard());
});

test('Hidden Settings does not calculate watch statistics',()=>{
 let reads=0;
 const c=functions(['renderWatchStatistics'],{currentUser:{id:'account'},currentTab:'library',watchStatistics(){reads++;throw Error('Hidden statistics');}});
 c.renderWatchStatistics();c.currentTab='search';c.renderWatchStatistics();c.currentUser=null;c.currentTab='settings';c.renderWatchStatistics();assert.equal(reads,0);
});
test('Recurring schedule wakes at airing, 24-hour rollover, or GMT midnight',()=>{
 const c=functions(['recurringScheduleDelay']);
 const now=new Date(2026,9,23,12),air=new Date(now.getTime()+2*3600000);
 assert.equal(c.recurringScheduleDelay([{date:air}],now),2*3600000);
 const aired=new Date(now.getTime()-23*3600000);
 assert.equal(c.recurringScheduleDelay([{date:aired}],now),3600000);
 const midnight=new Date(now);midnight.setHours(24,0,0,0);
 assert.equal(c.recurringScheduleDelay([],now),midnight-now,'empty/TBA schedules do not wake every minute');
 const boundary=new Date(air.getTime()+86400000);
 assert.ok(c.recurringScheduleDelay([{date:air}],boundary)>0,'an expired release cannot create a zero-delay timer loop');
});
test('An unchanged Library keeps its existing poster DOM',()=>{
 const c=vm.createContext({window:{},URL,AbortSignal,document:{querySelectorAll:()=>[]}});
 vm.runInContext(fs.readFileSync(new URL('../library-gallery.js',import.meta.url),'utf8'),c);
 let writes=0;
 const host={classList:{add(){}},addEventListener(){},querySelectorAll:()=>[],set innerHTML(value){writes++;this.markup=value;}};
 const rows=[{id:'film',type:'Film',title:'Film'}],api={items:()=>rows,last:()=>null};
 c.window.WatchLogGallery.mount(host,rows,api);
 c.window.WatchLogGallery.mount(host,structuredClone(rows),api);
 assert.equal(writes,1,'saving identical content must preserve focus and loaded posters');
 c.window.WatchLogGallery.mount(host,[],api);assert.equal(writes,2);
});

test('A long season is applied as one progress update with bounded work',()=>{
 const names=['isEpisodeTrackable','positiveEpisodeMap','toMillis','normalizeReleasedEpisodeMap','releasedEpisodeMap','releasedEpisodeCounts','normalizeWatchedEpisodeMap','legacyWatchedEpisodeMap','watchedEpisodeMap','highestWatchedEpisode','fullyWatchedSeasonCount','applyEpisodeToggle','applySeasonToggle'];
 const c=functions(names,{localISODate:()=> '2026-10-23'});
 const released=Array.from({length:500},(_,i)=>i+1),events=released.map(episode=>({id:'mark-'+episode,season:1,episode,kind:'mark',watchedAt:'2026-10-23T12:00:00Z'}));
 const item={type:'Series',status:'Planned',episodeScheduleVerified:true,releasedEpisodes:{1:released,2:[1,2,3]},episodeCounts:{1:500,2:3},verifiedCompletedSeasons:2,watchedEpisodes:{2:[1,2,3]},curSeason:2,curEp:3,episodeHistory:[{id:'older'}]};
 const before=JSON.stringify(item);let calls=0;const original=c.releasedEpisodeMap;
 c.releasedEpisodeMap=(...args)=>{calls++;return original(...args);};
 const marked=c.applySeasonToggle(item,1,true,events);
 assert.ok(calls<=4,'episode normalization must not grow with the number of toggled episodes');
 assert.equal(marked.watchedEpisodes[1].length,500);assert.equal(marked.watchedEpisodes[2].length,3);
 assert.equal(marked.watchedSeasons,2);assert.equal(marked.curSeason,2);assert.equal(marked.curEp,3);
 assert.equal(marked.status,'Watching');assert.equal(marked.episodeHistory.length,500);
 assert.equal(marked.episodeHistory[0].id,'mark-1');assert.equal(marked.episodeHistory.at(-1).id,'mark-500');
 assert.equal(JSON.stringify(item),before,'batching cannot mutate the original record needed for rollback');
 const unmarked=c.applySeasonToggle({...marked,curSeason:1,curEp:500},1,false,events.map(event=>({...event,kind:'unmark'})));
 assert.equal(unmarked.watchedEpisodes[1],undefined);assert.equal(unmarked.watchedEpisodes[2].length,3);
 assert.equal(unmarked.watchedSeasons,1);assert.equal(unmarked.curSeason,2);assert.equal(unmarked.curEp,3);
});

test('Recent additions sort by original creation time across statuses, without using edit timestamps',()=>{
 const c=functions(['sortMediaRows','recentAdditionTime','itemMatchesCurrentView'],{activeSort:'title',activeFilter:'Recent',currentTab:'library',categoryControlsVisible:()=>true,librarySearchScore:()=>1,titleCollator:new Intl.Collator('en')});
 const items=[{id:'older',title:'A',status:'Watched',createdAt:'2020-01-01',updatedAt:'2099-01-01'},
  {id:'new',title:'Z',status:'Watching',createdAt:'2026-11-01'},
  {id:'unknown',title:'B',status:'Planned',updatedAt:'2099-01-02'}];
 assert.deepEqual(Array.from(c.sortMediaRows(items).rows,item=>item.id),['new','older','unknown']);
 for(const item of items)assert.equal(c.itemMatchesCurrentView(item,'',[],Date.now()),true);
 assert.equal(items[0].id,'older','sorting does not mutate saved records');
});


test('Home shelves use bounded stable top-N selection rather than sorting the full library',()=>{
 const c=functions(['insertHomeTopRow','topHomeRows'],{});
 const rows=Array.from({length:6000},(_,index)=>({id:index,score:(index*37)%113}));
 let ranked=0,compared=0;
 const actual=c.topHomeRows(rows,32,row=>{ranked++;return row.score;},(left,right)=>{compared++;return right-left;});
 const expected=[...rows].sort((left,right)=>right.score-left.score).slice(0,32).map(row=>row.id);
 assert.deepEqual(Array.from(actual,row=>row.item.id),expected);
 assert.equal(ranked,rows.length,'each row receives a rank once');
 assert.ok(compared<=rows.length*32,'rank comparison work stays bounded by library size times shelf size');
 assert.equal(rows[0].id,0,'selection does not mutate the saved library');
});

test('Home activity scans long episode histories without allocating a large spread argument list',()=>{
 let conversions=0;
 const c=functions(['forEachCurrentMark','episodeActivityTime'],{toMillis:value=>{conversions++;return Number(value)||0;}});
 const history=Array.from({length:50000},(_,index)=>({kind:index===49999?'unmark':'mark',watchedAt:index}));
 assert.equal(c.episodeActivityTime({episodeHistory:history,lastEpisodeWatchedAt:7}),49998);
 assert.equal(conversions,49999,'unmarked episodes are skipped without converting their timestamps');
 assert.equal(c.episodeActivityTime({episodeHistory:[],lastEpisodeWatchedAt:9}),9);
});

test('Library Continue Watching selects only the visible top eight and skips hidden scopes entirely',()=>{
 let scans=0;
 const c=functions(['forEachCurrentMark','episodeActivityTime','libraryContinueRows'],{
  isEpisodeTrackable:()=>true,
  releasedEpisodeMap:()=>{scans++;return{};},
  watchedEpisodeMap:()=>({1:[1]}),
  nextWatchEpisode:item=>({season:1,episode:item.id+1}),
  toMillis:value=>Number(value)||0,
  titleCollator:new Intl.Collator('en')
 });
 const items=Array.from({length:5000},(_,id)=>({id,title:'Show '+id,status:'Watching',lastEpisodeWatchedAt:id}));
 const hidden=c.libraryContinueRows(items,()=>true,'All',false,false);
 assert.equal(hidden.total,0);assert.equal(hidden.rows.length,0);assert.equal(scans,0);
 const collapsed=c.libraryContinueRows(items,()=>true,'All',false,true,8);
 assert.equal(collapsed.total,5000);assert.equal(collapsed.rows.length,8);
 assert.deepEqual(Array.from(collapsed.rows,row=>row.item.id),[4999,4998,4997,4996,4995,4994,4993,4992]);
 const expanded=c.libraryContinueRows(items,()=>true,'All',true);
 assert.equal(expanded.total,5000);assert.equal(expanded.rows.length,5000);
 assert.equal(expanded.rows[0].item.id,4999);
 assert.equal(scans,10000,'hidden scope avoids work; each visible pass scans once');
});

test('Settings, Search and Calendar page renders do not rescan the Library status counters',()=>{
 let counts=0,trackers=0;
 const c=functions(['render'],{
  renderFrame:0,currentUser:{id:'account'},currentTab:'settings',libraryOnlyPage:true,calendarOnlyPage:false,selectedScheduleView:'calendar',selectedCalendarRange:'upcoming',
  updateCounts(){counts++;},updatePageShell(){},updateEpisodeTracker(){trackers++;},
  $:()=>({classList:{toggle(){},add(){}}}),renderDashboard(){},
  mediaList:{classList:{add(){}}},emptyState:{classList:{add(){}}}
 });
 c.render();
 c.currentTab='search';c.render();
 c.currentTab='library';c.calendarOnlyPage=true;c.render();
 assert.equal(counts,0);
 assert.equal(trackers,3);
});


test('Home and Search separately rank their shelves in one pass',()=>{
 const c=functions(['insertHomeTopRow','forEachCurrentMark','episodeActivityTime','homeShelfData'],{
  recentAdditionTime:item=>Number(item.createdAt)||0,
  isEpisodeTrackable:item=>item.type==='Series',
  toMillis:value=>Number(value)||0,
  nextWatchEpisode:item=>item.next?{season:1,episode:item.next}:null,
  titleCollator:new Intl.Collator('en')
 });
 const source=Array.from({length:4000},(_,id)=>({
  id,title:'Show '+id,type:id%4===0?'Film':'Series',archived:id%17===0,
  createdAt:(id*47)%997,activity:id%5===0?id+1:0,lastEpisodeWatchedAt:id%5===0?id+1:0,next:id%3===0?id%10+1:0,
  favorite:id%13===0,status:id%7===0?'Watching':'Planned',watchedEpisodes:id%5===0?{1:[1]}:{}
 }));
 let addedCalls=0;
 c.recentAdditionTime=item=>{addedCalls++;return Number(item.createdAt)||0;};
 const actual=c.homeShelfData(source);
 const visible=source.filter(item=>!item.archived);
 const series=visible.filter(item=>item.type==='Series');
 const profile=functions(['profileStatusCounts'],{isEpisodeTrackable:c.isEpisodeTrackable}).profileStatusCounts(actual.items);
 assert.equal(profile.watching,series.filter(item=>item.status==='Watching').length);
 assert.equal(profile.shows,series.length);
 assert.equal(profile.watchedCount,0);
 const referenceRecent=[...visible].sort((a,b)=>b.createdAt-a.createdAt).slice(0,20).map(item=>item.id);
 const referenceContinue=visible.filter(item=>item.type==='Series'&&item.activity&&item.next)
  .sort((a,b)=>b.activity-a.activity).slice(0,12).map(item=>item.id);
 const referenceSeeds=visible.map(item=>{
  const watched=Object.values(item.watchedEpisodes||{}).some(episodes=>Array.isArray(episodes)&&episodes.length)||Number(item.curEp)>0||Number(item.watchedSeasons)>0;
  return{item,weight:1+(item.favorite?3:0)+(watched||item.status==='Watched'?1:0)+(item.status==='Watching'?1:0)};
 }).sort((a,b)=>b.weight-a.weight||b.item.createdAt-a.item.createdAt).slice(0,32).map(({item})=>item.id);
 assert.deepEqual(Array.from(actual.recent,row=>row.item.id),referenceRecent);
 assert.deepEqual(Array.from(actual.recentlyWatched,row=>row.item.id),
   series.filter(item=>item.activity).sort((a,b)=>b.activity-a.activity).slice(0,20).map(item=>item.id));
 assert.deepEqual(Array.from(actual.continued,row=>row.item.id),referenceContinue);
 assert.deepEqual(Array.from(actual.items,item=>item.id),visible.map(item=>item.id));
 assert.equal(actual.seeds.length,0);
 assert.equal(addedCalls,visible.length);
 addedCalls=0;
 assert.deepEqual(Array.from(c.homeShelfData(source,true).seeds,row=>row.title),referenceSeeds.map(id=>'Show '+id));
 assert.equal(addedCalls,visible.length,'each non-archived title is ranked during the one pass');
});

test('Library rejects hidden categories and collections before scoring or sorting',()=>{
 let sorted=[],scored=[];
 const c=functions(['currentVisibleMediaRows'],{
  normalizeTitle:s=>s,searchQuery:'',mediaItems:[
   {id:'movie',type:'Film',favorite:true},{id:'anime',type:'Anime',favorite:true},{id:'hidden',type:'Series'}],
  itemMatchesCurrentView(item){scored.push(item.id);return true;},
  sortMediaRows(rows){sorted=Array.from(rows,item=>item.id);return{rows};},
 });
 c.currentVisibleMediaRows('Series',item=>item.favorite);
 assert.deepEqual(scored,['anime']);
 assert.deepEqual(sorted,['anime']);
});

test('Recent Library ordering parses each visible date once',()=>{
 let reads=0;
 const c=functions(['sortMediaRows'],{activeFilter:'Recent',recentAdditionTime(item){reads++;return item.created;},titleCollator:new Intl.Collator('en-GB')});
 const rows=Array.from({length:200},(_,index)=>({title:String(index),created:(index*131)%200}));
 const result=c.sortMediaRows(rows).rows;
 assert.equal(reads,rows.length);
 assert.deepEqual(Array.from(result,row=>row.created),Array.from({length:200},(_,i)=>199-i));
});

test('Settings can reuse fresh statistics only for the same account and dataset',()=>{
 let reads=0,progressReads=0,now=100000,markup="";
 const node={closest:()=>null},c=functions(['renderWatchStatistics','profileStatusCounts'],{
  isEpisodeTrackable:()=>false,calendarEvents:()=>({events:[]}),releasesInNextWeek:()=>[],
  currentUser:{id:'a'},currentTab:'settings',settingsWatchStatsDirty:true,
  document:{getElementById:()=>node},Date:class extends Date{static now(){return now;}},mediaItems:[{}],
  watchStatistics(){reads++;return{};},viewerProgress(){progressReads++;return{done:2};},
  viewingMinutes:()=>45,durationLabel:minutes=>minutes+" minutes",updateDashboardMarkup(_node,html){markup=html;},
 });
 c.renderWatchStatistics();c.renderWatchStatistics();
 assert.equal(reads,1);assert.equal(progressReads,1);assert.match(markup,/90 minutes/);
 c.settingsWatchStatsDirty=true;c.renderWatchStatistics();
 assert.equal(reads,2);
 c.currentUser={id:'b'};c.renderWatchStatistics();
 assert.equal(reads,3);
 now+=60001;c.renderWatchStatistics();
 assert.equal(reads,4);
});

test('Artwork with the same episode membership preserves the mounted episode rows',()=>{
 let writes=0;
 const c=vm.createContext({episodeRow:(_item,_season,episode)=>'<b>'+episode+'</b>'});
 const gallery=fs.readFileSync(new URL('../library-gallery.js',import.meta.url),'utf8');
 vm.runInContext(gallery.slice(gallery.indexOf('  function episodeScheduleIndex('),gallery.indexOf('  function episodeRow(')),c);
 const container={set innerHTML(value){writes++;this.value=value;}};
 const item={scheduledEpisodeReleases:[{season:1,number:2,raw:'first'},{season:1,number:2,raw:'later'},null]};
 const schedule=c.episodeScheduleIndex(item);
 assert.equal(schedule.get('1:2').raw,'first');
 assert.equal(c.renderSeasonEpisodes(container,item,1,[1,2],new Set(),schedule),true);
 assert.equal(c.renderSeasonEpisodes(container,item,1,[1,2],new Set(),schedule),false);
 assert.equal(writes,1);
 assert.equal(c.renderSeasonEpisodes(container,item,1,[1,2,3],new Set(),schedule),true);
 assert.equal(writes,2);
});

test('Switching tabs in the same frame as a data change still invalidates cached views',()=>{
 const frames=new Map();let id=0,updates=0;
 const c=functions(['scheduleNavigationRender','scheduleRender','render'],{
  navigationRenderFrame:0,renderFrame:0,currentTab:'settings',currentUser:{id:'test'},
  requestAnimationFrame:fn=>{frames.set(++id,fn);return id;},cancelAnimationFrame:key=>frames.delete(key),
  updatePageShell(){updates++;},updateEpisodeTracker(){}
 });
 for(const order of [['scheduleNavigationRender','scheduleRender'],['scheduleRender','scheduleNavigationRender']]){
  c.homeRenderDirty=c.libraryRenderDirty=c.scheduleRenderDirty=false;
  for(const task of order)c[task]();
  for(const [key,fn] of frames){frames.delete(key);fn();}
  assert.ok(c.homeRenderDirty&&c.libraryRenderDirty&&c.scheduleRenderDirty);
 }
 assert.equal(updates,2);
});
