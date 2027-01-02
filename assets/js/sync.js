  async function flushLibraryForAppRefresh(generation,token){
    if(!currentUser)return true;
    if(localSaveInFlight)await localSaveInFlight;
    if(cloudSaveInFlight)await cloudSaveInFlight;
    if(generation!==persistenceGeneration||token!==cloudSessionToken)return false;
    if(!hasPending()&&!queuedLocalSnapshot&&!queuedCloudSnapshot&&
      lastCloudAccountId===String(currentUser.id)&&sameSyncValue(mediaItems,cloudBaseItems))return true;
    if(navigator.onLine===false)return false;
    setSync("Saving and syncing before refresh…","warn");
    return await persistLibrary(mediaItems,{precleaned:true,immediate:true})===true;
  }

  async function saveBeforeAppRefresh(){
    if(appRefreshInFlight)return appRefreshInFlight;
    if(document.visibilityState==="hidden")return false;
    if(appHasOpenDraft()){
      showAppToast("Save or close your edit to refresh.","warn");return false;
    }
    if(navigator.onLine===false){
      showAppToast("Reconnect to refresh the app.","warn");return false;
    }
    const generation=persistenceGeneration,token=cloudSessionToken;
    appRefreshInFlight=(async()=>{
      try{
        const saved=await flushLibraryForAppRefresh(generation,token);
        if(generation!==persistenceGeneration||token!==cloudSessionToken)return false;
        if(!saved)throw new Error("Refresh paused: could not finish syncing. Your changes are retained.");
        if(document.visibilityState==="hidden"||
          navigator.onLine===false||appHasUnsavedWork())return false;
        pendingAppUpdate=false;
        reloadForAppUpdate();
        return true;
      }catch(error){
        // Keep the verified update available for the next safe save/focus.
        showAppToast(error.message||"Refresh paused: saving failed. Please try again.","warn",8000);
        return false;
      }finally{appRefreshInFlight=null;}
    })();
    return appRefreshInFlight;
  }

  function setSync(text,state="ok"){
    syncStatus.textContent=text;syncDot.className=`sync-dot ${state==="ok"?"ok":state==="warn"?"warn":""}`;
    const pending=/^(Syncing|Saving (?:on this device|and syncing)|Saved on this device[. ·]+Syncing)/i.test(text);
    const attention=(state==="warn"&&!pending)||/^Synced with \d+ .*conflict/i.test(text);
    const quick=document.getElementById("quick-sync-status");
    const quickLabel=quick?.querySelector?.("span");
    if(quick&&quickLabel){
      quick.dataset.state=pending?"syncing":attention?"attention":"ok";
      quickLabel.textContent=pending?"Syncing":attention?"Sync issue":"Synced";
      const row=quick.closest?.(".quick-status");
      row?.classList.toggle("has-attention",Boolean(row.querySelector?.('.quick-status-chip[data-state="attention"]')));
    }
    const rowMeta=document.querySelector?.('[data-settings-meta="sync"]');
    if(rowMeta){
      rowMeta.dataset.state=pending?"syncing":attention?"attention":"ok";
      rowMeta.textContent=pending?"Syncing":attention?"Attention":"Synced";
    }
  }

  async function readLegacyLocalSnapshotById(id){
    if(!id)return null;
    const h=await sha256(`watchlog-local:${id}`),dbName=cacheName(h);
    return new Promise(resolve=>{
      let req,created=false;
      try{req=indexedDB.open(dbName);}catch(_){resolve(null);return;}
      req.onupgradeneeded=()=>{created=true;try{req.transaction.abort();}catch(_){}};
      req.onerror=()=>resolve(null);
      req.onsuccess=()=>{
        const db=req.result;
        if(created||!db.objectStoreNames.contains("data")){try{db.close();}catch(_){}resolve(null);return;}
        const tx=db.transaction("data","readonly"),store=tx.objectStore("data"),pr=store.get("profile"),lr=store.get("library");
        tx.oncomplete=()=>{const profile=pr.result?.profile||null,items=Array.isArray(lr.result?.items)?lr.result.items:[];db.close();resolve({profile,items});};
        tx.onerror=()=>{db.close();resolve(null);};
      };
    });
  }

  async function readOldSupabaseCache(userId){
    if(!userId)return[];
    const h=await sha256(`watchlog:${userId}`),dbName=`WatchLogCache_${h.slice(0,48)}`;
    return new Promise(resolve=>{
      let req,created=false;try{req=indexedDB.open(dbName);}catch(_){resolve([]);return;}
      req.onupgradeneeded=()=>{created=true;try{req.transaction.abort();}catch(_){}};
      req.onerror=()=>resolve([]);
      req.onsuccess=()=>{const db=req.result;if(created||!db.objectStoreNames.contains("data")){db.close();resolve([]);return;}const tx=db.transaction("data","readonly"),r=tx.objectStore("data").get("library");r.onsuccess=()=>{const rec=r.result;db.close();resolve(rec?.userId===userId&&Array.isArray(rec.items)?rec.items:[]);};r.onerror=()=>{db.close();resolve([]);};};
    });
  }

  function mergeLibraries(...lists){
    const map=new Map();
    for(const list of lists){for(const raw of (Array.isArray(list)?list:[])){if(!raw?.title)continue;const id=String(raw.id||uuid()),prev=map.get(id);if(!prev||toMillis(raw.updatedAt||raw.date)>toMillis(prev.updatedAt||prev.date))map.set(id,{...raw,id,updatedAt:raw.updatedAt||nowISO()});}}
    return Array.from(map.values()).sort((a,b)=>toMillis(b.updatedAt)-toMillis(a.updatedAt));
  }

  async function collectPreviousLocalItems(email){
    const normalized=normalizeEmail(email),collections=[];
    const direct=safeReadJSON(`watchlog_records_${normalized}`,[]);if(Array.isArray(direct))collections.push(direct);

    const legacyAccounts=safeReadJSON(LEGACY_LOCAL_ACCOUNTS_KEY,[]);
    if(Array.isArray(legacyAccounts)){
      const lookup=await sha256(`watchlog-email:${normalized}`);
      for(const acct of legacyAccounts){if(acct?.id&&acct.emailHash===lookup){const snap=await readLegacyLocalSnapshotById(acct.id);if(snap&&normalizeEmail(snap.profile?.email)===normalized&&Array.isArray(snap.items))collections.push(snap.items);}}
    }

    const oldUsers=safeReadJSON("watchlog_auth_users",[]);
    if(Array.isArray(oldUsers))for(const u of oldUsers){if(normalizeEmail(u?.email)===normalized&&u?.id){const rows=safeReadJSON(`watchlog_records_user_${u.id}`,[]);if(Array.isArray(rows))collections.push(rows);}}

    try{
      for(let i=0;i<localStorage.length;i++){
        const key=localStorage.key(i);if(!key||!key.startsWith("sb-")||!key.includes("auth-token"))continue;
        const value=safeReadJSON(key,null),candidates=[value,value?.currentSession,value?.session,Array.isArray(value)?value[0]:null];
        for(const candidate of candidates){const user=candidate?.user;if(user?.id&&normalizeEmail(user?.email)===normalized)collections.push(await readOldSupabaseCache(String(user.id)));}
      }
    }catch(e){console.warn("Old cloud cache scan skipped",e);}

    return mergeLibraries(...collections);
  }

  async function prefillLegacyAccount(){
    const saved=safeReadJSON(LEGACY_LOCAL_SESSION_KEY,null),id=saved?.userId;if(!id)return;
    const snap=await readLegacyLocalSnapshotById(id);if(!snap?.profile)return;
    if(!authEmail.value&&snap.profile.email)authEmail.value=snap.profile.email;
    if(!authName.value&&snap.profile.display_name)authName.value=snap.profile.display_name;
    if(Array.isArray(snap.items)&&snap.items.length)showMessage(`Found ${snap.items.length} title(s) from the previous on-device Watch Tracker account. Creating a PIN account with this email will carry them into cloud sync.`,"info");
  }

  const LOCAL_WRITER_ID=uuid();
  const confirmedLibraryDeletes=new Set();
  function cloneLibrarySnapshot(items){
    try{if(typeof structuredClone==="function")return structuredClone(Array.isArray(items)?items:[]);}catch(_){}
    return JSON.parse(JSON.stringify(Array.isArray(items)?items:[]));
  }

  function createLibrarySnapshot(items,overrides={}){
    const cloned=cloneLibrarySnapshot(items);
    return{
      items:cloned,
      json:JSON.stringify(cloned),
      accountId:String(overrides.accountId??currentUser?.id??""),
      token:String(overrides.token??cloudSessionToken??""),
      generation:Number(overrides.generation??persistenceGeneration),
      db:overrides.db??cacheDB,
      sequence:Number(overrides.sequence??++localSaveSequence),
      writerId:overrides.writerId||LOCAL_WRITER_ID,
      cacheRevision:Number(overrides.cacheRevision)||0,
      localBaseItems:cloneLibrarySnapshot(Array.isArray(overrides.localBaseItems)?overrides.localBaseItems:
        activePersistenceContext(latestLocalSnapshot)
          ?(latestLocalSnapshot.localWriteFailed?latestLocalSnapshot.localBaseItems:latestLocalSnapshot.items)
          :(overrides.baseItems||cloudBaseItems)),
      baseItems:Array.isArray(overrides.baseItems)?overrides.baseItems:cloudBaseItems,
      expectedRevision:Math.max(0,Number(overrides.expectedRevision??cloudRevision)||0),
      confirmedDeletes:overrides.confirmedDeletes||(typeof confirmedLibraryDeletes==='undefined'?[]:[...confirmedLibraryDeletes])
    };
  }

  function sameSyncValue(a,b){
    // Compare decoded library values in place. Canonicalizing both sides
    // allocates and sorts two complete JSON trees on every save or rebase.
    if(a===b)return true;
    if(typeof a==="number"&&!Number.isFinite(a))a=null;
    if(typeof b==="number"&&!Number.isFinite(b))b=null;
    if(a===b)return true;
    if(!a||!b||typeof a!=="object"||typeof b!=="object")return false;
    if(Array.isArray(a)||Array.isArray(b)){
      if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;
      for(let i=0;i<a.length;i++)if(!sameSyncValue(a[i]??null,b[i]??null))return false;
      return true;
    }
    for(const key of Object.keys(a)){
      if(a[key]!==undefined&&(!Object.hasOwn(b,key)||!sameSyncValue(a[key],b[key])))return false;
    }
    for(const key of Object.keys(b))if(b[key]!==undefined&&(!Object.hasOwn(a,key)||a[key]===undefined))return false;
    return true;
  }
  function mergeEpisodeSetChanges(baseValue,localValue,remoteValue){
    const toSets=value=>{
      const result={};
      for(const [season,episodes] of Object.entries(value||{}))result[season]=new Set((Array.isArray(episodes)?episodes:[]).map(Number).filter(Number.isInteger));
      return result;
    };
    const base=toSets(baseValue),local=toSets(localValue),remote=toSets(remoteValue),result={...remote};
    for(const season of new Set([...Object.keys(base),...Object.keys(local)])){
      const before=base[season]||new Set(),after=local[season]||new Set(),merged=new Set(result[season]||[]);
      for(const episode of before)if(!after.has(episode))merged.delete(episode);
      for(const episode of after)if(!before.has(episode))merged.add(episode);
      if(merged.size)result[season]=merged;else delete result[season];
    }
    return Object.fromEntries(Object.entries(result).map(([season,episodes])=>[season,[...episodes].sort((a,b)=>a-b)]));
  }
  function mergeEpisodeHistory(baseValue,localValue,remoteValue){
    const baseKeys=new Set((Array.isArray(baseValue)?baseValue:[]).map(event=>String(event?.id||canonicalRecordJSON(event))));
    const local=Array.isArray(localValue)?localValue:[],remote=Array.isArray(remoteValue)?remoteValue:[],byKey=new Map(remote.map(event=>[String(event?.id||canonicalRecordJSON(event)),event]));
    for(const event of local){const key=String(event?.id||canonicalRecordJSON(event));if(!baseKeys.has(key))byKey.set(key,event);}
    return [...byKey.values()].sort((a,b)=>toMillis(a?.watchedAt)-toMillis(b?.watchedAt)).slice(-500);
  }
  function mergeRecordChanges(baseItem,localItem,remoteItem){
    if(!remoteItem)return localItem;
    const merged={...remoteItem};
    for(const key of new Set([...Object.keys(baseItem||{}),...Object.keys(localItem||{})])){
      if(key==="id")continue;
      const before=baseItem?.[key],local=localItem?.[key],remote=remoteItem?.[key];
      if(sameSyncValue(local,before))continue;
      if(key==="lists"&&!sameSyncValue(remote,before)){
        const previous=new Set(Array.isArray(before)?before:[]),next=new Set(Array.isArray(local)?local:[]),values=new Set(Array.isArray(remote)?remote:[]);
        for(const name of previous)if(!next.has(name))values.delete(name);
        for(const name of next)if(!previous.has(name))values.add(name);
        merged[key]=[...values];
      }
      else if(key==="watchedEpisodes"&&!sameSyncValue(remote,before))merged[key]=mergeEpisodeSetChanges(before,local,remote);
      else if(key==="episodeHistory"&&!sameSyncValue(remote,before))merged[key]=mergeEpisodeHistory(before,local,remote);
      else if(local===undefined)delete merged[key];
      else merged[key]=local;
    }
    merged.updatedAt=[localItem?.updatedAt,remoteItem?.updatedAt].filter(Boolean).sort((a,b)=>toMillis(b)-toMillis(a))[0]||merged.updatedAt;
    if(merged.watchedEpisodes&&(!sameSyncValue(baseItem?.watchedEpisodes,localItem?.watchedEpisodes)||!sameSyncValue(baseItem?.watchedEpisodes,remoteItem?.watchedEpisodes))){
      let highestSeason=0,highestEpisode=0,completed=0;
      const verifiedSeasons=Number(merged.verifiedCompletedSeasons||0);
      for(const [key,episodes] of Object.entries(merged.watchedEpisodes)){
        const season=Number(key),count=Math.floor(Number(merged.episodeCounts?.[key]||0));
        for(const raw of episodes){
          const episode=Number(raw);
          if(season>highestSeason||(season===highestSeason&&episode>highestEpisode)){highestSeason=season;highestEpisode=episode;}
        }
        if(season>verifiedSeasons||!Number.isFinite(count)||count<1||count>episodes.length)continue;
        const watched=new Set(episodes);
        let episode=1;while(episode<=count&&watched.has(episode))episode++;
        if(episode>count)completed++;
      }
      merged.curSeason=highestSeason||null;merged.curEp=highestEpisode||null;
      merged.lastWatchedSeason=merged.curSeason;merged.lastWatchedEpisode=merged.curEp;
      merged.watchedSeasons=completed;
    }
    return merged;
  }

  function detectSyncConflicts(baseItems,localItems,remoteItems){
    const base=new Map((baseItems||[]).map(item=>[String(item.id),item])),local=new Map((localItems||[]).map(item=>[String(item.id),item])),remote=new Map((remoteItems||[]).map(item=>[String(item.id),item])),conflicts=[];
    for(const [id,before] of base){const left=local.get(id),right=remote.get(id);if(!left||!right){if((!left&&right&&!sameSyncValue(right,before))||(!right&&left&&!sameSyncValue(left,before)))conflicts.push({id,key:"record"});continue;}for(const key of new Set([...Object.keys(before||{}),...Object.keys(left||{}),...Object.keys(right||{})])){if(key==="id"||key==="watchedEpisodes"||key==="episodeHistory")continue;const localChanged=!sameSyncValue(left[key],before[key]),remoteChanged=!sameSyncValue(right[key],before[key]);if(localChanged&&remoteChanged&&!sameSyncValue(left[key],right[key]))conflicts.push({id,key});}}
    return conflicts;
  }

  function replayLocalChanges(baseItems,localItems,remoteItems,onRemovedEdit){
    const base=new Map((Array.isArray(baseItems)?baseItems:[]).filter(item=>item?.id).map(item=>[String(item.id),item]));
    const local=new Map((Array.isArray(localItems)?localItems:[]).filter(item=>item?.id).map(item=>[String(item.id),item]));
    const remote=new Map((Array.isArray(remoteItems)?remoteItems:[]).filter(item=>item?.id).map(item=>[String(item.id),item]));
    for(const [id,baseItem] of base){
      if(!local.has(id)){remote.delete(id);continue;}
      const localItem=local.get(id);
      if(sameSyncValue(localItem,baseItem))continue;
      if(!remote.has(id)){onRemovedEdit?.(localItem);continue;}
      remote.set(id,mergeRecordChanges(baseItem,localItem,remote.get(id)));
    }
    for(const [id,localItem] of local){
      if(base.has(id))continue;
      const remoteItem=remote.get(id);
      if(!remoteItem){remote.set(id,localItem);continue;}
      // Imports use stable IDs: the same title can be created on two devices.
      // Merge it from an empty baseline rather than replacing remote progress.
      if(sameSyncValue(localItem,remoteItem))continue;
      const merged=mergeRecordChanges({},localItem,remoteItem);
      if(localItem.status==="Watched"||remoteItem.status==="Watched")merged.status="Watched";
      else if(merged.status==="Planned"&&remoteItem.status==="Watching")merged.status="Watching";
      remote.set(id,merged);
    }
    return Array.from(remote.values());
  }

  function storeRemovedEdits(store,accountId,drafts){
    if(!drafts.length)return;
    const request=store.get("removed-title-edits");
    request.onsuccess=()=>{
      const previous=request.result?.userId===accountId?request.result.items:[];
      const items=new Map((previous||[]).map(item=>[String(item.id),item]));
      for(const draft of drafts){
        const id=String(draft.id),saved=items.get(id);
        if(!saved||toMillis(draft.updatedAt)>=toMillis(saved.updatedAt))items.set(id,draft);
      }
      store.put({key:"removed-title-edits",userId:accountId,items:[...items.values()]});
    };
  }

  async function rebaseAndSaveRemovedEdits(base,local,remote,context){
    const drafts=[];
    const items=replayLocalChanges(base,local,remote,item=>drafts.push(item));
    if(!drafts.length)return items;
    const {db,accountId}=context;
    if(!db)throw new Error("On-device storage is needed to preserve edits to removed titles.");
    await new Promise((resolve,reject)=>{
      const tx=db.transaction("data","readwrite");
      storeRemovedEdits(tx.objectStore("data"),accountId,drafts);
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error||new Error("Could not save edits to removed titles."));
    });
    if(activePersistenceContext(context)&&typeof document!=="undefined")notifyRemovedEdits();
    return items;
  }

  async function acknowledgeCloudSnapshot(originalSnapshot,savedSnapshot,result){
    const drafts=[];
    const keepDraft=item=>drafts.push(item);
    let revision=Math.max(0,Number(result?.revision)||0);
    if(activePersistenceContext(originalSnapshot)&&cloudRevision>revision){
      revision=cloudRevision;
      savedSnapshot=createLibrarySnapshot(cloudBaseItems,{...savedSnapshot,expectedRevision:revision});
    }
    if(activePersistenceContext(originalSnapshot)){
      const libraryChanged=!sameSyncValue(originalSnapshot.items,savedSnapshot.items);
      /* A reply may include another device's changes. Rebase only edits made
         after this request, so the next request cannot repeat an old edit or
         resurrect a title removed remotely. Do this before yielding to IDB. */
      for(const pending of new Set([latestLocalSnapshot,queuedLocalSnapshot,queuedCloudSnapshot])){
        if(!pending||!activePersistenceContext(pending)||pending.sequence<=originalSnapshot.sequence)continue;
        pending.items=replayLocalChanges(originalSnapshot.items,pending.items,savedSnapshot.items,keepDraft);
        pending.json=JSON.stringify(pending.items);
        pending.baseItems=savedSnapshot.items;pending.expectedRevision=revision;
      }
      mediaItems=localSaveSequence>originalSnapshot.sequence
        ? replayLocalChanges(originalSnapshot.items,mediaItems,savedSnapshot.items,keepDraft)
        : cloneLibrarySnapshot(savedSnapshot.items);
      setCloudBaseline(savedSnapshot.items,revision,originalSnapshot.accountId);
      if(typeof confirmedLibraryDeletes!=='undefined')for(const id of originalSnapshot.confirmedDeletes||[])if(!savedSnapshot.items.some(item=>String(item.id)===id)&&!(latestLocalSnapshot?.sequence>originalSnapshot.sequence&&latestLocalSnapshot.confirmedDeletes?.includes(id)))confirmedLibraryDeletes.delete(id);
      if(libraryChanged){render();window.WatchLogGallery?.refreshCurrent?.();}
    }
    const cached=await acknowledgeCachedSnapshot(originalSnapshot,savedSnapshot,revision,drafts);
    if(cached&&activePersistenceContext(originalSnapshot)){
      // Reconcile this tab with edits committed by another tab while the
      // cloud request was in flight. IndexedDB is the shared durable source.
      const previousMedia=mediaItems;
      mediaItems=replayLocalChanges(savedSnapshot.items,mediaItems,cached.items,keepDraft);
      for(const pending of new Set([latestLocalSnapshot,queuedLocalSnapshot,queuedCloudSnapshot])){
        if(!pending||!activePersistenceContext(pending)||pending.sequence<=originalSnapshot.sequence)continue;
        pending.items=replayLocalChanges(savedSnapshot.items,pending.items,cached.items,keepDraft);
        pending.localBaseItems=cloneLibrarySnapshot(cached.items);
        pending.json=JSON.stringify(pending.items);pending.baseItems=cached.cloudItems;pending.expectedRevision=cached.cloudRevision;
        pending.confirmedDeletes=[...new Set([...(cached.confirmedDeletes||[]),...(pending.confirmedDeletes||[])])];
      }
      if(cached.dirty){
        const pending=latestLocalSnapshot&&latestLocalSnapshot.sequence>originalSnapshot.sequence?latestLocalSnapshot:
          createLibrarySnapshot(mediaItems,{baseItems:cached.cloudItems,expectedRevision:cached.cloudRevision,localBaseItems:cached.items,cacheRevision:cached.localRevision,confirmedDeletes:cached.confirmedDeletes});
        latestLocalSnapshot=pending;queuedCloudSnapshot=pending;markPending(true,originalSnapshot.accountId);
      }
      if(!sameSyncValue(previousMedia,mediaItems)){render();window.WatchLogGallery?.refreshCurrent?.();}
    }
    if(drafts.length&&activePersistenceContext(originalSnapshot)&&typeof document!=="undefined")notifyRemovedEdits();
    /* A delayed callback can enqueue this same snapshot again. Its accepted
       baseline must now describe the accepted revision, including remote edits. */
    originalSnapshot.items=cloneLibrarySnapshot(savedSnapshot.items);
    originalSnapshot.json=JSON.stringify(originalSnapshot.items);
    originalSnapshot.baseItems=originalSnapshot.items;originalSnapshot.expectedRevision=revision;
    originalSnapshot.localBaseItems=cloneLibrarySnapshot(cached?.items||savedSnapshot.items);
    if(cached)originalSnapshot.cacheRevision=cached.localRevision;
  }

  function acknowledgeCachedSnapshot(originalSnapshot,savedSnapshot,revision,drafts=[]){
    const db=originalSnapshot.db;
    if(!db)return drafts.length?Promise.reject(new Error("Could not save edits to removed titles on this device.")):Promise.resolve(false);
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("data","readwrite"),store=tx.objectStore("data"),request=store.get("library");
      let acknowledged=null;
      request.onsuccess=()=>{
        const record=request.result;
        if(record?.userId!==originalSnapshot.accountId||Number(record.cloudRevision||0)>revision){
          storeRemovedEdits(store,originalSnapshot.accountId,drafts);
          return;
        }
        const sequence=Math.max(Number(record.localSequence)||0,originalSnapshot.sequence);
        const items=replayLocalChanges(originalSnapshot.items,record.items,savedSnapshot.items,item=>drafts.push(item));
        const json=JSON.stringify(items);
        const acceptedDeletes=new Set(Number(record.localSequence||0)>originalSnapshot.sequence?[]:originalSnapshot.confirmedDeletes||[]);
        acknowledged={...record,items,json,dirty:!sameSyncValue(items,savedSnapshot.items),cloudItems:savedSnapshot.items,cloudRevision:revision,localSequence:sequence,
          localRevision:(Number(record.localRevision)||0)+1,confirmedDeletes:(record.confirmedDeletes||[]).filter(id=>!acceptedDeletes.has(id)),updatedAt:nowISO()};
        storeRemovedEdits(store,originalSnapshot.accountId,drafts);
        store.put(acknowledged);
      };
      tx.oncomplete=()=>{
        if(acknowledged&&activePersistenceContext(originalSnapshot)){
          lastLocalLibraryJSON=acknowledged.json;lastLocalAccountId=originalSnapshot.accountId;
        }
        resolve(acknowledged);
      };
      tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("On-device sync acknowledgement was interrupted."));
    });
  }

  let detectedSyncConflictCount=0;
  function libraryChangeSet(before,after){
    const previous=new Map((before||[]).map(item=>[String(item.id),item])),changes=[];
    for(const item of after||[]){
      const id=String(item.id),old=previous.get(id);previous.delete(id);
      if(!old){changes.push({id,create:item});continue;}
      const set={},unset=[],watched={};
      for(const key of new Set([...Object.keys(old),...Object.keys(item)])){
        if(key==="id"||sameSyncValue(old[key],item[key]))continue;
        if(!(key in item)||item[key]===undefined){unset.push(key);continue;}
        if(key==="watchedEpisodes"&&old.watchedEpisodes&&item.watchedEpisodes){
          for(const season of new Set([...Object.keys(old.watchedEpisodes),...Object.keys(item.watchedEpisodes)])){
            const prior=new Set(old.watchedEpisodes[season]||[]),next=new Set(item.watchedEpisodes[season]||[]);
            const add=[...next].filter(episode=>!prior.has(episode)),remove=[...prior].filter(episode=>!next.has(episode));
            if(add.length||remove.length)watched[season]={add,remove};
          }
        }else set[key]=item[key];
      }
      if(Object.keys(set).length||unset.length||Object.keys(watched).length)changes.push({id,set,unset,watched});
    }
    for(const id of previous.keys())changes.push({id,delete:true});
    return changes;
  }

  async function uploadCloudLibrary(snapshot){
    let outgoing=snapshot;
    for(let attempt=0;attempt<3;attempt++){
      const changes=libraryChangeSet(outgoing.baseItems,outgoing.items),removed=new Set(changes.filter(change=>change.delete).map(change=>change.id));
      const confirmedDeletes=(outgoing.confirmedDeletes||[]).filter(id=>removed.has(id));
      const requestBody=JSON.stringify({action:"save",expectedRevision:outgoing.expectedRevision,changes,...(confirmedDeletes.length?{confirmedDeletes}:{})});
      try{
        const result=await pinApi("save",{},outgoing.token,requestBody);
        await acknowledgeCloudSnapshot(snapshot,outgoing,result);
        // A save from another tab or a reconnect counts as activity even
        // without a pointer event. Keep polling promptly for follow-up edits.
        if(activePersistenceContext(snapshot)){
          cloudSyncIdleRounds=0;
          cloudSyncLastActivity=Date.now();
        }
        return result;
      }catch(error){
        if(error?.code==="library_safety_block"&&Array.isArray(error.items)&&Number.isSafeInteger(Number(error.revision))&&attempt<2){
          // Discard only the unexpected deletions. Preserve title edits/adds
          // and merge against the server library protected by its revision lock.
          const retained=new Map(outgoing.items.map(item=>[String(item.id),item]));
          for(const item of error.items)if(!retained.has(String(item.id)))retained.set(String(item.id),item);
          const merged=await rebaseAndSaveRemovedEdits(outgoing.baseItems,[...retained.values()],error.items,outgoing);
          outgoing=createLibrarySnapshot(merged,{...outgoing,sequence:snapshot.sequence,baseItems:error.items,expectedRevision:Number(error.revision)});
          showAppToast("Protected your library: unexpected removals were blocked and your saved titles restored.","warn",8000);
          continue;
        }
        if(!["revision_conflict","duplicate_title"].includes(error?.code)||!Array.isArray(error.items)||!Number.isSafeInteger(Number(error.revision))||attempt===2)throw error;
        detectedSyncConflictCount+=detectSyncConflicts(outgoing.baseItems,outgoing.items,error.items).length;
        const merged=deduplicateLibrary(await rebaseAndSaveRemovedEdits(outgoing.baseItems,outgoing.items,error.items,outgoing)).items;
        outgoing=createLibrarySnapshot(merged,{...outgoing,sequence:snapshot.sequence,baseItems:error.items,expectedRevision:Number(error.revision)});
      }
    }
  }

  function queueLocalLibrarySave(snapshot){
    if(!snapshot.accountId||!snapshot.db)return Promise.resolve(true);
    if(activePersistenceContext(snapshot)&&latestLocalSnapshot?.sequence>snapshot.sequence)snapshot=latestLocalSnapshot;
    if(activePersistenceContext(snapshot)&&(!latestLocalSnapshot||snapshot.sequence>=latestLocalSnapshot.sequence))latestLocalSnapshot=snapshot;
    /* IndexedDB writes are serialized and coalesced. If five episode ticks or
       edits happen quickly, only the newest waiting snapshot is written. */
    if(!queuedLocalSnapshot||queuedLocalSnapshot.accountId!==snapshot.accountId||snapshot.sequence>=queuedLocalSnapshot.sequence){
      if(queuedLocalSnapshot?.accountId===snapshot.accountId){
        snapshot.localBaseItems=cloneLibrarySnapshot(queuedLocalSnapshot.localBaseItems||queuedLocalSnapshot.baseItems);
      }
      queuedLocalSnapshot=snapshot;
    }
    if(localSaveInFlight)return localSaveInFlight;
    localSaveInFlight=(async()=>{
      while(queuedLocalSnapshot){
        const snapshot=queuedLocalSnapshot;
        queuedLocalSnapshot=null;
        if(snapshot.accountId===lastLocalAccountId&&snapshot.json===lastLocalLibraryJSON)continue;
        const before=snapshot.items;
        let saved;
        try{
          saved=await saveCache(snapshot.items,snapshot.json,{dirty:true,baseItems:snapshot.baseItems,baseRevision:snapshot.expectedRevision,localBaseItems:snapshot.localBaseItems,
            sequence:snapshot.sequence,writerId:snapshot.writerId,accountId:snapshot.accountId,db:snapshot.db,confirmedDeletes:snapshot.confirmedDeletes});
        }catch(error){
          // An aborted transaction never became the shared cache baseline.
          // Carry its delta into a newer queued save or a later manual retry.
          snapshot.localWriteFailed=true;
          if(activePersistenceContext(snapshot)&&activePersistenceContext(queuedLocalSnapshot)){
            queuedLocalSnapshot.localBaseItems=cloneLibrarySnapshot(snapshot.localBaseItems);
          }
          throw error;
        }
        if(saved){
          snapshot.localWriteFailed=false;
          snapshot.items=cloneLibrarySnapshot(saved.items);snapshot.json=saved.json;snapshot.baseItems=saved.cloudItems;snapshot.expectedRevision=saved.cloudRevision;snapshot.cacheRevision=saved.localRevision;
          snapshot.confirmedDeletes=saved.confirmedDeletes||snapshot.confirmedDeletes;
          if(activePersistenceContext(snapshot)&&!sameSyncValue(before,saved.items)){
            mediaItems=localSaveSequence>snapshot.sequence?replayLocalChanges(before,mediaItems,saved.items):cloneLibrarySnapshot(saved.items);
            render();window.WatchLogGallery?.refreshCurrent?.();
          }
        }
      }
      return true;
    })().finally(()=>{
      localSaveInFlight=null;
      if(queuedLocalSnapshot)queueLocalLibrarySave(queuedLocalSnapshot).catch(error=>console.error("Queued local save failed",error));
    });
    return localSaveInFlight;
  }

  function queueCloudLibrarySave(snapshot,{immediate=false}={}){
    if(!snapshot.token||!snapshot.accountId)return Promise.resolve(true);
    if(activePersistenceContext(snapshot)&&latestLocalSnapshot?.sequence>snapshot.sequence)snapshot=latestLocalSnapshot;

    /* Keep only the newest snapshot when several edits are saved quickly. This
       prevents an older, slower request from overwriting a newer library. */
    if(!queuedCloudSnapshot||queuedCloudSnapshot.accountId!==snapshot.accountId||snapshot.sequence>=queuedCloudSnapshot.sequence)queuedCloudSnapshot=snapshot;
    markPending(true,snapshot.accountId);if(activePersistenceContext(snapshot))setSync("Saved on this device · Syncing to cloud…","warn");
    if(cloudSaveInFlight)return cloudSaveInFlight;

    let saveFailed=false,processedAccountId=snapshot.accountId;
    cloudSaveInFlight=(async()=>{
      while(queuedCloudSnapshot){
        /* Briefly wait for rapid episode ticks or edits so they share one
           full-library cloud request. IndexedDB still saves immediately. */
        if(!immediate)await new Promise(resolve=>{setTimeout(resolve,CLOUD_SAVE_COALESCE_MS);});
        if(localSaveInFlight)await localSaveInFlight;
        const snapshot=queuedCloudSnapshot;
        queuedCloudSnapshot=null;
        if(!snapshot)continue;
        processedAccountId=snapshot.accountId;
        try{
          if(snapshot.accountId===lastCloudAccountId&&snapshot.json===lastCloudLibraryJSON)await acknowledgeCloudSnapshot(snapshot,snapshot,{revision:cloudRevision});
          else await uploadCloudLibrary(snapshot);
        }
        catch(e){
          console.warn(e);
          if(!queuedCloudSnapshot)queuedCloudSnapshot=snapshot;
          saveFailed=true;
          if(activePersistenceContext(snapshot))setSync("Saved on this device. Cloud sync is pending; retrying automatically when connected.","warn");
          noteCloudSyncFailure(e,snapshot);
          return false;
        }
      }
      const remaining=String(currentUser?.id||"")===processedAccountId&&localSyncPending();
      markPending(remaining,processedAccountId);
      if(remaining){setSync("Saving is still pending on this device; retrying automatically.","warn");return false;}
      if(String(currentUser?.id||"")===processedAccountId){const conflicts=detectedSyncConflictCount;detectedSyncConflictCount=0;setSync(conflicts?`Synced with ${conflicts} conflicting edit(s); local values were kept. Review the affected titles.`:"Synced. This library is available on your other devices.","ok");}
      return true;
    })().finally(()=>{
      cloudSaveInFlight=null;
      if(queuedCloudSnapshot&&!saveFailed)void queueCloudLibrarySave(queuedCloudSnapshot);
      scheduleCloudSync(saveFailed||localSyncPending()?cloudSyncRetryDelay():CLOUD_SYNC_INTERVAL_MS);
      setTimeout(()=>applyPendingAppUpdate(),0);
    });
    return cloudSaveInFlight;
  }

  function persistLibrary(items,{background=false,precleaned=false,localBaseItems,immediate=false}={}){
    const source=Array.isArray(items)?items:[];
    // Undo/re-adding a title cancels its old deletion intent. A later cleanup
    // must never inherit permission from an earlier, reversed user action.
    if(typeof confirmedLibraryDeletes!=='undefined')for(const item of source)confirmedLibraryDeletes.delete(String(item.id));
    const migration=migratePlannedStatuses(source);
    // Fast-path writes must still enforce unique title identity. Otherwise a
    // search add, backup restore or second device can reintroduce duplicates.
    const cleanup=precleaned
      ? {...deduplicateLibrary(migration.rows),repairedCount:0}
      : cleanLibraryRecords(migration.rows);
    if(items===mediaItems)mediaItems=cleanup.items;
    items=cleanup.items;
    const cleanupMessage=duplicateCleanupMessage(cleanup);if(cleanupMessage)showAppToast(cleanupMessage,"success",6000);
    /* Start the on-device and cloud writes together. The UI can close
       immediately, while both queues retain only the newest safe snapshot.
       Clone once: IndexedDB and fetch both treat this snapshot as read-only. */
    const snapshot=createLibrarySnapshot(items,{localBaseItems});
    if(activePersistenceContext(snapshot))setSync("Saving on this device…","warn");
    const localSave=queueLocalLibrarySave(snapshot);
    const cloudSave=localSave.then(()=>queueCloudLibrarySave(snapshot,{immediate}));
    const completion=Promise.all([localSave,cloudSave]);
    if(background){
      completion.catch(error=>{
        console.error("Background library save failed",error);
        markPending(true,snapshot.accountId);
        if(!activePersistenceContext(snapshot))return;
        noteCloudSyncFailure(error,snapshot);scheduleCloudSync(cloudSyncRetryDelay());
        setSync("Your change is still open. Saving needs attention; retrying automatically.","warn");
      });
      /* Report success once the on-device copy is durable. Cloud sync keeps
         running independently and retains its pending retry marker. */
      return localSave;
    }
    return completion.then(([local,cloud])=>local!==false&&cloud!==false);
  }

  async function retryPendingCloudSave(){
    if(!currentUser||!cloudSessionToken||cloudSyncAuthBlocked||(!hasPending()&&!localSyncPending())||cloudSaveInFlight)return;
    const context={accountId:String(currentUser.id),token:cloudSessionToken,generation:persistenceGeneration};
    try{
      if(localSaveInFlight)await localSaveInFlight;
      if(!activePersistenceContext(context))return;
      // Retry a failed device write before an older cached copy can upload.
      if(latestLocalSnapshot&&activePersistenceContext(latestLocalSnapshot))await queueLocalLibrarySave(latestLocalSnapshot);
      const cached=await loadCacheRecord();
      if(!activePersistenceContext(context))return;
      if(typeof confirmedLibraryDeletes!=='undefined')for(const id of cached?.confirmedDeletes||[])confirmedLibraryDeletes.add(id);
      if(cached?.items){
        // A fresh per-tab sequence is required; another tab's counter is not
        // comparable with this tab's sequence.
        const snapshot=createLibrarySnapshot(cached.items,{baseItems:Array.isArray(cached.cloudItems)?cached.cloudItems:cloudBaseItems,
          expectedRevision:Number(cached.cloudRevision??cloudRevision),localBaseItems:cached.items,cacheRevision:cached.localRevision});
        latestLocalSnapshot=snapshot;await queueCloudLibrarySave(snapshot);
      }
    }catch(error){console.warn("Automatic cloud retry postponed",error);}
  }
  function localSyncPending(){return Boolean(latestLocalSnapshot&&activePersistenceContext(latestLocalSnapshot)&&latestLocalSnapshot.json!==lastCloudLibraryJSON);}
  function pendingEditCount(){
    if(!hasPending()&&!localSyncPending())return 0;
    const local=Array.isArray(latestLocalSnapshot?.items)?latestLocalSnapshot.items:(Array.isArray(mediaItems)?mediaItems:[]);
    const base=Array.isArray(cloudBaseItems)?cloudBaseItems:[];
    const baseById=new Map(base.map(item=>[String(item?.id||""),item]));
    const localIds=new Set();
    let count=0;
    for(const item of local){
      const id=String(item?.id||"");
      localIds.add(id);
      const prev=baseById.get(id);
      if(!prev||prev.updatedAt!==item?.updatedAt||prev.status!==item?.status||prev.title!==item?.title||prev.curSeason!==item?.curSeason||prev.curEp!==item?.curEp||prev.watchedSeasons!==item?.watchedSeasons||prev.favorite!==item?.favorite||prev.personalRating!==item?.personalRating||prev.rewatchCount!==item?.rewatchCount||prev.notes!==item?.notes||prev.archived!==item?.archived||prev.hideFromWeeklyReleases!==item?.hideFromWeeklyReleases||!sameSyncValue(prev,item))count++;
    }
    for(const id of baseById.keys())if(!localIds.has(id))count++;
    return count||1;
  }
  function cloudSyncRetryDelay(){return Math.min(60000,1000*2**Math.min(6,Math.max(0,cloudSyncFailures-1)))+Math.floor(Math.random()*500);}
  function cloudSyncPollDelay(){
    const tracker=document.querySelector?.('.gallery-detail[open], #episode-tracker-modal:not(.hidden)');
    const active=tracker||Date.now()-cloudSyncLastActivity<30000||hasPending()||localSyncPending();
    return active?CLOUD_SYNC_INTERVAL_MS:Math.min(60000,CLOUD_SYNC_INTERVAL_MS*2**Math.min(3,cloudSyncIdleRounds));
  }
  function noteCloudActivity(){
    const wasIdle=Date.now()-cloudSyncLastActivity>=30000;
    cloudSyncLastActivity=Date.now();cloudSyncIdleRounds=0;
    if(wasIdle&&currentUser)scheduleCloudSync(CLOUD_SYNC_INTERVAL_MS);
  }
  function scheduleCloudSync(delay=CLOUD_SYNC_INTERVAL_MS){
    clearTimeout(cloudSyncTimer);cloudSyncTimer=null;
    if(!currentUser||!cloudSessionToken||cloudSyncAuthBlocked||navigator.onLine===false||document.visibilityState==="hidden")return;
    cloudSyncTimer=setTimeout(()=>{cloudSyncTimer=null;void synchronizeCloudLibrary();},delay);
  }
  function noteCloudSyncFailure(error,context){
    if(!activePersistenceContext(context)||cloudSyncAuthBlocked)return;
    cloudSyncFailures++;
    if(error?.status===401){
      cloudSyncAuthBlocked=true;
      setSync("Sign in again to resume sync. Your on-device changes are retained.","warn");
      isSignUp=false;authEmail.value=currentUser.email||authEmail.value;authPin.value="";updateAuthMode();
      pauseDialogsForAuth();
      showAuth();showMessage("Your session expired. Sign in again with the same account to sync your saved changes.","info");
    }
  }
  function pauseDialogsForAuth(){
    for(const dialog of document.querySelectorAll('dialog[open]')){
      if(dialog.id==='recovery-code-dialog'&&!document.getElementById('recovery-code-saved')?.checked)continue;
      if(dialog===modal||dialog.classList.contains('gallery-detail')||dialog.id==='title-lists-dialog'){
        dialog._authPaused=true;authPausedDialogs.push({dialog,accountId:String(currentUser.id),scroll:dialog.scrollTop});
      }
      dialog.close();
    }
  }
  function resumeDialogsAfterAuth(){
    const paused=authPausedDialogs;authPausedDialogs=[];
    for(const saved of paused){
      saved.dialog._authPaused=false;
      if(saved.accountId!==String(currentUser?.id||'')||!saved.dialog.isConnected){
        if(saved.dialog===modal)closeEditor();
        continue;
      }
      saved.dialog.showModal();saved.dialog.scrollTop=saved.scroll;
    }
    window.WatchLogGallery?.refreshCurrent?.();
  }
  function synchronizeCloudLibrary({manual=false}={}){
    if(cloudSyncInFlight)return cloudSyncInFlight;
    if(!currentUser||!cloudSessionToken||cloudSyncAuthBlocked||navigator.onLine===false||(!manual&&document.visibilityState==="hidden"))return Promise.resolve(false);
    const context={accountId:String(currentUser.id),token:cloudSessionToken,generation:persistenceGeneration};
    cloudSyncInFlight=(async()=>{
      try{
        if(manual)setSync("Syncing…","warn");
        if(localSaveInFlight)await localSaveInFlight;
        if(cloudSaveInFlight)await cloudSaveInFlight;
        if(!activePersistenceContext(context))return false;
        // IndexedDB is authoritative even if the advisory localStorage marker
        // was not written before another tab closed.
        if(cacheDB){const cached=await loadCacheRecord();if(!activePersistenceContext(context))return false;if(cached?.dirty)markPending(true,context.accountId);}
        if(hasPending()||queuedCloudSnapshot||localSyncPending())await retryPendingCloudSave();
        if(!activePersistenceContext(context))return false;
        if(hasPending()||queuedCloudSnapshot||localSyncPending()){cloudSyncFailures++;return false;}
        if(typeof syncAccountPreferences==="function")void syncAccountPreferences();
        const knownRevision=cloudRevision;
        const result=await pinApi("load",{knownRevision},context.token);
        if(!activePersistenceContext(context))return false;
        if(result.account?.id!==context.accountId)throw new Error("Cloud account did not match this session.");
        if(result.unchanged===true||(Number(result.revision)===cloudRevision&&sameSyncValue(result.items,cloudBaseItems)&&sameSyncValue(mediaItems,cloudBaseItems))){
          if(hasPending()||localSaveInFlight||cloudSaveInFlight||queuedCloudSnapshot||localSyncPending())return false;
          if(result.account)applyAccount(result.account);
          const recovered=cloudSyncFailures>0;
          cloudSyncFailures=0;
          cloudSyncIdleRounds=recovered?0:cloudSyncIdleRounds+1;
          if(manual||recovered||syncDot.classList.contains("warn"))setSync("Synced. This library is available on your other devices.","ok");
          return true;
        }
        // Saves can advance the revision while a read is in flight.
        if(Number(result.revision)<cloudRevision)return true;
        const conflicts=detectSyncConflicts(cloudBaseItems,mediaItems,result.items);
        cloudSyncIdleRounds=0;cloudSyncLastActivity=Date.now();
        let merged;
        // A save started while preserving drafts must also be included in the rebase.
        let latest;
        do{
          latest=localSaveSequence;
          merged=await rebaseAndSaveRemovedEdits(cloudBaseItems,mediaItems,result.items,{...context,db:cacheDB});
          if(!activePersistenceContext(context)||Number(result.revision)<cloudRevision)return false;
        }while(latest!==localSaveSequence);
        const migration=migratePlannedStatuses(merged),cleanup=cleanLibraryRecords(migration.rows);
        applyAccount(result.account);setCloudBaseline(result.items,result.revision,context.accountId);
        mediaItems=cleanup.items;render();window.WatchLogGallery?.refreshCurrent?.();
        const saved=await persistLibrary(mediaItems,{precleaned:true,localBaseItems:result.items});
        if(!activePersistenceContext(context))return false;
        if(!saved){cloudSyncFailures++;return false;}
        cloudSyncFailures=0;
        setSync(conflicts.length?`Synced with ${conflicts.length} simultaneous edit conflict(s); your local values were kept. Review the affected titles.`:"Synced. This library is available on your other devices.","ok");
        return true;
      }catch(error){
        noteCloudSyncFailure(error,context);
        if(activePersistenceContext(context)&&!cloudSyncAuthBlocked)setSync("Could not check cloud changes. Your library is retained; retrying automatically.","warn");
        return false;
      }
    })().finally(()=>{cloudSyncInFlight=null;scheduleCloudSync(cloudSyncFailures?cloudSyncRetryDelay():cloudSyncPollDelay());});
    return cloudSyncInFlight;
  }
  window.addEventListener("online",()=>{scheduleCloudSync(0);void refreshLibraryEpisodeMetadata({force:true});});
  window.addEventListener("focus",()=>{cloudSyncIdleRounds=0;scheduleCloudSync(0);});
  document.addEventListener('pointerdown',noteCloudActivity,{passive:true});
  document.addEventListener('keydown',noteCloudActivity,{passive:true});
  window.addEventListener('pagehide',()=>{clearTimeout(cloudSyncTimer);cloudSyncTimer=null;});
  window.addEventListener('pageshow',()=>scheduleCloudSync(0));
  window.addEventListener("offline",()=>{clearTimeout(cloudSyncTimer);cloudSyncTimer=null;});
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){void refreshPublicMaintenance();scheduleCloudSync(0);void refreshLibraryEpisodeMetadata();}else{clearTimeout(cloudSyncTimer);cloudSyncTimer=null;}});

  function commitRefreshedLibrary(){
    const cleanup=cleanLibraryRecords(mediaItems);mediaItems=cleanup.items;
    render();
    const cleanupMessage=duplicateCleanupMessage(cleanup);if(cleanupMessage)showAppToast(cleanupMessage,"success",6000);
    void persistLibrary(mediaItems,{background:true,precleaned:true}).catch(error=>console.warn("Background metadata save failed",error));
  }

  function mediaVerificationIdentity(item){
    return [
      String(item?.type||"Series"),normalizeTitle(item?.title||""),String(item?.tvmazeShowId||""),
      String(item?.imdbId||""),String(item?.releaseYear||""),normalizeTitle(item?.platform||"")
    ].join("|");
  }

  function scheduleMetadataRefresh(savedItem,{deferCommit=false,verificationPromise=null,completeOnLookup=false}={}){
    const id=String(savedItem?.id||"");
    if(!id||metadataRefreshInFlight.has(id))return metadataRefreshInFlight.get(id)||Promise.resolve(false);
    metadataRefreshAttemptAt.set(id,Date.now());
    const seed=cloneLibrarySnapshot([savedItem])[0];
    const seedIdentity=mediaVerificationIdentity(seed);
    const task=(async()=>{
      let result=null;
      if(seed.type==="Film"){
        if(seed.filmReleaseSource==="Manual")return false;
        if(verificationPromise){try{result=await verificationPromise;}catch(_){}}
        if(!result)result=await verifiedFilmReleaseData(seed.title,{year:seed.releaseYear||"",imdbId:seed.imdbId||"",seedDate:seed.filmReleaseDate||"",seedSource:seed.filmReleaseSource||""});
      }else{
        if(verificationPromise){
          try{result=await verificationPromise;}catch(_){}
        }
        if(!result)result=await verifiedSeasonData(seed.tvmazeShowId||"",seed.title,{imdbId:seed.imdbId||"",year:seed.releaseYear||String(seed.seriesReleaseDate||"").slice(0,4)||"",platform:seed.platform||""});
      }

      const index=mediaItems.findIndex(item=>String(item.id)===id),current=mediaItems[index];
      if(index<0||!current||mediaVerificationIdentity(current)!==seedIdentity)return false;
      if(seed.type==='Film'&&(current.filmReleaseDate!==seed.filmReleaseDate||current.filmReleaseSource!==seed.filmReleaseSource))return false;
      let refreshed;
      if(seed.type==="Film"){
        const keepTime=current.filmReleaseTimeConfirmed===true&&result?.date?.length===10&&current.filmReleaseDate?.slice(0,10)===result.date;
        refreshed={
          ...current,
          imdbId:result?.imdbId||current.imdbId||"",
          releaseYear:result?.year||current.releaseYear||"",
          filmReleaseDate:keepTime?current.filmReleaseDate:result?.date||current.filmReleaseDate||"",
          filmReleaseSource:!keepTime&&result?.date?(result.source||"Verified sources"):(current.filmReleaseSource||""),
          filmReleaseTimeConfirmed:!keepTime&&result?.date?result.releaseTimeConfirmed===true:current.filmReleaseTimeConfirmed===true,
          metadataUpdatedAt:nowISO()
        };
      }else{
        const incomingReleases=normalizeReleasedEpisodeMap(result?.releasedEpisodes||{});
        const previousReleases=normalizeReleasedEpisodeMap(current.releasedEpisodes||{});
        const scheduleContracted=Object.entries(previousReleases).some(([season,episodes])=>episodes.some(episode=>!incomingReleases[season]?.includes(episode)));
        const highestKnownSeason=Math.max(0,...Object.keys(previousReleases).map(Number));
        const hasNewReleases=Object.entries(incomingReleases).some(([season,episodes])=>
          Number(season)>=highestKnownSeason&&episodes.some(episode=>previousReleases[season]?.includes(episode))&&
          episodes.some(episode=>episode>Math.max(0,...previousReleases[season])));
        const nextTime=Date.parse(episodeReleaseTimestamp(result?.nextEpisode||result?.airing?.nextEpisode));
        const knownTime=Math.max(Date.parse(current.latestEpisodeDate)||0,Date.parse(current.nextEpisodeDate)||0);
        const newerSchedule=nextTime>Date.now()&&nextTime>knownTime;
        const scheduleVerified=result?.episodeScheduleAvailable===true&&(!scheduleContracted||hasNewReleases||newerSchedule);
        const episodeCounts=positiveEpisodeMap(scheduleVerified?result.episodeCounts:(current.episodeCounts||{}));
        const airedEpisodeCounts=positiveEpisodeMap(scheduleVerified?result.airedEpisodeCounts:(current.airedEpisodeCounts||{}));
        const releasedEpisodes=scheduleVerified?normalizeReleasedEpisodeMap(result.releasedEpisodes||{}):normalizeReleasedEpisodeMap(current.releasedEpisodes||{});
        let watchedSeasons=Math.max(0,Number(current.watchedSeasons||0));
        let curSeason=Math.max(0,Number(current.curSeason||0));
        let curEp=Math.max(0,Number(current.curEp||0));
        if(scheduleVerified&&!Object.keys(current.watchedEpisodes||{}).length){
          const completedMax=Math.max(0,Number(result.completedSeasons||0)),latestMax=Math.max(0,Number(result.latestAired||0));
          watchedSeasons=Math.min(watchedSeasons,completedMax);
          if(curSeason>latestMax){curSeason=Math.min(latestMax,watchedSeasons);curEp=curSeason?Math.max(0,...(releasedEpisodes[curSeason]||[])):0;}
          else{const available=releasedEpisodes[curSeason]||[];if(available.length)curEp=Math.max(0,...available.filter(episode=>episode<=curEp));}
        }
        const airing=scheduleVerified?(result?.airing||null):null,next=airing?.nextEpisode||null,upcoming=result?.upcoming||null;
        refreshed={
          ...current,
          ...(result?.genres?.length?{genres:result.genres}:{}),
          ...(result?.runtime>0?{runtime:result.runtime}:{}),
          ...(result?.seriesStatus?{seriesStatus:String(result.seriesStatus)}:{}),
          tvmazeShowId:result?.resolvedShowId||current.tvmazeShowId||"",
          imdbId:result?.imdbId||current.imdbId||"",
          totalSeasons:result?.highest!==null&&result?.highest!==undefined&&result?.highest!==""&&Number.isFinite(Number(result.highest))?Number(result.highest):current.totalSeasons,
          watchedSeasons,curSeason:curSeason||null,curEp:curEp||null,
          currentSeasonEpisodeCount:curSeason?Number(airedEpisodeCounts[curSeason]||0)||null:null,
          currentSeasonTotalEpisodes:curSeason?Number(episodeCounts[curSeason]||0)||null:null,
          episodeCounts,airedEpisodeCounts,releasedEpisodes,episodeImages:scheduleVerified?(result.episodeImages||{}):(current.episodeImages||{}),episodeImagesSource:scheduleVerified?"TVMaze":current.episodeImagesSource||"",episodeScheduleVerified:scheduleVerified||current.episodeScheduleVerified===true,
          seasonImages:scheduleVerified?(result.seasonImages||{}):(current.seasonImages||{}),seasonImagesSource:scheduleVerified?"TVMaze":current.seasonImagesSource||"",
          scheduledEpisodeReleases:scheduleVerified?(result.scheduledEpisodeReleases||[]):(current.scheduledEpisodeReleases||[]),
          recurringWeeklySchedule:scheduleVerified?(result.recurringWeeklySchedule||null):(current.recurringWeeklySchedule||null),
          airingSeason:scheduleVerified?(airing?.season??null):current.airingSeason,
          latestEpisodeNum:scheduleVerified?(airing?.latestEpisode??null):current.latestEpisodeNum,
          broadcastPlatform:scheduleVerified?(result?.broadcastPlatform||current.broadcastPlatform||""):current.broadcastPlatform,
          latestEpisodeTitle:scheduleVerified?(airing?.latestEpisodeTitle||""):(current.latestEpisodeTitle||""),
          latestEpisodeDate:scheduleVerified?(result?.latestEpisodeDate||""):(current.latestEpisodeDate||""),
          latestEpisodeTimeConfirmed:scheduleVerified?(result?.latestEpisodeTimeConfirmed===true):(current.latestEpisodeTimeConfirmed===true),
          seriesReleaseDate:result?.seriesReleaseDate||current.seriesReleaseDate||"",
          nextEpisodeNum:scheduleVerified?(next?.number??null):current.nextEpisodeNum,
          nextEpisodeTitle:scheduleVerified?(next?.name||""):(current.nextEpisodeTitle||""),
          nextEpisodeDate:scheduleVerified?episodeReleaseTimestamp(next):(current.nextEpisodeDate||""),
          nextEpisodeTimeConfirmed:scheduleVerified?(result?.nextEpisodeTimeConfirmed===true):(current.nextEpisodeTimeConfirmed===true),
          nextSeasonNum:upcoming?.number??(scheduleVerified?"":current.nextSeasonNum),
          nextSeasonDate:upcoming?(result?.nextEpisode&&Number(result.nextEpisode.season)===Number(upcoming.number)?episodeReleaseTimestamp(result.nextEpisode):(upcoming.premiereDate||"")):(scheduleVerified?"":(current.nextSeasonDate||"")),
          nextSeasonTimeConfirmed:scheduleVerified?(result?.nextSeasonTimeConfirmed===true):(current.nextSeasonTimeConfirmed===true),
          verifiedCompletedSeasons:scheduleVerified&&Number.isFinite(Number(result?.completedSeasons))?Number(result.completedSeasons):current.verifiedCompletedSeasons,
          metadataUpdatedAt:scheduleVerified?nowISO():(current.metadataUpdatedAt||"")
        };
      }
      // Only finish the initiating save if its missing schedule arrived before another edit.
      if(completeOnLookup&&current.updatedAt===seed.updatedAt&&refreshed.episodeScheduleVerified)
        completePlannedShow(refreshed,"Planned",seed.updatedAt);
      mediaItems[index]=migratePlannedStatuses([refreshed]).rows[0];
      if(!deferCommit)commitRefreshedLibrary();
      return true;
    })().catch(error=>{console.warn("Background title refresh postponed",error);return false;}).finally(()=>{
      metadataRefreshInFlight.delete(id);
      if(activeEpisodeTrackerId===id)updateEpisodeTracker();
    });
    metadataRefreshInFlight.set(id,task);
    return task;
  }

  function seriesMetadataRefreshCandidate(item,now=Date.now(),{ignoreRetry=false}={}){
    if(!isEpisodeTrackable(item)||!item?.title)return null;
    const id=String(item.id||""),lastAttempt=metadataRefreshAttemptAt.get(id)||0;
    if(!ignoreRetry&&lastAttempt&&now-lastAttempt<SERIES_REFRESH_RETRY_MS)return null;
    const nextEpisodeTime=toMillis(item.nextEpisodeDate),nextSeasonTime=toMillis(item.nextSeasonDate);
    const dueTimes=[nextEpisodeTime,nextSeasonTime].filter(time=>time>0&&time<=now);
    const due=dueTimes.length>0;
    const released=normalizeReleasedEpisodeMap(item.releasedEpisodes||{});
    const hasReleases=Object.keys(released).length>0;
    const announcedStart=Number(String(item.seriesReleaseDate||"").slice(0,4)||item.releaseYear||0);
    const historicallyAired=Object.keys(positiveEpisodeMap(item.airedEpisodeCounts)).length>0||
      Number(item.curSeason||0)>0||Number(item.curEp||0)>0||
      (Number(item.totalSeasons||0)>0&&announcedStart>0&&announcedStart<new Date(now).getUTCFullYear());
    // A verified flag with an empty episode list for an established programme
    // is incomplete metadata, not proof that the programme has no releases.
    const missingHistoricalEpisodes=historicallyAired&&!hasReleases;
    const refreshedAt=toMillis(item.metadataUpdatedAt),missingReleaseDate=!item.latestEpisodeDate&&!item.seriesReleaseDate,
      stale=missingHistoricalEpisodes||!Object.prototype.hasOwnProperty.call(item,"releasedEpisodes")||missingReleaseDate||!refreshedAt||now-refreshedAt>=SERIES_METADATA_STALE_MS;
    if(!due&&!stale)return null;
    const statusScore=item.status==="Watching"?30:item.status==="Planned"?20:10;
    const dueTime=due?Math.min(...dueTimes):Number.POSITIVE_INFINITY;
    return{item,due,dueTime,score:(due?1000:0)+statusScore+(refreshedAt?Math.min(20,Math.floor((now-refreshedAt)/SERIES_METADATA_STALE_MS)):25)};
  }

  function episodeMetadataNeedsRefresh(item,now=Date.now()){return Boolean(seriesMetadataRefreshCandidate(item,now));}

  function refreshLibraryEpisodeMetadata({force=false}={}){
    if(!currentUser||!navigator.onLine||document.visibilityState==="hidden")return Promise.resolve(false);
    if(libraryMetadataSweepInFlight)return libraryMetadataSweepInFlight;
    const now=Date.now();
    if(!force&&now-lastLibraryMetadataSweepAt<SERIES_RELEASE_CHECK_MS)return Promise.resolve(false);
    lastLibraryMetadataSweepAt=now;
    const candidates=mediaItems.map(item=>seriesMetadataRefreshCandidate(item,now,{ignoreRetry:force})).filter(Boolean);
    const due=candidates.filter(row=>row.due).sort((a,b)=>a.dueTime-b.dueTime||b.score-a.score);
    const stale=candidates.filter(row=>!row.due).sort((a,b)=>b.score-a.score).slice(0,MAX_STALE_SERIES_PER_SWEEP);
    const queue=[...due,...stale].map(row=>row.item),account=String(currentUser.id);
    // Repair previously blank films only when the offline UK list has a match.
    for(const item of mediaItems){
      if(item.type==="Film"&&!item.filmReleaseDate&&item.filmReleaseSource!=="Manual"&&globalThis.ukCinemaRelease?.(item))queue.push(item);
    }
    if(!queue.length)return Promise.resolve(false);
    const task=(async()=>{
      let cursor=0,updated=0;
      const worker=async()=>{
        while(cursor<queue.length){
          if(document.visibilityState==='hidden'||String(currentUser?.id)!==account||navigator.onLine===false)return;
          const item=queue[cursor++];
          if(await scheduleMetadataRefresh(item,{deferCommit:true}))updated++;
        }
      };
      await Promise.all(Array.from({length:Math.min(MAX_METADATA_REFRESH_WORKERS,queue.length)},worker));
      if(updated>0)commitRefreshedLibrary();
      return updated>0;
    })().finally(()=>{libraryMetadataSweepInFlight=null;});
    libraryMetadataSweepInFlight=task;
    return task;
  }

  let metadataMaintenanceTimer=null;
  function scheduleMetadataMaintenance(){
    clearTimeout(metadataMaintenanceTimer);metadataMaintenanceTimer=null;
    if((!currentUser&&!publicMaintenance.enabled)||navigator.onLine===false||document.visibilityState==='hidden')return;
    metadataMaintenanceTimer=setTimeout(()=>{
      metadataMaintenanceTimer=null;void refreshPublicMaintenance();void refreshLibraryEpisodeMetadata();scheduleMetadataMaintenance();
    },SERIES_RELEASE_CHECK_MS);
  }
  document.addEventListener('visibilitychange',scheduleMetadataMaintenance);
  window.addEventListener('online',scheduleMetadataMaintenance);
  window.addEventListener('offline',scheduleMetadataMaintenance);
  window.addEventListener('pagehide',()=>{clearTimeout(metadataMaintenanceTimer);metadataMaintenanceTimer=null;});
  window.addEventListener('pageshow',scheduleMetadataMaintenance);

  // A device-local sign-in hint only. The login endpoint still checks both
  // credentials and applies the same failed-attempt limits on every sign-in.
  const OWNER_HINT_KEY="watchlog_owner_hint_v1";
  let pinOnlyAccount=null;
  function readOwnerHint(){
    const hint=safeReadJSON(OWNER_HINT_KEY,null);
    if(typeof hint?.email!=="string"||!isEmail(hint.email)||typeof hint.firstName!=="string")return null;
    return {email:normalizeEmail(hint.email),firstName:hint.firstName};
  }
  function forgetOwnerHint(){
    try{localStorage.removeItem(OWNER_HINT_KEY);}catch(_){}
    pinOnlyAccount=null;
  }
  function rememberVerifiedOwner(){
    const email=currentUser?.email;
    if(!isEmail(email))return;
    const firstName=String(currentProfile?.display_name||"").trim().split(/\s+/)[0];
    safeWriteJSON(OWNER_HINT_KEY,{email,firstName:firstName.includes("@")||firstName==="User"?"":firstName});
  }

  function storePinSession(account,token,expiresAt,revision=cloudRevision){safeWriteJSON(PIN_SESSION_KEY,{token,expiresAt,account,revision});}
  function applyAccount(account){
    if(String(currentUser?.id||"")!==String(account.id)){
      persistenceGeneration++;localSaveSequence=0;
      confirmedLibraryDeletes.clear();
      lastLocalLibraryJSON="";lastCloudLibraryJSON="";lastLocalAccountId="";lastCloudAccountId="";cloudBaseItems=[];cloudRevision=0;queuedLocalSnapshot=null;queuedCloudSnapshot=null;latestLocalSnapshot=null;
    }
    currentUser={id:account.id,email:normalizeEmail(account.email)};
    currentProfile={display_name:account.displayName||account.display_name||"User",email:normalizeEmail(account.email)};
    profileName.textContent=currentProfile.display_name;profileEmail.textContent=currentProfile.email;navName.textContent=currentProfile.display_name||currentProfile.email;avatar.textContent=String(currentProfile.display_name||currentProfile.email||"U").charAt(0).toUpperCase();
  }
  async function enterAccount(items,{syncText="Synced. This library is available on your other devices.",syncState="ok"}={}){
    const session={accountId:String(currentUser.id),token:cloudSessionToken,generation:persistenceGeneration};
    const hint=readOwnerHint();
    if(hint&&hint.email!==currentUser.email)forgetOwnerHint();
    authPin.value="";
    hideMessage();setAuthScreenVisible(false);void refreshRemovedEditExport();
    if(typeof preferenceKeys==='function'){
      const keys=preferenceKeys();
      if(keys)applyAccountPreferences({...safeReadJSON(keys.saved,{}),...safeReadJSON(keys.pending,{})});
      void syncAccountPreferences();
    }
    const original=Array.isArray(items)?items:[],migration=migratePlannedStatuses(original),cleanup=cleanLibraryRecords(migration.rows),cleaned=cleanup.items;
    mediaItems=cleaned;render();setSync(syncText,syncState);
    if(typeof initAppNavigation==="function")initAppNavigation();
    const cleanupMessage=duplicateCleanupMessage(cleanup);if(cleanupMessage)showAppToast(cleanupMessage,"success",6000);
    if(migration.changed||cleanup.removedCount||cleanup.repairedCount||cleaned.length!==original.length)await persistLibrary(cleaned,{background:true,precleaned:true});
    if(!activePersistenceContext(session))return;
    scheduleMetadataMaintenance();
    setTimeout(()=>{if(activePersistenceContext(session))void refreshLibraryEpisodeMetadata();},0);
    try{await syncExistingBackgroundPush();}catch(error){console.warn("Background reminder sync skipped",error);}
    if(!activePersistenceContext(session))return;
    if(navigator.onLine!==false)await refreshMaintenanceAdmin();
    if(!activePersistenceContext(session))return;
    cloudSyncAuthBlocked=false;cloudSyncFailures=0;resumeDialogsAfterAuth();scheduleCloudSync(0);
  }

  async function mergePendingCache(cached,remoteItems,accountId=String(currentUser?.id||"")){
    if(cached?.userId!==accountId||!Array.isArray(cached.items)||!(cached.dirty===true||hasPending(accountId)))return remoteItems;
    return Array.isArray(cached.cloudItems)
      ? rebaseAndSaveRemovedEdits(cached.cloudItems,cached.items,remoteItems,{accountId,db:cacheDB,token:cloudSessionToken,generation:persistenceGeneration})
      : mergeLibraries(remoteItems,cached.items);
  }

  async function establishCloudSession(result,items,cloudItems=items){
    cloudSessionToken=result.sessionToken||cloudSessionToken;
    applyAccount(result.account);
    const session={accountId:String(currentUser.id),token:cloudSessionToken,generation:persistenceGeneration};
    const active=()=>activePersistenceContext(session);
    setCloudBaseline(Array.isArray(cloudItems)?cloudItems:[],result.revision,currentUser.id);
    await openCache(currentUser.id);
    if(!active())return;
    const cached=await loadCacheRecord();
    if(!active())return;
    localSaveSequence=Math.max(localSaveSequence,Number(cached?.localSequence)||0);
    for(const id of cached?.confirmedDeletes||[])confirmedLibraryDeletes.add(id);
    const merged=await mergePendingCache(cached,Array.isArray(items)?items:[],session.accountId);
    if(!active())return;
    mediaItems=merged;
    await saveProfile(currentProfile);
    if(!active())return;
    let pending=JSON.stringify(mediaItems)!==lastCloudLibraryJSON;
    if(pending){
      const snapshot=createLibrarySnapshot(mediaItems,{localBaseItems:cached?.items||cloudItems});
      markPending(true,snapshot.accountId);
      await queueLocalLibrarySave(snapshot);
      if(!active())return;
      void queueCloudLibrarySave(snapshot).catch(error=>console.warn("Cloud sync postponed",error));
    }else{
      const saved=await saveCache(mediaItems,"",{dirty:false,baseItems:cloudBaseItems,baseRevision:cloudRevision,localBaseItems:cached?.items||cloudItems});
      if(!active())return;
      if(saved)mediaItems=saved.items;
      if(saved?.cloudRevision>cloudRevision)setCloudBaseline(saved.cloudItems,saved.cloudRevision,currentUser.id);
      pending=Boolean(saved?.dirty);markPending(pending);
      if(pending){
        const snapshot=createLibrarySnapshot(mediaItems,{baseItems:saved.cloudItems,expectedRevision:saved.cloudRevision,localBaseItems:saved.items,cacheRevision:saved.localRevision});
        latestLocalSnapshot=snapshot;void queueCloudLibrarySave(snapshot).catch(error=>console.warn("Cloud sync postponed",error));
      }
    }
    storePinSession({id:currentUser.id,email:currentProfile.email,displayName:currentProfile.display_name},cloudSessionToken,result.expiresAt||null,cloudRevision);
    await enterAccount(mediaItems,{syncText:pending?"Saved on this device. Syncing your latest changes…":"Synced. This library is available on your other devices.",syncState:pending?"warn":"ok"});
  }

  async function registerPinAccount(name,email,pin){
    const localItems=await collectPreviousLocalItems(email);
    const result=await pinApi("register",{displayName:name||"User",email,pin,items:localItems},"");
    await establishCloudSession(result,localItems);
  }

  async function loginPinAccount(email,pin){
    const result=await pinApi("login",{email,pin},"");
    // Legacy storage is imported when creating an account, never on every
    // sign-in: an old copy must not resurrect a deliberately deleted title.
    await establishCloudSession(result,result.items||[],result.items||[]);
  }

  async function restorePinSession(){
    const saved=safeReadJSON(PIN_SESSION_KEY,null);if(!saved?.token||!saved?.account?.id)return false;
    cloudSessionToken=saved.token;applyAccount(saved.account);
    const session={accountId:String(currentUser.id),token:saved.token,generation:persistenceGeneration};
    const active=()=>activePersistenceContext(session);
    // Returning true on a superseded attempt leaves the replacement screen alone.
    await openCache(currentUser.id);
    if(!active())return true;
    const profile=await loadProfile();
    if(!active())return true;
    currentProfile=profile||currentProfile;
    const cached=await loadCacheRecord();
    if(!active())return true;
    if(cached?.dirty===true)markPending(true);
    for(const id of cached?.confirmedDeletes||[])confirmedLibraryDeletes.add(id);
    // Paint the last on-device library before waiting for the cloud round-trip.
    // The cloud snapshot is reconciled below without blocking the first screen.
    if(Array.isArray(cached?.items)){
      mediaItems=cached.items;
      setAuthScreenVisible(false);
      render();
      if(typeof initAppNavigation==="function")initAppNavigation();
    }
    localSaveSequence=Math.max(localSaveSequence,Number(cached?.localSequence)||0);
    if(cached?.items)setCloudBaseline(Array.isArray(cached.cloudItems)?cached.cloudItems:cached.items,Number(cached.cloudRevision??saved.revision??0),currentUser.id);
    if(navigator.onLine===false&&Array.isArray(cached?.items)){
      mediaItems=cached.items;
      await enterAccount(mediaItems,{syncText:"Offline: changes save on this device and sync automatically when connected.",syncState:"warn"});return true;
    }
    // The cached screen is already interactive. Once a user edits a title,
    // let the normal sync queue reconcile the new snapshot with the cloud.
    const initialSequence=localSaveSequence;
    const finishWithCurrentItems=async()=>{
      await enterAccount(mediaItems,{syncText:"Syncing…",syncState:"warn"});
      return true;
    };
    try{
      const result=await pinApi("load",{},session.token);
      if(!active())return true;
      if(String(result.account?.id)!==session.accountId)throw new Error("Cloud account did not match this session.");
      if(localSaveSequence!==initialSequence||result.revision<cloudRevision)return finishWithCurrentItems();
      const remoteItems=result.items;
      applyAccount(result.account);await saveProfile(currentProfile);
      if(!active())return true;
      /* Rebase any on-device edits against the latest cloud snapshot.  This
         keeps deletions and edits made while offline instead of letting a
         later session silently replace them with the remote library. */
      const merged=await mergePendingCache(cached,remoteItems,session.accountId);
      if(!active())return true;
      if(localSaveSequence!==initialSequence||result.revision<cloudRevision)return finishWithCurrentItems();
      setCloudBaseline(remoteItems,result.revision,session.accountId);
      mediaItems=merged;
      const pending=!sameSyncValue(mediaItems,remoteItems);
      if(pending){
        const snapshot=createLibrarySnapshot(mediaItems,{baseItems:remoteItems,expectedRevision:cloudRevision});
        await queueLocalLibrarySave(snapshot);
        if(!active())return true;
        await queueCloudLibrarySave(snapshot);
      }else{
        const cachedSaved=await saveCache(mediaItems,"",{dirty:false,baseItems:remoteItems,baseRevision:cloudRevision,localBaseItems:cached?.items||remoteItems});
        if(!active())return true;
        if(localSaveSequence!==initialSequence||result.revision<cloudRevision)return finishWithCurrentItems();
        if(cachedSaved)mediaItems=cachedSaved.items;
        if(cachedSaved?.cloudRevision>cloudRevision)setCloudBaseline(cachedSaved.cloudItems,cachedSaved.cloudRevision,currentUser.id);
        if(cachedSaved?.dirty){
          const snapshot=createLibrarySnapshot(mediaItems,{baseItems:cachedSaved.cloudItems,expectedRevision:cachedSaved.cloudRevision,localBaseItems:cachedSaved.items,cacheRevision:cachedSaved.localRevision});
          latestLocalSnapshot=snapshot;markPending(true);await queueCloudLibrarySave(snapshot);
        }
      }
      if(!active()||cloudSyncAuthBlocked)return true;
      const stillPending=hasPending()||Boolean(queuedCloudSnapshot);
      storePinSession({id:currentUser.id,email:currentProfile.email,displayName:currentProfile.display_name},cloudSessionToken,saved.expiresAt||null,cloudRevision);await enterAccount(mediaItems,stillPending?{syncText:"Saved on this device. Cloud sync is pending; retrying automatically.",syncState:"warn"}:{});return true;
    }catch(e){
      if(!active())return true;
      if(e.status===401){localStorage.removeItem(PIN_SESSION_KEY);cloudSessionToken="";currentUser=null;currentProfile=null;return false;}
      if(e.code==="maintenance"||e.maintenance){publicMaintenance={enabled:true,message:e.message||publicMaintenance.message};maintenanceOwnerAccess=false;updateAuthMode();return false;}
      if(cached?.items){await enterAccount(mediaItems,{syncText:"Cloud unavailable. Sync will resume when connected.",syncState:"warn"});return true;}
      throw e;
    }
  }

  async function clearUserState(){confirmedLibraryDeletes.clear();clearTimeout(cloudSyncTimer);cloudSyncTimer=null;cloudSyncAuthBlocked=false;persistenceGeneration++;mediaItems=[];currentProfile=null;currentUser=null;scheduleMetadataMaintenance();cloudSyncIdleRounds=0;cloudSyncLastActivity=0;cloudSessionToken="";queuedLocalSnapshot=null;queuedCloudSnapshot=null;latestLocalSnapshot=null;lastLocalLibraryJSON="";lastCloudLibraryJSON="";lastLocalAccountId="";lastCloudAccountId="";cloudBaseItems=[];cloudRevision=0;localSaveSequence=0;notificationTestSettings?.classList.add("hidden");document.getElementById("library-save-status")?.classList.add("hidden");setBackgroundReminderStatus("Sign in to manage background reminders.");if(cacheDB){try{cacheDB.close();}catch(_){}}cacheDB=null;render();}
  let statusPreviewTimer;
  function setAuthScreenVisible(visible){
    if(visible)resetAdminAccess();
    // A cached sign-in can render again when the cloud responds.
    const starting=!visible&&!authScreen.classList.contains("hidden");
    if(visible||starting){
      clearTimeout(statusPreviewTimer);
      const row=document.querySelector(".quick-status");
      row.classList.toggle("sign-in-preview",starting);
      if(starting)statusPreviewTimer=setTimeout(()=>row.classList.remove("sign-in-preview"),1000);
    }
    authScreen.classList.toggle("hidden",!visible);
    document.querySelectorAll("body > .top-nav, body > main, body > .bottom-tabs").forEach(area=>{area.inert=visible;});
  }
  function showAuth(){setAuthScreenVisible(true);}
  function updateAuthMode(){
    hideMessage();authNameGroup.classList.toggle("hidden",!isSignUp);
    pinOnlyAccount=isSignUp?null:readOwnerHint();
    if(currentUser&&currentUser.email!==pinOnlyAccount?.email)pinOnlyAccount=null;
    authEmail.disabled=Boolean(pinOnlyAccount);
    $("auth-email-group").classList.toggle("hidden",Boolean(pinOnlyAccount));
    $("auth-email-info").classList.toggle("hidden",Boolean(pinOnlyAccount));
    if(pinOnlyAccount){
      authEmail.value="";
      authTitle.textContent=pinOnlyAccount.firstName?"Welcome back, "+pinOnlyAccount.firstName:"Welcome back";
      authSub.textContent="Enter your 4-digit PIN to sign in.";
      authSubmit.textContent="Sign in";
      authToggle.textContent="Switch account";
      renderAuthMaintenance();
      return;
    }
    authTitle.textContent=isSignUp?"Create an account":"Sign in";
    authSub.textContent=isSignUp?"Create an account with your email and a 4-digit PIN. You can keep titles already saved on this device.":"Use the same email and 4-digit PIN to load your library on any device.";
    authSubmit.textContent=isSignUp?"Create account":"Sign in";
    authToggle.textContent=isSignUp?"Already have an account? Sign in":"Create an account";
    renderAuthMaintenance();
  }
  authToggle.addEventListener('click',()=>{
    authPin.value="";
    if(pinOnlyAccount){
      forgetOwnerHint();
      authEmail.value="";authName.value="";
      updateAuthMode();authEmail.focus();
      return;
    }
    isSignUp=!isSignUp;updateAuthMode();
    if(isSignUp)prefillLegacyAccount().catch(console.warn);
  });

  authForm.addEventListener('submit',async e=>{
    e.preventDefault();if(authSubmit.disabled)return;hideMessage();
    if(publicMaintenance.enabled&&!maintenanceOwnerAccess){renderAuthMaintenance();return;}
    const email=pinOnlyAccount?.email||normalizeEmail(authEmail.value),pin=authPin.value;
    if(!isEmail(email)){showMessage("Enter a valid email address.");return;}
    if(!validPin(pin)){showMessage("PIN must be exactly 4 digits.");return;}
    authSubmit.disabled=true;authToggle.disabled=true;authSubmit.textContent=isSignUp?"Creating account…":"Signing in…";
    try{if(isSignUp)await registerPinAccount(authName.value.trim()||"User",email,pin);else await loginPinAccount(email,pin);}
    catch(err){if(pinOnlyAccount)authPin.value="";console.error(err);if(err.code==="maintenance"||err.maintenance){maintenanceOwnerAccess=false;publicMaintenance={enabled:true,message:err.message||publicMaintenance.message};updateAuthMode();}else showMessage(err.message||"PIN account operation failed.","error");}
    finally{authSubmit.disabled=false;authToggle.disabled=false;authSubmit.textContent=isSignUp?"Create account":"Sign in";}
  });

  logoutBtn.addEventListener('click',async()=>{
    logoutBtn.disabled=true;
    // Stop focus/online repair from reconnecting while sign-out pauses delivery.
    backgroundReminderBusy=true;++backgroundReminderGeneration;
    try{
    try{if(localSaveInFlight)await localSaveInFlight;if(cloudSaveInFlight)await cloudSaveInFlight;}catch(_){}
    try{await removeBackgroundPush({preserveActivation:true});}catch(_){}
    try{if(cloudSessionToken)await pinApi("logout");}catch(_){}
    localStorage.removeItem(PIN_SESSION_KEY);await clearUserState();authPin.value="";isSignUp=false;updateAuthMode();showAuth();
    }finally{backgroundReminderBusy=false;logoutBtn.disabled=false;}
  });

  syncNowBtn.addEventListener('click',async()=>{
    if(navigator.onLine===false){setSync("Connect to the internet to sync.","warn");return;}
    syncNowBtn.disabled=true;
    try{await synchronizeCloudLibrary({manual:true});}
    finally{syncNowBtn.disabled=false;void window.refreshStorageDiagnostics?.();}
  });
  function formatStorageBytes(bytes){
    const n=Math.max(0,Number(bytes)||0);
    if(n<1024)return n+" B";
    if(n<1024*1024)return (n/1024).toFixed(n<10240?1:0)+" KB";
    if(n<1024*1024*1024)return (n/(1024*1024)).toFixed(1)+" MB";
    return (n/(1024*1024*1024)).toFixed(2)+" GB";
  }
  function byteLengthOfText(text){
    try{return new TextEncoder().encode(String(text||"")).length;}catch(_){return String(text||"").length;}
  }
  async function countCacheEntries(name){
    if(typeof caches==="undefined"||typeof caches.open!=="function")return null;
    try{
      const names=await caches.keys();
      if(!names.includes(name))return 0;
      const cache=await caches.open(name);
      return (await cache.keys()).length;
    }catch(_){return null;}
  }
  async function refreshStorageDiagnostics(){
    const quotaEl=document.getElementById("storage-quota-summary");
    if(!quotaEl)return;
    const meterEl=document.getElementById("storage-usage-meter");
    const persistEl=document.getElementById("storage-persist-badge");
    const posterEl=document.getElementById("diag-poster-cache");
    const metaEl=document.getElementById("diag-metadata-cache");
    const pendingEl=document.getElementById("diag-pending-edits");
    const libraryEl=document.getElementById("diag-library-size");
    const pending=pendingEditCount();
    if(pendingEl){
      pendingEl.textContent=pending?`${pending} unsynced`:"0";
      pendingEl.dataset.state=pending?"attention":"ok";
    }
    let libBytes=0;
    try{libBytes=byteLengthOfText(JSON.stringify(mediaItems||[]));}catch(_){}
    if(libraryEl)libraryEl.textContent=`${formatStorageBytes(libBytes)} · ${(mediaItems||[]).length}`;
    let posterLsCount=0,posterLsBytes=0;
    try{
      const raw=localStorage.getItem("watchlog_verified_posters_v2")||"";
      if(raw){posterLsBytes=byteLengthOfText(raw);const parsed=JSON.parse(raw);if(Array.isArray(parsed))posterLsCount=parsed.length;}
    }catch(_){}
    const [posterCount,metaCount,estimate,persisted]=await Promise.all([
      countCacheEntries("watchlog-artwork-v1"),
      countCacheEntries("watchlog-public-metadata-v1"),
      navigator.storage?.estimate?.().catch(()=>null)??Promise.resolve(null),
      navigator.storage?.persisted?.().catch(()=>null)??Promise.resolve(null)
    ]);
    if(posterEl){
      if(posterCount===null)posterEl.textContent=posterLsCount?`${posterLsCount} links (${formatStorageBytes(posterLsBytes)})`:"Unavailable";
      else posterEl.textContent=posterLsCount?`${posterCount} img · ${posterLsCount} URLs`:`${posterCount} cached`;
    }
    if(metaEl)metaEl.textContent=metaCount===null?"Unavailable":`${metaCount} cached`;
    if(estimate&&Number.isFinite(Number(estimate.quota))&&Number(estimate.quota)>0){
      const used=Math.max(0,Number(estimate.usage)||0),quota=Number(estimate.quota);
      const pct=Math.min(100,Math.max(0,used/quota*100));
      quotaEl.textContent=`${formatStorageBytes(used)} of ${formatStorageBytes(quota)} (${pct<0.1&&used>0?"<0.1":pct.toFixed(1)}%)`;
      if(meterEl){meterEl.max=100;meterEl.value=used>0?Math.max(1,Math.round(pct)):0;}
    }else{
      quotaEl.textContent="Storage estimate unavailable in this browser";
      if(meterEl)meterEl.value=0;
    }
    if(persistEl){
      if(persisted===true){persistEl.textContent="Protected";persistEl.dataset.state="ok";}
      else if(persisted===false){persistEl.textContent="Browser-managed";persistEl.dataset.state="idle";}
      else{persistEl.textContent="";delete persistEl.dataset.state;}
    }
  }
  window.refreshStorageDiagnostics=refreshStorageDiagnostics;
  document.getElementById("refresh-storage-diagnostics")?.addEventListener("click",async event=>{
    const btn=event.currentTarget,status=document.getElementById("storage-diag-status");
    btn.disabled=true;if(status)status.textContent="Refreshing diagnostics…";
    try{await refreshStorageDiagnostics();if(status)status.textContent="Diagnostics updated.";}
    finally{btn.disabled=false;}
  });
  document.getElementById("clear-poster-cache")?.addEventListener("click",async event=>{
    const btn=event.currentTarget,status=document.getElementById("storage-diag-status");
    btn.disabled=true;if(status)status.textContent="Clearing cached posters…";
    try{
      if(typeof caches!=="undefined"&&typeof caches.delete==="function")await caches.delete("watchlog-artwork-v1");
      try{localStorage.removeItem("watchlog_verified_posters_v2");}catch(_){}
      window.WatchLogGallery?.clearArtwork?.();
      if(typeof render==="function")render();
      await refreshStorageDiagnostics();
      if(status)status.textContent="Poster cache cleared. Your library and watched history were not touched.";
    }catch(_){
      if(status)status.textContent="Could not clear the poster cache on this browser.";
    }finally{btn.disabled=false;}
  });

  document.getElementById("export-library-backup")?.addEventListener("click",()=>{
    const backup={format:"watchlog-library-backup",version:1,exportedAt:new Date().toISOString(),items:cloneLibrarySnapshot(mediaItems)};
    const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download=`watch-tracker-backup-${new Date().toISOString().slice(0,10)}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    const status=document.getElementById("library-backup-status");if(status)status.textContent=`Exported library with ${backup.items.length} library item(s).`;
  });
  function csvCell(value){
    const raw=String(value??"");
    const safe=/^[=+\-@\t\r]/.test(raw)?"'"+raw:raw;
    return `"${safe.replace(/"/g,'""')}"`;
  }
  function buildLibraryCSV(items){
    const headers=["Title","Type","Status","Release Year","Platform","Personal Rating","Rewatches","Watched Seasons","Episodes Watched","IMDb ID","TVMaze ID","Added","Updated","Notes"];
    const rows=(Array.isArray(items)?items:[]).map(item=>{
      const releases=releasedEpisodeMap(item),watched=watchedEpisodeMap(item,releases);
      const epCount=Object.values(watched).reduce((n,eps)=>n+(Array.isArray(eps)?eps.length:0),0);
      return [item.title,item.type,item.status,item.releaseYear||"",item.platform||"",item.personalRating??"",item.rewatchCount||0,item.watchedSeasons??"",epCount,item.imdbId||"",item.tvmazeShowId||"",item.createdAt||"",item.updatedAt||"",item.notes||""].map(csvCell).join(",");
    });
    return "\uFEFF"+[headers.join(","),...rows].join("\r\n");
  }
  document.getElementById("export-library-csv")?.addEventListener("click",()=>{
    const url=URL.createObjectURL(new Blob([buildLibraryCSV(mediaItems)],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download=`watch-tracker-library-${new Date().toISOString().slice(0,10)}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    const status=document.getElementById("library-backup-status");if(status)status.textContent=`Exported CSV with ${mediaItems.length} title(s).`;
  });
  function icsEscape(value){
    return String(value??"").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\r?\n/g,"\\n");
  }
  function icsStamp(date){
    return date.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
  }
  function icsFold(line){
    const encoder=new TextEncoder(),out=[];let cur="",curBytes=0;
    for(const ch of String(line)){
      const b=encoder.encode(ch).length;
      if(curBytes+b>75){out.push(cur);cur=" "+ch;curBytes=1+b;}
      else{cur+=ch;curBytes+=b;}
    }
    if(cur)out.push(cur);
    return out.join("\r\n");
  }
  function buildReleaseICS(items,now=new Date(),days=180){
    const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
    const {events}=calendarEvents(items,start,days,now,start);
    const stamp=icsStamp(now),lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Watch Tracker//Release Calendar//EN","CALSCALE:GREGORIAN","METHOD:PUBLISH","X-WR-CALNAME:Watch Tracker Releases"];
    for(const ev of events){
      const uid=`${String(ev.item.id).replace(/[^a-zA-Z0-9._-]/g,"-")}-${String(ev.label).replace(/[^a-zA-Z0-9]/g,"")}-${ev.date.toISOString().slice(0,10)}@watch-tracker`;
      lines.push("BEGIN:VEVENT",icsFold("UID:"+uid),"DTSTAMP:"+stamp);
      if(ev.dateOnly){
        const day=ev.date.toISOString().slice(0,10).replace(/-/g,"");
        const next=new Date(ev.date.getTime()+86400000).toISOString().slice(0,10).replace(/-/g,"");
        lines.push("DTSTART;VALUE=DATE:"+day,"DTEND;VALUE=DATE:"+next);
      }else{
        lines.push("DTSTART:"+icsStamp(ev.date),"DTEND:"+icsStamp(new Date(ev.date.getTime()+3600000)));
      }
      lines.push(icsFold("SUMMARY:"+icsEscape(`${ev.item.title} · ${ev.label}${ev.title?" · "+ev.title:""}`)));
      const desc=[ev.item.platform?`Platform: ${ev.item.platform}`:"",ev.item.type||""].filter(Boolean).join("\n");
      if(desc)lines.push(icsFold("DESCRIPTION:"+icsEscape(desc)));
      lines.push("END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    return {ics:lines.join("\r\n")+"\r\n",count:events.length};
  }
  document.getElementById("export-library-ics")?.addEventListener("click",()=>{
    const now=new Date(),{ics,count}=buildReleaseICS(mediaItems,now,180);
    const url=URL.createObjectURL(new Blob([ics],{type:"text/calendar;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download=`watch-tracker-releases-${now.toISOString().slice(0,10)}.ics`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    const status=document.getElementById("library-backup-status");if(status)status.textContent=`Exported calendar with ${count} upcoming release(s).`;
  });
  async function refreshRemovedEditExport(){
    const button=$("export-removed-edits");
    if(!button)return;
    button.classList.add("hidden");
    const context={accountId:String(currentUser?.id||""),token:cloudSessionToken,generation:persistenceGeneration};
    if(!context.accountId)return;
    try{
      const record=await cacheGet("removed-title-edits");
      if(activePersistenceContext(context)&&record?.userId===context.accountId&&record.items?.length)button.classList.remove("hidden");
    }catch(error){console.warn("Could not check saved edits to removed titles",error);}
  }
  function notifyRemovedEdits(){
    void refreshRemovedEditExport();
    showAppToast("A title was removed on another device. Export your unsynced edits from Settings → Import & Export.","warn",8000);
  }
  $("export-removed-edits").addEventListener('click',async()=>{
    const context={accountId:String(currentUser?.id||""),token:cloudSessionToken,generation:persistenceGeneration};
    try{
      const record=await cacheGet("removed-title-edits");
      if(!activePersistenceContext(context)||record?.userId!==context.accountId||!record.items?.length)return;
      const backup={format:"watchlog-library-backup",version:1,exportedAt:nowISO(),items:record.items};
      const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:"application/json"}));
      const link=document.createElement("a");link.href=url;link.download="watch-tracker-removed-title-edits.json";link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){if(activePersistenceContext(context))showAppToast("Could not export edits to removed titles.","warn");}
  });
  function mergeImportedLibrary(savedItems, importedItems){
    const merged=[...savedItems];
    for(const item of importedItems){
      const index=merged.findIndex(saved=>(item.id&&String(saved.id)===String(item.id))||itemsAreDuplicate(saved,item));
      if(index<0){
        merged.push({...item,id:item.id||uuid(),updatedAt:item.updatedAt||nowISO()});
        continue;
      }
      const saved=merged[index];
      const explicit=Object.hasOwn(saved,"watchedEpisodes")||Object.hasOwn(item,"watchedEpisodes");
      const watchedEpisodes=explicit?mergeEpisodeSetChanges({},
        item.watchedEpisodes??legacyWatchedEpisodeMap(item),saved.watchedEpisodes??legacyWatchedEpisodeMap(saved)):null;
      const status=saved.status==="Watched"||item.status==="Watched"?"Watched":(saved.status==="Paused"||saved.status==="Dropped")?saved.status:(item.status==="Paused"||item.status==="Dropped")&&!Object.keys(watchedEpisodes||{}).length?item.status:Object.keys(watchedEpisodes||{}).length?"Watching":saved.status||item.status;
      const notes=typeof saved.notes==="string"&&saved.notes.trim()?saved.notes:item.notes??saved.notes;
      const personalRating=Number(saved.personalRating)>0?saved.personalRating:(Number(item.personalRating)>0?item.personalRating:null);
      const rewatchCount=Math.max(Number(saved.rewatchCount)||0,Number(item.rewatchCount)||0);
      const lists=[...new Set([...(Array.isArray(saved.lists)?saved.lists:[]),...(Array.isArray(item.lists)?item.lists:[])])].slice(0,20);
      merged[index]={...item,...saved,notes,personalRating,rewatchCount,...(lists.length?{lists}:{}),...(explicit?{watchedEpisodes}:{}),status,
        episodeHistory:mergeEpisodeHistory([],item.episodeHistory,saved.episodeHistory)};
    }
    return merged;
  }

  document.getElementById("import-library-backup")?.addEventListener("change",async event=>{
    const input=event.currentTarget,status=document.getElementById("library-backup-status"),files=[...input.files||[]],file=files[0];input.value="";if(!file)return;
    const owner=String(currentUser?.id||""),generation=persistenceGeneration;
    const active=()=>Boolean(owner)&&String(currentUser?.id||"")===owner&&persistenceGeneration===generation;
    if(!active())return;
    try{
      if(files.reduce((size,row)=>size+row.size,0)>20*1024*1024)throw new Error("Choose import files totalling under 20 MB.");
      let backup=null;
      if(files.length===1&&!/\.(?:csv|zip)$/i.test(file.name)){
        try{backup=JSON.parse(await file.text());}catch(_){}
      }
      if(!active())return;
      if(backup?.format!=="watchlog-library-backup"){
        if(window.WatchLogTrakt?.previewFiles){await window.WatchLogTrakt.previewFiles(files);return;}
        throw new Error("The import reader is unavailable. Refresh the app and try again.");
      }
      if(backup?.format!=="watchlog-library-backup"||backup.version!==1||!Array.isArray(backup.items)||backup.items.some(item=>!item||typeof item.title!=="string"||!item.title.trim()))throw new Error("This is not a supported Watch Tracker backup.");
      const before=mediaItems.length;
      mediaItems=cleanLibraryRecords(mergeImportedLibrary(mediaItems,backup.items)).items;
      render();
      await persistLibrary(mediaItems,{background:true,precleaned:true});
      if(!active())return;
      if(status)status.textContent=`Imported and checked duplicates from ${backup.items.length} imported item(s); ${mediaItems.length} unique titles are saved on this device and queued to sync (previously ${before}).`;
    }catch(error){if(active()&&status)status.textContent=error.message||"Could not import this file.";}
  });

  changePinBtn.addEventListener('click',async()=>{
    const status=$("change-pin-status"),pin=newPinInput.value;
    if(!validPin(pin)){status.textContent="New PIN must be exactly 4 digits.";return;}
    changePinBtn.disabled=true;
    status.textContent="Changing PIN…";
    try{await pinApi("change_pin",{pin});newPinInput.value="";status.textContent="PIN changed. Use the new PIN when signing in on other devices.";}
    catch(e){console.error(e);status.textContent=e.message||"Could not change PIN.";}
    finally{changePinBtn.disabled=false;}
  });

  userPill.addEventListener('click',()=>{goToTabHome("settings");showSettingsCategory("account",{focus:true});});
  $("appearance-mode").addEventListener('change',e=>{const mode=e.target.value;safeWriteJSON(APPEARANCE_KEY,mode);applyAppearance(mode);});

  const SORT_KEY="watched_logger_sort_v1";
  const titleCollator=new Intl.Collator(undefined,{sensitivity:"base",numeric:true});
  function savedSortMode(){const value=safeReadJSON(SORT_KEY,"current");return ["current","recent","release","title","platform","watched","shows","latest","lastViewed","completion"].includes(value)?value:"current";}
  function originalTitlePrefix(title,wordCount){
    return String(title||"").replace(/\s*[:–—]\s.*$/,"").trim().split(/\s+/).slice(0,wordCount).join(" ");
  }
  function createShowGroupContext(items){
    const shows=(items||[]).filter(item=>item?.type!=="Film"&&item?.title);
    const normalizedShows=shows.map(item=>({item,key:normalizeTitle(item.title)})),firstCounts=new Map();
    for(const entry of normalizedShows){const first=entry.key.split(" ")[0];if(first)firstCounts.set(first,(firstCounts.get(first)||0)+1);}
    return{normalizedShows,firstCounts};
  }
  function showGroupInfo(item,context){
    const title=String(item?.title||"").trim(),normalized=normalizeTitle(title);
    if(!title||item?.type==="Film")return{key:`film:${normalized}`,label:title};
    const normalizedShows=context.normalizedShows;let exactBase=null;
    for(const candidate of normalizedShows)if(candidate.key&&candidate.key!==normalized&&normalized.startsWith(`${candidate.key} `)&&(!exactBase||candidate.key.length<exactBase.key.length))exactBase=candidate;
    if(exactBase)return{key:exactBase.key,label:String(exactBase.item.title)};

    const punctuationBase=title.split(/\s+(?:[-–—])\s+|\s*:\s*/)[0].trim();
    if(punctuationBase&&normalizeTitle(punctuationBase)!==normalized)return{key:normalizeTitle(punctuationBase),label:punctuationBase};

    const firstOriginal=(title.match(/^[A-Za-z0-9]+/)||[""])[0];
    const firstKey=normalizeTitle(firstOriginal);
    if(firstKey&&firstOriginal===firstOriginal.toUpperCase()&&firstOriginal.length>=2&&firstOriginal.length<=8){
      const familyCount=context.firstCounts.get(firstKey)||0;
      if(familyCount>1)return{key:firstKey,label:firstOriginal};
    }

    const ownTokens=normalized.split(" "),ownWords=title.split(/\s+/);
    let best=[];
    for(const candidate of normalizedShows){
      if(String(candidate.item.id)===String(item.id))continue;
      const other=candidate.key.split(" ");let length=0;
      while(length<ownTokens.length&&length<other.length&&ownTokens[length]===other[length])length++;
      if(length>=2&&length>best.length)best=ownTokens.slice(0,length);
    }
    if(best.length)return{key:best.join(" "),label:ownWords.slice(0,best.length).join(" ")};
    return{key:normalized,label:title};
  }
  function watchedSortTime(item){
    const value=item?.date?new Date(`${item.date}T12:00:00Z`).getTime():0;
    return Number.isFinite(value)?value:0;
  }
  function addedSortTime(item){
    const value=new Date(item?.createdAt||item?.updatedAt||(item?.date?`${item.date}T12:00:00Z`:0)).getTime();
    return Number.isFinite(value)?value:0;
  }
  function releaseSortInfo(item,now=Date.now()){
    if(typeof releaseTimelineItem==='function')item=releaseTimelineItem(item);
    let value="",confirmed=false,season,number;
    if(item?.type==="Film"){value=item.filmReleaseDate||"";confirmed=item.filmReleaseTimeConfirmed===true;}
    else if(item?.latestEpisodeDate){value=item.latestEpisodeDate;confirmed=item.latestEpisodeTimeConfirmed===true;season=item.airingSeason||item.curSeason;number=item.latestEpisodeNum;}
    else if(item?.seriesReleaseDate){value=item.seriesReleaseDate;season=1;number=1;}
    else{value=item?.nextEpisodeDate||"";confirmed=item?.nextEpisodeTimeConfirmed===true;season=item?.airingSeason||item?.curSeason||item?.nextSeasonNum;number=item?.nextEpisodeNum;}
    let streamingUnconfirmed=false;
    if(value&&typeof regionalScheduleEvent==='function'){
      const resolved=regionalScheduleEvent(item,{raw:value,releaseTimeConfirmed:confirmed,season,number});
      if(resolved.releaseSourceMismatch)return{bucket:0,time:0};
      value=resolved.raw||"";streamingUnconfirmed=resolved.streamingUnconfirmed===true;
    }
    if(!value&&item?.releaseYear&&/^\d{4}$/.test(String(item.releaseYear)))value=`${item.releaseYear}-01-01`;
    const dateOnly=streamingUnconfirmed||(!confirmed&&/^\d{4}-\d{2}-\d{2}$/.test(String(value)));
    const time=value?new Date(dateOnly?`${String(value).slice(0,10)}T12:00:00Z`:value).getTime():0;
    if(!Number.isFinite(time)||time<=0)return{bucket:0,time:0};
    return{bucket:time>now?1:2,time};
  }
  function compareReleaseRecency(a,b,now=Date.now(),releaseInfo=null){
    const ar=releaseInfo?.get(a)||releaseSortInfo(a,now),br=releaseInfo?.get(b)||releaseSortInfo(b,now);
    if(ar.bucket!==br.bucket)return br.bucket-ar.bucket;
    if(ar.bucket===2&&ar.time!==br.time)return br.time-ar.time;
    if(ar.bucket===1&&ar.time!==br.time)return ar.time-br.time;
    return addedSortTime(b)-addedSortTime(a)||titleCollator.compare(a.title||"",b.title||"");
  }
  function isDateOnlyReleaseValue(value,releaseTimeConfirmed=false){
    if(releaseTimeConfirmed===true)return false;
    const raw=String(value||"").trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(raw)||
      /^\d{4}-\d{2}-\d{2}T12:00(?::00(?:\.0{1,3})?)?(?:Z|\+00:00)?$/.test(raw);
  }
  function currentSortInfo(item,now=Date.now()){
    if(typeof releaseTimelineItem==='function')item=releaseTimelineItem(item);
    const day=24*60*60*1000;
    const eventInfo=(value,releaseTimeConfirmed=false,season,number)=>{
      const resolved=typeof regionalScheduleEvent==='function'?regionalScheduleEvent(item,{raw:value,releaseTimeConfirmed,season,number}):{raw:value,releaseTimeConfirmed};
      const raw=String(resolved.raw||"").trim();
      if(!raw||resolved.releaseSourceMismatch)return{time:0,dateOnly:false,dayStart:0,validThrough:0};
      const dateOnly=resolved.releaseTimeConfirmed!==true&&releaseTimeConfirmed!==true&&(resolved.streamingUnconfirmed===true||/^\d{4}-\d{2}-\d{2}$/.test(raw)||/^\d{4}-\d{2}-\d{2}T12:00(?::00(?:\.0{1,3})?)?(?:Z|\+00:00)?$/.test(raw));
      const datePart=raw.slice(0,10);
      const time=new Date(dateOnly?`${datePart}T12:00:00Z`:raw).getTime();
      const dayStart=dateOnly?new Date(`${datePart}T00:00:00Z`).getTime():time;
      const validThrough=dateOnly?new Date(`${datePart}T23:59:59.999Z`).getTime():time;
      return{
        time:Number.isFinite(time)?time:0,
        dateOnly,
        dayStart:Number.isFinite(dayStart)?dayStart:0,
        validThrough:Number.isFinite(validThrough)?validThrough:0
      };
    };

    if(isEpisodeTrackable(item)){
      const latestEpisode=eventInfo(item.latestEpisodeDate,item.latestEpisodeTimeConfirmed===true,item.airingSeason||item.curSeason,item.latestEpisodeNum);
      let latestTimelineEpisode=latestEpisode;
      for(const episode of (Array.isArray(item?.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[])){
        const time=eventInfo(episode?.raw,episode?.releaseTimeConfirmed===true,episode?.season,episode?.number);
        if(time.time>latestTimelineEpisode.time&&time.time<=now&&now-time.time<=day)latestTimelineEpisode=time;
      }
      const nextEpisode=eventInfo(item.nextEpisodeDate,item.nextEpisodeTimeConfirmed===true,item.airingSeason||item.curSeason||item.nextSeasonNum,item.nextEpisodeNum);
      const nextSeason=eventInfo(item.nextSeasonDate,item.nextSeasonTimeConfirmed===true,item.nextSeasonNum,1);
      const latestEpisodeAired=latestTimelineEpisode.time>0&&(latestTimelineEpisode.dateOnly?latestTimelineEpisode.dayStart<=now:latestTimelineEpisode.time<=now);

      // An active episode run is ordered by the NEXT release, not the last
      // episode watched or aired. Keep season premieres in the upcoming group.
      const nextEpisodePending=nextEpisode.time>0&&(nextEpisode.dateOnly?nextEpisode.validThrough>=now:nextEpisode.time>now);
      if(latestEpisodeAired&&now-latestTimelineEpisode.dayStart<=14*day&&nextEpisodePending&&Number(item.nextEpisodeNum)>1){
        return{current:true,phase:4,time:nextEpisode.time,kind:"airing"};
      }

      // Current is an airing timeline, never a status/added-date sort.
      // Episodes that have just aired are first, newest release first.
      if(latestEpisodeAired&&now-latestTimelineEpisode.dayStart<=14*day){
        return{current:true,phase:3,time:latestTimelineEpisode.time,kind:"aired"};
      }

      // After recent releases, show the next dated episode/season in true
      // chronological order. Date-only events remain current for their whole
      // local calendar day instead of falling below TBA titles after noon.
      const future=[latestEpisode,nextEpisode,nextSeason]
        .filter(event=>event.time>0&&(event.dateOnly?event.validThrough>=now:event.time>now))
        .map(event=>event.time)
        .sort((a,b)=>a-b);
      if(future.length)return{current:true,phase:2,time:future[0],kind:"upcoming"};

      // Older dated shows remain below the active airing timeline. TBA-only
      // entries have no time and therefore naturally fall to the bottom.
      if(latestEpisodeAired)return{current:false,phase:1,time:latestTimelineEpisode.time,kind:"older"};
      return{current:false,phase:0,time:0,kind:"tba"};
    }

    if(item?.type==="Film"){
      const release=eventInfo(item.filmReleaseDate,item.filmReleaseTimeConfirmed===true);
      const released=release.time>0&&(release.dateOnly?release.dayStart<=now:release.time<=now);
      if(released&&now-release.dayStart<=120*day)return{current:true,phase:3,time:release.time,kind:"aired"};
      if(release.time>now)return{current:true,phase:2,time:release.time,kind:"upcoming"};
      if(release.time>0)return{current:false,phase:1,time:release.time,kind:"older"};
    }

    return{current:false,phase:0,time:0,kind:"tba"};
  }
  function compareCurrentOrder(a,b,now=Date.now(),currentInfo=null){
    const ai=currentInfo?.get(a)||currentSortInfo(a,now),bi=currentInfo?.get(b)||currentSortInfo(b,now);
    if(ai.phase!==bi.phase)return bi.phase-ai.phase;
    if(ai.phase===4&&ai.time!==bi.time)return ai.time-bi.time;
    if(ai.phase===3&&ai.time!==bi.time)return bi.time-ai.time;
    if(ai.phase===2&&ai.time!==bi.time)return ai.time-bi.time;
    if(ai.phase===1&&ai.time!==bi.time)return bi.time-ai.time;
    return titleCollator.compare(a.title||"",b.title||"");
  }
  function compareRecentOrder(a,b,now=Date.now(),currentInfo=null,releaseInfo=null){
    const ai=currentInfo?.get(a)||currentSortInfo(a,now),bi=currentInfo?.get(b)||currentSortInfo(b,now);
    if(ai.current!==bi.current)return ai.current?-1:1;
    if(ai.current&&bi.current){
      const added=addedSortTime(b)-addedSortTime(a);
      if(added)return added;
    }
    return compareReleaseRecency(a,b,now,releaseInfo)||addedSortTime(b)-addedSortTime(a)||titleCollator.compare(a.title||"",b.title||"");
  }
  function knownSeasonTotal(item){
    if(item?.type==="Film")return 0;
    return Math.max(1,...[item?.totalSeasons,item?.watchedSeasons,item?.curSeason,item?.airingSeason,item?.nextSeasonNum].map(value=>Number(value)||0));
  }
  function upcomingSortInfo(item,now=Date.now()){
    if(typeof releaseTimelineItem==='function')item=releaseTimelineItem(item);
    if(typeof regionalScheduleItem==='function')item=regionalScheduleItem(item);
    const events=[],announcements=[],releaseRetentionMs=24*60*60*1000,graceStart=now-releaseRetentionMs;
    const eventTime=(value,releaseTimeConfirmed=false,season,number)=>{
      const resolved=typeof regionalScheduleEvent==='function'?regionalScheduleEvent(item,{raw:value,releaseTimeConfirmed,season,number}):{raw:value,releaseTimeConfirmed};
      const raw=String(resolved.raw||"");
      if(resolved.releaseSourceMismatch)return{time:0,dateOnly:false,validThrough:0,streamingUnconfirmed:true,releaseSourceMismatch:true};
      const dateOnly=!(resolved.releaseTimeConfirmed===true||releaseTimeConfirmed===true)&&(
        resolved.streamingUnconfirmed===true||/^\d{4}-\d{2}-\d{2}$/.test(raw)||/^\d{4}-\d{2}-\d{2}T12:00(?::00(?:\.0{1,3})?)?(?:Z|\+00:00)?$/.test(raw));
      const day=raw.slice(0,10),time=raw?new Date(dateOnly?`${day}T12:00:00Z`:raw).getTime():0;
      const validThrough=dateOnly?new Date(`${day}T23:59:59.999Z`).getTime():time+releaseRetentionMs;
      return{time:Number.isFinite(time)?time:0,dateOnly,validThrough:Number.isFinite(validThrough)?validThrough:0,streamingUnconfirmed:resolved.streamingUnconfirmed===true,releaseSourceMismatch:resolved.releaseSourceMismatch===true};
    };
    if(item?.type==="Film"){
      if(item.filmReleaseDate){
        const value=eventTime(item.filmReleaseDate,item.filmReleaseTimeConfirmed===true),today=new Date(now);today.setUTCHours(0,0,0,0);
        if(value.time>=today.getTime())events.push({kind:"film",...value});
      }
    }else{
      const episodeDate=String(item?.nextEpisodeDate||"").trim(),seasonDate=String(item?.nextSeasonDate||"").trim();
      const episodeTime=eventTime(episodeDate,item.nextEpisodeTimeConfirmed===true,item.airingSeason||item.curSeason||item.nextSeasonNum,item.nextEpisodeNum),seasonTime=eventTime(seasonDate,item.nextSeasonTimeConfirmed===true,item.nextSeasonNum,1);
      const scheduledEvents=(Array.isArray(item?.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[])
        .map(ep=>({ep,time:eventTime(ep?.raw,ep?.releaseTimeConfirmed===true,ep?.season,ep?.number)}))
        .filter(entry=>entry.time.time>0&&entry.time.time>=graceStart)
        .map(entry=>({kind:"episode",...entry.time,number:entry.ep?.number||null,season:Number(entry.ep?.season)||null}));
      events.push(...scheduledEvents);
      // Broadcast providers may already have advanced to next week's episode
      // while the latest episode is still pending on the selected platform.
      const latestTime=eventTime(item?.latestEpisodeDate,item.latestEpisodeTimeConfirmed===true,item.airingSeason||item.curSeason,item.latestEpisodeNum);
      if(latestTime.time>now&&Number(item?.latestEpisodeNum)>0){
        events.push({kind:"episode",...latestTime,number:item.latestEpisodeNum,season:Number(item?.airingSeason||item?.curSeason||item?.nextSeasonNum)||null});
      }
      if(episodeTime.time>0&&(episodeTime.dateOnly?episodeTime.validThrough>=now:episodeTime.time>=graceStart)){
        const scheduled=(Array.isArray(item?.scheduledEpisodeReleases)?item.scheduledEpisodeReleases:[]).find(ep=>Number(ep.number)===Number(item.nextEpisodeNum)&&String(ep.raw||"")===episodeDate);
        const season=Number(scheduled?.season||item?.nextSeasonNum||item?.airingSeason||item?.curSeason||0)||null;
        events.push({kind:"episode",...episodeTime,number:item.nextEpisodeNum||null,season});
      }
      else if(item?.nextEpisodeNum&&!episodeDate)announcements.push({kind:"episode",number:item.nextEpisodeNum});
      if(seasonTime.time>0&&(seasonTime.dateOnly?seasonTime.validThrough>=now:seasonTime.time>=graceStart))events.push({kind:"season",...seasonTime,number:item.nextSeasonNum||null});
      else if(item?.nextSeasonNum&&!seasonDate)announcements.push({kind:"season",number:item.nextSeasonNum});
    }
    if(events.length){events.sort((a,b)=>a.time-b.time);return{rank:2,...events[0]};}
    if(announcements.length)return{rank:1,time:Number.POSITIVE_INFINITY,...announcements[0]};
    return{rank:0,time:Number.POSITIVE_INFINITY,kind:"",number:null};
  }
