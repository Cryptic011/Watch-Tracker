  "use strict";

  /* =========================================================
     EMAIL + 4-DIGIT PIN CLOUD ACCOUNTS
     ---------------------------------------------------------
     Supabase Auth/email is NOT used. No SMTP, verification or
     password-reset email is required. The browser talks only to
     Watch Tracker's custom PIN API. The API stores a salted PBKDF2 PIN
     verifier, rate-limits failed PIN attempts, and returns an
     opaque session token. Libraries are stored per account and
     also cached locally for offline use.
     ========================================================= */

  const IMDB_VERIFY_ENDPOINT = "";
  /* Run account/library requests beside the Ireland-hosted database. This
     avoids an extra cross-region hop for every cloud save. */
  const PIN_API = "https://okkwteywtgfsnlrjdyhv.supabase.co/functions/v1/watchlog-pin?forceFunctionRegion=eu-west-1";
  const REMINDER_API = "https://okkwteywtgfsnlrjdyhv.supabase.co/functions/v1/watchlog-reminders";
  const PIN_SESSION_KEY = "watchlog_pin_session_v1";
  const LEGACY_LOCAL_ACCOUNTS_KEY = "watchlog_local_accounts_v1";
  const LEGACY_LOCAL_SESSION_KEY = "watchlog_local_session_v1";

  let currentUser = null;
  let currentProfile = null;
  let mediaItems = [];
  let cacheDB = null;
  let cloudSessionToken = "";
  let isSignUp = false;
  let maintenanceOwnerAccess = false;
  let publicMaintenance = {enabled:false,message:"Watch Tracker is currently under maintenance. Please try again shortly."};
  let activeFilter = "All";
  let currentTab = "library";
  let libraryOnlyPage=false;
  let savedShows=false;
  let calendarOnlyPage=false;
  let globalSwipeX=0,globalSwipeY=0,globalSwipeAt=0,globalSwipeTarget=null,globalSwipeHandledAt=0;
  let swipeActive=false,swipeComplete=false,swipeVertical=false;
  function beginSwipe(x,y,target){
    globalSwipeX=x;globalSwipeY=y;globalSwipeAt=Date.now();globalSwipeTarget=target;
    swipeComplete=false;swipeVertical=false;
    if(x<0||x>28){swipeActive=false;return;}
    // Horizontal poster rows own their gestures in both directions, even at an end.
    swipeActive=!target?.closest?.('input,textarea,select,[contenteditable="true"],.gallery-carousel,.home-carousel,.shows-poster-row,.library-type-dock,#discovery-view,.bottom-tabs,[data-schedule-back],.schedule-shortcut');
  }
  function handleGlobalSwipe(endX,endY,event){
    if(!swipeActive||swipeComplete||swipeVertical)return;
    const now=Date.now(),dx=endX-globalSwipeX,dy=endY-globalSwipeY;
    if(Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)*1.2){swipeVertical=true;return;}
    if(now-globalSwipeAt>1500||dx<55||Math.abs(dx)<Math.abs(dy)*1.5)return;
    swipeComplete=true;globalSwipeHandledAt=now;
    if(event.cancelable)event.preventDefault();
    const openDialog=document.querySelector("dialog[open]");
    if(openDialog){
      if(openDialog===modal){closeEditor();return;}
      if(openDialog.classList?.contains?.("gallery-detail")){window.WatchLogGallery?.back?.();return;}
      if(openDialog.id==="recovery-code-dialog"&&!document.getElementById("recovery-code-saved")?.checked){showAppToast("Save your recovery code before closing.","warn");return;}
      openDialog.close();return;
    }
    if(!episodeTrackerModal.classList.contains("hidden")){closeEpisodeTrackerSheet();return;}
    if(!modal.classList.contains("hidden")){closeEditor();return;}
    if(window.WatchLogNavigation?.back?.())return;
    if(typeof selectedScheduleView==='string'&&selectedScheduleView){closeScheduleView();return;}
    if(currentTab!=="library"){switchTab("library");return;}
    window.WatchLogGallery?.back?.();
  }
  document.addEventListener("touchstart",event=>{if(event.touches?.length>1){swipeActive=false;return;}const t=event.changedTouches?.[0];if(t)beginSwipe(t.clientX,t.clientY,event.target);},{passive:true,capture:true});
  document.addEventListener("touchmove",event=>{if(!swipeActive||swipeVertical||swipeComplete)return;const t=event.changedTouches?.[0];if(!t)return;const dx=t.clientX-globalSwipeX,dy=t.clientY-globalSwipeY;if(dx>12&&Math.abs(dx)>Math.abs(dy)*1.5&&event.cancelable)event.preventDefault();handleGlobalSwipe(t.clientX,t.clientY,event);},{passive:false,capture:true});
  document.addEventListener("touchend",event=>{if(!swipeActive)return;const t=event.changedTouches?.[0];if(t)handleGlobalSwipe(t.clientX,t.clientY,event);swipeActive=false;},{passive:false,capture:true});
  document.addEventListener("touchcancel",()=>{swipeActive=false;},{passive:true,capture:true});
  document.addEventListener("pointercancel",()=>{swipeActive=false;},{passive:true,capture:true});
  document.addEventListener("pointerdown",event=>{if(event.isPrimary===false||event.button>0)return;beginSwipe(event.clientX,event.clientY,event.target);},{passive:true,capture:true});
  document.addEventListener("pointermove",event=>{if(swipeActive&&event.pointerType!=="touch")handleGlobalSwipe(event.clientX,event.clientY,event);},{passive:false,capture:true});
  document.addEventListener("pointerup",event=>{if(event.pointerType!=="touch"){if(swipeActive)handleGlobalSwipe(event.clientX,event.clientY,event);swipeActive=false;}},{passive:false,capture:true});
  document.addEventListener("click",event=>{if(swipeComplete&&Date.now()-globalSwipeHandledAt<500){event.preventDefault();event.stopImmediatePropagation();}},{capture:true});
  let searchQuery = "";
  let activeSort = "current";
  let searchTimer = null;
  let activeCatalogueController = null;
  let searchRequestId = 0;
  let activeTitleSearchKey = "";
  let librarySearchTimer = null;
  let renderedLibrarySearch = "";
  let editorVerification = null;
  let editorVerificationInFlight = null;
  let editorApplyRevision = 0;
  let titleSuggestionsWanted = false;
  let suggestionProgressFrame = 0;
  let queuedSuggestionProgress = null;
  let localSaveInFlight = null;
  let queuedLocalSnapshot = null;
  let cloudSaveInFlight = null;
  let queuedCloudSnapshot = null;
  let lastLocalLibraryJSON = "";
  let lastCloudLibraryJSON = "";
  let lastLocalAccountId = "";
  let lastCloudAccountId = "";
  let cloudRevision = 0;
  let cloudBaseItems = [];
  let persistenceGeneration = 0;
  let localSaveSequence = 0;
  const metadataRefreshInFlight = new Map();
  const metadataRefreshAttemptAt = new Map();
  let libraryMetadataSweepInFlight = null;
  let lastLibraryMetadataSweepAt = 0;
  const SERIES_METADATA_STALE_MS = 6 * 60 * 60 * 1000;
  const SERIES_RELEASE_CHECK_MS = 60 * 1000;
  const SERIES_REFRESH_RETRY_MS = 10 * 60 * 1000;
  const CLOUD_SAVE_COALESCE_MS = 180;
  const CLOUD_REQUEST_TIMEOUT_MS = 12 * 1000;
  const CLOUD_SYNC_INTERVAL_MS = 10 * 1000;
  let cloudSyncTimer=null,cloudSyncInFlight=null,cloudSyncFailures=0,cloudSyncAuthBlocked=false;
  let cloudSyncIdleRounds=0,cloudSyncLastActivity=0;
  const pendingCloudAccounts=new Set();
  let authPausedDialogs=[];
  const EXTERNAL_REQUEST_TIMEOUT_MS = 8 * 1000;
  const MAX_STALE_SERIES_PER_SWEEP = 5;
  const MAX_METADATA_REFRESH_WORKERS = 2;
  let pendingAppUpdate = false;
  let appUpdateCheckInFlight = null;
  let appRefreshInFlight = null;
  let pendingDeploymentSha = "";
  let appUpdateApplyTimer = null;
  let appUpdateRetryTimer = null;
  // Local development loads build-info.js. Pages embeds non-executable JSON.
  const buildMetadata=document.getElementById('watchlog-build');
  if(buildMetadata?.textContent){
    try{window.WATCHLOG_BUILD=JSON.parse(buildMetadata.textContent);}
    catch(error){console.warn('Build metadata unavailable',error);}
  }
  const currentDeploymentSha = String(window.WATCHLOG_BUILD?.sha||"");

  function appHasOpenDraft(){
    return Boolean(
      (typeof authPausedDialogs!=="undefined"&&authPausedDialogs.length) ||
      document.querySelector?.('dialog[data-block-refresh][open]') ||
      document.querySelector?.('.gallery-detail[open] .gallery-notes-editor:not(.hidden)') ||
      document.getElementById("save-btn")?.disabled ||
      !document.getElementById("modal")?.classList.contains("hidden") ||
      document.getElementById("episode-tracker-modal")?.classList?.contains("hidden")===false
    );
  }
  function appHasUnsavedWork(){
    return Boolean(
      localSaveInFlight || cloudSaveInFlight || queuedLocalSnapshot || queuedCloudSnapshot ||
      (latestLocalSnapshot && activePersistenceContext(latestLocalSnapshot) &&
        latestLocalSnapshot.json!==lastLocalLibraryJSON && latestLocalSnapshot.json!==lastCloudLibraryJSON) ||
      appHasOpenDraft()
    );
  }
  function readAppUpdateAttempt(){
    try{return JSON.parse(globalThis.sessionStorage?.getItem?.("watchlog-applied-build")||"null");}catch(_){return null;}
  }
  function reloadForAppUpdate(){
    const sha=String(pendingDeploymentSha||""),at=Date.now(),previous=readAppUpdateAttempt();
    const count=previous?.sha===sha&&at-previous.at<30000?(previous.count||1)+1:1;
    try{if(sha)globalThis.sessionStorage?.setItem?.("watchlog-applied-build",JSON.stringify({sha,at,count}));}catch(_){}
    const url=new URL(window.location.href);
    if(sha){
      url.searchParams.set("build",sha.slice(0,12));
      if(count>1)url.searchParams.set("refresh",String(at));
    }
    else {
      // Request a fresh document even on the same build, retaining the active route.
      url.searchParams.delete("build");
      url.searchParams.set("refresh",String(Date.now()));
    }
    if(typeof window.location.replace==="function")window.location.replace(url.href);
    else window.location.reload();
  }
  function applyPendingAppUpdate(){
    if(!pendingAppUpdate||globalThis.navigator?.onLine===false||document.visibilityState==="hidden"||
      appHasUnsavedWork())return false;
    void saveBeforeAppRefresh();
    return true;
  }
  async function checkForAppUpdate(){
    if(appUpdateCheckInFlight||!navigator.onLine||!currentDeploymentSha)return appUpdateCheckInFlight;
    appUpdateCheckInFlight=(async()=>{
      try{
        const response=await fetch(`./build-info.js?update=${Date.now()}`,{cache:"no-store",signal:AbortSignal.timeout(10000)});
        if(!response.ok)return;
        const source=await response.text();
        const match=source.match(/"sha":"([0-9a-f]{7,40})"/i);
        if(match&&match[1]!==currentDeploymentSha){
          const nextSha=match[1];
          // A cached shell can survive an attempted reload. Suppress loops
          // briefly, but allow a later focus or reconnect to retry the update.
          const attempt=readAppUpdateAttempt(),age=Date.now()-(attempt?.at||0);
          if(attempt?.sha===nextSha&&age<30000){
            if((attempt.count||1)>=2)return;
            if(age<3000){
              if(appUpdateRetryTimer===null&&document.visibilityState!=="hidden"){
                appUpdateRetryTimer=setTimeout(()=>{
                  appUpdateRetryTimer=null;
                  if(document.visibilityState!=="hidden")void checkForAppUpdate();
                },3000-age);
              }
              return;
            }
          }
          const changed=!pendingAppUpdate||pendingDeploymentSha!==nextSha;
          pendingDeploymentSha=nextSha;pendingAppUpdate=true;
          if(changed&&typeof showAppToast==="function")showAppToast("Update ready. Applying when safe.","success",2500);
          schedulePendingAppUpdate();
        }
      }catch(error){console.debug("App update check failed",error);}
      finally{appUpdateCheckInFlight=null;}
    })();
    return appUpdateCheckInFlight;
  }
  function schedulePendingAppUpdate(){
    if(!pendingAppUpdate||appUpdateApplyTimer!==null)return;
    // Let the handler that closed a dialog start its save first. If blocked
    // after this turn, the save/draft/focus event will retry, not a poll.
    appUpdateApplyTimer=setTimeout(()=>{
      appUpdateApplyTimer=null;
      applyPendingAppUpdate();
    },0);
  }
  function handlePossibleAppUpdate(){
    if(pendingAppUpdate)schedulePendingAppUpdate();
    else void checkForAppUpdate();
  }
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")handlePossibleAppUpdate();});
  window.addEventListener("focus",handlePossibleAppUpdate);
  window.addEventListener("online",handlePossibleAppUpdate);
  // The public message is only a hint. Ignore its contents for reload decisions
  // and read metadata from our own origin. A join also catches missed signals.
  window.WatchLogDeployment?.start(async sha=>{
    if(sha===currentDeploymentSha)return;
    if(appUpdateCheckInFlight){await appUpdateCheckInFlight;if(!sha)return;}
    await checkForAppUpdate();
  });

  let episodeLogFeedback = null;
  let activeEpisodeTrackerId = "";
  let activeEpisodeTrackerSeason = 0;
  const episodeLogBusy = new Set();

  const $ = id => document.getElementById(id);
  const authScreen = $("auth-screen"), authForm = $("auth-form"), authTitle = $("auth-title"), authSub = $("auth-sub"), authNameGroup = $("auth-name-group"), authEmail = $("auth-email"), authPin = $("auth-pin"), authName = $("auth-name"), authSubmit = $("auth-submit"), authToggle = $("auth-toggle"), authMessage = $("auth-message"), maintenanceBanner = $("maintenance-banner"), maintenanceBannerMessage = $("maintenance-banner-message"), maintenanceOwnerAccessButton = $("maintenance-owner-access");
  const navName = $("nav-name"), userPill = $("user-pill"), refreshAppBtn = $("refresh-app"), libraryView = $("library-view"), settingsView = $("settings-view"), profileName = $("profile-name"), profileEmail = $("profile-email"), avatar = $("avatar"), syncDot = $("sync-dot"), syncStatus = $("sync-status"), syncNowBtn = $("sync-now"), changePinBtn = $("change-pin"), newPinInput = $("new-pin"), logoutBtn = $("logout-btn");
  const libraryMaintenance=document.createElement("div");
  libraryMaintenance.id="library-maintenance";libraryMaintenance.className="library-maintenance hidden";
  libraryMaintenance.setAttribute("role","status");libraryMaintenance.setAttribute("aria-live","polite");
  libraryMaintenance.innerHTML='<strong>Under maintenance</strong><p id="library-maintenance-message"></p>';
  document.querySelector(".nav-header").after(libraryMaintenance);
  refreshAppBtn?.addEventListener("click",async()=>{
    if(refreshAppBtn.disabled)return;
    refreshAppBtn.disabled=true;
    refreshAppBtn.setAttribute("aria-busy","true");
    refreshAppBtn.textContent="Refreshing…";
    try{
      await saveBeforeAppRefresh();
    }finally{
      refreshAppBtn.disabled=false;
      refreshAppBtn.removeAttribute("aria-busy");
      refreshAppBtn.textContent="Refresh";
    }
  });
  function renderLibraryMaintenance(){
    const visible=Boolean(currentUser&&currentTab==="library"&&publicMaintenance.enabled);
    libraryMaintenance.classList.toggle("hidden",!visible);
    $("library-maintenance-message").textContent=visible?publicMaintenance.message:"";
  }
  const backgroundReminderStatus=$("background-reminder-status"),enableBackgroundReminders=$("enable-background-reminders"),disableBackgroundReminders=$("disable-background-reminders");
  const reminderActions=document.querySelector(".background-reminder-card .notification-actions");
  if(reminderActions&&!$("test-background-reminder")){const testButton=document.createElement("button");testButton.id="test-background-reminder";testButton.type="button";testButton.className="btn btn-secondary btn-full";testButton.textContent="Send Test Reminder";reminderActions.appendChild(testButton);}
  backgroundReminderStatus?.setAttribute("aria-live","polite");
  const notificationTestSettings=$("notification-test-settings"),notificationTestStatus=$("notification-test-status"),sendPlannedTest=$("send-planned-test");
  const maintenanceAdminSection=document.createElement("section");
  maintenanceAdminSection.id="maintenance-admin-section";maintenanceAdminSection.className="settings-section settings-detail-panel maintenance-admin hidden";maintenanceAdminSection.dataset.settingsPanel="admin";maintenanceAdminSection.dataset.authorized="false";
  maintenanceAdminSection.innerHTML=`
    <button type="button" class="settings-back" data-settings-back>‹ <span>Settings</span></button>
    <h3 class="section-label">Admin</h3>
    <section class="profile-card admin-lock-card" id="admin-lock-card">
      <h4 id="admin-lock-heading">Admin verification</h4>
      <p class="small-note" id="admin-lock-copy">Enter your separate four-digit Admin PIN to access privileged controls.</p>
      <div class="form-group"><label for="admin-pin">Four-digit Admin PIN</label><input id="admin-pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="••••"></div>
      <div class="notification-actions"><button id="admin-unlock" class="btn btn-primary" type="button">Unlock Admin</button><button id="admin-pin-setup" class="btn btn-secondary hidden" type="button">Create Admin PIN</button></div>
      <p id="admin-lock-status" class="small-note" role="status" aria-live="polite"></p>
    </section>
    <div id="admin-console" class="hidden">
      <div class="admin-console-heading"><div><h4>System overview</h4><p class="small-note">Privileged controls · verification expires after 20 minutes</p></div><button id="admin-lock-now" class="btn btn-secondary" type="button">Lock Admin</button></div>
      <div class="admin-stat-grid" id="admin-stat-grid"><div class="admin-stat"><strong id="admin-stat-accounts">—</strong><span>Accounts</span></div><div class="admin-stat"><strong id="admin-stat-titles">—</strong><span>Tracked titles</span></div><div class="admin-stat"><strong id="admin-stat-sessions">—</strong><span>Active sessions</span></div></div>
      <section class="profile-card admin-area"><h4>Account management</h4><p class="small-note">Review registered accounts and revoke their active sign-in sessions.</p><div id="admin-users-list" class="admin-users-list"><p class="small-note">Loading accounts…</p></div></section>
      <section class="profile-card admin-area"><h4>Maintenance mode</h4><p class="small-note">Blocks new sign-ins and account creation. The owner account retains access.</p><div class="maintenance-toggle-row"><div class="maintenance-toggle-copy"><strong>Maintenance mode</strong><span>Public sign-in availability</span></div><input id="maintenance-enabled" class="maintenance-switch" type="checkbox" aria-label="Enable maintenance mode"></div><div class="form-group"><label for="maintenance-message">Message shown on the sign-in screen</label><textarea id="maintenance-message" class="maintenance-message" maxlength="240"></textarea></div><button id="save-maintenance" class="btn btn-secondary btn-full" type="button">Save maintenance settings</button><p id="maintenance-admin-status" class="maintenance-admin-status" aria-live="polite"></p></section>
      <section class="profile-card admin-area"><h4>System health</h4><div class="admin-audit-row"><strong>Cloud API and database</strong><span id="admin-system-health">Checking…</span></div><p class="small-note">A successful dashboard refresh confirms that the protected administration API and database queries are responding.</p></section>
      <section class="profile-card admin-area"><h4>Security</h4><p class="small-note">Change the separate Admin PIN. Existing Admin unlock sessions will be revoked.</p><div class="form-group"><label for="admin-new-pin">New four-digit Admin PIN</label><input id="admin-new-pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="new-password" placeholder="••••"></div><button id="admin-change-pin" class="btn btn-secondary" type="button">Change Admin PIN</button><p id="admin-pin-change-status" class="small-note" role="status"></p></section>
      <section class="profile-card admin-area"><h4>Admin audit log</h4><p class="small-note">Recent privileged actions and security events.</p><div id="admin-audit-list" class="admin-audit-list"><p class="small-note">Loading audit history…</p></div></section>
      <section class="profile-card admin-area"><h4>Changelog</h4><p class="small-note">Detailed change history and deployment results.</p><button id="admin-changelog-button" class="whats-new-button admin-changelog-button" type="button" aria-haspopup="dialog" aria-controls="changelog-dialog"><span><strong>Changelog</strong><small>Pushes, fixes and deployment results</small></span><span class="settings-row-trailing"><span class="settings-row-meta" data-settings-meta="changelog"></span><span class="settings-chevron" aria-hidden="true">›</span></span></button></section>
      <p id="admin-dashboard-status" class="small-note" role="status" aria-live="polite"></p>
    </div>`;
  settingsView.appendChild(maintenanceAdminSection);
  const backupSection=document.createElement("section");
  backupSection.className="sync-box library-backup";
  backupSection.innerHTML=`
    <div class="transfer-actions">
      <button id="choose-library-backup" class="btn btn-primary" type="button" aria-expanded="false" aria-controls="import-options">Import</button>
      <button id="choose-library-export" class="btn btn-secondary" type="button" aria-expanded="false" aria-controls="export-options">Export</button>
    </div>
    <div class="transfer-options hidden" id="import-options">
      <h4>Import from</h4>
      <button type="button" data-accept=".json,.csv,.zip">Auto-detect file <small>JSON, CSV or ZIP</small></button>
      <button type="button" data-accept=".json,.csv,.zip">Watch Tracker <small>JSON backup or CSV</small></button>
      <button type="button" data-accept=".json,.csv,.zip">Trakt <small>JSON, CSV or ZIP</small></button>
      <button type="button" data-accept=".csv,.zip">Letterboxd <small>CSV or ZIP</small></button>
      <button type="button" data-accept=".json,.csv,.zip">Simkl <small>JSON, CSV or ZIP</small></button>
      <button type="button" data-accept=".csv,.zip">IMDb or spreadsheet <small>CSV or ZIP</small></button>
      <p class="small-note">Choose one or more files up to 20 MB in total. A Watch Tracker JSON backup preserves full episode history.</p>
    </div>
    <input id="import-library-backup" type="file" accept="application/json,text/csv,application/zip,.json,.csv,.zip" multiple hidden />
    <div class="transfer-options hidden" id="export-options">
      <h4>Export as</h4>
      <button id="export-library-backup" class="btn btn-secondary btn-full" type="button">Export JSON backup</button><button id="export-library-csv" class="btn btn-secondary btn-full" type="button">Export CSV spreadsheet</button><button id="export-library-ics" class="btn btn-secondary btn-full" type="button">Export release calendar (.ics)</button><button id="export-removed-edits" class="btn btn-secondary btn-full hidden" type="button">Export edits to removed titles</button>
      <p class="small-note">JSON keeps all your data. CSV is a title summary. The calendar includes the next 180 days.</p>
    </div>
    <div id="library-backup-status" role="status" aria-live="polite"></div>`;
  $("settings-data-card").appendChild(backupSection);
  const transferButtons=backupSection.querySelectorAll('[aria-controls]');
  for(const trigger of transferButtons)trigger.addEventListener('click',()=>{
    const open=trigger.getAttribute('aria-expanded')!=='true';
    for(const button of transferButtons){
      button.setAttribute('aria-expanded',String(button===trigger&&open));
      $(button.getAttribute('aria-controls')).classList.toggle('hidden',button!==trigger||!open);
    }
  });
  for(const button of backupSection.querySelectorAll('[data-accept]'))button.addEventListener('click',()=>{
    const input=$("import-library-backup");input.accept=button.dataset.accept;input.click();
  });
  const whatsNewButton=document.createElement("button");
  whatsNewButton.id="whats-new-button";whatsNewButton.type="button";whatsNewButton.className="whats-new-button";
  whatsNewButton.setAttribute("aria-haspopup","dialog");whatsNewButton.setAttribute("aria-controls","whats-new-dialog");
  whatsNewButton.innerHTML='<span><strong>What’s New</strong><small>New features and improvements</small></span><span class="settings-chevron" aria-hidden="true">›</span>';
  $("logout-btn").before(whatsNewButton);
  const whatsNewDialog=document.createElement("dialog");
  whatsNewDialog.id="whats-new-dialog";whatsNewDialog.dataset.blockRefresh="";whatsNewDialog.className="changelog-dialog";whatsNewDialog.setAttribute("aria-labelledby","whats-new-title");
  whatsNewDialog.innerHTML='<header class="changelog-heading"><h2 id="whats-new-title">What’s New</h2><button class="close-btn" id="close-whats-new" type="button" aria-label="Close What’s New" autofocus>&times;</button></header><div class="whats-new-toolbar"><span><strong id="whats-new-total"></strong><small id="whats-new-status" role="status"></small></span><select id="whats-new-month" aria-label="Filter updates by month"></select></div><div class="changelog-body" id="whats-new-body"></div>';
  document.body.appendChild(whatsNewDialog);
  const updateMonth=$("whats-new-month"),updateBody=$("whats-new-body");
  const updateDateFormat=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
  const updateTimeFormat=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"Europe/London"});
  const updateMonthFormat=new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
  const updateCacheKey="watchlog_public_updates_v1";
  const publicUpdates=new Map();
  function mergePublicUpdates(entries,overwrite){
    if(!Array.isArray(entries)||!entries.length)return null;
    const seen=new Set();
    // Validate the whole response before changing the offline copy. A partial
    // feed can add a missing release but cannot prove that we are up to date.
    for(const entry of entries){
      if(!entry||!Number.isSafeInteger(entry.number)||entry.number<1||seen.has(entry.number)||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)||!Number.isFinite(Date.parse(entry.date))||
        new Date(entry.date).toISOString().slice(0,10)!==entry.date||
        (entry.pushedAt&&!Number.isFinite(Date.parse(entry.pushedAt)))||
        !Array.isArray(entry.changes)||!entry.changes.length||
        !entry.changes.every(change=>typeof change==="string"&&change.trim()))return null;
      seen.add(entry.number);
    }
    let changed=false,stale=false;
    for(const entry of entries){
      const previous=publicUpdates.get(entry.number);
      if(previous){
        if(!overwrite)continue;
        if(previous.pushedAt&&!entry.pushedAt){stale=true;continue;}
        if(entry.pushedAt===previous.pushedAt&&entry.date===previous.date&&entry.manual===previous.manual&&
          entry.changes.length===previous.changes.length&&entry.changes.every((text,i)=>text===previous.changes[i]))continue;
      }
      publicUpdates.set(entry.number,entry);
      changed=true;
    }
    return {changed,complete:!stale&&seen.size===publicUpdates.size};
  }
  function restorePublicUpdates(embedded,cached){
    mergePublicUpdates(embedded,false);
    const newest=entries=>Array.isArray(entries)?entries.reduce((max,entry)=>Number.isSafeInteger(entry?.number)?Math.max(max,entry.number):max,0):0;
    // A saved publication feed can be newer than this installed offline shell.
    // Prefer its corrected descriptions/dates, but never overwrite a newer
    // packaged release with an older saved feed.
    mergePublicUpdates(cached,newest(cached)>=newest(embedded));
  }
  function renderPublicUpdates(){
    const entries=[...publicUpdates.values()].sort((a,b)=>b.date.localeCompare(a.date)||b.number-a.number);
    const selected=updateMonth.value,months=new Set(entries.map(entry=>entry.date.slice(0,7)));
    updateMonth.replaceChildren(new Option("All months",""));
    for(const month of [...months].sort().reverse())updateMonth.add(new Option(updateMonthFormat.format(new Date(month+"-01T12:00:00Z")),month));
    if(months.has(selected))updateMonth.value=selected;
    const fragment=document.createDocumentFragment();
    let count=0,lastDay="";
    for(const entry of entries){
      if(!entry.date.startsWith(updateMonth.value))continue;
      if(lastDay!==entry.date){
        lastDay=entry.date;
        const day=document.createElement("h3");day.className="whats-new-day";day.dataset.date=lastDay;
        day.textContent=updateDateFormat.format(new Date(lastDay+"T12:00:00Z"));
        fragment.appendChild(day);
      }
      count++;
      const section=document.createElement("section");section.className="whats-new-entry";section.dataset.run=entry.number;
      const heading=document.createElement("h4");heading.textContent=(entry.manual?"Manual release #":"Update #")+entry.number;
      section.appendChild(heading);
      if(entry.pushedAt&&Number.isFinite(Date.parse(entry.pushedAt))){
        const time=document.createElement("time");time.dateTime=entry.pushedAt;
        time.textContent=updateTimeFormat.format(new Date(entry.pushedAt))+" UK";
        section.appendChild(time);
      }
      for(const change of entry.changes){const description=document.createElement("p");description.textContent=change;section.appendChild(description);}
      fragment.appendChild(section);
    }
    $("whats-new-total").textContent=count===1?"1 update":count+" updates";
    updateBody.replaceChildren(fragment);
    if(!count)updateBody.textContent="No published updates available.";
  }
  let checkingPublication=false,updateFeedTimer=null;
  async function syncPublicUpdates(){
    if(!whatsNewDialog.open||checkingPublication)return;
    const status=$("whats-new-status");
    if(navigator.onLine===false){status.textContent="Offline";return;}
    checkingPublication=true;
    status.textContent="Checking…";
    try{
      const url="https://cryptic011.github.io/Watch-Tracker/assets/whats-new.json?update="+Date.now();
      const result=await fetch(url,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(10000)});
      if(!result.ok)throw Error();
      const merged=mergePublicUpdates(await result.json(),true);
      if(!merged)throw Error();
      status.textContent=navigator.onLine===false?"Offline":merged.complete?"Synced":"Saved copy";
      if(!merged.changed)return;
      try{localStorage.setItem(updateCacheKey,JSON.stringify([...publicUpdates.values()]));}catch(_){}
      if(whatsNewDialog.open){
        const offset=updateBody.scrollTop;
        const anchor=offset>0&&[...updateBody.children].find(el=>el.dataset.run&&el.getBoundingClientRect().bottom>updateBody.getBoundingClientRect().top);
        const top=anchor&&anchor.getBoundingClientRect().top;
        renderPublicUpdates();
        const same=anchor&&updateBody.querySelector('[data-run="'+anchor.dataset.run+'"]');
        updateBody.scrollTop=same?updateBody.scrollTop+same.getBoundingClientRect().top-top:offset;
      }
    }catch(_){status.textContent=navigator.onLine===false?"Offline":publicUpdates.size?"Saved copy":"Sync unavailable";}
    finally{checkingPublication=false;}
  }
  updateMonth.addEventListener("change",()=>{renderPublicUpdates();updateBody.scrollTop=0;});
  whatsNewButton.addEventListener("click",()=>{
    if(!publicUpdates.size){
      let cached=null;
      try{cached=JSON.parse(localStorage.getItem(updateCacheKey));}catch(_){}
      restorePublicUpdates(window.WATCHLOG_BUILD?.whatsNew,cached);
    }
    updateMonth.value="";renderPublicUpdates();updateBody.scrollTop=0;
    whatsNewDialog.showModal();document.documentElement.classList.add("changelog-open");
    void syncPublicUpdates();
    clearInterval(updateFeedTimer);
    updateFeedTimer=setInterval(()=>{if(document.visibilityState==="visible")void syncPublicUpdates();},60000);
  });
  window.addEventListener("online",syncPublicUpdates);
  window.addEventListener("offline",()=>{if(whatsNewDialog.open)$("whats-new-status").textContent="Offline";});
  window.addEventListener("focus",syncPublicUpdates);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void syncPublicUpdates();});
  whatsNewDialog.addEventListener("close",()=>{clearInterval(updateFeedTimer);updateFeedTimer=null;});
  $("close-whats-new").addEventListener("click",()=>whatsNewDialog.close());
  whatsNewDialog.addEventListener("click",event=>{if(event.target===whatsNewDialog)whatsNewDialog.close();});
  whatsNewDialog.addEventListener("close",()=>{document.documentElement.classList.remove("changelog-open");whatsNewButton.focus();});
  const adminChangelogButton=$("admin-changelog-button");
  const buildBadge=document.getElementById("quick-build")?.textContent?.trim()||"";
  const changelogMeta=adminChangelogButton.querySelector('[data-settings-meta="changelog"]');
  if(changelogMeta&&buildBadge)changelogMeta.textContent=buildBadge;
  const canOpenAdminChangelog=()=>Boolean(adminToken&&maintenanceAdminSection.dataset.authorized==="true"&&!maintenanceAdminSection.classList.contains("hidden")&&!$("admin-console").classList.contains("hidden"));
  const changelogDialog=document.createElement("dialog");
  changelogDialog.id="changelog-dialog";changelogDialog.dataset.blockRefresh="";changelogDialog.className="changelog-dialog";changelogDialog.setAttribute("aria-labelledby","changelog-title");
  changelogDialog.innerHTML='<header class="changelog-heading"><h2 id="changelog-title">Changelog</h2><button class="close-btn" id="close-changelog" type="button" aria-label="Close changelog" autofocus>&times;</button></header><div class="changelog-body" id="changelog-body"></div>';
  document.body.appendChild(changelogDialog);
  // Add plain-language notes here when an update ships. Do not list pending fixes.
  const APP_CHANGELOG=[
    {number:144,title:"Library navigation cleanup",date:"2026-09-22",commit:"6d53fec2d9c373556c2fff727e60248c892f393b",changes:["Removed History and Watchlist from the bottom navigation.","Kept Library, Search and Settings as the bottom navigation options.","Retained the underlying library history and upcoming-title functionality so existing data and behavior are not deleted."]},{commit:"f2b07bbf6c593374ffb52856491b232f1f46304e",title:"Reminder backend deployment (PR #1)",date:"2026-09-17",changes:["Added reproducible database setup for background reminders.","Preserved existing subscriptions and configuration.","Deployed and verified the reminder migration."]},
    {push:143,title:"Actions-safe poster and swipe fix",date:"2026-09-15",changes:["Kept official TVMaze poster assets allowed without tripping the production-surface security test.","Kept poster fallbacks and direct artwork loading enabled.","Retained pointer-event fallback so one left swipe goes back in the in-app browser."]},
    {number:9,title:"A new Library layout",date:"2026-09-15",changes:["Browse Films and Series separately from Library.","See upcoming releases above poster grids of released titles.","Open a title for its progress, reminders, episode tracker and editing controls."]},
    {number:8,title:"Settings spacing",date:"2026-09-11",changes:["Separated What’s new from the account card.","Added bottom clearance so the last Settings controls can scroll above the navigation bar."]},
    {number:7,title:"Change log menu",date:"2026-09-11",changes:["Added What’s new above Maintenance in Settings.","Select a commit number to see only the changes in that update."]},
    {number:6,title:"Simpler platform choices",date:"2026-09-11",commit:"8e78b6fab6f31bc916f288cc3325b7d77ebbe6f4",changes:["Combined subscription tiers into one entry per service.","Put subscription services first, followed by free, rental and purchase options."]},
    {number:5,title:"Library maintenance notice",date:"2026-09-11",commit:"bc735627ff016f3dc4da417faeb5f6f52f89ef23",changes:["Added a compact maintenance notice at the top of Library.","The notice shows your maintenance message and disappears when maintenance is off."]},
    {number:4,title:"UK platform matching",date:"2026-09-11",commit:"87d2242a52a2ef5ef6179f601e7ef1c06a68b7a9",changes:["Added UK streaming checks that work without a TMDB token.","Matched IMDb IDs to prevent different shows with the same name being mixed up.","Excluded disc-only offers from streaming results."]},
    {number:3,title:"UK platform selector",date:"2026-09-11",commit:"b1e5bd415ceaad01275bcae780f172d97586673d",changes:["Added UK platform choices at the bottom of Edit.","Kept manual entry for where you previously watched a title.","Show N/A only when a successful check finds no UK providers."]},
    {number:2,title:"Season and episode choices",date:"2026-09-08",commit:"942e01f63b83fc41b1fbf14659db3d0c9a4aef52",changes:["Added season and episode dropdowns when editing shows.","New shows start at zero watched.","Episode choices match the selected season’s released episodes."]},
    {number:1,title:"Progress sync and reminders",date:"2026-09-06",commit:"16e1012bbcf63f77584650566e3b557cf7836cfb",changes:["Improved progress syncing between devices.","Fixed release-time reminders when episode schedules update.","Preserved reminder times when editing a title."]}
  ];
  const currentBuild=window.WATCHLOG_BUILD||{count:0,releaseNumber:null,sha:"",commits:[]};
  const version=document.createElement("div");version.className="changelog-version";
  const historyStatus=document.createElement("p");historyStatus.className="small-note";historyStatus.id="changelog-history-status";historyStatus.setAttribute("role","status");
  $("changelog-body").append(version,historyStatus);
  version.textContent=`${Number.isInteger(currentBuild.runNumber)?"Run #"+currentBuild.runNumber:"App commit"} · ${currentBuild.sha.slice(0,7)}`;
  let APP_CHANGELOG_FULL=window.WATCHLOG_BUILD?.commits||APP_CHANGELOG.filter(entry=>entry.commit);
  const statusBySha=new Map();
  const statusLabels={success:"Verified",failure:"Failed",cancelled:"Cancelled",timed_out:"Timed out",action_required:"Action required",skipped:"Skipped",stale:"Stale",in_progress:"In progress",queued:"Queued"};
  const formatPushStatus=(entry,status)=>{
    const appCommitNumber=Number.isInteger(entry?.appCommit)?entry.appCommit:null;
    const label=statusLabels[status]||status?.replaceAll?.("_"," ")||"Status unavailable";
    return appCommitNumber?"Commit "+appCommitNumber+" · "+label:label;
  };
  const adminPushFormat=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"long",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Europe/London"});
  const renderChangelogEntries=()=>{
    if(!canOpenAdminChangelog())return;
    const body=$("changelog-body");
    const currentEntry=APP_CHANGELOG_FULL.find(entry=>entry.commit===currentBuild.sha);
    const runNumber=currentEntry?.workflowRunNumber??currentBuild.runNumber;
    version.textContent=`${Number.isInteger(runNumber)?"Run #"+runNumber:"App commit"} · ${currentBuild.sha.slice(0,7)}`;
    const expanded=body.querySelector("details.changelog-entry[open]")?.dataset.commitSha;
    body.querySelectorAll("details.changelog-entry").forEach(node=>node.remove());
    const fragment=document.createDocumentFragment();
    for(const entry of APP_CHANGELOG_FULL){
      const details=document.createElement("details");details.className="changelog-entry";details.dataset.commitSha=entry.commit||"";
      const summary=document.createElement("summary");
      summary.textContent=(Number.isInteger(entry.workflowRunNumber)?"Run "+entry.workflowRunNumber+" ("+String(entry.commit||"").slice(0,7)+")":"Run unavailable ("+String(entry.commit||"").slice(0,7)+")")+" · "+(entry.title||"Repository change");
      details.appendChild(summary);
      const status=statusBySha.get(entry.commit)||entry.status||"unknown";
      const statusLine=document.createElement("div");statusLine.className="changelog-status";statusLine.textContent=formatPushStatus(entry,status);
      details.appendChild(statusLine);
      for(const attempt of entry.workflowRuns||[]){const line=document.createElement("div");line.className="changelog-status changelog-attempt";line.textContent=`Workflow run #${attempt.workflowRunNumber??"?"} · attempt ${attempt.workflowRunAttempt??"?"} · ${statusLabels[attempt.status]||attempt.status}`;details.appendChild(line);}
      const pushedAt=entry.workflowRuns?.[0]?.pushedAt;
      const date=document.createElement("div");date.className="changelog-date";
      date.textContent=pushedAt&&Number.isFinite(Date.parse(pushedAt))?adminPushFormat.format(new Date(pushedAt))+" UK":entry.date||"";
      details.appendChild(date);
      const changes=document.createElement("ul");changes.className="changelog-changes";
      for(const change of entry.changes||[entry.title]){const li=document.createElement("li");li.textContent=change;changes.appendChild(li);}
      details.appendChild(changes);
      details.addEventListener("toggle",()=>{if(details.open)for(const other of body.children)if(other!==details&&other.tagName==="DETAILS")other.open=false;});
      details.open=Boolean(expanded&&expanded===entry.commit);
      fragment.appendChild(details);
    }
    body.appendChild(fragment);changelogDialog._entriesRendered=true;
  };
  let pushStatusesInFlight=null;
  let pushStatusesLoadedAt=0;
  const loadPushStatuses=()=>{
    if(pushStatusesInFlight)return pushStatusesInFlight;
    if(pushStatusesLoadedAt&&Date.now()-pushStatusesLoadedAt<60000)return Promise.resolve();
    pushStatusesInFlight=(async()=>{
      const workflowByCommit=new Map();
      // A Cloudflare build may have a shallow checkout containing only its own
      // commit. Keep embedded notes, and restore missing commits from the exact
      // verified Pages workflow rows instead of dropping all historical runs.
      const entries=APP_CHANGELOG_FULL.length?APP_CHANGELOG_FULL:(currentBuild.commits||[]);
      const commitsBySha=new Map(entries.map(entry=>[entry.commit,entry]));
      try{
        const signal=AbortSignal.timeout(10000);
        for(let page=1;page<=10;page++){
          // Browser and other workflows must not displace older Pages deploys.
          const response=await fetch("https://api.github.com/repos/Cryptic011/Watch-Tracker/actions/workflows/pages.yml/runs?branch=main&per_page=100&page="+page,{headers:{Accept:"application/vnd.github+json"},signal});
          if(!response.ok)break;
          const data=await response.json(),rows=data.workflow_runs||[];
          for(const run of rows){
            if(run.head_branch!=="main"||run.path!==".github/workflows/pages.yml")continue;
            if(!commitsBySha.has(run.head_sha)){
              if(!/^[a-f0-9]{40}$/i.test(run.head_sha))continue;
              const message=String(run.head_commit?.message||run.display_title||"Repository change");
              const title=message.split(/\r?\n/)[0].trim()||"Repository change";
              const note=currentBuild.releaseNotes?.[run.head_sha];
              const date=String(run.head_commit?.timestamp||run.created_at||"").slice(0,10);
              const changes=Array.isArray(note?.changes)&&note.changes.length?note.changes:[title];
              commitsBySha.set(run.head_sha,{commit:run.head_sha,title,date,changes});
            }
            const entry={workflowRunNumber:Number.isInteger(run.run_number)?run.run_number:null,workflowRunAttempt:Number.isInteger(run.run_attempt)?run.run_attempt:null,workflowRunId:Number.isInteger(run.id)?run.id:null,pushedAt:run.created_at,status:run.conclusion||run.status||"unknown"};
            const matching=workflowByCommit.get(run.head_sha)||[];
            matching.push(entry);workflowByCommit.set(run.head_sha,matching);
          }
          if(rows.length<100)break;
        }
      }catch(_){/* Keep the packaged history when the API is slow or unavailable. */}
      if(!workflowByCommit.size)return;
      APP_CHANGELOG_FULL=[...commitsBySha.values()].map(entry=>{
        const matching=workflowByCommit.get(entry.commit);
        if(!matching?.length)return entry;
        const key=attempt=>String(attempt.workflowRunId??attempt.workflowRunNumber)+":"+String(attempt.workflowRunAttempt);
        const attempts=new Map((entry.workflowRuns||[]).map(attempt=>[key(attempt),attempt]));
        for(const attempt of matching)attempts.set(key(attempt),attempt);
        const workflowRuns=[...attempts.values()].sort((a,b)=>(b.workflowRunNumber||0)-(a.workflowRunNumber||0)||(b.workflowRunAttempt||0)-(a.workflowRunAttempt||0));
        const latest=workflowRuns[0];
        statusBySha.set(entry.commit,latest.status);
        return {...entry,workflowRuns,workflowRunNumber:latest.workflowRunNumber??entry.workflowRunNumber??null,status:latest.status};
      });
      // GitHub returns runs newest first; interleave restored entries with
      // packaged history without ever displacing the currently installed build.
      const time=entry=>String(entry.workflowRuns?.[0]?.pushedAt||entry.date||"");
      APP_CHANGELOG_FULL.sort((a,b)=>{
        if(a.commit===currentBuild.sha)return -1;
        if(b.commit===currentBuild.sha)return 1;
        return time(b).localeCompare(time(a))||(b.workflowRunNumber||0)-(a.workflowRunNumber||0);
      });
      pushStatusesLoadedAt=Date.now();
      renderChangelogEntries();
    })().finally(()=>{pushStatusesInFlight=null;});
    return pushStatusesInFlight;
  };
  adminChangelogButton.addEventListener('click',()=>{
    if(!canOpenAdminChangelog())return;
    if(!changelogDialog._entriesRendered)renderChangelogEntries();
    changelogDialog.showModal();document.documentElement.classList.add("changelog-open");
    historyStatus.textContent="Checking deployment history…";
    void loadPushStatuses().then(()=>{
      if(!canOpenAdminChangelog())return;
      const successes=new Set();
      for(const entry of APP_CHANGELOG_FULL){
        for(const attempt of entry.workflowRuns||[]){
          if(attempt.status==="success"&&Number.isSafeInteger(attempt.workflowRunNumber))successes.add(attempt.workflowRunNumber);
        }
      }
      const verified=successes.size;
      historyStatus.textContent=verified?`${verified} successful deployments in history.`:"No verified deployment results are currently available.";
    });
  });
  $("close-changelog").addEventListener('click',()=>changelogDialog.close());
  changelogDialog.addEventListener("click",event=>{if(event.target===changelogDialog)changelogDialog.close();});
  changelogDialog.addEventListener("close",()=>{document.documentElement.classList.remove("changelog-open");if(canOpenAdminChangelog())adminChangelogButton.focus();});
  function closeRestrictedChangelog(){
    if(changelogDialog.open)changelogDialog.close();
    $("changelog-body").querySelectorAll("details.changelog-entry").forEach(node=>node.remove());
    historyStatus.textContent="";changelogDialog._entriesRendered=false;
  }
  const maintenanceEnabled=$("maintenance-enabled"),maintenanceMessage=$("maintenance-message"),saveMaintenance=$("save-maintenance"),maintenanceAdminStatus=$("maintenance-admin-status");
  const mediaList = $("media-list"), emptyState = $("empty-state"), sortMode = $("sort-mode"), modal = $("modal"), closeModal = $("close-modal"), mediaForm = $("media-form"), deleteBtn = $("delete-btn"), saveBtn = $("save-btn"), typeSelect = $("type"), seriesSection = $("series-section"), progressVerifyNote = $("progress-verify-note"), airingSection = $("airing-section"), airingNote = $("airing-note"), upcomingSection = $("upcoming-section"), seasonVerifyNote = $("season-verify-note"), filmSection = $("film-section"), filmVerifyNote = $("film-verify-note"), filmReleaseDate = $("film-release-date"), filmReleaseSource = $("film-release-source"), titleInput = $("title"), suggestList = $("suggest-list");
  const duplicateWarning=document.createElement("div");
  duplicateWarning.id="duplicate-warning";duplicateWarning.className="duplicate-warning hidden";duplicateWarning.setAttribute("role","alert");duplicateWarning.innerHTML='<span id="duplicate-warning-text"></span><button id="open-duplicate" type="button">Open existing</button>';
  mediaForm.querySelector(".form-row").before(duplicateWarning);
  const duplicateWarningText=$("duplicate-warning-text"),openDuplicateBtn=$("open-duplicate");
  const appToast=document.createElement("div");appToast.id="app-toast";appToast.className="app-toast";appToast.setAttribute("role","status");appToast.setAttribute("aria-live","polite");document.body.appendChild(appToast);
  let appToastTimer=null,duplicateWarningItemId="";
  const episodeTrackerModal=document.createElement("div");
  episodeTrackerModal.id="episode-tracker-modal";episodeTrackerModal.className="episode-tracker-overlay hidden";
  episodeTrackerModal.innerHTML='<section class="episode-tracker-sheet" role="dialog" aria-modal="true" aria-labelledby="episode-tracker-title"><header class="episode-tracker-header"><div><span class="episode-tracker-kicker">Episode Tracker</span><h2 id="episode-tracker-title"></h2></div><button id="close-episode-tracker" class="episode-tracker-close" type="button" aria-label="Close episode tracker">&times;</button></header><div class="episode-tracker-progress"><span>Latest watched</span><strong id="episode-tracker-progress"></strong><small id="episode-tracker-release"></small></div><div class="episode-tracker-season-row"><label class="episode-tracker-season-field"><span>Season</span><select id="episode-tracker-season" class="episode-tracker-season-select" aria-label="Choose season"></select></label><strong id="episode-tracker-season-summary" class="episode-tracker-season-summary"></strong></div><button id="episode-watch-next" type="button" class="episode-watch-next" hidden>Watch next</button><div id="episode-tracker-grid" class="episode-tracker-grid" aria-label="Released episodes"></div><p class="episode-tracker-help">Marking an episode watched also marks earlier released episodes in that season only. Tap a watched episode to unmark just that episode. Changes save automatically.</p><div id="episode-tracker-last" class="episode-tracker-last" aria-live="polite"></div><button id="episode-tracker-edit" class="episode-tracker-edit" type="button">✎ Edit show details</button></section>';
  document.body.appendChild(episodeTrackerModal);
  const episodeTrackerTitle=$("episode-tracker-title"),episodeTrackerProgress=$("episode-tracker-progress"),episodeTrackerRelease=$("episode-tracker-release"),episodeTrackerSeason=$("episode-tracker-season"),episodeTrackerSeasonSummary=$("episode-tracker-season-summary"),episodeTrackerGrid=$("episode-tracker-grid"),episodeTrackerLast=$("episode-tracker-last"),episodeTrackerEdit=$("episode-tracker-edit"),closeEpisodeTracker=$("close-episode-tracker");
  const pillBtns = document.querySelectorAll(".pill-btn");
  const markEditorUserChange=event=>{if(event.isTrusted){editorApplyRevision++;editorVerification=null;}};
  const ukPlatformGroup=document.createElement("div");
  ukPlatformGroup.className="form-group";
  ukPlatformGroup.innerHTML='<label for="uk-platform">UK availability</label><select id="uk-platform" aria-describedby="uk-platform-note"><option value="">Choose a title first</option></select><p id="uk-platform-note" class="small-note" role="status"></p><a id="uk-platform-link" class="small-note" target="_blank" rel="noopener noreferrer">Check on JustWatch UK</a>';
  function isCinemaViewing(item){
    return item.type==="Film"&&/^(cinema|theatre|theater)$/i.test(String(item.platform||"").trim());
  }
  const watchedPlatformGroup=$("platform").closest(".form-group");
  watchedPlatformGroup.before(ukPlatformGroup);
  watchedPlatformGroup.querySelector("label").textContent="Where you watched";
  $("platform").placeholder="Choose above or enter a previous platform";
  const ukPlatform=$("uk-platform"),ukPlatformNote=$("uk-platform-note"),ukPlatformLink=$("uk-platform-link");
  let ukAvailabilityRevision=0,ukAvailabilityController=null,selectedUKPlatform="";
  ukPlatform.addEventListener("change",()=>{
    if(!ukPlatform.value)return;
    selectedUKPlatform=String(ukPlatform.value).trim();
    $("platform").value=selectedUKPlatform;
    $("platform").dispatchEvent(new Event("input",{bubbles:true}));
  });
  function resetUKAvailability(){
    ukAvailabilityRevision++;ukAvailabilityController?.abort();ukAvailabilityController=null;
    ukPlatform.innerHTML='<option value="">Choose a title first</option>';ukPlatform.disabled=true;
    ukPlatformNote.textContent="Choose from UK availability, or enter where you watched it below.";
    ukPlatformLink.href="https://www.justwatch.com/uk/search?q="+encodeURIComponent($("title").value.trim());
    selectedUKPlatform="";
  }
  function ukServiceChoices(providers){
    const services=new Map();
    for(const provider of providers||[]){
      const raw=String(provider.name||"").trim();if(!raw)continue;
      let name=raw;
      if(/^paramount\s*(plus|\+)/i.test(raw))name="Paramount+";
      else if(/^(amazon\s+)?prime\s+video\b|^amazon video$/i.test(raw))name="Prime Video";
      else if(/^netflix\b/i.test(raw))name="Netflix";
      else if(/^itvx\b/i.test(raw))name="ITVX";
      else if(/^disney\s*(plus|\+)/i.test(raw))name="Disney+";
      else if(/^apple tv(?:\b|\+)/i.test(raw))name="Apple TV";
      else if(/^now(?: tv)?(?: cinema| entertainment)?$/i.test(raw))name="NOW";
      else name=raw.replace(/\s+(?:Amazon|Apple TV|Roku)\s+Channel$/i,"").replace(/\s+(?:Premium|Basic|Standard)(?: with Ads)?$|\s+with Ads$/i,"").trim();
      const types=Array.isArray(provider.types)?provider.types:[];
      const rank=types.includes("Subscription")?0:types.some(t=>t==="Free"||t==="With adverts")?1:types.includes("Rent")?2:3;
      const channel=/\bchannel\b/i.test(raw)?1:0;
      const existing=services.get(name.toLowerCase());
      if(!existing||rank<existing.rank||(rank===existing.rank&&channel<existing.channel))services.set(name.toLowerCase(),{name,rank,channel});
    }
    return [...services.values()].sort((a,b)=>a.rank-b.rank||a.channel-b.channel||a.name.localeCompare(b.name,"en-GB"));
  }
  async function loadUKAvailability(){
    resetUKAvailability();
    const title=$("title").value.trim();if(!title)return;
    const revision=ukAvailabilityRevision,controller=new AbortController();ukAvailabilityController=controller;
    const selected={title,type:$("type").value,imdbId:$("imdb-id").value,year:$("release-year").value};
    const cinema=globalThis.ukCinemaRelease?.(selected);
    const cinemaLabel=cinema?"UK cinema release "+cinema.date.split("-").reverse().join("/"):"";
    if(cinema){
      ukPlatform.innerHTML='<option value="">Select where you watched it</option>';
      const option=document.createElement("option");
      option.value="Cinema";option.textContent="Cinema · "+cinemaLabel;ukPlatform.appendChild(option);
      ukPlatform.disabled=false;
      if($("platform").value==="Cinema")ukPlatform.value=selectedUKPlatform="Cinema";
      ukPlatformNote.textContent=cinemaLabel+". Checking streaming services…";
    }else{
      ukPlatform.innerHTML='<option value="">Checking UK availability…</option>';
      ukPlatformNote.textContent="Checking subscription, free, rental and purchase options…";
    }
    try{
      const result=await pinApi("uk_availability",selected,cloudSessionToken,"",controller.signal);
      if(revision!==ukAvailabilityRevision)return;
      if(!cinema)ukPlatform.innerHTML='<option value="">Select where you watched it</option>';
      if(result.state==="available"){
        for(const row of ukServiceChoices(result.providers)){
          const option=document.createElement("option");option.value=row.name;option.textContent=row.name;ukPlatform.appendChild(option);
        }
        ukPlatform.disabled=false;ukPlatformNote.textContent="Subscription services first. Availability and included seasons vary by service. Source: JustWatch"+(result.source==="JustWatch"?".":" via TMDB.");
        const savedPlatform=normalizeTitle($("platform").value||"");
        const matching=[...ukPlatform.options].find(option=>normalizeTitle(option.value)===savedPlatform);
        if(matching){ukPlatform.value=matching.value;selectedUKPlatform=matching.value;}
      }else if(cinema){
        ukPlatformNote.textContent=cinemaLabel+(result.state==="none"?". No UK streaming services listed yet.":". Streaming availability unconfirmed.");
      }else if(result.state==="none"){
        const option=document.createElement("option");option.value="N/A";option.textContent="N/A — No UK providers found";ukPlatform.appendChild(option);
        ukPlatform.disabled=false;ukPlatformNote.textContent="N/A — No current UK streaming providers found. You can keep a previous platform below.";
      }else{
        ukPlatform.innerHTML='<option value="">UK availability not confirmed</option>';
        ukPlatformNote.textContent="The exact title could not be matched. Choose its IMDb search result or check JustWatch UK below.";
      }
      if(result.link&&/^https:\/\/www\.justwatch\.com\/uk\//.test(result.link)){ukPlatformLink.href=result.link;ukPlatformLink.textContent="View this title on JustWatch UK";}
      else if(result.link&&/^https:\/\/www\.themoviedb\.org\//.test(result.link)){ukPlatformLink.href=result.link;ukPlatformLink.textContent="View JustWatch availability via TMDB";}
      else ukPlatformLink.textContent="Check on JustWatch UK";
    }catch(error){
      if(revision!==ukAvailabilityRevision||controller.signal.aborted)return;
      if(cinema){ukPlatformNote.textContent=cinemaLabel+". Streaming availability unconfirmed.";return;}
      ukPlatform.innerHTML='<option value="">UK availability unavailable</option>';
      ukPlatformNote.textContent="Could not check UK availability. Use JustWatch UK or enter your platform below.";
    }
  }
  mediaForm.addEventListener("input",markEditorUserChange);
  mediaForm.addEventListener("change",markEditorUserChange);

  function nowISO(){return new Date().toISOString();}
  const DEVICE_TIME_ZONE="UTC"; // All app clocks use GMT year-round.
  const USER_LOCALE=(()=>{
    const candidates=[...((Array.isArray(navigator.languages)&&navigator.languages)||[]),navigator.language].filter(Boolean);
    let locale="en-GB";
    for(const candidate of candidates){try{new Intl.DateTimeFormat(candidate);locale=candidate;break;}catch(_){}}
    return locale;
  })();
  document.documentElement.lang=USER_LOCALE;
  const LOCAL_DATE_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",day:"2-digit",month:"2-digit",year:"numeric"});
  const LOCAL_DATE_TIME_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});
  const LOCAL_WEEKDAY_DATE_FORMATTER=new Intl.DateTimeFormat(USER_LOCALE,{timeZone:"UTC",weekday:"short",day:"2-digit",month:"2-digit",year:"numeric"});
  function validLocalDate(year,month,day,hour=12,minute=0){
    const d=new Date(Date.UTC(year,month-1,day,hour,minute));
    return d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day&&d.getUTCHours()===hour&&d.getUTCMinutes()===minute?d:null;
  }
  function localISODate(value=new Date()){
    const d=value instanceof Date?value:new Date(value);
    if(Number.isNaN(d.getTime()))return"";
    const p=n=>String(n).padStart(2,"0");
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth()+1)}-${p(d.getUTCDate())}`;
  }
  function dateFromLocalValue(value){
    if(value instanceof Date)return Number.isNaN(value.getTime())?null:new Date(value.getTime());
    const text=String(value||"").trim();
    if(!text)return null;
    let match=text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(match)return validLocalDate(Number(match[1]),Number(match[2]),Number(match[3]));
    match=text.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/);
    if(match){
      const months={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
      const month=months[match[2].slice(0,3).toLowerCase()];
      if(month)return validLocalDate(Number(match[3]),month,Number(match[1]));
    }
    const parsed=new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(text)?text+'Z':text);
    return Number.isNaN(parsed.getTime())?null:parsed;
  }
  function formatLocalDate(value){const d=dateFromLocalValue(value);return d?LOCAL_DATE_FORMATTER.format(d):String(value||"");}
  function formatLocalDateTime(value){const d=dateFromLocalValue(value);return d?LOCAL_DATE_TIME_FORMATTER.format(d):String(value||"");}
  function formatLocalWeekdayDate(value){const d=dateFromLocalValue(value);return d?LOCAL_WEEKDAY_DATE_FORMATTER.format(d):String(value||"");}
  function localDatePattern(){
    const sample=new Date(2001,10,22,13,45);
    return LOCAL_DATE_FORMATTER.formatToParts(sample).map(part=>{
      if(part.type==="day")return"DD";
      if(part.type==="month")return"MM";
      if(part.type==="year")return"YYYY";
      return part.value;
    }).join("");
  }
  const LOCAL_DATE_PLACEHOLDER=localDatePattern();
  const LOCAL_DATE_TIME_PLACEHOLDER=LOCAL_DATE_PLACEHOLDER+", "+(LOCAL_DATE_TIME_FORMATTER.resolvedOptions().hour12?"HH:MM AM/PM":"HH:MM");
  function installLocalizedDateControl(input){
    if(!input||input.dataset.localizedDate==="true")return;
    input.dataset.localizedDate="true";
    input.lang=USER_LOCALE;
    input.classList.add("localized-native-date");
    const shell=document.createElement("div");
    shell.className="localized-date-shell";
    input.parentNode.insertBefore(shell,input);
    shell.appendChild(input);
    const overlay=document.createElement("span");
    overlay.className="localized-date-overlay";
    overlay.setAttribute("aria-hidden","true");
    shell.appendChild(overlay);
    const sync=()=>{
      const hasValue=Boolean(input.value);
      overlay.textContent=hasValue?(input.type==="date"?formatLocalDate(input.value):formatLocalDateTime(input.value)):(input.type==="date"?LOCAL_DATE_PLACEHOLDER:LOCAL_DATE_TIME_PLACEHOLDER);
      overlay.classList.toggle("empty",!hasValue);
    };
    input.addEventListener("input",sync);
    input.addEventListener("change",sync);
    const descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value");
    if(descriptor?.get&&descriptor?.set){
      try{Object.defineProperty(input,"value",{configurable:true,get(){return descriptor.get.call(this);},set(value){descriptor.set.call(this,value);sync();}});}catch(_){}
    }
    input.refreshLocalizedDate=sync;
    sync();
  }
  function syncLocalizedDateControls(){document.querySelectorAll('input[type="date"],input[type="datetime-local"]').forEach(input=>{if(input.dataset.localizedDate==="true")input.refreshLocalizedDate?.();else installLocalizedDateControl(input);});}
  syncLocalizedDateControls();
  function esc(v){return String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));}
  function showMessage(text,type="error"){authMessage.textContent=text;authMessage.className=`message ${type}`;}
  function hideMessage(){authMessage.textContent="";authMessage.className="message hidden";}
  function showAppToast(text,type="success",duration=4200,undo=null){
    const owner=document.querySelector('.gallery-detail[open]')||document.body;
    if(appToast.parentElement!==owner)owner.append(appToast);
    clearTimeout(appToastTimer);appToast.textContent=text;appToast.className=`app-toast ${type}`;
    if(undo){
      const button=document.createElement("button");button.type="button";button.textContent="Undo";
      button.addEventListener('click',async()=>{button.disabled=true;try{await undo();}catch(error){showAppToast(error.message||"Could not undo. Please try again.","warn");}});
      appToast.appendChild(button);
    }
    requestAnimationFrame(()=>appToast.classList.add("show"));
    appToastTimer=setTimeout(()=>appToast.classList.remove("show"),duration);
  }
  function hideDuplicateWarning(){duplicateWarningItemId="";duplicateWarning.classList.add("hidden");duplicateWarningText.textContent="";}
  function showDuplicateWarning(item){
    if(!item)return hideDuplicateWarning();
    duplicateWarningItemId=String(item.id||"");
    duplicateWarningText.textContent=`“${item.title}” is already tracked.`;
    duplicateWarning.classList.remove("hidden");
  }
  function refreshEditorDuplicateWarning(){
    const duplicate=findTrackedDuplicate({title:titleInput.value.trim(),type:typeSelect.value,imdbId:$("imdb-id").value,tvmazeShowId:$("tvmaze-id").value,releaseYear:$("release-year").value,filmReleaseDate:filmReleaseDate.value},mediaItems,$("item-id").value);
    if(duplicate)showDuplicateWarning(duplicate);else hideDuplicateWarning();
    return duplicate;
  }
  openDuplicateBtn.addEventListener('click',()=>{const id=duplicateWarningItemId;hideDuplicateWarning();if(id){closeEditor();openMediaRow(id);}});
  function uuid(){return crypto.randomUUID?crypto.randomUUID():`item_${Date.now()}_${Math.random().toString(36).slice(2)}`;}
  function toMillis(v){const n=new Date(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(v)?v+'Z':v||0).getTime();return Number.isFinite(n)?n:0;}
  function isEmail(v){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v||"").trim());}
  function normalizeEmail(v){return String(v||"").trim().toLowerCase();}
  function validPin(v){return /^\d{4}$/.test(String(v||""));}
  function safeReadJSON(key,fallback){try{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw);}catch(e){console.warn(`Could not read ${key}`,e);return fallback;}}
  function safeWriteJSON(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch(e){console.error(`Could not write ${key}`,e);return false;}}
  const APPEARANCE_KEY="watched_logger_appearance";
  const appearanceQuery=window.matchMedia("(prefers-color-scheme: dark)");
  function savedAppearance(){const value=safeReadJSON(APPEARANCE_KEY,"system");return ["system","light","dark"].includes(value)?value:"system";}
  function applyAppearance(mode=savedAppearance()){
    const resolved=mode==="system"?(appearanceQuery.matches?"dark":"light"):mode;
    document.documentElement.dataset.theme=resolved;
    const control=document.getElementById("appearance-mode");if(control)control.value=mode;
    const themeMeta=document.querySelector('meta[name="theme-color"]');if(themeMeta)themeMeta.content=resolved==="dark"?"#0c0d12":"#f3f5fa";
    const statusMeta=document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');if(statusMeta)statusMeta.content="black-translucent";
  }
  appearanceQuery.addEventListener?.("change",()=>{if(savedAppearance()==="system")applyAppearance("system");});
  // Keep focus on the active Settings page.
  function showSettingsCategory(category,{focus=false}={}){
    const home=$("settings-home");
    const panels=[...document.querySelectorAll("#settings-view [data-settings-panel]")];
    const selected=panels.find(panel=>panel.dataset.settingsPanel===category);
    if(!selected)return;
    if(typeof saveNavigationPosition==="function")saveNavigationPosition();
    if(category==="admin"&&selected.dataset.authorized!=="true")return;
    home?.classList.add("hidden");
    panels.forEach(panel=>panel.classList.toggle("hidden",panel!==selected));
    if(focus){
      const title=selected.querySelector(".section-label");
      if(title){title.tabIndex=-1;title.focus({preventScroll:true});}
    }
    if(category==="account"){
      try{renderWatchStatistics();}catch(error){console.warn('Watch statistics unavailable',error);}
    }
    if(category==="security")void window.refreshAccountPasskeys?.();
    if(category==="sync")void window.refreshStorageDiagnostics?.();
    if(typeof recordAppNavigation==="function")recordAppNavigation();
    window.scrollTo?.({top:0,behavior:"auto"});
  }
  function showSettingsMenu(){
    if(typeof saveNavigationPosition==="function")saveNavigationPosition();
    document.querySelectorAll("#settings-view [data-settings-panel]").forEach(panel=>panel.classList.add("hidden"));
    $("settings-home")?.classList.remove("hidden");
    if(typeof recordAppNavigation==="function")recordAppNavigation();
    window.scrollTo?.({top:0,behavior:"auto"});
  }
  document.querySelectorAll("#settings-view [data-settings-open]").forEach(button=>button.addEventListener("click",()=>showSettingsCategory(button.dataset.settingsOpen,{focus:true})));
  document.querySelectorAll("#settings-view [data-settings-back]").forEach(button=>button.addEventListener("click",()=>{
    const category=button.closest("[data-settings-panel]")?.dataset.settingsPanel;
    showSettingsMenu();
    document.querySelector(`#settings-view [data-settings-open="${category}"]`)?.focus({preventScroll:true});
  }));

  async function sha256(value){const bytes=new TextEncoder().encode(String(value));const digest=await crypto.subtle.digest("SHA-256",bytes);return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");}
