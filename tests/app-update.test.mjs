import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const core=fs.readFileSync(new URL('../assets/js/app-core.js',import.meta.url),'utf8');
const editor=fs.readFileSync(new URL('../assets/js/editor.js',import.meta.url),'utf8');
function harness(){
  const timers=[];let reloads=0,hidden=false;
  const c=vm.createContext({
    localSaveInFlight:null,cloudSaveInFlight:null,queuedLocalSnapshot:null,queuedCloudSnapshot:null,
    latestLocalSnapshot:null,lastLocalLibraryJSON:'',lastCloudLibraryJSON:'',activePersistenceContext:()=>true,
    saveBeforeAppRefresh:()=>{c.pendingAppUpdate=false;c.window.location.reload();},pendingAppUpdate:true,document:{getElementById:id=>id==='modal'?{classList:{contains:()=>hidden}}:{disabled:false}},
    window:{location:{reload:()=>reloads++}},setTimeout:fn=>timers.push(fn),clearTimeout(){},appUpdateRetryTimer:null,
    resetUKAvailability(){},hideDuplicateWarning(){},cancelSuggestionProgress(){},searchTimer:null,
    activeCatalogueController:null,searchRequestId:0,editorApplyRevision:0,editorVerificationInFlight:null,
    titleSuggestionsWanted:false,activeTitleSearchKey:'',suggestList:{classList:{add(){}}},
    modal:{classList:{add:()=>hidden=true}},
  });
  vm.runInContext(core.slice(core.indexOf('  function appHasOpenDraft('),core.indexOf('  async function checkForAppUpdate(')),c);
  vm.runInContext(editor.slice(editor.indexOf('  function closeEditor('),editor.indexOf('  closeModal.onclick=')),c);
  return {c,reloads:()=>reloads,flush:()=>{while(timers.length)timers.shift()();}};
}
test('Closing an editor retries a deferred refresh without waiting for focus',()=>{
  const {c,flush,reloads}=harness();
  assert.equal(c.applyPendingAppUpdate(),false);
  c.closeEditor();assert.equal(reloads(),0);
  flush();assert.equal(reloads(),1);assert.equal(c.pendingAppUpdate,false);
});
test('Closing an editor waits for a save started later in the same handler',()=>{
  const {c,flush,reloads}=harness();
  c.closeEditor();c.localSaveInFlight=Promise.resolve();flush();
  assert.equal(reloads(),0);assert.equal(c.pendingAppUpdate,true);
});
test('A failed device save keeps unsaved data protected even after its queue clears',()=>{
  const {c,flush,reloads}=harness();
  c.latestLocalSnapshot={json:'new unsaved data'};
  c.closeEditor();flush();assert.equal(reloads(),0);
  c.lastLocalLibraryJSON=c.latestLocalSnapshot.json;
  assert.equal(c.applyPendingAppUpdate(),true);assert.equal(reloads(),1);
});

test('An episode sheet defers refresh until it closes, with saves still protected',()=>{
  const {c,flush,reloads}=harness();let trackerHidden=false;
  c.document.getElementById=id=>({classList:{contains:()=>id==='episode-tracker-modal'?trackerHidden:true},disabled:false});
  c.episodeTrackerModal={classList:{add:()=>trackerHidden=true}};
  c.activeEpisodeTrackerId='show';c.activeEpisodeTrackerSeason=1;
  const library=fs.readFileSync(new URL('../assets/js/library.js',import.meta.url),'utf8');
  vm.runInContext(library.slice(library.indexOf('  function closeEpisodeTrackerSheet('),library.indexOf('  function openEpisodeTracker(')),c);
  assert.equal(c.applyPendingAppUpdate(),false);
  c.closeEpisodeTrackerSheet();assert.equal(reloads(),0);flush();assert.equal(reloads(),1);
});

test('Hidden apps hold a pending refresh until foregrounded',()=>{
  const {c,flush,reloads}=harness();c.document.visibilityState='hidden';c.closeEditor();flush();
  assert.equal(reloads(),0);c.document.visibilityState='visible';c.applyPendingAppUpdate();assert.equal(reloads(),1);
});

test('A public signal cannot reload the app unless same-origin metadata changes',async()=>{
  const {c,flush,reloads}=harness();c.pendingAppUpdate=false;c.closeEditor();flush();
  Object.assign(c,{navigator:{onLine:true},AbortSignal,currentDeploymentSha:'a'.repeat(40),appUpdateCheckInFlight:null,appUpdateApplyTimer:null,pendingDeploymentSha:'',console});
  vm.runInContext(core.slice(core.indexOf('  async function checkForAppUpdate('),core.indexOf('  document.addEventListener("visibilitychange"')),c);
  c.fetch=async(url,options)=>{assert.ok(url.startsWith('./build-info.js?'));assert.equal(options.cache,'no-store');return {ok:true,text:async()=>`window.WATCHLOG_BUILD={"sha":"${'a'.repeat(40)}"};`};};
  await c.checkForAppUpdate();assert.equal(reloads(),0);
  c.fetch=async()=>({ok:true,text:async()=>`window.WATCHLOG_BUILD={"sha":"${'b'.repeat(40)}"};`});
  await c.checkForAppUpdate();assert.equal(reloads(),0,'automatic code updates wait for an idle turn');flush();assert.equal(reloads(),1);
});

function refreshHarness(overrides={}){
 const source=fs.readFileSync(new URL('../assets/js/sync.js',import.meta.url),'utf8');
 const order=[];
 const c=vm.createContext({appRefreshInFlight:null,pendingAppUpdate:true,document:{visibilityState:'visible'},
  appHasOpenDraft:()=>false,appHasUnsavedWork:()=>false,navigator:{onLine:true},currentUser:{id:'a'},persistenceGeneration:1,cloudSessionToken:'token',
  mediaItems:[{title:'New change'}],cloudBaseItems:[],lastCloudAccountId:'a',hasPending:()=>false,
  sameSyncValue:(a,b)=>JSON.stringify(a)===JSON.stringify(b),localSaveInFlight:null,cloudSaveInFlight:null,
  queuedLocalSnapshot:null,queuedCloudSnapshot:null,showAppToast:text=>order.push(text),
  persistLibrary:async()=>{order.push('saved');return true;},reloadForAppUpdate:()=>order.push('reload'),...overrides});
 vm.runInContext(source.slice(0,source.indexOf('  function setSync(')),c);
 return {c,order};
}

test('Refresh saves and syncs current state before reload and keeps a failed deployment available',async()=>{
 const {c,order}=refreshHarness();
 await c.saveBeforeAppRefresh();
 assert.deepEqual(order,['saved','reload']);
 assert.equal(c.pendingAppUpdate,false);
 const failed=refreshHarness({persistLibrary:async()=>false});
 assert.equal(await failed.c.saveBeforeAppRefresh(),false);
 assert.equal(failed.c.pendingAppUpdate,true);
 assert.match(failed.order[0],/Refresh paused/);
});

test('A clean deployed update skips the library write and save coalescing delay',async()=>{
 const {c,order}=refreshHarness({cloudBaseItems:[{title:'New change'}]});
 await c.saveBeforeAppRefresh();
 assert.deepEqual(order,['reload']);
});

test('An edit opened during the save still blocks the reload',async()=>{
 const {c,order}=refreshHarness();
 c.persistLibrary=async()=>{c.appHasUnsavedWork=()=>true;return true;};
 assert.equal(await c.saveBeforeAppRefresh(),false);
 assert.deepEqual(order,[]);
 assert.equal(c.pendingAppUpdate,true);
});

test('An explicit offline refresh saves to the device without waiting for cloud retries',async()=>{
 let options;
 const {c}=refreshHarness({navigator:{onLine:false},persistLibrary:async(_items,request)=>{options=request;return true;}});
 assert.equal(await c.flushLibraryForAppRefresh(1,'token'),false);
 assert.equal(options.background,true);
 assert.equal(options.immediate,true);
});

test('A blocked deploy does not poll endlessly while a draft is open',()=>{
 const {c,flush,reloads}=harness();
 Object.assign(c,{appUpdateApplyTimer:null,appUpdateRetryTimer:null});
 vm.runInContext(core.slice(core.indexOf('  function schedulePendingAppUpdate('),core.indexOf('  document.addEventListener("visibilitychange"')),c);
 c.schedulePendingAppUpdate();
 flush();
 assert.equal(c.pendingAppUpdate,true);
 assert.equal(reloads(),0);
 c.closeEditor();flush();
 assert.equal(reloads(),1);
});

test('Manual refresh does not wait for a slow version check or optional provider requests',async()=>{
 const events=[],timers=[],control={disabled:false,setAttribute(){},removeAttribute(){}};
 const c=vm.createContext({appContentRefreshInFlight:null,pendingAppUpdate:false,refreshAppBtn:control,
  document:{visibilityState:'visible'},appHasOpenDraft:()=>false,persistenceGeneration:1,cloudSessionToken:'token',
  checkForAppUpdate:()=>{events.push('version');return new Promise(()=>{});},
  flushLibraryForAppRefresh:async()=>{events.push('save');return true;},
  synchronizeCloudLibrary:async()=>{events.push('load');return true;},
  refreshBackgroundReminderStatus(){events.push('optional');return new Promise(()=>{});},
  refreshLibraryEpisodeMetadata(){},showAppToast:()=>events.push('toast'),
  schedulePendingAppUpdate(){},setTimeout:callback=>timers.push(callback)});
 vm.runInContext(core.slice(core.indexOf('  async function refreshAppContent('),core.indexOf('  refreshAppBtn?.addEventListener("click"')),c);
 assert.equal(await c.refreshAppContent(),true);
 assert.equal(control.disabled,false);
 assert.deepEqual(events,['version','save','load','toast']);
 timers.shift()();await Promise.resolve();
 assert.equal(events.at(-1),'optional');
});
