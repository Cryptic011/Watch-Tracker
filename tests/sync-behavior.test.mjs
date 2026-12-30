import { readAppSource } from "./app-source.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = readAppSource();
const copy=value=>JSON.parse(JSON.stringify(value));
function declaration(name){
  const start=html.search(new RegExp(`^  (?:async )?function ${name}\\(`,"m"));
  assert.notEqual(start,-1,`Missing ${name}`);
  const remainder=html.slice(start),end=remainder.search(/\n  (?:async )?function /);
  return end<0?remainder:remainder.slice(0,end);
}

// Models IndexedDB's serial read/write transactions, including reads whose
// success handler adds a write before the transaction is allowed to complete.
function memoryDB(initial){
  const records=new Map(Object.entries(initial).map(([key,value])=>[key,copy(value)]));
  const queue=[];
  let running=false;
  const run=()=>{
    if(running||!queue.length)return;
    running=true;
    setImmediate(()=>{
      const tx=queue.shift();
      tx.records=new Map([...records].map(([key,value])=>[key,copy(value)]));
      if(tx.mode==='readwrite'&&db.failNextWrite){
        db.failNextWrite=false;tx.error=Error('Interrupted device transaction');tx.onabort?.();running=false;run();return;
      }
      while(tx.operations.length)tx.operations.shift()();
      if(tx.mode==='readwrite'){records.clear();for(const [key,value] of tx.records)records.set(key,value);}
      tx.oncomplete?.();running=false;run();
    });
  };
  const db={
    records,failNextWrite:false,
    transaction(_store,mode){
      const tx={mode,operations:[],objectStore:()=>({
        get(key){const request={};tx.operations.push(()=>{request.result=tx.records.has(key)?copy(tx.records.get(key)):undefined;request.onsuccess?.();});return request;},
        put(value){const saved=copy(value);tx.operations.push(()=>tx.records.set(saved.key,saved));},
      })};
      queue.push(tx);run();return tx;
    },
  };return db;
}

const persistenceFunctions=["toMillis","canonicalRecordJSON","sameSyncValue","mergeEpisodeSetChanges","mergeEpisodeHistory","mergeRecordChanges","detectSyncConflicts","activePersistenceContext","setCloudBaseline","saveCache","cachePut","cacheGet","cloneLibrarySnapshot","createLibrarySnapshot","replayLocalChanges","storeRemovedEdits","rebaseAndSaveRemovedEdits","acknowledgeCloudSnapshot","acknowledgeCachedSnapshot","libraryChangeSet","uploadCloudLibrary","queueLocalLibrarySave","queueCloudLibrarySave","persistLibrary","mergePendingCache","localSyncPending"];
function harness(extra={}){
  const pending=new Set();
  const context=vm.createContext({
    console:{warn(){},error(){}},structuredClone,setTimeout,clearTimeout,AbortController,window:{},
    currentUser:{id:"account"},cloudSessionToken:"token",persistenceGeneration:1,
    cloudSyncIdleRounds:0,cloudSyncLastActivity:0,
    localSaveSequence:0,LOCAL_WRITER_ID:'test-tab',cacheDB:null,cloudBaseItems:[],cloudRevision:0,mediaItems:[],
    latestLocalSnapshot:null,queuedLocalSnapshot:null,queuedCloudSnapshot:null,
    localSaveInFlight:null,cloudSaveInFlight:null,lastCloudAccountId:"",lastLocalAccountId:"",
    lastCloudLibraryJSON:"",lastLocalLibraryJSON:"",CLOUD_SAVE_COALESCE_MS:0,
    nowISO:()=>"2026-09-05T10:00:00.000Z",render(){},setSync(){},applyPendingAppUpdate(){},
    scheduleCloudSync(){},noteCloudSyncFailure(){},cloudSyncRetryDelay:()=>1000,CLOUD_SYNC_INTERVAL_MS:10000,
    markPending(value,id="account"){if(value)pending.add(id);else pending.delete(id);},
    hasPending:(id="account")=>pending.has(id),
    migratePlannedStatuses:items=>({rows:items}),cleanLibraryRecords:items=>({items}),deduplicateLibrary:items=>({items,removedCount:0,titles:[]}),
    duplicateCleanupMessage:()=>"",showAppToast(){},
    ...extra,
  });
  vm.runInContext(persistenceFunctions.map(declaration).join("\n"),context);
  return context;
}

test("An old acknowledgement preserves newer edits and rebases the next request",async()=>{
  const base=[{id:"a",title:"A"},{id:"b",title:"B"}];
  const first=[{id:"a",title:"A edited"},{id:"b",title:"B"}];
  const newest=[...first,{id:"c",title:"C added locally"}];
  const db=memoryDB({library:{key:"library",userId:"account",items:newest,dirty:true,localSequence:2,cloudItems:base,cloudRevision:0}});
  const app=harness({cacheDB:db,cloudBaseItems:base,mediaItems:newest});
  const sent=app.createLibrarySnapshot(first);
  const waiting=app.createLibrarySnapshot(newest);
  app.latestLocalSnapshot=waiting;app.queuedCloudSnapshot=waiting;
  // The other device deleted B and added D before the first write was merged.
  const accepted=[first[0],{id:"d",title:"D added remotely"}];
  await app.acknowledgeCloudSnapshot(sent,{...sent,items:accepted,json:JSON.stringify(accepted)},{revision:2});
  assert.deepEqual(copy(app.mediaItems).map(row=>row.id).sort(),["a","c","d"]);
  assert.deepEqual(copy(waiting.baseItems),accepted);
  assert.equal(waiting.expectedRevision,2);
  assert.equal(db.records.get("library").dirty,true);
  assert.deepEqual(db.records.get("library").items,copy(app.mediaItems));

  // A further remote edit must survive the queued request's conflict retry.
  const remote=[{id:"a",title:"A changed on other device"},accepted[1]];
  let calls=0;
  app.pinApi=async(action,payload,token,body)=>{
    calls++;
    if(calls===1)throw Object.assign(new Error("Conflict"),{code:"revision_conflict",items:remote,revision:3});
    const outgoing=JSON.parse(body);
    assert.equal(outgoing.expectedRevision,3);
    assert.equal(outgoing.items,undefined,'normal saves never send the whole Library');
    assert.deepEqual(outgoing.changes.map(change=>change.id),['c']);
    assert.equal(outgoing.changes[0].create.title,'C added locally');
    return{ok:true,revision:4};
  };
  await app.uploadCloudLibrary(waiting);
  assert.equal(calls,2);
  assert.equal(db.records.get("library").dirty,false);
  assert.equal(app.mediaItems.find(row=>row.id==="a").title,"A changed on other device");
});

test("Concurrent edits to the same show field are detected without flagging mergeable progress",()=>{
 const c=harness(),base=[{id:"show",title:"Original",platform:"A",watchedEpisodes:{1:[1]}}],local=[{id:"show",title:"Local",platform:"Local service",watchedEpisodes:{1:[1,2]}}],remote=[{id:"show",title:"Remote",platform:"Other service",watchedEpisodes:{1:[1,3]}}];
 const conflicts=c.detectSyncConflicts(base,local,remote);
 assert.deepEqual(copy(conflicts),[{id:"show",key:"title"},{id:"show",key:"platform"}]);
});

test("An offline edit is retained as a recovery draft when another device deletes the same title",()=>{
 const c=harness(),base=[{id:"shared-show",title:"Shared",platform:"Before"}],local=[{id:"shared-show",title:"Shared",platform:"Edited offline"}],remote=[],drafts=[];
 const merged=c.replayLocalChanges(base,local,remote,item=>drafts.push(item));
 assert.equal(merged.length,0,'a remote deletion is not silently undone');
 assert.equal(drafts.length,1);assert.equal(drafts[0].platform,"Edited offline");
 assert.deepEqual(copy(c.detectSyncConflicts(base,local,remote)),[{id:"shared-show",key:"record"}]);
});

test("A cache acknowledgement cannot overwrite a later device write",async()=>{
  const items=[{id:"a",title:"A"}];
  const db=memoryDB({library:{key:"library",userId:"account",items,localSequence:1,dirty:true,cloudRevision:0}});
  const app=harness({cacheDB:db,mediaItems:items});
  const snapshot=app.createLibrarySnapshot(items);
  const acknowledgement=app.acknowledgeCachedSnapshot(snapshot,snapshot,1);
  const newer=[{id:"a",title:"New edit"}];
  const write=app.saveCache(newer,"",{dirty:true,sequence:2,baseItems:items,baseRevision:1});
  await Promise.all([acknowledgement,write]);
  assert.equal(db.records.get("library").items[0].title,"New edit");
  assert.equal(db.records.get("library").dirty,true);
  assert.equal(db.records.get("library").localSequence,2);
});

test("An unchanged cloud save clears the durable pending marker without a request",async()=>{
  const items=[{id:"a",title:"A"}];
  const db=memoryDB({library:{key:"library",userId:"account",items,localSequence:1,dirty:true,cloudRevision:4}});
  const app=harness({cacheDB:db,mediaItems:items,pinApi:()=>{throw new Error("Unexpected request");}});
  app.setCloudBaseline(items,4);
  const snapshot=app.createLibrarySnapshot(items);
  await app.queueCloudLibrarySave(snapshot);
  assert.equal(db.records.get("library").dirty,false);
  assert.equal(db.records.get("library").cloudRevision,4);
  assert.equal(app.hasPending(),false);
});

test("Signing in again replays pending edits and deletions from that account's cache",async()=>{
  const app=harness();
  const cached={userId:"account",dirty:true,cloudItems:[{id:"a",title:"A"},{id:"b",title:"B"}],items:[{id:"a",title:"A saved offline"}]};
  const remote=[{id:"a",title:"A"},{id:"b",title:"B"},{id:"c",title:"New remote title"}];
  assert.deepEqual(copy(await app.mergePendingCache(cached,remote)),[{id:"a",title:"A saved offline"},{id:"c",title:"New remote title"}]);
  assert.deepEqual(copy(await app.mergePendingCache({...cached,userId:"other"},remote)),remote);
});

test("Conflict replay merges individual fields and concurrent watched episode changes",()=>{
  const app=harness();
  const base=[{id:"show",title:"Show",platform:"Old",nextEpisodeDate:"2026-09-01T19:00:00.000Z",watchedEpisodes:{1:[1]},episodeHistory:[],updatedAt:"2026-09-01T10:00:00.000Z"}];
  const local=[{...base[0],platform:"New",watchedEpisodes:{1:[1,2]},episodeHistory:[{id:"local",kind:"mark",season:1,episode:2,watchedAt:"2026-09-01T11:00:00.000Z"}],updatedAt:"2026-09-01T11:00:00.000Z"}];
  const remote=[{...base[0],nextEpisodeDate:"2026-09-08T19:00:00.000Z",watchedEpisodes:{1:[1,3]},episodeHistory:[{id:"remote",kind:"mark",season:1,episode:3,watchedAt:"2026-09-01T12:00:00.000Z"}],updatedAt:"2026-09-01T12:00:00.000Z"}];
  const [merged]=app.replayLocalChanges(base,local,remote);
  assert.equal(merged.platform,"New");
  assert.equal(merged.nextEpisodeDate,"2026-09-08T19:00:00.000Z");
  assert.deepEqual(copy(merged.watchedEpisodes),{1:[1,2,3]});
  assert.deepEqual(copy(merged.episodeHistory.map(event=>event.id)),["local","remote"]);
});

test("A timed-out or incomplete successful response cannot acknowledge a save",async()=>{
  for(const response of [
    {ok:true,status:200,json:async()=>{throw Object.assign(new Error("Aborted"),{name:"AbortError"});}},
    {ok:true,status:200,json:async()=>({})},
    {ok:true,status:200,json:async()=>({ok:true})},
  ]){
    const app=harness({PIN_API:"https://example.test",CLOUD_REQUEST_TIMEOUT_MS:1000,fetch:async()=>response});
    vm.runInContext(declaration("pinApi"),app);
    await assert.rejects(app.pinApi("save"),error=>["timeout","invalid_response"].includes(error.code));
  }
});

test("A deferred refresh resumes after the save queue drains, but waits after a failed save",async()=>{
  for(const fails of [false,true]){
    let reloads=0;
    const items=[{id:"a",title:"A"}],db=memoryDB({});
    const app=harness({cacheDB:db,mediaItems:items,pendingAppUpdate:true,
      document:{getElementById:id=>id==='modal'?{classList:{contains:()=>true}}:{disabled:false}},
      window:{location:{reload:()=>reloads++}},saveBeforeAppRefresh:()=>{app.pendingAppUpdate=false;reloads++;},
      pinApi:async()=>{if(fails)throw new Error('Offline');return {ok:true,revision:1};}});
    vm.runInContext(['appHasOpenDraft','appHasUnsavedWork','applyPendingAppUpdate'].map(declaration).join('\n'),app);
    await app.persistLibrary(items);
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(reloads,fails?0:1);
    assert.equal(app.pendingAppUpdate,fails);
    assert.equal(Boolean(app.queuedCloudSnapshot),fails);
  }
});

test('Granular saves send only changed fields, watched-episode deltas, creates and deletions',()=>{
 const c=harness(),base=[{id:'s',title:'Show',notes:'old',episodeImages:{1:{1:'large unchanged artwork'}},watchedEpisodes:{1:[1,3],2:[1]}},{id:'keep',title:'Unchanged'},{id:'remove',title:'Removed'}];
 const after=[{...base[0],notes:'new',watchedEpisodes:{1:[1,2],2:[1]}},base[1],{id:'add',title:'Added'}];
 const changes=copy(c.libraryChangeSet(base,after));
 assert.deepEqual(changes,[{id:'s',set:{notes:'new'},unset:[],watched:{1:{add:[2],remove:[3]}}},{id:'add',create:{id:'add',title:'Added'}},{id:'remove',delete:true}]);
 assert.equal(JSON.stringify(changes).includes('large unchanged artwork'),false);
 assert.deepEqual(copy(c.libraryChangeSet(after,after)),[]);
});

test('Clearing a field to undefined removes its stored value',()=>{
 const c=harness(),before=[{id:'title',title:'Title',notes:'old'}],after=[{...before[0],notes:undefined}];
 const changes=copy(c.libraryChangeSet(before,after));assert.deepEqual(changes,[{id:'title',set:{},unset:['notes'],watched:{}}]);
});

function autoSyncHarness(extra={}){
 const scheduled=[],statuses=[];
 const app=harness({syncDot:{classList:{contains:()=>false}},cloudSyncTimer:null,cloudSyncInFlight:null,cloudSyncFailures:0,cloudSyncAuthBlocked:false,
  navigator:{onLine:true},document:{visibilityState:'visible',addEventListener(){},querySelector(){return null;}},window:{addEventListener(){}},authPin:{value:''},authEmail:{value:''},isSignUp:false,cloudSyncLastActivity:0,cloudSyncIdleRounds:0,updateAuthMode(){},pauseDialogsForAuth(){},showAuth(){},showMessage(){},
  applyAccount(account){app.currentUser={id:account.id};},loadCacheRecord:async()=>app.cacheDB.records.get('library'),
  setSync:(text,state)=>statuses.push({text,state}),...extra});
 vm.runInContext(['retryPendingCloudSave','cloudSyncRetryDelay','cloudSyncPollDelay','noteCloudActivity','scheduleCloudSync','noteCloudSyncFailure','synchronizeCloudLibrary'].map(declaration).join('\n'),app);
 app.scheduleCloudSync=delay=>scheduled.push(delay);
 return {app,scheduled,statuses};
}

test('A confirmed save restores foreground polling after idle backoff without a tap',async()=>{
 const {app}=autoSyncHarness({cloudSyncIdleRounds:3,cacheDB:memoryDB({}),pinApi:async()=>({ok:true,revision:1})});
 assert.equal(app.cloudSyncPollDelay(),60000);
 const snapshot=app.createLibrarySnapshot([{id:'s',title:'Show'}]);
 await app.uploadCloudLibrary(snapshot);
 assert.equal(app.cloudSyncIdleRounds,0);
 assert.equal(app.cloudSyncPollDelay(),10000);
 app.cloudSyncLastActivity=0;app.cloudSyncIdleRounds=3;
 assert.equal(app.cloudSyncPollDelay(),60000);
});

test('An automatic pull merges edits made during the read and persists the new cloud baseline',async()=>{
 const base=[{id:'s',title:'Show',notes:'before',watchedEpisodes:{1:[1]}}],remote=[{...base[0],watchedEpisodes:{1:[1,3]}}];
 const db=memoryDB({library:{key:'library',userId:'account',items:base,cloudItems:base,cloudRevision:0,dirty:false,localSequence:0}});
 let release;const read=new Promise(resolve=>release=resolve),writes=[];
 const {app,scheduled}=autoSyncHarness({cacheDB:db,mediaItems:copy(base),cloudBaseItems:copy(base),pinApi:async(action,payload,_token,body)=>{
  if(action==='load'){assert.equal(payload.knownRevision,0);return read;}
  const request=JSON.parse(body);writes.push(request);assert.equal(request.expectedRevision,1);return {ok:true,revision:2};
 }});
 const task=app.synchronizeCloudLibrary();app.mediaItems[0].notes='typed during read';
 release({ok:true,account:{id:'account'},items:remote,revision:1});assert.equal(await task,true);
 assert.equal(app.mediaItems[0].notes,'typed during read');assert.deepEqual(copy(app.mediaItems[0].watchedEpisodes),{1:[1,3]});
 assert.equal(writes.length,1);assert.equal(writes[0].changes[0].set.notes,'typed during read');assert.deepEqual(writes[0].changes[0].watched,{});
 assert.equal(db.records.get('library').dirty,false);assert.equal(db.records.get('library').cloudRevision,2);assert.equal(scheduled.at(-1),10000);
});

test('Overlapping automatic checks share one read and stale responses cannot regress accepted progress',async()=>{
 let release,calls=0;const accepted=[{id:'s',title:'Show',watchedEpisodes:{1:[1,2]}}];
 const {app}=autoSyncHarness({mediaItems:accepted,cloudBaseItems:accepted,cloudRevision:1,pinApi:()=>{calls++;return new Promise(resolve=>release=resolve);}});
 const first=app.synchronizeCloudLibrary(),second=app.synchronizeCloudLibrary();assert.equal(first,second);assert.equal(calls,1);
 app.cloudRevision=2;release({ok:true,account:{id:'account'},items:[],revision:1});assert.equal(await first,true);
 assert.equal(app.cloudRevision,2);assert.deepEqual(copy(app.mediaItems),accepted);
});

test('Late account reads cannot change a newly signed-in account',async()=>{
 let release;const {app}=autoSyncHarness({mediaItems:[],pinApi:()=>new Promise(resolve=>release=resolve)});
 const task=app.synchronizeCloudLibrary();app.currentUser={id:'other'};app.persistenceGeneration++;app.mediaItems=[{id:'private',title:'Other account'}];
 release({ok:true,account:{id:'account'},items:[{id:'old',title:'Old account'}],revision:2});assert.equal(await task,false);
 assert.equal(app.currentUser.id,'other');assert.equal(app.mediaItems[0].id,'private');
});

test('Transient checks back off within a bound and recover without losing the Library',async()=>{
 let fail=true;const items=[{id:'a',title:'Retained'}];
 const {app,scheduled,statuses}=autoSyncHarness({mediaItems:items,pinApi:async()=>{if(fail)throw Error('temporary outage');return {ok:true,account:{id:'account'},unchanged:true,revision:0};}});
 for(let i=0;i<8;i++){assert.equal(await app.synchronizeCloudLibrary(),false);assert.ok(scheduled.at(-1)>=1000&&scheduled.at(-1)<60500);}
 assert.deepEqual(copy(app.mediaItems),items);fail=false;assert.equal(await app.synchronizeCloudLibrary(),true);
 assert.equal(app.cloudSyncFailures,0);assert.equal(scheduled.at(-1),10000);assert.equal(statuses.at(-1).state,'ok');
});

test('Expired sessions stop retrying and retain queued changes for reauthentication',async()=>{
 let shown=0;const items=[{id:'a',title:'Saved locally'}],db=memoryDB({library:{key:'library',userId:'account',items,dirty:true}});
 const {app,scheduled}=autoSyncHarness({cacheDB:db,mediaItems:items,currentUser:{id:'account',email:'same@example.test'},isSignUp:true,showAuth:()=>shown++,pinApi:async()=>{throw Object.assign(Error('expired'),{status:401});}});
 assert.equal(await app.synchronizeCloudLibrary(),false);assert.equal(app.cloudSyncAuthBlocked,true);assert.equal(shown,1);
 assert.equal(app.authEmail.value,'same@example.test');assert.equal(app.isSignUp,false);
 assert.equal(await app.synchronizeCloudLibrary(),false);assert.equal(shown,1);assert.equal(db.records.get('library').dirty,true);
 // The actual scheduler refuses auth-blocked, hidden and offline sessions.
 let timers=0;app.setTimeout=()=>{timers++;return 1;};vm.runInContext(declaration('scheduleCloudSync'),app);
 app.scheduleCloudSync(0);app.cloudSyncAuthBlocked=false;app.document.visibilityState='hidden';app.scheduleCloudSync(0);
 app.document.visibilityState='visible';app.navigator.onLine=false;app.scheduleCloudSync(0);assert.equal(timers,0);
 app.navigator.onLine=true;app.scheduleCloudSync(0);assert.equal(timers,1);assert.ok(scheduled.length);
});

test('Conditional load acknowledgements require the exact requested revision',async()=>{
 for(const [knownRevision,returnedRevision,valid] of [[4,4,true],[4,3,false],[undefined,4,false]]){
  const app=harness({PIN_API:'https://example.test',CLOUD_REQUEST_TIMEOUT_MS:1000,fetch:async()=>({ok:true,json:async()=>({ok:true,account:{id:'account'},unchanged:true,revision:returnedRevision})})});
  vm.runInContext(declaration('pinApi'),app);
  if(valid)assert.equal((await app.pinApi('load',{knownRevision})).unchanged,true);
  else await assert.rejects(app.pinApi('load',{knownRevision}),error=>error.code==='invalid_response');
 }
});

test('A failed device write cannot upload an older cached copy and is retried before cloud sync',async()=>{
 const base=[{id:'a',title:'A',notes:'old'}],edited=[{...base[0],notes:'new'}],db=memoryDB({library:{key:'library',userId:'account',items:base,cloudItems:base,cloudRevision:0,dirty:false,localSequence:0}});
 const writes=[];const {app}=autoSyncHarness({cacheDB:db,cloudBaseItems:base,mediaItems:edited,pinApi:async(action,payload,_token,body)=>{if(action==='load')return {ok:true,account:{id:'account'},unchanged:true,revision:1};writes.push(JSON.parse(body));return {ok:true,revision:1};}});
 app.latestLocalSnapshot=app.createLibrarySnapshot(edited);app.markPending(true);const save=app.queueLocalLibrarySave;app.queueLocalLibrarySave=async()=>{throw Error('device write failed');};
 assert.equal(await app.synchronizeCloudLibrary(),false);assert.equal(writes.length,0);assert.equal(db.records.get('library').items[0].notes,'old');
 app.queueLocalLibrarySave=save;assert.equal(await app.synchronizeCloudLibrary(),true);
 assert.equal(writes.length,1);assert.equal(writes[0].changes[0].set.notes,'new');assert.equal(db.records.get('library').items[0].notes,'new');assert.equal(db.records.get('library').dirty,false);
});

test('Manual and already-queued retries keep the edits from an aborted device write',async()=>{
 for(const queued of [false,true]){
  const base=[{id:'a',title:'A',platform:'Old',notes:'Old note'}];
  const first=[{...base[0],platform:'New'}];
  const later=[{...first[0],notes:'New note'}];
  const shared=[{...base[0],favorite:true}]; // An unrelated, durable change from another tab.
  const db=memoryDB({library:{key:'library',userId:'account',items:shared,cloudItems:base,cloudRevision:0,dirty:true}});
  const app=harness({cacheDB:db,cloudBaseItems:base,mediaItems:first});
  db.failNextWrite=true;
  const original=app.queueLocalLibrarySave(app.createLibrarySnapshot(first));
  const rejected=assert.rejects(original,/Interrupted device transaction/);
  if(queued){
   app.mediaItems=later;
   app.queueLocalLibrarySave(app.createLibrarySnapshot(later));
   await rejected;
   await app.localSaveInFlight; // The queued write starts after the aborted one settles.
  }else{
   await rejected;
   assert.equal(db.records.get('library').items[0].platform,'Old');
   await app.queueLocalLibrarySave(app.createLibrarySnapshot(first));
  }
  assert.equal(db.records.get('library').items[0].platform,'New');
  assert.equal(db.records.get('library').items[0].notes,queued?'New note':'Old note');
  assert.equal(db.records.get('library').items[0].favorite,true);
 }
});

test('A tab with a larger private sequence uploads the other tab\'s durable pending edit',async()=>{
 const base=[{id:'s',title:'Show',notes:'old'}],edited=[{...base[0],notes:'saved in tab A'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:edited,json:JSON.stringify(edited),cloudItems:base,cloudRevision:0,dirty:true,localSequence:1,localWriter:'A',localRevision:11}});
 const writes=[];const {app}=autoSyncHarness({cacheDB:db,mediaItems:base,cloudBaseItems:base,localSaveSequence:10,lastLocalLibraryJSON:JSON.stringify(base),lastLocalAccountId:'account',lastCloudLibraryJSON:JSON.stringify(base),lastCloudAccountId:'account',pinApi:async(_action,_payload,_token,body)=>{writes.push(JSON.parse(body));return {ok:true,revision:1};}});
 app.latestLocalSnapshot=app.createLibrarySnapshot(base,{sequence:10});app.markPending(true);
 await app.retryPendingCloudSave();
 assert.equal(writes.length,1);assert.equal(writes[0].changes[0].set.notes,'saved in tab A');
 assert.equal(db.records.get('library').items[0].notes,'saved in tab A');assert.equal(db.records.get('library').dirty,false);assert.equal(app.hasPending(),false);
});

test('Two tabs merge durable field edits atomically and a later unrelated edit cannot undo the other tab',async()=>{
 const base=[{id:'s',title:'Show',notes:'old',favorite:false,platform:'Old service'}],db=memoryDB({library:{key:'library',userId:'account',items:base,cloudItems:base,cloudRevision:0,dirty:false}});
 const a=harness({cacheDB:db,cloudBaseItems:base,mediaItems:copy(base),LOCAL_WRITER_ID:'A',localSaveSequence:20});
 const b=harness({cacheDB:db,cloudBaseItems:base,mediaItems:copy(base),LOCAL_WRITER_ID:'B'});
 a.mediaItems[0].notes='A note';b.mediaItems[0].favorite=true;
 await Promise.all([a.queueLocalLibrarySave(a.createLibrarySnapshot(a.mediaItems)),b.queueLocalLibrarySave(b.createLibrarySnapshot(b.mediaItems))]);
 assert.equal(db.records.get('library').items[0].notes,'A note');assert.equal(db.records.get('library').items[0].favorite,true);
 assert.equal(db.records.get('library').localRevision,2);
 a.mediaItems[0].platform='A service';await a.queueLocalLibrarySave(a.createLibrarySnapshot(a.mediaItems));
 b.mediaItems[0].favorite=false;await b.queueLocalLibrarySave(b.createLibrarySnapshot(b.mediaItems));
 a.mediaItems[0].notes='A second note';await a.queueLocalLibrarySave(a.createLibrarySnapshot(a.mediaItems));
 const saved=db.records.get('library');assert.equal(saved.items[0].notes,'A second note');assert.equal(saved.items[0].platform,'A service');assert.equal(saved.items[0].favorite,false);
 assert.equal(saved.localRevision,5);assert.equal(saved.dirty,true);
});

test('Coalescing three saves behind a blocked device write retains changes from every queued save',async()=>{
 const base=[{id:'s',title:'Show',notes:'old',favorite:false,platform:'old'}],db=memoryDB({library:{key:'library',userId:'account',items:base,cloudItems:base,cloudRevision:0,dirty:false}});
 const c=harness({cacheDB:db,mediaItems:copy(base),cloudBaseItems:base});let release,calls=0;
 const blocked=new Promise(resolve=>release=resolve),save=c.saveCache;
 c.saveCache=async(...args)=>{if(++calls===1)await blocked;return save(...args);};
 c.mediaItems[0].notes='first saved change';const first=c.queueLocalLibrarySave(c.createLibrarySnapshot(c.mediaItems));
 c.mediaItems[0].favorite=true;c.queueLocalLibrarySave(c.createLibrarySnapshot(c.mediaItems));
 c.mediaItems[0].platform='third saved change';c.queueLocalLibrarySave(c.createLibrarySnapshot(c.mediaItems));
 release();await first;
 assert.equal(calls,2,'the middle write is coalesced');
 assert.deepEqual(db.records.get('library').items,[{...base[0],notes:'first saved change',favorite:true,platform:'third saved change'}]);
});

test('A rebased queued save does not turn accepted remote fields into new local edits',async()=>{
 const base=[{id:'s',title:'Show',notes:'old',favorite:false,platform:'old'}],first=[{...base[0],notes:'local note'}],accepted=[{...first[0],platform:'accepted remote platform'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:first,cloudItems:base,cloudRevision:0,dirty:true}}),c=harness({cacheDB:db,mediaItems:first,cloudBaseItems:base});
 const sent=c.createLibrarySnapshot(first);c.latestLocalSnapshot=sent;
 const waiting=c.createLibrarySnapshot([{...first[0],favorite:true}]);c.latestLocalSnapshot=waiting;c.queuedLocalSnapshot=waiting;c.mediaItems=copy(waiting.items);
 await c.acknowledgeCloudSnapshot(sent,{...sent,items:accepted,json:JSON.stringify(accepted)},{revision:1});
 const other=harness({cacheDB:db,cloudBaseItems:accepted,cloudRevision:1,LOCAL_WRITER_ID:'other'});
 await other.saveCache([{...accepted[0],platform:'newer shared platform'}],'',{dirty:true,baseItems:accepted,baseRevision:1,localBaseItems:accepted});
 await c.queueLocalLibrarySave(waiting);
 assert.equal(db.records.get('library').items[0].platform,'newer shared platform');assert.equal(db.records.get('library').items[0].favorite,true);
});

test('Acknowledgement preserves another writer with a smaller counter and queues its edit',async()=>{
 const base=[{id:'s',title:'Show',notes:'old'}],edited=[{...base[0],notes:'other tab edit'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:edited,cloudItems:base,cloudRevision:0,dirty:true,localSequence:1,localWriter:'A'}});
 const b=harness({cacheDB:db,cloudBaseItems:base,mediaItems:base,localSaveSequence:10,LOCAL_WRITER_ID:'B'}),sent=b.createLibrarySnapshot(base,{sequence:10});
 b.latestLocalSnapshot=sent;await b.acknowledgeCloudSnapshot(sent,sent,{revision:1});
 assert.equal(db.records.get('library').items[0].notes,'other tab edit');assert.equal(db.records.get('library').dirty,true);
 assert.equal(b.mediaItems[0].notes,'other tab edit');assert.equal(b.queuedCloudSnapshot.items[0].notes,'other tab edit');assert.equal(b.hasPending(),true);
});

test('A clean cloud read cannot replace another tab\'s dirty cache',async()=>{
 const base=[{id:'s',title:'Show',notes:'old',platform:'old'}],edited=[{...base[0],notes:'other tab edit'}],remote=[{...base[0],platform:'remote platform'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:edited,cloudItems:base,cloudRevision:0,dirty:true}}),c=harness({cacheDB:db,cloudBaseItems:base});
 await c.saveCache(remote,'',{dirty:false,baseItems:remote,baseRevision:1});
 assert.equal(db.records.get('library').items[0].notes,'other tab edit');assert.equal(db.records.get('library').items[0].platform,'remote platform');assert.equal(db.records.get('library').dirty,true);
});


function signInHarness(db){
 const remote={items:[],revision:0};
 const c=harness({cacheDB:db,currentProfile:{email:'user@example.test',display_name:'User'},
  openCache:async()=>db,loadCacheRecord:async()=>db.records.get('library'),saveProfile:async()=>{},storePinSession(){},
  enterAccount:async items=>{c.mediaItems=items;},
  applyAccount:account=>{c.currentUser={id:account.id,email:account.email};},
  pinApi:async(action,_payload,_token,body)=>{
   if(action==='save'){
    const request=JSON.parse(body),rows=new Map(remote.items.map(item=>[String(item.id),copy(item)]));
    for(const change of request.changes||[]){if(change.delete)rows.delete(change.id);else if(change.create)rows.set(change.id,copy(change.create));else{const item=rows.get(change.id);if(item){Object.assign(item,copy(change.set||{}));for(const key of change.unset||[])delete item[key];}}}
    remote.items=[...rows.values()];remote.revision++;return {ok:true,revision:remote.revision};
   }
   return {ok:true,account:{id:'account',email:'user@example.test'},items:copy(remote.items),revision:remote.revision,sessionToken:'token'};
  }});
 vm.runInContext(declaration('establishCloudSession'),c);
 return {c,remote};
}

test('A clean sign-in discovers and uploads an edit saved by another tab during account setup',async()=>{
 const base=[{id:'s',title:'Show',notes:'old'}],edited=[{...base[0],notes:'other tab during sign-in'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:base,cloudItems:base,cloudRevision:0,dirty:false}});
 const opened=signInHarness(db),other=harness({cacheDB:db,cloudBaseItems:base,LOCAL_WRITER_ID:'other'});
 opened.remote.items=copy(base);
 opened.c.saveProfile=async()=>{await other.saveCache(edited,'',{dirty:true,baseItems:base,localBaseItems:base});};
 await opened.c.establishCloudSession({account:{id:'account',email:'user@example.test'},items:base,revision:0,sessionToken:'token'},base,base);
 if(opened.c.cloudSaveInFlight)await opened.c.cloudSaveInFlight;
 assert.equal(opened.remote.items[0].notes,'other tab during sign-in');
 assert.equal(db.records.get('library').dirty,false);
});

test('A dirty shared cache is retried even if the pending-storage flag was never written',async()=>{
 const base=[{id:'s',title:'Show',notes:'old'}],edited=[{...base[0],notes:'durable before tab closed'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:edited,cloudItems:base,cloudRevision:0,dirty:true,localSequence:1}}),writes=[];
 const {app}=autoSyncHarness({cacheDB:db,mediaItems:base,cloudBaseItems:base,pinApi:async(action,_payload,_token,body)=>{
  if(action==='load')return {ok:true,account:{id:'account'},unchanged:true,revision:1};writes.push(JSON.parse(body));return {ok:true,revision:1};
 }});
 assert.equal(app.hasPending(),false);assert.equal(await app.synchronizeCloudLibrary(),true);
 assert.equal(writes[0].changes[0].set.notes,'durable before tab closed');assert.equal(db.records.get('library').dirty,false);
});

test('A fresh edit to a show another tab deleted survives as an on-device recovery draft',async()=>{
 const base=[{id:'s',title:'Deleted show',notes:'old'}],edit=[{...base[0],notes:'edited after the other tab loaded'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:[],cloudItems:[],cloudRevision:2,dirty:false}});
 const c=harness({cacheDB:db,cloudBaseItems:base,cloudRevision:1});
 await c.saveCache(edit,'',{dirty:true,baseItems:base,baseRevision:1,localBaseItems:base});
 assert.deepEqual(db.records.get('library').items,[],'do not restore a remotely deleted title implicitly');
 assert.deepEqual(db.records.get('removed-title-edits').items,edit,'the user can recover their edit');
});

test('A local save that does not gain another tab’s changes does not rerender the app',async()=>{
 const base=[{id:'s',title:'Show',notes:'old'}],edited=[{...base[0],notes:'updated'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:base,cloudItems:base,cloudRevision:0,dirty:false}});
 let renders=0;
 const c=harness({cacheDB:db,cloudBaseItems:base,mediaItems:edited,render(){renders++;}});
 await c.queueLocalLibrarySave(c.createLibrarySnapshot(edited));
 assert.equal(renders,0,'the initiating action already rendered its own edit');
 assert.equal(db.records.get('library').items[0].notes,'updated');
});

test('An unrelated tab save carries the other writer’s confirmed deletion to cloud sync',async()=>{
 const base=[{id:'show',title:'Show',notes:'old'},{id:'remove',title:'Removed'}];
 const db=memoryDB({library:{key:'library',userId:'account',items:[base[0]],cloudItems:base,cloudRevision:1,dirty:true,confirmedDeletes:['remove']}});
 const c=harness({cacheDB:db,cloudBaseItems:base,cloudRevision:1});
 const snapshot=c.createLibrarySnapshot([{...base[0],notes:'other tab edit'},base[1]]);
 await c.queueLocalLibrarySave(snapshot);
 assert.deepEqual(Array.from(snapshot.confirmedDeletes),['remove']);
 assert.deepEqual(Array.from(c.libraryChangeSet(snapshot.baseItems,snapshot.items).filter(change=>change.delete),change=>change.id),['remove']);
});

test('Sync compares decoded records without canonical serialization',()=>{
 const c=harness({canonicalRecordJSON(){throw Error('Sync should not serialize records to compare them');}});
 // The declaration in the harness deliberately shadows the injected helper.
 c.canonicalRecordJSON=()=>{throw Error('Unexpected canonical serialization');};
 assert.equal(c.sameSyncValue({title:'A',nested:{one:1,two:[2,undefined]},absent:undefined},{nested:{two:[2,null],one:1},title:'A'}),true);
 assert.equal(c.sameSyncValue({title:'A',nested:{one:1}},{title:'A',nested:{one:2}}),false);
 assert.equal(c.sameSyncValue({a:undefined},{a:null}),false);
 assert.equal(c.sameSyncValue({a:[1,2]},{a:[2,1]}),false);
});

test('Rebasing long seasons calculates contiguous progress without sorting episodes or scanning missing ranges',()=>{
 const c=harness(),episodes=Array.from({length:3000},(_,i)=>i+1);
 const before={id:'s',watchedEpisodes:{1:[1]},episodeCounts:{1:3000,2:1000000000},verifiedCompletedSeasons:2};
 const local={...before,watchedEpisodes:{1:episodes,2:[1]}};
 const remote={...before,notes:'other device'};
 const merged=c.mergeRecordChanges(before,local,remote);
 assert.equal(merged.curSeason,2);
 assert.equal(merged.curEp,1);
 assert.equal(merged.watchedSeasons,1);
 assert.equal(merged.notes,'other device');
});

test("Concurrent imports of the same new title preserve both devices' watch history",async()=>{
 const id='trakt:Series:trakt:42';
 const record={id,title:'Imported series',type:'Series',status:'Watching'};
 const one={id:'one',season:1,episode:1,kind:'mark',watchedAt:'2026-12-10T20:00:00Z'};
 const three={id:'three',season:1,episode:3,kind:'mark',watchedAt:'2026-12-11T20:00:00Z'};
 const local=[{...record,watchedEpisodes:{1:[1]},episodeHistory:[one],lists:['Home']}];
 const remote=[{...record,status:'Watched',watchedEpisodes:{1:[3]},episodeHistory:[three],lists:['Travel'],notes:'Keep this note'}];
 const app=harness({mediaItems:local});let calls=0;
 app.pinApi=async(_action,_payload,_token,body)=>{
  const request=JSON.parse(body);
  if(!calls++){assert.ok(request.changes[0].create);throw Object.assign(Error('Conflict'),{code:'revision_conflict',revision:1,items:remote});}
  assert.equal(request.expectedRevision,1);
  assert.deepEqual(request.changes[0].watched,{1:{add:[1],remove:[]}});
  assert.deepEqual(request.changes[0].set.episodeHistory,[one,three]);
  assert.deepEqual(request.changes[0].set.lists,['Travel','Home']);
  assert.equal(request.changes[0].unset.includes('notes'),false);
  assert.equal(request.changes[0].set.status,undefined);
  return {ok:true,revision:2};
 };
 await app.uploadCloudLibrary(app.createLibrarySnapshot(local));
 assert.equal(calls,2);
 assert.deepEqual(copy(app.mediaItems[0].watchedEpisodes),{1:[1,3]});
 assert.equal(app.mediaItems[0].status,'Watched');
 assert.equal(app.mediaItems[0].notes,'Keep this note');
});

async function delayedStartup(){
  const initial=[{id:'a',title:'A',notes:'before startup'}];
  const db=memoryDB({library:{key:'library',userId:'account',items:initial,cloudItems:initial,cloudRevision:1,dirty:false}});
  const {c}=signInHarness(db);
  c.cloudSyncAuthBlocked=false;
  const requested=Promise.withResolvers(),response=Promise.withResolvers();
  const actions=[];
  Object.assign(c,{
    PIN_SESSION_KEY:'session',savedProfile:{email:'user@example.test',display_name:'User'},
    safeReadJSON:()=>({account:{id:'account'},token:'token',revision:1}),loadProfile:async()=>c.savedProfile,
    confirmedLibraryDeletes:new Set(),navigator:{onLine:true},setAuthScreenVisible(){},
    pinApi:async()=>{requested.resolve();return response.promise;},
    localStorage:{removeItem(){actions.push('remove');}},storePinSession(){actions.push('store');},
    enterAccount:async items=>{actions.push('enter');c.mediaItems=items;}
  });
  vm.runInContext(declaration('restorePinSession'),c);
  const done=c.restorePinSession();
  await requested.promise;
  return {c,done,response,actions};
}

test('Restoring a cached sign-in cannot replace a later session or erase its token',async()=>{
  for(const expired of [false,true]){
    const {c,done,response,actions}=await delayedStartup();
    c.persistenceGeneration++;c.currentUser={id:'next'};c.cloudSessionToken='other';
    c.mediaItems=[{id:'b',title:'Other account'}];
    if(expired)response.reject(Object.assign(new Error('Expired'),{status:401}));
    else response.resolve({account:{id:'account'},items:[{id:'old'}],revision:2});
    assert.equal(await done,true,'startup must leave the active screen alone');
    assert.equal(c.currentUser.id,'next');
    assert.equal(c.cloudSessionToken,'other');
    assert.equal(c.mediaItems[0].id,'b');
    assert.deepEqual(actions,[]);
  }
});

test('Startup keeps edits made while the first cloud read was pending, even on a network error',async()=>{
  for(const failed of [false,true]){
    const {c,done,response}=await delayedStartup();
    c.localSaveSequence++;
    c.mediaItems=[{id:'a',title:'A',notes:'written during startup'}];
    if(failed)response.reject(new Error('Offline'));
    else response.resolve({account:{id:'account'},items:[{id:'a',title:'A',notes:'stale'}],revision:1});
    assert.equal(await done,true);
    assert.equal(c.mediaItems[0].notes,'written during startup');
  }
});

test('Startup accepts a matching session and restores its newer library',async()=>{
  const {c,done,response,actions}=await delayedStartup();
  response.resolve({account:{id:'account'},items:[{id:'a',title:'A',notes:'new'}],revision:2});
  assert.equal(await done,true);
  assert.equal(c.mediaItems[0].notes,'new');
  assert.equal(c.cloudRevision,2);
  assert.deepEqual(actions,['store','enter']);
});

test('An unchanged cloud read clears a stale offline warning after reconnect',async()=>{
  const {app,statuses}=autoSyncHarness({
    syncDot:{classList:{contains:name=>name==='warn'}},
    pinApi:async()=>({account:{id:'account'},revision:0,unchanged:true})
  });
  assert.equal(await app.synchronizeCloudLibrary(),true);
  assert.equal(statuses.at(-1).state,'ok');
});
