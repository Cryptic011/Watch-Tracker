/* Hash URLs work on GitHub Pages and in the installed offline app. */

/* Morph the existing primary navigation into a compact active-tab dock. */
function initMorphingNav(dockEl){
  if(!dockEl||typeof window==='undefined'||typeof document==='undefined')return;
  let lastY=Math.max(0,window.scrollY||0),ticking=false;
  const threshold=12;
  const setCollapsed=collapsed=>dockEl.classList.toggle('is-collapsed',collapsed);
  window.addEventListener('scroll',()=>{
    if(ticking)return;
    ticking=true;
    requestAnimationFrame(()=>{
      const currentY=Math.max(0,window.scrollY||0),delta=currentY-lastY;
      if(currentY<40)setCollapsed(false);
      else if(delta>threshold)setCollapsed(true);
      else if(delta< -threshold)setCollapsed(false);
      lastY=currentY;
      ticking=false;
    });
  },{passive:true});
  dockEl.addEventListener('click',event=>{
    if(!dockEl.classList.contains('is-collapsed'))return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setCollapsed(false);
  },true);
}

let navigationApplying=false,navigationReady=false,navigationAccount='',navigationRestore=0;
function currentAppPage(knownScroll){
  const dialog=document.querySelector('.gallery-detail[open]');
  const panel=[...document.querySelectorAll('#settings-view [data-settings-panel]')].find(node=>!node.classList.contains('hidden'));
  return {schedule:typeof selectedScheduleView==='string'?selectedScheduleView:'',calendarRange:typeof selectedCalendarRange==='string'?selectedCalendarRange:'upcoming',searchText:typeof discoveryInput!=='undefined'?discoveryInput.value.trim():'',searchFormat:typeof discoveryFilter!=='undefined'?discoveryFilter:'All',tab:typeof libraryOnlyPage!=="undefined"&&libraryOnlyPage&&currentTab==="library"?"collection":typeof calendarOnlyPage!=="undefined"&&calendarOnlyPage&&currentTab==="library"?(selectedScheduleView==='recurring'?'recurring':'calendar'):currentTab,category:libraryOnlyPage&&currentTab==='library'?(window.WatchLogGallery?.getCategory?.()||''):'',savedShows,scope:typeof libraryScope==='string'?libraryScope:'',settings:panel?.dataset.settingsPanel||'',title:dialog?.dataset.item||'',query:searchQuery,filter:activeFilter,sort:activeSort,scroll:knownScroll??(currentTab==="search"?($("search-sheet-results").scrollTop||0):(window.scrollY||0)),dialogScroll:dialog?.scrollTop||0};
}
function appPageHash(page){
  let path=page.title?'title/'+encodeURIComponent(page.title):page.tab==='settings'?'settings'+(page.settings?'/'+page.settings:''):page.tab==='search'?'search':page.tab==='recurring'?'recurring':page.tab==='calendar'?'calendar':page.tab==='collection'?'collection'+(page.category?'/'+(page.category==='All'?'all':page.category==='Film'?'movies':'series'):''):'library'+(page.schedule?'/'+page.schedule:page.category?'/'+(page.category==='All'?'all':page.category==='Film'?'movies':'series'):'');
  if(!page.title&&page.tab==='collection'&&page.category==='Series'&&page.savedShows)path+='/saved';
  const query=new URLSearchParams();
  if(page.scope)query.set('collection',page.scope);
  if(page.tab==='search'){if(page.searchText)query.set('q',page.searchText);if(page.searchFormat&&page.searchFormat!=='All')query.set('format',page.searchFormat);}else if(page.query)query.set('q',page.query);
  if(page.filter&&(page.filter!=='All'||page.tab==='collection'))query.set('filter',page.filter);
  if(page.sort&&page.sort!=='current')query.set('sort',page.sort);
  return '#/'+path+(query.size?'?'+query:'');
}
function parseAppHash(hash){
  const [path,query='']=String(hash||'#/library').replace(/^#\/?/,'').split('?'),parts=path.split('/'),params=new URLSearchParams(query);
  const page={tab:'library',category:'',schedule:'',calendarRange:'upcoming',settings:'',title:'',scope:params.get('collection')||'',query:params.get('q')||'',filter:['All','Recent','Planned','Watching','Watched','Paused','Dropped'].includes(params.get('filter'))?params.get('filter'):'All',sort:['current','recent','release','title','platform','watched','shows','latest','lastViewed','completion'].includes(params.get('sort'))?params.get('sort'):'',scroll:0,dialogScroll:0};
  if(parts[0]==='settings'){page.tab='settings';page.settings=['general','reminders','account','security','sync','data','maintenance'].includes(parts[1])?parts[1]:'';}
  else if(parts[0]==='calendar'||parts[0]==='recurring'){page.tab=parts[0];}
  else if(parts[0]==='collection'){page.tab='collection';if(!params.has('filter'))page.filter='Recent';if(['movies','series','all'].includes(parts[1]))page.category=parts[1]==='all'?'All':parts[1]==='movies'?'Film':'Series';}
  else if(parts[0]==='search'){page.tab='search';page.searchText=params.get('q')||'';page.query='';page.searchFormat=['Film','Series'].includes(params.get('format'))?params.get('format'):'All';}
  else if(parts[0]==='title'){try{page.title=decodeURIComponent(parts.slice(1).join('/'));}catch(_){}}
  else if(['recurring','calendar'].includes(parts[1])){page.schedule=parts[1];page.tab=parts[1];}
  else if(['movies','series','all'].includes(parts[1]))page.category=parts[1]==='all'?'All':parts[1]==='movies'?'Film':'Series';
  if(page.tab==='library'&&(page.category||page.title)){page.tab='collection';page.category||='Series';if(!params.has('filter'))page.filter='Recent';}
  if(page.tab==='collection'&&page.category==='Series'&&parts[2]==='saved')page.savedShows=true;
  return page;
}
function saveNavigationPosition(){
  if(!navigationReady||navigationApplying||!currentUser)return;
  const state=history.state;
  if(state?.page?.title&&!document.querySelector('.gallery-detail[open]'))return;
  if(state?.watchlog&&state.owner===String(currentUser.id)){
    const page=currentAppPage();
    if(state.page?.scroll===page.scroll&&state.page?.dialogScroll===page.dialogScroll&&appPageHash(state.page)===appPageHash(page))return;
    history.replaceState({...state,page},'',window.location.href);
  }
}
function recordAppNavigation(replace=false,knownScroll){
  if(!navigationReady||navigationApplying||!currentUser)return;
  const page=currentAppPage(knownScroll),hash=appPageHash(page),previous=history.state;
  if(replace||hash===window.location.hash){history.replaceState({...previous,watchlog:true,owner:String(currentUser.id),page},'',hash);return;}
  history.pushState({watchlog:true,owner:String(currentUser.id),depth:(previous?.depth||0)+1,page,parent:previous?.page||null},'',hash);
}
function applyAppPage(page){
  if(!currentUser)return;
  navigationApplying=true;const revision=++navigationRestore,previousSchedule=typeof selectedScheduleView==='string'?selectedScheduleView:'';
  try{
    if(page.tab==='library'&&page.category)page={...page,tab:'collection'};
    document.querySelector('.gallery-detail[open]')?.close();
    libraryScope=page.scope||'';activeFilter=page.filter||'All';activeSort=page.sort||(typeof savedSortMode==='function'?savedSortMode():'current');searchQuery=page.query||'';sortMode.value=activeSort;
    pillBtns.forEach(button=>button.classList.toggle('active',button.dataset.filter===activeFilter));
    selectedScheduleView='';
    selectedCalendarRange='upcoming';
    if(page.tab==='collection'){
      savedShows=page.category==='Series'&&page.savedShows===true;
      window.WatchLogGallery?.setCategory?.(page.category||'');
    }
    if(page.tab==='search'){const text=page.searchText||'';if(discoveryQuery!==text){pauseTitleSearch();$('search-sheet-results').scrollTop=0;discoveryRows=[];discoveryQuery=text;}discoveryInput.value=text;discoveryFilter=page.searchFormat||'All';}
    switchTab(page.tab||'library');
    if(page.tab==='settings'&&page.settings)showSettingsCategory(page.settings);
    if(page.title){
      if(!window.WatchLogGallery?.open?.(page.title)){showAppToast('This title is no longer in your Library.','warn');page.title='';}
    }
    requestAnimationFrame(()=>{
      if(revision!==navigationRestore)return;
      if(page.tab==='search'){if(page.scroll)$('search-sheet-results').scrollTop=page.scroll;}
      else window.scrollTo?.({top:Number(page.scroll)||0,behavior:'auto'});
      const dialog=document.querySelector('.gallery-detail[open]');if(dialog)dialog.scrollTop=Number(page.dialogScroll)||0;
      if(previousSchedule&&!selectedScheduleView&&page.tab==='library'&&!page.category&&!page.title)document.querySelector('[data-home-section="'+previousSchedule+'"]>summary')?.focus({preventScroll:true});
    });
  }finally{navigationApplying=false;}
}
function goToTabHome(tab,category='',savedShows=false){
  if(!['library','calendar','recurring','collection','search','settings'].includes(tab))tab='library';
  saveNavigationPosition();
  if(tab==='search'&&typeof resetTitleSearch==='function')resetTitleSearch();
  applyAppPage({tab,category:tab==='collection'?category:'',savedShows,schedule:'',calendarRange:'upcoming',settings:'',title:'',scope:'',query:'',filter:tab==='collection'?'Recent':'All',searchText:'',searchFormat:'All',scroll:0,dialogScroll:0});
  // The destination is always at the top. Avoid forcing layout mid-transition.
  recordAppNavigation(false,0);
}
function initAppNavigation(){
  if(!currentUser||!window.location||typeof history==='undefined')return;
  const account=String(currentUser.id);if(navigationReady&&navigationAccount===account)return;
  navigationAccount=account;navigationReady=true;
  if(typeof setupViewer==='function')setupViewer();
  const saved=history.state?.watchlog&&history.state.owner===account?history.state.page:null;
  const notificationUrl=new URL(window.location.href),notificationOwner=notificationUrl.searchParams.get('reminderAccount');
  const page=notificationOwner?parseAppHash(window.location.hash):saved||parseAppHash(window.location.hash);
  if(!notificationOwner&&!saved&&!window.location.hash&&typeof viewerPrefs!=='undefined'&&PRIMARY_TAB_ORDER.includes(viewerPrefs.start)){
    page.tab=viewerPrefs.start;
    if(page.tab==='collection'){page.category='Series';page.filter='Recent';}
  }
  if(notificationOwner){
    if(notificationOwner!==account){page.title='';page.tab='collection';page.category='Series';page.filter='Recent';showAppToast('This reminder belongs to another account. Sign in to that account to view it.','warn');}
    notificationUrl.searchParams.delete('reminderAccount');history.replaceState(history.state,'',notificationUrl.href);
  }
  applyAppPage(page);
  history.replaceState({watchlog:true,owner:account,depth:0,page:currentAppPage()},'',appPageHash(currentAppPage()));
}
function appNavigationBack(capture=true){
  if(!navigationReady||navigationApplying)return false;
  if(history.state?.watchlog&&history.state.depth>0){if(capture)saveNavigationPosition();history.back();return true;}
  return false;
}
function beginTitleNavigation(){saveNavigationPosition();const previous=navigationApplying;navigationApplying=true;return previous;}
function endTitleNavigation(previous){navigationApplying=previous;recordAppNavigation();}
window.WatchLogNavigation={
  back:appNavigationBack,beforeTitle:saveNavigationPosition,titleOpened:recordAppNavigation,
  titleClosed(){
    if(navigationApplying||!navigationReady||document.querySelector('.gallery-detail[open]')||!window.location.hash.startsWith('#/title/'))return;
    if(appNavigationBack(false))return;
    const page={...currentAppPage(),title:''};applyAppPage(page);
    history.replaceState({watchlog:true,owner:String(currentUser?.id||''),depth:0,page},'',appPageHash(page));
  }
};
if(typeof window.addEventListener==='function'){
  window.addEventListener('popstate',event=>{
    if(!navigationReady||!currentUser)return;
    if(event.state?.watchlog&&event.state.owner===String(currentUser.id))applyAppPage(event.state.page);
    else applyAppPage(parseAppHash(window.location.hash));
  });
  window.addEventListener('hashchange',()=>{if(navigationReady&&currentUser&&!history.state?.watchlog)applyAppPage(parseAppHash(window.location.hash));});
  let scrollPositionTimer=null;
  window.addEventListener('scroll',()=>{
    if(scrollPositionTimer!==null)return;
    scrollPositionTimer=setTimeout(()=>{scrollPositionTimer=null;saveNavigationPosition();},250);
  },{passive:true});
}

if(typeof document!=='undefined')initMorphingNav(document.querySelector('.bottom-tabs'));
