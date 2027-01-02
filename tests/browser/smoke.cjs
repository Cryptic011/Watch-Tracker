const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname),file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
 if(!fs.existsSync(file)){res.writeHead(404).end();return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/json');res.end(fs.readFileSync(file));
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 for(const engine of process.env.BROWSER_ENGINES==='all'?[chromium,webkit]:process.env.BROWSER_ENGINES==='webkit'?[webkit]:[chromium]){
 const browser=await engine.launch({headless:true});
 try{
  await require('./owner-signin.cjs')(browser,base);
  await require('./upcoming-season.cjs')(browser,base);
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',timezoneId:'Europe/London',locale:'en-GB'});
  const page=await context.newPage(),errors=[];let phase='login';
  page.on('pageerror',error=>{const message=String(error.message||'');const expectedWebKitPinCors=engine.name()==='webkit'&&message.includes('watchlog-pin?forceFunctionRegion=eu-west-1')&&message.includes('access control checks');if(!expectedWebKitPinCors)errors.push(message);console.error(`${engine.name()} [${phase}] page error: ${error.stack||error.message}`);});
  page.on('requestfailed',request=>console.error(`${engine.name()} [${phase}] request failed: ${request.method()} ${new URL(request.url()).pathname} ${request.failure()?.errorText}`));
  let items=[],revision=0,failSave=false,saves=0,loads=0,changelogRequests=0,reminderEnabled=false,reminderExpiredTest=false;const catalogQueries=[],reminderTests=[],recommendationRequests=[],detailRequests=[],availabilityRequests=[];
  const account={id:'browser-test',email:'browser@example.test',displayName:'Browser Test'};
  let advertisedBuild='',updateNavigations=0;
  await context.route('**/*',async route=>{
   const req=route.request();
   const requestHeaders=req.headers();
   const headers={'access-control-allow-origin':requestHeaders.origin||base,'access-control-allow-methods':'POST, GET, OPTIONS','access-control-allow-headers':requestHeaders['access-control-request-headers']||'content-type, x-watchlog-session, authorization, apikey','access-control-max-age':'600'};
   // WebKit applies CORS to fulfilled mocks, including failures and preflights.
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
   const url=new URL(req.url());
   if(url.hostname==='cryptic011.github.io'&&url.pathname.endsWith('/assets/whats-new.json')){
    const archive=JSON.parse(fs.readFileSync(path.join(root,'assets/whats-new.json'),'utf8'));
    return route.fulfill({headers,json:[{number:999999,date:'2099-12-30',pushedAt:'2099-12-30T10:00:00Z',changes:['Live update check.']},...archive]});
   }
   if(url.hostname==='api.github.com'){changelogRequests++;return route.fulfill({headers,json:{workflow_runs:[]}});}
   if(url.hostname==='api.tvmaze.com'&&url.pathname==='/schedule/web'){
    const rows=await page.evaluate(()=>mediaItems.filter(item=>item.tvmazeShowId).flatMap(item=>(item.scheduledEpisodeReleases||[]).map(ep=>({season:ep.season,number:ep.number,airdate:String(ep.raw||'').slice(0,10),airtime:/^\d{4}-\d{2}-\d{2}$/.test(ep.raw)?'':'08:00',airstamp:ep.raw,_embedded:{show:{id:Number(item.tvmazeShowId),externals:{imdb:item.imdbId||''},webChannel:{name:item.platform||'Test streaming',country:{code:'GB'}}}}}))));
    return route.fulfill({headers,json:rows});
   }
   if(url.hostname==='api.tvmaze.com'&&url.pathname==='/shows/91405')return route.fulfill({headers,json:{id:91405,name:'NCIS: New York',premiered:'2026-10-06',status:'Running',externals:{imdb:'tt41814911'},summary:'<p>A team investigates crimes affecting a major city and port.</p>'}});
   if(url.hostname==='api.tvmaze.com'&&/^\/shows\/91405\/(?:episodes|seasons)$/.test(url.pathname))return route.fulfill({headers,json:[]});
   if(url.hostname==='api.tvmaze.com'&&url.pathname==='/shows/12')return route.fulfill({headers,json:{id:12,name:'Test Series',premiered:'2020-01-01',externals:{imdb:'tt1234568'},image:{original:'https://static.tvmaze.com/series-poster.jpg'},summary:'<p>An official series description &amp; a second detail.</p>',genres:['Drama','Action'],status:'Running',rating:{average:8.4},runtime:42,language:'English'}});
   if(url.hostname==='api.tvmaze.com'&&url.pathname==='/shows/13')return route.fulfill({headers,json:{id:13,name:'Later poster',image:{original:'https://static.tvmaze.com/later-poster.jpg'}}});
   if(url.hostname==='api.tvmaze.com'&&url.pathname==='/shows/12/episodes')return route.fulfill({headers,json:[
    {season:1,number:1,name:'Pilot',summary:'<p>'+('The team investigates a difficult case. '.repeat(8))+'</p>',image:{original:'https://static.tvmaze.com/episode-one.jpg'}},
    {season:1,number:2,name:'Crossing Lines',airstamp:'2020-01-02T00:30:00+01:00',image:null},
    {season:1,number:3,image:{original:'https://static.tvmaze.com/series-poster.jpg'}}
   ]});
   if(url.hostname==='api.tvmaze.com'&&url.pathname==='/shows/12/seasons')return route.fulfill({headers,json:[
    {number:1,image:{original:'https://static.tvmaze.com/season-one.jpg'}},
    {number:2,image:null}
   ]});
   if(['static.tvmaze.com','wwwimage-us.pplusstatic.com'].includes(url.hostname))return route.fulfill({headers,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#334b68"/><path d="M0 150L110 40L210 120L270 70L320 140V180H0Z" fill="#87a5c5"/><circle cx="245" cy="40" r="18" fill="#e5bf7e"/></svg>'});
   if(url.pathname.includes('/functions/v1/watchlog-reminders')){
    const body=req.postDataJSON();let data={ok:true,history:[],upcoming:[],suppressed:[]};
    if(body.action==='public_key')data.publicKey='AQID';
    if(body.action==='subscribe')reminderEnabled=true;
    if(body.action==='unsubscribe')reminderEnabled=false;
    if(body.action==='status')data.enabled=reminderEnabled;
    if(body.action==='test_reminder'){
     reminderTests.push(body);
     if(reminderExpiredTest){reminderExpiredTest=false;return route.fulfill({status:410,headers,json:{error:'Expired',code:'push_subscription_expired'}});}
    }
    return route.fulfill({headers,json:data});
   }
   if(req.url().includes('/functions/v1/watchlog-pin')){
    const body=req.postDataJSON();let data={ok:true};
    if(body.action==='uk_availability')availabilityRequests.push(body.title);
    if(body.action==='uk_availability'&&body.title==='Browser Test Film')data={ok:true,state:'available',providers:[{name:'Netflix',types:['Subscription']}]};
    if(body.action==='uk_availability'&&body.title==='Dune: Part Three')data={ok:true,state:'none',providers:[]};
    if(body.action==='episode_artwork')data={ok:true,state:'ready',artworkPolicy:'publisher-labelled-posters-v2',episodeImages:body.tvmazeShowId==='12'?{1:{1:'https://wwwimage-us.pplusstatic.com/episode-poster.jpg'}}:{}};
    if(body.action==='recommendations'){recommendationRequests.push(body);data={ok:true,results:[{title:'Library recommendation',format:'Series',source:'tvmaze',tvmazeId:'14',posterUrl:'https://static.tvmaze.com/recommendation.jpg',reason:'Like Test Series'}]};}
    if(['login','load'].includes(body.action)){
     loads++;
     // Match the live revision check so a timer firing during a temporary
     // layout fixture cannot turn it into an edit to the mocked account.
     data=body.action==='load'&&body.knownRevision===revision
       ?{ok:true,account,revision,unchanged:true}
       :{ok:true,account,items,revision,sessionToken:'test-token'};
    }
    if(body.action==='catalog_search'){catalogQueries.push(String(body.query||'').toLowerCase());data={ok:true,results:[
     {title:'Browser Test Film',format:'Film',source:'imdb',imdbId:'tt1234567',year:'2020',posterUrl:'https://m.media-amazon.com/test.jpg',description:'A detective uncovers a mystery in a quiet coastal town. '.repeat(8)},
     {title:'Browser Test Series',format:'Series',source:'tvmaze',tvmazeId:'12',imdbId:'tt7654321',year:'2021',description:'Investigators work together to solve difficult cases.'},
    ]};}
    if(body.action==='catalog_details'){
     detailRequests.push(String(body.title||''));
     if(body.tvmazeShowId==='91405')return route.fulfill({headers,json:{ok:true,details:{state:'unavailable',sources:[]}}});
    const series=body.type==='Series',id=series?'tt1234568':'tt1234567',url='https://www.imdb.com/title/'+id+'/';
     data={ok:true,details:{state:'ready',synopsisVersion:7,synopsisScope:series?'series':'film',description:series?'An official series description & a second detail.':'A detective uncovers a mystery in a quiet coastal town. '.repeat(8),year:'2020',genres:['Drama','Action'],runtime:series?42:120,rating:8.4,ratingSource:series?'TVMaze':'IMDb',source:series?'TVMaze':'IMDb',sources:[{name:series?'TVMaze':'IMDb',url:series?'https://www.tvmaze.com/shows/12':url}],imdbUrl:url}};
    }
    if(body.action==='save'){
     if(failSave)return route.fulfill({status:503,headers,json:{error:'Offline'}});
     if(body.expectedRevision!==revision)return route.fulfill({status:409,headers,json:{error:'Library changed',code:'revision_conflict',items,revision}});
     const deleted=new Set((body.changes||[]).filter(change=>change.delete&&!body.confirmedDeletes?.includes(change.id)).map(change=>change.id));
     const removed=items.filter(item=>deleted.has(String(item.id))).length;
     if((removed>=5&&removed*2>=items.length)||(items.length>1&&removed===items.length))return route.fulfill({status:409,headers,json:{error:'Unexpected library removal blocked',code:'library_safety_block',items,revision}});
     if(body.items)items=body.items;
     else for(const change of body.changes||[]){
      const index=items.findIndex(item=>String(item.id)===change.id);
      if(change.delete){if(index>=0)items.splice(index,1);continue;}
      if(change.create){items.push(change.create);continue;}
      if(index<0)throw Error('Unknown title');
      const item=items[index]={...items[index],...change.set};for(const key of change.unset||[])delete item[key];
      for(const [season,delta] of Object.entries(change.watched||{})){item.watchedEpisodes={...item.watchedEpisodes};const values=new Set(item.watchedEpisodes[season]||[]);for(const ep of delta.remove)values.delete(ep);for(const ep of delta.add)values.add(ep);if(values.size)item.watchedEpisodes[season]=[...values].sort((a,b)=>a-b);else delete item.watchedEpisodes[season];}
     }
     revision++;saves++;data={ok:true,revision};
    }
    return route.fulfill({headers,json:data});
   }
   if(advertisedBuild&&req.url().startsWith(base)){
    if(url.pathname==='/build-info.js'&&url.searchParams.has('update')){
     return route.fulfill({status:200,contentType:'text/javascript',body:'window.WATCHLOG_BUILD='+JSON.stringify({sha:advertisedBuild})+';'});
    }
    if(req.isNavigationRequest()&&url.searchParams.get('build')===advertisedBuild.slice(0,12)){
     updateNavigations++;
     const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
     return route.fulfill({status:200,contentType:'text/html',body:html.replace(/"sha":"[a-f0-9]{40}"/, '"sha":"'+advertisedBuild+'"')});
    }
   }
   if(req.url().startsWith(base))return route.continue();
   return route.fulfill({headers,json:{ok:true,enabled:false,results:[]}});
  });
  await page.goto(base);
  const signedOut=await page.evaluate(()=>({
   signup:document.querySelector('#auth-toggle').tagName,
   inert:[...document.querySelectorAll('.top-nav, main, .bottom-tabs')].every(area=>area.inert)
  }));
  assert.deepEqual(signedOut,{signup:'BUTTON',inert:true},'the keyboard stays in the sign-in screen');
  await page.locator('#auth-email').fill(account.email);await page.locator('#auth-pin').fill('1234');await page.locator('#auth-submit').click();
  await page.waitForFunction(()=>document.querySelector('#auth-screen').classList.contains('hidden'));
  const statusRow=page.locator('.quick-status');
  assert.equal(await statusRow.isVisible(),true);
  await page.evaluate(()=>setBackgroundReminderStatus('Disabled','','off'));
  await statusRow.waitFor({state:'hidden',timeout:4000});
  await page.evaluate(()=>setSync('Saved on this device · Syncing to cloud…','warn'));
  assert.equal(await statusRow.isVisible(),false);
  await page.evaluate(()=>setSync('Offline','warn'));
  assert.deepEqual(await statusRow.locator('.quick-status-chip:visible').allTextContents(),['Sync issue']);
  await page.evaluate(()=>{setBackgroundReminderStatus('Reconnect','','repair');setSync('Synced.');});
  assert.deepEqual(await statusRow.locator('.quick-status-chip:visible').allTextContents(),['Notification issue']);
  await page.evaluate(()=>setBackgroundReminderStatus('Disabled','','off'));
  assert.equal(await statusRow.isVisible(),false);
  await page.locator('#user-pill').focus();
  await page.evaluate(()=>openAdd());
  assert.equal(await page.locator('#modal').evaluate(editor=>editor.open),true);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>Boolean(document.activeElement.closest('#modal'))),true,'editor keeps keyboard focus inside');
  await page.keyboard.press('Escape');
  await page.locator('#modal').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>document.activeElement.id),'user-pill','closing the editor restores focus');

  phase='Home, dedicated Shows and Films, and Calendar';
  const category=type=>page.locator('[data-gallery-category="'+type+'"]');
  const openCategory=async type=>{
   await page.locator('[data-tab="collection"]').click();await category(type).click();
   await page.waitForFunction(type=>{
    const node=type==='Series'?document.querySelector('[data-shows-section="Episode Queue"]'):document.querySelector('#media-list>.gallery-empty, #media-list>.gallery-grid:not(:empty)');
    return currentTab==='library'&&libraryOnlyPage&&window.WatchLogGallery?.getCategory?.()===type&&Boolean(node?.getClientRects().length);
   },type);
  };
  const openSavedShows=async()=>{await openCategory('Series');await page.locator('[data-saved-shows]').click();await page.locator('[data-gallery-manage]').waitFor({state:'visible'});};
  const openRecurring=async()=>{
   // Scrolling to a poster can leave the active tab collapsed. Restore the
   // starting position before measuring the expanded Month / Recurring bar.
   await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
   await page.waitForFunction(()=>!document.querySelector('.bottom-tabs').classList.contains('is-collapsed'));
   await page.locator('[data-tab="calendar"]').click();
   const scheduleDock=page.locator('#calendar-view-navigation');await scheduleDock.waitFor({state:'visible'});
   await scheduleDock.evaluate(menu=>Promise.all(menu.getAnimations().map(animation=>animation.finished)));
   assert.equal(await scheduleDock.locator('[data-schedule-open="calendar"]').isVisible(),true,'Month menu option is visible in the secondary bar above main navigation');assert.equal(await scheduleDock.locator('[data-schedule-open="recurring"]').isVisible(),true,'Recurring menu option is visible in the secondary bar above main navigation');assert.ok(await page.evaluate(()=>{const menu=document.querySelector('#calendar-view-navigation').getBoundingClientRect(),main=document.querySelector('.bottom-tabs').getBoundingClientRect();return menu.bottom<=main.top;}),'Calendar menu bar is positioned above the main navigation');
  if(engine.name()==='chromium'){
   await page.mouse.move(350,500);await page.mouse.wheel(0,700);
   await page.waitForFunction(()=>document.querySelector('.bottom-tabs')?.classList.contains('is-collapsed')&&document.querySelector('.bottom-tabs')?.classList.contains('is-calendar-schedule')&&document.querySelector('#calendar-view-navigation')?.classList.contains('is-nav-collapsed'));
   assert.equal(await page.locator('#calendar-view-navigation').evaluate(node=>getComputedStyle(node).opacity),'1','Month / Recurring bar stays fully visible while moving to the collapsed navigation position');
   assert.equal(await page.locator('#calendar-view-navigation [data-schedule-open="calendar"]').isVisible(),true);
   assert.equal(await page.locator('#calendar-view-navigation [data-schedule-open="recurring"]').isVisible(),true);
   await page.waitForFunction(()=>{const menu=document.querySelector('#calendar-view-navigation'),main=document.querySelector('.bottom-tabs');if(!menu||!main)return false;const a=menu.getBoundingClientRect(),b=main.getBoundingClientRect();return Math.abs(a.bottom-b.bottom)<3&&Math.abs(a.left-b.right-12)<3&&Math.abs(a.right-window.innerWidth+16)<3&&a.height>45&&getComputedStyle(menu).opacity==='1'&&getComputedStyle(menu.querySelector('[data-schedule-open="calendar"]')).opacity==='1'&&getComputedStyle(menu.querySelector('[data-schedule-open="recurring"]')).opacity==='1'&&getComputedStyle(main).visibility!=='hidden'&&main.querySelector('[data-tab="calendar"]').getClientRects().length>0;},{timeout:2500});
   assert.ok(await page.evaluate(()=>{const menu=document.querySelector('#calendar-view-navigation');return menu&&getComputedStyle(menu).opacity==='1'&&menu.querySelectorAll('button').length===2&&[...menu.querySelectorAll('button')].every(button=>getComputedStyle(button).opacity==='1'&&button.getClientRects().length>0); }),'The full Month / Recurring bar remains visible and usable at the collapsed navigation position');
   await page.mouse.wheel(0,-900);
   await page.waitForFunction(()=>!document.querySelector('.bottom-tabs')?.classList.contains('is-collapsed')&&!document.querySelector('#calendar-view-navigation')?.classList.contains('is-nav-collapsed'));
   assert.equal(await page.locator('#calendar-view-navigation').evaluate(node=>getComputedStyle(node).opacity),'1','Month / Recurring bar becomes visible immediately as it returns above the main navigation');
   await page.waitForFunction(()=>{const menu=document.querySelector('#calendar-view-navigation'),main=document.querySelector('.bottom-tabs');if(!menu||!main)return false;const a=menu.getBoundingClientRect(),b=main.getBoundingClientRect();return a.bottom<=b.top+1&&menu.getAnimations().every(animation=>animation.playState==='finished')&&main.getAnimations().every(animation=>animation.playState==='finished');},{timeout:3000});
   assert.ok(await page.evaluate(()=>{const menu=document.querySelector('#calendar-view-navigation').getBoundingClientRect(),main=document.querySelector('.bottom-tabs').getBoundingClientRect();return menu.bottom<=main.top+1;}),'Calendar switcher finishes returning above the expanded main navigation');
  }
  await scheduleDock.locator('[data-schedule-open="recurring"]').click();};
  assert.deepEqual(await page.locator('.bottom-tabs .tab-btn span').allTextContents(),['Home','Library','Calendar','Search','Settings']);
  assert.equal(await page.getByRole('heading',{name:'Home',exact:true}).isVisible(),true);
  assert.equal(await page.locator('#home-view').isVisible(),true);
  assert.equal(await page.locator('#home-view [data-home-link]').count(),0);
  assert.equal(await page.locator('.bottom-tabs [data-tab="collection"],.bottom-tabs [data-tab="calendar"]').count(),2);
  await page.locator('[data-tab="collection"]').click();
  await page.waitForFunction(()=>currentTab==='library'&&libraryOnlyPage&&window.WatchLogGallery?.getCategory?.()==='Series');
  assert.equal(await page.getByRole('heading',{name:'Shows',exact:true}).isVisible(),true,'Library opens directly to Series');
  assert.equal(await page.locator('[data-gallery-category="Series"]').getAttribute('aria-current'),'page','Series is selected by default');
  assert.equal(await page.locator('.bottom-tabs').isVisible(),true,'the bottom navigation remains available in Series');
  await page.locator('[data-tab="library"]').click();
  await page.evaluate(()=>document.querySelector('#library-shows').replaceChildren());
  await page.locator('.bottom-tabs [data-tab="collection"]').click();
  await page.locator('#library-shows [data-shows-section="Recents"]').waitFor({state:'visible',timeout:5000});
  await page.locator('.bottom-tabs [data-tab="library"]').click();
  await page.locator('.home-welcome [data-find-title]').click();
  await page.locator('#discovery-query').waitFor({state:'visible'});
  await page.locator('.bottom-tabs [data-tab="library"]').click();
  const beforeHomeProof=await page.evaluate(()=>{const original=mediaItems;mediaItems=[{id:'home-known',title:'Test Series',genres:Array.from({length:18},(_,i)=>'Genre '+i),type:'Series',tvmazeShowId:'12',imdbId:'tt1234568',status:'Watching',favorite:true,episodeScheduleVerified:true,releasedEpisodes:{1:[1,2]},watchedEpisodes:{1:[1]},lastEpisodeWatchedAt:new Date().toISOString(),createdAt:new Date().toISOString()},{id:'home-legacy',title:'Legacy poster film',type:'Film',status:'Planned',poster:'https://static.tvmaze.com/legacy-home.jpg'}];render();return original;});
  await page.waitForFunction(()=>{const images=[...document.querySelectorAll('#home-view [data-home-item="home-known"] img,#home-view [data-home-item="home-legacy"] img')];return images.length>=2&&images.every(img=>!img.hidden&&img.naturalWidth>0);});

  assert.equal(await page.locator('#home-view .watch-stat, #home-view [data-open-stats]').count(),0);
  assert.equal(await page.locator('#home-view [data-home-mark],#home-view [data-home-recommend],.watch-lead,#home-view .watch-meter').count(),0);
  assert.equal(await page.locator('#home-view [data-home-item="home-known"] img').first().getAttribute('src'),'https://static.tvmaze.com/series-poster.jpg');
  assert.equal(await page.locator('#home-view [data-home-item="home-legacy"] small').count(),0);
  await page.locator('.bottom-tabs [data-tab="search"]').click();
  await page.locator('[data-shelf-add]').first().waitFor();
  await page.locator('[data-shelf-genre="Genre 17"]').click();
  assert.ok(await page.locator('.genre-rail').evaluate(el=>el.scrollLeft>0),'genre selection keeps the rail in place');
  await page.locator('[data-shelf-genre=""]').click();
  await page.locator('.bottom-tabs [data-tab="library"]').click();



  assert.ok(recommendationRequests.at(-1).seeds.find(seed=>seed.tvmazeId==='12').weight>1,'library activity and favourites influence recommendations');
  assert.ok(recommendationRequests.at(-1).exclude.some(row=>row.title==='Legacy poster film'),'all saved titles are excluded from recommendations');
  await page.locator('#user-pill').click();
  const profileStats=page.locator('[data-settings-panel="account"] > .settings-account-card + #settings-watch-statistics:last-child');
  await profileStats.waitFor();
  assert.deepEqual(await profileStats.locator('.home-stats strong').allTextContents(),['1','0']);
  assert.equal(await profileStats.locator('.stat-episodes b').textContent(),'1');
  await profileStats.locator('[data-open-stats]').click();
  await page.locator('#stats-dialog #stats-year-select').waitFor();
  await page.locator('[data-stats-close]').click();
  await profileStats.locator('[data-open-agenda]').click();
  await page.waitForFunction(()=>calendarOnlyPage);
  await page.locator('.bottom-tabs [data-tab="library"]').click();
  await page.evaluate(()=>{
   const show=mediaItems.find(item=>item.id==='home-known');
   mediaItems=[3,1,2].map(day=>({...show,id:'airing-'+day,title:'Scheduled show '+day,
    scheduledEpisodeReleases:[{season:1,number:3,raw:new Date(Date.now()+day*86400000).toISOString()}]}));
   render();scrollTo(0,0);
  });
  await page.locator('#home-view .home-section').first().locator('[data-home-item]').nth(2).waitFor();
  assert.deepEqual(await page.locator('#home-view .home-section').first().locator('.home-poster strong').allTextContents(),['Scheduled show 1','Scheduled show 2','Scheduled show 3']);

  await page.evaluate(original=>{mediaItems=original;render();},beforeHomeProof);

  assert.equal(await page.locator('#library-dashboard').isVisible(),false);
  await page.locator('[data-tab="collection"]').click();
  assert.equal(await page.locator('#library-entry').isVisible(),true,'The type dock stays available in Library');
  assert.equal(await page.locator('[data-gallery-category="Series"]').getAttribute('aria-current'),'page');
  assert.equal(await page.locator('.bottom-tabs').isVisible(),true,'The bottom navigation stays available in Library');
  await category('Film').click();
  await page.waitForFunction(()=>{const indicator=document.querySelector('.library-type-indicator').getBoundingClientRect(),selected=document.querySelector('#library-entry button.active').getBoundingClientRect();return Math.abs(indicator.left-selected.left)<1;});
  assert.match(new URL(page.url()).hash,/^#\/collection\/movies/);
  await page.waitForFunction(()=>document.querySelector('#library-category-title')?.textContent.trim()==='Films'&&document.querySelector('#library-shows').classList.contains('hidden'));
  assert.equal(await page.getByRole('heading',{name:'Films',exact:true}).isVisible(),true);
  assert.equal(await page.locator('[data-filter="Recent"]').evaluate(node=>node.classList.contains('active')),true);
  assert.equal(await page.locator('#library-entry').isVisible(),true,'The type dock stays available within Library');
  assert.equal(await page.locator('#library-shows').isVisible(),false,'Films has its own page');
  assert.equal(await page.locator('[data-home-section="recurring"]').isVisible(),false);
  const typeAligned=()=>page.waitForFunction(()=>{const box=document.querySelector('.library-type-indicator').getBoundingClientRect(),button=document.querySelector('#library-entry button.active').getBoundingClientRect();return Math.abs(box.left-button.left)<1;});
  for(const type of ['Series','Film']){
   await category(type).click();
   assert.equal(await category(type).getAttribute('aria-current'),'page','a tap selects '+type+' immediately');
   const motion=await page.locator('#library-entry .library-type-indicator').evaluate(node=>{
    const running=node.getAnimations().some(animation=>animation.playState==='running');
    const x=node.getBoundingClientRect().left,active=document.querySelector('#library-entry button.active').getBoundingClientRect().left;
    return {running,aligned:Math.abs(x-active)<1};
   });
   assert.deepEqual(motion,{running:false,aligned:true},'the type selector updates immediately to '+type);
   await typeAligned();
  }
  for(const type of ['Series','Film']){
   const from=await page.locator('#library-entry button.active').boundingBox(),to=await category(type).boundingBox();
   await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();
   await page.mouse.move((from.x+to.x)/2+from.width/2,from.y+from.height/2,{steps:4});
   const follow=await page.locator('#library-entry .library-type-indicator').boundingBox();
   assert.ok(follow.x>Math.min(from.x,to.x)+1&&follow.x<Math.max(from.x,to.x)-1,'the selector follows the pointer before release');
   await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:4});await page.mouse.up();
   assert.equal(await category(type).getAttribute('aria-current'),'page','dragging commits the selected page');
   assert.equal(await page.getByRole('heading',{name:type==='Film'?'Films':'Shows',exact:true}).isVisible(),true);
   await typeAligned();
  }
  const selectedType=await category('Film').boundingBox();
  await page.mouse.move(selectedType.x+selectedType.width/2,selectedType.y+selectedType.height/2);await page.mouse.down();
  await page.mouse.move(selectedType.x+selectedType.width/2-20,selectedType.y+selectedType.height/2,{steps:3});await page.mouse.up();
  await typeAligned();assert.equal(await category('Film').getAttribute('aria-current'),'page','short drags snap back without switching pages');
  await page.mouse.move(selectedType.x+selectedType.width/2,selectedType.y+selectedType.height/2);await page.mouse.down();
  await page.mouse.move(selectedType.x-selectedType.width/2,selectedType.y+selectedType.height/2,{steps:4});
  await page.evaluate(()=>document.querySelector('#library-entry').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:libraryTypeDrag.id})));
  await page.mouse.up();await typeAligned();assert.equal(await category('Film').getAttribute('aria-current'),'page','a cancelled drag keeps the current page');
  await page.locator('[data-library-back]').click();
  assert.equal(await category('Film').evaluate(node=>document.activeElement===node),true);
  await page.locator('[data-tab="library"]').click();
  await page.locator('[data-tab="calendar"]').click();
  const dashboard=page.locator('#library-dashboard');
  assert.equal(await dashboard.isVisible(),true);
  assert.equal(await page.locator('[data-home-section="recurring"]').isVisible(),false);
  assert.equal(await page.locator('#discovery-view').isVisible(),false,'Search content stays off Calendar');
  await openCategory('Series');
  assert.match(new URL(page.url()).hash,/^#\/collection\/series/);
  assert.equal(await page.getByRole('heading',{name:'Shows',exact:true}).isVisible(),true);
  assert.equal(await page.locator('.gallery-grid').count(),0,'Shows overview has no second poster grid');
  await page.locator('[data-saved-shows]').click();
  assert.match(new URL(page.url()).hash,/series\/saved/);
  await page.waitForFunction(()=>document.querySelectorAll('.gallery-grid').length===1);
  assert.equal(await page.locator('.gallery-grid').count(),1);
  assert.equal(await page.locator('.gallery-empty').isVisible(),true,'Saved shows displays its empty state');
  assert.equal(await page.locator('#library-shows').isVisible(),false);
  await page.getByRole('button',{name:'Back to Shows',exact:true}).click();
  assert.equal(await page.getByRole('combobox',{name:'Show status'}).inputValue(),'All');
  assert.equal(await page.locator('#library-shows .shows-controls').getByRole('button').count(),1,'Shows has only its filter button in the toolbar');
  for(const section of ['Recents','Episode Queue','Upcoming Episodes','Upcoming Seasons'])assert.equal(await page.locator('[data-shows-section="'+section+'"]').count(),1);
  assert.equal(await page.locator('[data-shows-section="Watchlist"]').count(),0,'Empty Watchlist is omitted instead of leaving an empty heading');
  const beforeRecents=await page.evaluate(()=>{
   const original=mediaItems;
   mediaItems=Array.from({length:18},(_,index)=>({id:'recent-'+index,title:'Recent show '+index,type:'Series',status:'Planned',createdAt:new Date(Date.UTC(2026,0,index+1)).toISOString(),updatedAt:new Date(Date.UTC(2027,0,18-index)).toISOString(),posterUrl:'https://static.tvmaze.com/recent.jpg'}));
   mediaItems.push({id:'recent-film',title:'Recent film',type:'Film',createdAt:'2028-01-01T00:00:00Z'});render();return original;
  });
  try{
   const recent=page.locator('[data-shows-section="Recents"]');
   assert.deepEqual(await recent.locator('[data-shows-item]').evaluateAll(nodes=>nodes.map(node=>node.dataset.showsItem)),Array.from({length:15},(_,index)=>'recent-'+(17-index)),'Recents shows the newest fifteen additions, ignoring edit dates and films');
   assert.deepEqual((await page.locator('[data-shows-section]').evaluateAll(nodes=>nodes.map(node=>node.dataset.showsSection))).slice(0,4),['Upcoming Episodes','Upcoming Seasons','Recents','Recently Watched']);
   await recent.locator('.shows-poster-card').first().scrollIntoViewIfNeeded();
   await recent.locator('img').first().evaluate(img=>new Promise((resolve,reject)=>{
    const start=Date.now();const check=()=>{if(!img.hidden&&img.naturalWidth>0)return resolve();if(Date.now()-start>5000)return reject(Error('Recents poster did not load'));setTimeout(check,25);};check();
   }));
   assert.equal(await recent.locator('.shows-poster-copy strong').first().textContent(),'Recent show 17');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'the Recents carousel fits the page');
  }finally{await page.evaluate(original=>{mediaItems=original;render();},beforeRecents);}
  const showsBefore=await page.evaluate(()=>{
   const original=mediaItems,now=Date.now();
   mediaItems=[{id:'shows-layout',title:'Test Series',type:'Series',status:'Watching',tvmazeShowId:'12',imdbId:'tt1234568',releaseYear:'2020',episodeScheduleVerified:true,metadataUpdatedAt:new Date(now).toISOString(),releasedEpisodes:{1:[1]},watchedEpisodes:{},episodeCounts:{1:2},airingSeason:1,nextEpisodeNum:2,nextEpisodeDate:new Date(now+2*86400000).toISOString(),nextSeasonNum:2,nextSeasonDate:new Date(now+70*86400000).toISOString(),scheduledEpisodeReleases:[{season:1,number:2,raw:new Date(now+2*86400000).toISOString(),title:'Upcoming test'}]}];render();return original;
  });
  try{
   for(const section of ['Watchlist','Episode Queue','Upcoming Episodes','Upcoming Seasons'])assert.equal(await page.locator('[data-shows-section="'+section+'"] [data-shows-item="shows-layout"]').count(),1);
   assert.ok((await page.locator('[data-shows-section="Episode Queue"] .shows-poster-card').boundingBox()).width<128,'Shows posters are compact at 390px');
   await page.evaluate(()=>{mediaItems[0].watchedEpisodes={1:[1]};render();});
   assert.equal(await page.locator('[data-shows-section="Episode Queue"] [data-shows-item="shows-layout"]').count(),0,'a marked episode removes the show from the unstarted queue');
   await page.evaluate(()=>{mediaItems[0].watchedEpisodes={};render();});
   await page.locator('[data-shows-section="Episode Queue"] [data-shows-item]').click();await page.locator('.gallery-detail[open]').waitFor();await page.locator('[data-gallery-close]').click();
   await page.waitForFunction(()=>!location.hash.startsWith('#/title/'));
   await page.locator('[data-shows-section="Watchlist"] [data-shows-item="shows-layout"]').waitFor();
   const statuses=selector=>page.locator(selector+' option').evaluateAll(options=>options.map(option=>option.value));
   assert.deepEqual(await statuses('[data-shows-status]'),await statuses('#film-status'));
   await page.locator('[data-shows-status]').selectOption('Recent');
   await page.locator('[data-shows-section="Recents"] [data-shows-item="shows-layout"]').waitFor();
   assert.equal(await page.locator('[data-shows-section]').count(),1);
   await page.locator('[data-shows-status]').selectOption('Planned');
   await page.locator('[data-shows-item="shows-layout"]').first().waitFor({state:'hidden'});
   assert.equal(await page.locator('[data-shows-item="shows-layout"]').count(),0,'the Planned filter excludes the Watching fixture');
   await page.locator('[data-shows-status]').selectOption('All');
   for(const width of [320,390,768]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Shows fits '+width+'px');}
   await page.setViewportSize({width:390,height:844});
  }finally{await page.evaluate(items=>{mediaItems=items;render();},showsBefore);}
  const gmt=await page.evaluate(()=>{
   const item={id:'marshals-gmt',title:'Marshals',type:'Series',imdbId:'tt36849871',tvmazeShowId:'84526',platform:'Paramount+',airingSeason:2,nextEpisodeNum:5,nextEpisodeDate:'2026-11-02T01:30:00Z',scheduledEpisodeReleases:[{season:2,number:5,raw:'2026-11-02T01:30:00Z'}]};
   const result=calendarEvents([item],new Date('2026-11-02T00:00:00Z'),1);
   return {summer:formatLocalDateTime('2026-06-01T08:00:00Z'),events:result.events.length,pending:result.unknown.some(row=>row.id==='marshals-gmt'),card:upcomingSortInfo(item,Date.parse('2026-11-01T00:00:00Z')).rank,zone:DEVICE_TIME_ZONE};
  });
  assert.equal(gmt.summer,'01/06/2026, 08:00','British Summer Time does not shift the GMT clock');
  assert.equal(gmt.events,0,'an unverified Paramount+ date is not presented as a calendar release');
  assert.equal(gmt.pending,true,'the show remains in the awaiting-confirmation list');
  assert.equal(gmt.card,0,'Home does not sort an unverified broadcast as a streaming release');
  assert.equal(gmt.zone,'UTC');
  await page.locator('.bottom-tabs [data-tab="settings"]').click();
  await page.locator('[data-settings-open="general"]').click();
  assert.equal(await page.locator('#release-viewing-region').count(),0,'General has no region or timezone selector');
  if(process.env.BROWSER_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.BROWSER_SCREENSHOT_DIR,engine.name()+'-gmt-settings.png')});
  await page.locator('.bottom-tabs [data-tab="collection"]').click();
  assert.equal(changelogRequests,0,'startup does not request workflow history');
  await page.locator('[data-tab="calendar"]').click();
  const agendaProof=await page.evaluate(async()=>{
   const saved=mediaItems,range=selectedCalendarRange,now=new Date(),today=new Date(now);today.setUTCHours(0,0,0,0);
   const day=offset=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1+offset)).toISOString().slice(0,10);
   const monday=new Date(today);monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
   try{
    switchTab('collection');
    selectedCalendarRange='upcoming';
    mediaItems=[{id:'agenda-near',title:'Poster release',type:'Film',filmReleaseDate:day(2),posterUrl:'https://static.tvmaze.com/uploads/images/medium_portrait/1/1.jpg'},
      {id:'agenda-last',title:'Last included date',type:'Film',filmReleaseDate:day(13)},
      {id:'agenda-outside',title:'Outside fourteen days',type:'Film',filmReleaseDate:day(32)},
      {id:'agenda-old',title:'Last week',type:'Film',filmReleaseDate:day(-1)},
      {id:'agenda-prior',title:'Released earlier today',type:'Film',filmReleaseDate:day(0)}];
    mediaItems=mediaItems.map(item=>({...item,filmReleaseDate:item.id==='agenda-last'?item.filmReleaseDate+'T18:00:00Z':item.filmReleaseDate,filmReleaseSource:'Official test listing',platform:'Test streaming'}));
    mediaItems.push({id:'agenda-series',type:'Series',title:'Untimed series',scheduledEpisodeReleases:[{season:1,number:1,raw:day(2)}]});
    render();
    switchTab('calendar');
    // Wait for the deferred destination render to reach the browser paint.
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const root=document.querySelector('#library-dashboard'),card=root.querySelector('.release-card').getBoundingClientRect(),poster=root.querySelector('.calendar-poster').getBoundingClientRect();
    return {posterAligned:Math.abs(card.left-poster.left)<1&&Math.abs(card.top-poster.top)<1&&Math.abs(poster.height/poster.width-1.5)<.02,posterWidth:poster.width,period:root.querySelector('.calendar-period>span').textContent===now.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}),controls:root.querySelectorAll('[data-calendar-range],.calendar-range').length,
      midnight:root.querySelector('[data-dashboard-open="agenda-near"] .release-time')?.textContent,
      untimed:[...root.querySelectorAll('[data-dashboard-section="date-only"] [data-dashboard-open]')].map(node=>node.dataset.dashboardOpen),
      days:root.querySelectorAll('.release-day').length,posters:root.querySelectorAll('.calendar-poster img').length,
      future:[...root.querySelectorAll('.release-week-list [data-dashboard-open]')].map(node=>node.dataset.dashboardOpen),
      prior:[...root.querySelectorAll('.prior-releases [data-dashboard-open]')].map(node=>node.dataset.dashboardOpen),
      monthDays:root.querySelectorAll('[data-month-day]').length>=28,
      fits:root.scrollWidth<=root.clientWidth,readyImmediately:Boolean(root.querySelector('.calendar-period')&&root.querySelector('.release-week-list [data-dashboard-open="agenda-prior"]'))};
   }finally{mediaItems=saved;selectedCalendarRange=range;renderDashboard();}
  });
  assert.deepEqual(agendaProof,{posterAligned:true,posterWidth:62,period:true,controls:0,midnight:'00:00 on Test streaming',untimed:['agenda-series'],days:3,posters:3,future:['agenda-prior','agenda-near','agenda-last'],prior:[],monthDays:true,fits:true,readyImmediately:true},'calendar renders all visible content before navigation returns, including all days in the selected month');
  phase='corrected episode calendar';
  const correctedCalendar=await page.evaluate(()=>{
   const saved=mediaItems;
   try{
    const day=new Date(Date.now()+2*86400000).toISOString().slice(0,10),raw=day+'T02:00:00Z',old=day+'T02:01:00Z';
    mediaItems=[{id:'corrected-cia',title:'CIA',type:'Series',platform:'CBS',broadcastPlatform:'CBS',airingSeason:2,nextEpisodeNum:6,nextEpisodeDate:old,nextEpisodeTitle:'Legacy',scheduledEpisodeReleases:[{season:2,number:6,raw,title:'Legacy'}],recurringWeeklySchedule:{episodes:[{season:2,number:6,raw:old}]}}];
    renderDashboard();
    return ['#library-dashboard','#recurring-weekly-dashboard'].map(id=>{switchTab(id.includes('recurring')?'recurring':'calendar');
      monthStart=new Date(day.slice(0,7)+'-01T00:00:00Z');
      renderDashboard();return {count:document.querySelector(id).querySelectorAll('.release-card').length,copy:document.querySelector(id).querySelector('.release-card-copy').textContent};});
   }finally{mediaItems=saved;switchTab('calendar');renderDashboard();}
  });
  for(const calendar of correctedCalendar){assert.equal(calendar.count,1,'a revised episode time replaces its stale recurring snapshot');assert.match(calendar.copy,/S2 E6 · Legacy/);assert.match(calendar.copy,/02:00/);assert.doesNotMatch(calendar.copy,/02:01/);}
  phase='calendar poster loading';
  const beforePosterCheck=await page.evaluate(()=>{
   const original=mediaItems;
   mediaItems=Array.from({length:8},(_,index)=>({id:'poster-proof-'+index,type:'Series',title:index===0?'Test Series':index===7?'Later poster':'Saved poster '+index,
    ...(index===0?{tvmazeShowId:'12',imdbId:'tt1234568'}:index===7?{tvmazeShowId:'13'}:{posterUrl:'https://static.tvmaze.com/saved-poster-'+index+'.jpg'}),
    platform:'Poster test network',broadcastPlatform:'Poster test network',scheduledEpisodeReleases:[{season:1,number:1,raw:new Date(Date.now()+86400000).toISOString()}]}));
   WatchLogGallery.clearArtwork();render();return original;
  });
  try{
   for(const root of ['#library-dashboard','#recurring-weekly-dashboard']){
    if(root.includes('recurring'))await openRecurring();else await page.locator('[data-tab="calendar"]').click();
    if(root==='#library-dashboard'&&await page.evaluate(()=>new Date(Date.now()+86400000).getUTCMonth()!==new Date().getUTCMonth())){
     await page.locator('[data-month-step="1"]').click();
    }
    for(const id of ['poster-proof-0','poster-proof-3','poster-proof-7']){
     const poster=page.locator(`${root} .release-card[data-${root.includes('recurring')?'recurring':'dashboard'}-open="${id}"] .calendar-poster img`);
     await poster.locator('..').scrollIntoViewIfNeeded();
     await poster.evaluate(img=>new Promise((resolve,reject)=>{
      const start=Date.now();const check=()=>{if(!img.hidden&&img.complete&&img.naturalWidth>0)return resolve();if(Date.now()-start>8000)return reject(Error('Calendar poster never became visible: '+img.dataset.art));setTimeout(check,25);};check();
     }));
     assert.equal(await poster.isVisible(),true,'calendar and recurring posters load, including cards reached by scrolling');
    }
   }
   assert.equal(await page.locator('#library-dashboard [data-dashboard-open="poster-proof-0"] img').getAttribute('src'),'https://static.tvmaze.com/series-poster.jpg','provider identity supplies a show cover without a saved poster');
   await openRecurring();
   await page.locator('#recurring-weekly-dashboard [data-recurring-open="poster-proof-7"] .calendar-poster').scrollIntoViewIfNeeded();
   assert.equal(await page.locator('#recurring-weekly-dashboard [data-recurring-open="poster-proof-7"] img').isVisible(),true,'posters survive leaving and reopening the recurring page');
  }finally{await page.evaluate(original=>{mediaItems=original;switchTab('calendar');render();window.scrollTo(0,0);},beforePosterCheck);}
  const pendingSchedule=await page.evaluate(()=>{
   const saved=mediaItems,view=selectedScheduleView,range=selectedCalendarRange;
   try{
    mediaItems=[{id:'regional-pending',title:'Chicago Fire pending streaming',type:'Series',tvmazeShowId:'999999',platform:'Saved service',broadcastPlatform:'Saved service',scheduledEpisodeReleases:[{season:15,number:3,raw:new Date(Date.now()+2*86400000).toISOString().slice(0,10)}]}];
    mediaItems.push({id:'four-hour',title:'Timed episode',type:'Series',platform:'Saved service',broadcastPlatform:'Saved service',scheduledEpisodeReleases:[{season:1,number:2,raw:new Date(Date.now()+2*86400000).toISOString()}]});
    switchTab('recurring');renderDashboard();
    const recurring=document.querySelector('#recurring-weekly-dashboard'),name=recurring.querySelector('.release-pending')?.textContent,
     timedRelease=recurring.querySelector('[data-recurring-open="four-hour"]')?.textContent,
     recurringText=recurring.textContent,
     emptyHeights=[...recurring.querySelectorAll('.recurring-weekday:has(.release-empty)')].map(node=>node.getBoundingClientRect().height);
    selectedScheduleView='calendar';selectedCalendarRange='upcoming';switchTab('calendar');renderDashboard();
    const calendar=document.querySelector('#library-dashboard');
    return {name,timedRelease,recurringText,calendarText:calendar.textContent,emptyHeights,calendar:calendar.querySelector('.release-pending')?.textContent,undated:calendar.querySelectorAll('[data-dashboard-section="unknown"]').length};
   }finally{mediaItems=saved;selectedScheduleView=view;selectedCalendarRange=range;renderDashboard();}
  });
  assert.match(pendingSchedule.timedRelease,/Timed episode/,'timed releases remain listed');
  assert.doesNotMatch(pendingSchedule.recurringText,/estimated|airtime/i,'recurring view omits the removed wording');
  assert.doesNotMatch(pendingSchedule.calendarText,/estimated|airtime/i,'calendar omits the removed wording');
  assert.equal(pendingSchedule.name,undefined,'unconfirmed streaming does not add extra calendar panels');
  assert.equal(pendingSchedule.calendar,undefined,'the calendar contains only confirmed release cards');
  assert.equal(pendingSchedule.undated,0);assert.ok(pendingSchedule.emptyHeights.every(height=>height<65),'empty weekdays stay compact');
  assert.equal(await page.locator('.changelog-entry').count(),0,'startup does not construct the full hidden changelog');
  assert.equal(await page.locator('#library-entry').isVisible(),false,'Calendar hides Library navigation');
  await openCategory('Film');
  assert.equal(await page.evaluate(()=>{const node=mediaList.querySelector('.gallery-grid');render();return Boolean(node)&&node===mediaList.querySelector('.gallery-grid');}),true,'unchanged Films render retains its title grid');
  assert.equal(await page.locator('#media-list>.gallery-empty').count(),1,'empty Films shows one message');
  assert.equal(await page.locator('#empty-state').isVisible(),false,'no duplicate empty state below the grid');
  await page.locator('[data-tab="collection"]').click();
  // Exercise the actual weekly schedule DOM, not just its sorting helper.
  // Date order deliberately conflicts with local clock order (17:00 this
  // week vs 01:00 next week); an undated old show must not appear at all.
  phase='weekly schedule';
  const weeklyScreen=await page.evaluate(async()=>{
   const original=mediaItems,previousSchedule=selectedScheduleView,now=new Date(),target=new Date(now);
   target.setHours(12,0,0,0);
   target.setDate(target.getDate()+1);
   const day=target.getDay();
   const stamp=(weeks,hour)=>{
    const date=new Date(target);date.setDate(date.getDate()+weeks*7);date.setHours(hour,0,0,0);return date.toISOString();
   };
   const dateOnly=weeks=>{
    const date=new Date(target);date.setDate(date.getDate()+weeks*7);
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
   };
   let showSerial=90000;
   const make=(id,title,weeks,hour)=>({id,title,tvmazeShowId:String(++showSerial),platform:'Verified network',broadcastPlatform:'Verified network',type:'Series',status:'Watching',
    scheduledEpisodeReleases:weeks.map((week,i)=>({season:1,number:i+1,raw:hour===null?dateOnly(week):stamp(week,hour)}))});
   const evening=make('later-clock','17:00 programme',[-2,-1,0],17);
   const overnight=make('earlier-clock','01:00 programme',[-4,-3,1],1);
   const untimed=make('date-only','Time unknown programme',[-2,-1,0],null);
   // On Thursday, target is next Thursday and target-1 week is still today.
   // Keep this fixture genuinely expired on every weekday, beyond the 24h grace.
   const expired=make('expired','Unannounced returning programme',[-4,-3,-2],21);
   expired.nextEpisodeNum=4;expired.nextEpisodeDate='';
   const distant=make('distant-return','The Rookie',[8,9],20);
   const cachedReturn={...make('cached-return','The Rookie North',[8,9],21)};
   cachedReturn.recurringWeeklySchedule=weeklyReleasePattern(cachedReturn.scheduledEpisodeReleases);
   cachedReturn.scheduledEpisodeReleases=[];
   try{
    switchTab("recurring");mediaItems=[evening,overnight,untimed,expired,distant,cachedReturn,{...evening,id:'duplicate-clock',imdbId:'tt1234999'}];
    await WatchLogRegionalReleases.refresh(mediaItems,{country:releaseViewingCountry()},async()=>({ok:true,json:async()=>mediaItems.flatMap(item=>(item.scheduledEpisodeReleases?.length?item.scheduledEpisodeReleases:item.recurringWeeklySchedule?.episodes||[]).map(ep=>({season:ep.season,number:ep.number,airdate:String(ep.raw).slice(0,10),airtime:/^\d{4}-\d{2}-\d{2}$/.test(ep.raw)?'':'08:00',airstamp:ep.raw,_embedded:{show:{id:Number(item.tvmazeShowId),webChannel:{name:item.platform,country:{code:releaseViewingCountry()}}}}})))}));
    renderRecurringWeeklySchedule();
    const area=document.querySelector('#recurring-weekly-dashboard .release-week-list');
    return {cards:[...area.querySelectorAll('[data-recurring-open]')].map(node=>({
     title:node.querySelector('.release-show-title span')?.textContent,
     time:node.querySelector('.release-time')?.textContent,date:node.dataset.releaseAt
    })),posters:area.querySelectorAll('.calendar-poster img').length,legacyDays:document.querySelectorAll('#recurring-weekly-dashboard [data-recurring-day]').length,
    unannouncedPresent:document.querySelector('#recurring-weekly-dashboard')?.textContent.includes('Unannounced returning programme'),
    distantReturns:document.querySelectorAll('#recurring-weekly-dashboard [data-recurring-open="distant-return"],#recurring-weekly-dashboard [data-recurring-open="cached-return"]').length,
    counters:document.querySelectorAll('#recurring-weekly-dashboard .weekly-total').length,
    noHorizontalOverflow:document.documentElement.scrollWidth<=window.innerWidth};
   }finally{mediaItems=original;switchTab('collection');selectedScheduleView=previousSchedule;renderRecurringWeeklySchedule();}
  });
  assert.deepEqual(weeklyScreen.cards.map(card=>card.title),['01:00 programme','17:00 programme'],'recurring shows sort by weekday and clock rather than a fourteen-day timeline');
  assert.ok(weeklyScreen.cards.every(card=>!card.time.includes('TBA')),'dated cards require confirmed times');
  assert.ok(Date.parse(weeklyScreen.cards[0].date)>Date.parse(weeklyScreen.cards[1].date),'the weekly view folds different weeks into one weekday');
  assert.equal(weeklyScreen.posters,2,'every recurring release has a cover');
  assert.equal(weeklyScreen.legacyDays,7,'recurring shows use seven Monday–Sunday weekday groups');
  assert.equal(weeklyScreen.unannouncedPresent,false,'past release patterns cannot assign a weekday to an unannounced return');
  assert.equal(weeklyScreen.distantReturns,0,'confirmed and cached returns beyond two weeks do not appear in the weekly calendar');
  assert.equal(weeklyScreen.counters,0,'the clean calendar has no dashboard totals');
  assert.equal(weeklyScreen.cards.length,2,'duplicate entries do not inflate the schedule');
  assert.equal(weeklyScreen.noHorizontalOverflow,true,'weekly schedule fits the mobile viewport');
  console.log(engine.name()+': recurring clock order, undated returns, duplicate cards and mobile width passed');

  // Add and edit via the real form; external catalogue responses stay mocked.
  phase='search';
  await page.locator('[data-tab="collection"]').click();
  const navTab=tab=>page.locator('.bottom-tabs [data-tab="'+tab+'"]');
  const searchTab=navTab('search');
  const fixedDock=await page.evaluate(async()=>{
    const spacer=document.createElement('div');spacer.style.height='2400px';document.querySelector('main').append(spacer);
    const bounds=()=>{const {x,y}=document.querySelector('.bottom-tabs').getBoundingClientRect();return {x,y};};
    const before=bounds();
    for(let frame=0;frame<20&&window.scrollY<=800;frame++){
      window.scrollTo({top:900,behavior:'instant'});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    }
    const after=bounds(),scroll=window.scrollY;spacer.remove();window.scrollTo(0,0);return {before,after,scroll};
  });
  assert.ok(fixedDock.scroll>800,'the Library actually scrolled during the fixed-control test');
  assert.deepEqual(fixedDock.after,fixedDock.before,'the shared dock stays fixed while Library scrolls');
  const libraryScrollBeforeSearch=await page.evaluate(async()=>{window.scrollTo(0,160);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return window.scrollY;});
  // Compare expanded layouts without clicking the active tab: the preceding scroll test can leave the scroll-direction tracker mid-frame.
  await page.locator('.bottom-tabs').evaluate(node=>node.classList.remove('is-collapsed'));
  await page.waitForTimeout(400);
  const dock=page.locator('.bottom-tabs');
  const dockBeforeSearch=await dock.boundingBox();
  const rootOverflowBeforeSearch=await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY);
  const assertDockAligned=async label=>{
    const bounds=await dock.boundingBox();
    for(const edge of ['x','y','width','height'])assert.ok(Math.abs(bounds[edge]-dockBeforeSearch[edge])<=1,label+': '+edge);
  };
  await searchTab.click();
  await assertDockAligned('Search opens with the same dock as Library');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY),rootOverflowBeforeSearch,'Search does not lock the shared root viewport');
  assert.equal(await page.locator('#discovery-view').getAttribute('role'),'region');
  assert.equal(await searchTab.getAttribute('aria-current'),'page');
  assert.equal(new URL(page.url()).hash,'#/search');
  assert.equal(await page.locator('#discovery-query').evaluate(input=>input===document.activeElement),false,'opening Search does not force the keyboard open');
  assert.equal(await page.locator("#discovery-heading").evaluate(node=>{const {x,y,width,height}=node.getBoundingClientRect();return node.contains(document.elementFromPoint(x+width/2,y+height/2));}),true,"the Search heading is not covered");
  const fullSearch=await page.locator('#discovery-view').boundingBox();
  assert.ok(fullSearch.x<=1&&fullSearch.y<=1&&fullSearch.width>=389&&fullSearch.height>=843,'Search covers the whole page');
  assert.equal(await page.locator('#library-view').isVisible(),false,'Library artwork cannot show through Search');
  await page.waitForFunction(()=>{
    const dock=document.querySelector('.bottom-tabs'),active=dock.querySelector('.tab-btn[aria-current="page"]');
    return !!active&&Number(dock.style.getPropertyValue('--tab-position'))===[...dock.querySelectorAll('.tab-btn')].indexOf(active);
  });
  if(process.env.BROWSER_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.BROWSER_SCREENSHOT_DIR,engine.name()+'-search.png')});
  const firstBatch=await page.evaluate(()=>{
    window.savedSearchItems=mediaItems;
    mediaItems=Array.from({length:80},(_,i)=>({id:'batch-'+i,title:'Batch '+i,type:'Film'}));
    const input=document.querySelector('#discovery-query');
    input.value='Batch';input.dispatchEvent(new Event('input'));
    return document.querySelectorAll('[data-library-result]').length;
  });
  assert.ok(firstBatch>0&&firstBatch<80,'broad matches render in batches');
  await page.waitForFunction(()=>document.querySelectorAll('[data-library-result]').length===80);
  await page.locator('#discovery-query').fill('Bat');
  await page.locator('#discovery-query').fill('Batch 79');
  await page.waitForTimeout(220);
  assert.deepEqual(await page.locator('[data-library-result]').evaluateAll(nodes=>nodes.map(n=>n.dataset.libraryResult)),['batch-79'],'a stale batch cannot overwrite the current search');
  await page.evaluate(()=>{mediaItems=window.savedSearchItems;delete window.savedSearchItems;});
  await page.locator('#discovery-query').fill('B');
  assert.equal(await page.evaluate(()=>location.hash),'#/search?q=B');
  await page.evaluate(()=>history.back());
  await page.waitForFunction(expected=>document.querySelector('.bottom-tabs').dataset.activeTab==='collection'&&Math.abs(window.scrollY-expected)<=2,libraryScrollBeforeSearch);
  assert.equal(await page.locator('#discovery-view').isVisible(),false,'Back returns directly to Library without a stop for each query');
  await page.evaluate(()=>history.forward());
  await page.waitForFunction(()=>document.querySelector('#discovery-query').value==='B');
  assert.equal(await searchTab.getAttribute('aria-current'),'page','Forward restores the Search query and tab');
  await searchTab.click();
  assert.notEqual(await page.evaluate(()=>document.body.style.position),'fixed','Search keeps its own scroll area without fixing the whole body');
  await page.evaluate(()=>{
    window._searchOriginalViewport=Object.getOwnPropertyDescriptor(window,'visualViewport');
    window._searchKeyboardViewport={height:380,offsetTop:40};
    Object.defineProperty(window,'visualViewport',{configurable:true,value:window._searchKeyboardViewport});
    window.dispatchEvent(new Event('resize'));
  });
  assert.equal(await page.locator('.bottom-tabs').isVisible(),false,'navigation is hidden above the keyboard');
  const keyboardInput=await page.locator('#discovery-query').boundingBox();
  await page.evaluate(()=>{
    document.querySelector('#discovery-global').classList.remove('hidden');
    document.querySelector('#discovery-results').innerHTML='<div style="height:1800px">Long search results</div>';
    document.querySelector('#search-sheet-results').scrollTop=600;
  });
  const scrolledInput=await page.locator('#discovery-query').boundingBox();
  assert.ok(Math.abs(scrolledInput.y-keyboardInput.y)<=1,'results cannot scroll the search field out of view');
  const keyboardSheet=await page.locator('.search-sheet').boundingBox();
  assert.ok(keyboardSheet.y>=40&&keyboardSheet.y+keyboardSheet.height<=421,'the sheet stays above the simulated iPhone keyboard');
  assert.ok(await page.locator('#search-sheet-results').evaluate(node=>node.scrollTop)>0,'results have their own scroll area');
  await page.evaluate(()=>{
    window._searchKeyboardViewport.height=window.innerHeight;window._searchKeyboardViewport.offsetTop=40;
    window.dispatchEvent(new Event('resize'));
  });
  assert.equal(await dock.isVisible(),true,'navigation returns after keyboard dismissal');
  await assertDockAligned('Keyboard dismissal restores the dock to the same position');
  assert.equal(await page.locator('#discovery-view').evaluate(node=>node.style.getPropertyValue('--search-viewport-top')),'0px','stale iOS keyboard offsets are cleared');
  await page.evaluate(()=>{
    if(window._searchOriginalViewport)Object.defineProperty(window,'visualViewport',window._searchOriginalViewport);else delete window.visualViewport;
    delete window._searchOriginalViewport;delete window._searchKeyboardViewport;
    document.querySelector('#discovery-results').innerHTML='';document.querySelector('#discovery-results')._discoveryMarkup=null;
    document.querySelector('#discovery-global').classList.add('hidden');
    window.dispatchEvent(new Event('resize'));
  });
  await page.locator('#discovery-query').focus();await page.keyboard.press('Escape');
  assert.equal(await page.locator('#discovery-view').isVisible(),true,'Escape leaves the Search page open');
  assert.equal(await page.locator('#discovery-query').evaluate(input=>input===document.activeElement),false,'closing search dismisses keyboard input');
  await navTab('calendar').click();
  await assertDockAligned('Calendar uses the same dock position after Search');
  assert.equal(await searchTab.isVisible(),true,'Search remains in the dock on Calendar');
  await searchTab.click();
  assert.equal(await page.locator('[data-browse-format]').count(),0,'Search has no Movies/Series selection cards');
  assert.equal(await page.locator('#discovery-query').inputValue(),'');
  assert.equal(await page.locator('#discovery-format-filters').isVisible(),false,'the empty search page starts with just search');
  await page.locator('#discovery-query').fill('Browser Test Film');
  assert.equal(await page.locator('#discovery-format-filters').isVisible(),true,'format filters are optional once searching');
  await page.locator('#discovery-results .discovery-title').first().waitFor();
  // iOS keeps the keyboard open until the search input actually loses focus.
  await page.locator('#discovery-query').focus();
  await page.evaluate(()=>document.querySelector('#discovery-form').requestSubmit());
  assert.equal(await page.locator('#discovery-query').evaluate(input=>input===document.activeElement),false,'submitting search ends keyboard entry');
  await page.locator('#discovery-query').focus();
  await page.evaluate(()=>renderTitleSearch());
  assert.equal(await page.locator('#discovery-query').evaluate(input=>input===document.activeElement),true,'result updates do not interrupt typing');
  await page.evaluate(()=>{
   const target=document.querySelector('#discovery-results');
   for(const [name,y] of [['touchstart',300],['touchmove',260]]){
    const event=new Event(name,{bubbles:true});Object.defineProperty(event,'touches',{value:[{clientX:100,clientY:y}]});target.dispatchEvent(event);
   }
  });
  assert.equal(await page.locator('#discovery-query').evaluate(input=>input===document.activeElement),false,'browsing results dismisses keyboard entry');
  assert.equal(await page.locator('#discovery-query').inputValue(),'Browser Test Film','dismissal preserves the search');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).overscrollBehaviorY),'none','search suppresses viewport rubber banding');
  await page.locator('[data-discovery-filter="Series"]').click();
  await page.waitForFunction(()=>discoveryGlobalCompleteQuery==='Browser Test Film'&&!discoveryLoading);
  assert.equal(await page.locator('#discovery-results .discovery-title').filter({hasText:'Browser Test Film'}).isVisible(),false,'the Series filter excludes the film result');
  await page.locator('[data-discovery-filter="Film"]').click();
  await page.locator('#discovery-results .discovery-title').filter({hasText:'Browser Test Film'}).waitFor();
  await page.locator('#discovery-results summary').first().click();assert.equal(await page.locator('#discovery-results details').first().getAttribute('open'),'');
  await page.locator('#discovery-results .discovery-title').first().click();await page.locator('#discovery-detail').waitFor({state:'visible'});
  const gesture=async(selector,moves,{cancel=false,pointerType='touch'}={})=>{
   await page.locator(selector).evaluate((target,{moves,cancel,pointerType})=>{
    const emit=(type,[x,y])=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:11,pointerType,isPrimary:true,clientX:x,clientY:y}));
    emit('pointerdown',[100,100]);
    for(const point of moves)emit('pointermove',point);
    emit(cancel?'pointercancel':'pointerup',moves.at(-1));
   },{moves,cancel,pointerType});
  };
  const artworkGesture=async(selector,points,{cancel=false,notCancelable=false}={})=>{
   return page.locator(selector).evaluate((node,{points,cancel,notCancelable})=>{
    const sheet=node.closest('dialog'),origin=sheet.getBoundingClientRect().top;
    function emit(name,[x,y]){
     const event=new Event(name,{bubbles:true,cancelable:name!=='touchmove'||!notCancelable});
     const touch={identifier:29,clientX:x,clientY:y};
     Object.defineProperties(event,{touches:{value:name==='touchend'||name==='touchcancel'?[]:[touch]},changedTouches:{value:[touch]}});
     node.dispatchEvent(event);return event.defaultPrevented;
    }
    emit('touchstart',[150,210]);
    const prevented=points.map(point=>emit('touchmove',point));
    const travel=Math.round(sheet.getBoundingClientRect().top-origin),dragging=sheet.classList.contains('sheet-dragging');
    const offset=sheet.style.getPropertyValue('--sheet-travel');
    emit(cancel?'touchcancel':'touchend',points.at(-1));
    return {prevented,travel,dragging,offset};
   },{points,cancel,notCancelable});
  };
  const dismissByHandle=async selector=>{
   const handle=page.locator(selector);
   await handle.waitFor();
   await handle.evaluate(node=>Promise.all(node.closest("dialog").getAnimations().map(animation=>animation.finished.catch(()=>{}))));
   assert.equal(await handle.evaluate(node=>{
    const {x,y,width,height}=node.getBoundingClientRect();
    return document.elementFromPoint(x+width/2,y+height/2)===node&&getComputedStyle(node).touchAction==='none';
   }),true,'the visible grabber is a touch target');
   const distance=await handle.evaluate(node=>Math.ceil(node.closest('dialog').getBoundingClientRect().height*.6));
   if(engine.name()!=='chromium')return gesture(selector,[[101,140],[102,100+distance]]);
   const client=await context.newCDPSession(page),{x,y,width,height}=await handle.boundingBox();
   const point={x:Math.round(x+width/2),y:Math.round(y+height/2)};
   try{
    await handle.evaluate(node=>{
     const dialog=node.closest('dialog');
     window._sheetGestureEvents=[];
     for(const type of ['pointerdown','pointermove','pointerup','pointercancel']){
      dialog.addEventListener(type,event=>window._sheetGestureEvents.push([type,event.pointerType,event.isPrimary,event.target.className,event.clientY]),{once:true,capture:true});
     }
    });
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y+38}]});
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y+distance}]});
    const dialog=handle.locator('xpath=ancestor::dialog');
    assert.equal(await dialog.evaluate(node=>node.open&&node.classList.contains('sheet-dragging')),true,'crossing halfway keeps the sheet open until release');
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await dialog.waitFor({state:'hidden',timeout:4000}).catch(async error=>{
     console.error('Handle drag events',await page.evaluate(()=>window._sheetGestureEvents));throw error;
    });
   }finally{await client.detach();}
  };
  const resultTitle=page.locator('#discovery-results .discovery-title').first();
  await page.locator('#discovery-detail').evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  const cataloguePull=await artworkGesture('#discovery-detail-art',[[151,260]],{cancel:true});
  assert.deepEqual(cataloguePull,{prevented:[true],travel:50,dragging:true,offset:'50px'},'catalogue artwork can start a tracked pull');
  await page.waitForFunction(()=>!document.querySelector('#discovery-detail').classList.contains('sheet-dragging'));
  await dismissByHandle('#discovery-detail .sheet-handle');
  await page.locator('#discovery-detail').waitFor({state:'hidden'});
  assert.equal(await page.locator('#discovery-query').inputValue(),'Browser Test Film');
  assert.equal(await page.locator('[data-discovery-filter="Film"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#discovery-results details').first().getAttribute('open'),'');
  await resultTitle.click();
  await page.locator('[data-discovery-detail-source] a[href="https://www.imdb.com/title/tt1234567/"]').waitFor();
  assert.ok((await page.locator('.discovery-full-description').textContent()).length>100);
  const discoveryMore=page.locator('[data-discovery-description] [data-description-toggle]');
  await discoveryMore.waitFor({state:'visible'});
  const previewHeight=await page.locator('.discovery-full-description').evaluate(node=>node.clientHeight);
  await discoveryMore.click();assert.equal(await discoveryMore.getAttribute('aria-expanded'),'true');
  assert.ok(await page.locator('.discovery-full-description').evaluate(node=>node.clientHeight)>previewHeight,'More reveals the whole description');
  await discoveryMore.click();assert.equal(await discoveryMore.getAttribute('aria-expanded'),'false');

  await page.locator('#discovery-detail-add').click();
  await page.waitForFunction(()=>!localSaveInFlight&&!cloudSaveInFlight&&mediaItems.length===1,{timeout:12000}).catch(async error=>{
   console.error('Catalogue quick-add save state',await page.evaluate(()=>({
    mediaCount:mediaItems.length,media:mediaItems.map(item=>({id:item.id,title:item.title})),
    localSaving:Boolean(localSaveInFlight),cloudSaving:Boolean(cloudSaveInFlight),
    localPending:typeof localSyncPending==='function'?localSyncPending():null,
    cloudPending:typeof hasPending==='function'?hasPending():null,
    syncText:document.querySelector('#sync-status')?.textContent||'',
    detailOpen:document.querySelector('#discovery-detail')?.open
   })));
   throw error;
  });
  assert.equal(await page.locator('#modal').isVisible(),false,'catalogue Add saves directly without a form');
  assert.equal(items[0].status,'Planned');
  assert.ok(items[0].createdAt,'quick adds preserve their original addition date');
  assert.equal(items[0].title,'Browser Test Film');
  await page.locator('#discovery-library-results [data-library-result]').waitFor();
  assert.equal(await page.locator('#discovery-results [data-discovery-add]').count(),0,'saved global results move into the Library section');
  const matchingCatalogRequests=()=>catalogQueries.filter(query=>query==='browser test').length;
  const beforeLocalSearch=matchingCatalogRequests();
  await page.locator('#discovery-query').fill('Browser Test');
  await page.locator('[data-discovery-filter="All"]').click();
  await page.locator('#discovery-library-results [data-library-result]').waitFor();
  await page.waitForTimeout(600);
  assert.equal(matchingCatalogRequests(),beforeLocalSearch,'typing a saved-title match makes no global search requests');
  assert.equal(await page.locator('#discovery-search-global').isVisible(),true);
  await page.locator('#discovery-search-global').click();
  await page.locator('#discovery-results .discovery-title').waitFor();
  assert.ok(matchingCatalogRequests()>beforeLocalSearch,'global search remains available on request');
  assert.equal(await page.locator('#discovery-library-results [data-library-result]').count(),1);
  assert.equal(await page.locator('#discovery-results .discovery-title').count(),1,'the saved film is not duplicated in global results');
  const groups=await page.locator('#discovery-library,#discovery-global').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().top));assert.ok(groups[0]<groups[1],'Library matches stay above global results');
  await page.locator('#discovery-library-results .discovery-actions [data-library-open]').click();
  assert.equal(await page.locator('.gallery-detail-tabs').count(),0);assert.equal(await page.locator('#gallery-info-panel').isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Edit film',exact:true}).isVisible(),true);
  assert.ok(await page.locator('.gallery-detail .hero-copy .hero-status').isVisible());
  assert.ok(await page.locator('.gallery-detail .hero-copy [data-series-edit]').isVisible());
  assert.equal(await page.locator('[data-gallery-watch-next]').count(),0,'films do not show an episode action');
  assert.equal(await page.locator('#modal').isVisible(),false,'viewing a saved search result is not editing it');
  const savedHandle='.gallery-detail .sheet-handle';
  const openGallery=page.locator('.gallery-detail');
  const inspectDrag=await page.locator(savedHandle).evaluate(async node=>{
   const sheet=node.closest('dialog');
   await Promise.all(sheet.getAnimations().map(animation=>animation.finished.catch(()=>{})));
   const origin=sheet.getBoundingClientRect().top;
   const distance=Math.floor(sheet.getBoundingClientRect().height*.45);
   const emit=(name,y)=>node.dispatchEvent(new PointerEvent(name,{bubbles:true,pointerId:12,pointerType:'touch',isPrimary:true,clientX:100,clientY:y}));
   emit('pointerdown',100);emit('pointermove',100+distance);
   const result={motion:Math.round(sheet.getBoundingClientRect().top-origin),distance,backdrop:getComputedStyle(sheet,'::backdrop').backgroundColor,open:sheet.open};
   emit('pointerup',100+distance);
   return result;
  });
  assert.equal(inspectDrag.motion,inspectDrag.distance,'the sheet follows the finger at less than halfway');
  assert.equal(inspectDrag.backdrop,'rgba(0, 0, 0, 0)','the previous page is not obscured while dragging');
  assert.equal(inspectDrag.open,true);
  await page.waitForFunction(()=>!document.querySelector('.gallery-detail').classList.contains('sheet-dragging'));
  assert.equal(await openGallery.isVisible(),true,'releasing below halfway returns the sheet to its starting position');
  assert.equal(await openGallery.evaluate(node=>getComputedStyle(node).translate),'none');
  assert.equal(await openGallery.evaluate(node=>node.getAnimations().some(a=>a.animationName==='detail-arrive')),false,'snap-back does not replay the entrance animation');
  for(const [target,moves,options] of [
   ['.gallery-detail-body',[[102,220]],{}],
   [savedHandle,[[101,136]],{}],
   [savedHandle,[[101,20]],{}],
   [savedHandle,[[220,112],[220,240]],{}],
   [savedHandle,[[101,220]],{cancel:true}],
   [savedHandle,[[101,220]],{pointerType:'mouse'}],
  ]){
   await gesture(target,moves,options);
   await page.waitForFunction(()=>!document.querySelector('.gallery-detail').classList.contains('sheet-dragging'));
   assert.equal(await openGallery.isVisible(),true,'cancelled and off-axis touches do not close the sheet');
  }
  assert.equal(await page.locator('.gallery-detail-body').evaluate(node=>getComputedStyle(node).touchAction),'auto');
  const hero='.gallery-detail-body > .gallery-art';
  const lowerPull=await artworkGesture('.gallery-detail [data-gallery-watch-summary]',[[150,275]],{cancel:true});
  assert.equal(lowerPull.dragging,true,'a downward swipe can begin below the poster at the top of the sheet');
  await page.waitForFunction(()=>!document.querySelector('.gallery-detail').classList.contains('sheet-dragging'));
  for(const [selector,points,options] of [
   [hero,[[151,150]],{}],
   [hero,[[220,215]],{}],
   [hero,[[150,290]],{notCancelable:true}],
   ['.gallery-detail [data-series-edit]',[[150,290]],{}],
   ['.gallery-detail .gallery-info-panel',[[150,290]],{}],
  ]){
   const move=await artworkGesture(selector,points,options);
   assert.equal(move.prevented.some(Boolean),false,'artwork swipe does not intercept scrolling, controls or a native gesture already in progress');
   assert.equal(move.dragging,false);
  }
  const scrollDistance=await openGallery.evaluate(node=>{
   // The film fixture can fit on one screen. Make its scroll range deterministic.
   const spacer=document.createElement('div');spacer.dataset.swipeTestSpacer='';spacer.style.height='100vh';
   node.querySelector('.gallery-detail-body').append(spacer);
   node.scrollTop=90;return node.scrollTop;
  });
  assert.ok(scrollDistance>1,'the saved-title sheet can scroll');
  assert.equal((await artworkGesture(hero,[[150,280]])).dragging,false,'a scrolled sheet keeps normal downward scrolling');
  await openGallery.evaluate(async node=>{
   node.querySelector('[data-swipe-test-spacer]').remove();node.scrollTop=0;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   await Promise.all(node.getAnimations().map(animation=>animation.finished.catch(()=>{})));
  });
  const artHeight=await openGallery.evaluate(node=>node.getBoundingClientRect().height);
  const artDistance=Math.ceil(artHeight*.6);
  if(engine.name()==='chromium'){
   const client=await context.newCDPSession(page);
   const artPoint=await page.locator(hero).evaluate(node=>{
    const rect=node.getBoundingClientRect(),x=Math.round(rect.x+rect.width/2),y=Math.round(Math.max(100,rect.top+115));
    return {x,y,hitsArt:node.contains(document.elementFromPoint(x,y))};
   });
   assert.equal(artPoint.hitsArt,true,'native gesture starts on the poster below the handle');
   const {x,y}=artPoint;
   try{
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+50}]});
    await page.waitForFunction(()=>document.querySelector('.gallery-detail').classList.contains('sheet-dragging'),null,{timeout:3000});
    assert.equal(await openGallery.evaluate(node=>Math.round(node.getBoundingClientRect().top)),50,'native poster swipe moves the sheet with the finger');
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+artDistance}]});
    assert.equal(await openGallery.isVisible(),true,'the poster swipe closes only after lift');
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   }finally{await client.detach();}
  }else{
   const pull=await artworkGesture(hero,[[151,252],[151,210+artDistance]]);
   assert.deepEqual(pull.prevented,[true,true]);
   assert.equal(pull.dragging,true);
   assert.equal(pull.offset,artDistance+'px','WebKit tracks the exact finger delta');
   assert.ok(pull.travel>=artDistance*.9,'WebKit visibly moves the sheet with the finger');
  }
  await page.waitForFunction(()=>!window.location.hash.startsWith('#/title/'));
  await page.waitForFunction(()=>document.querySelector('.bottom-tabs').dataset.activeTab==='search');
  assert.equal(await page.locator('#discovery-query').inputValue(),'Browser Test','title details return to Search with the query intact');
  await page.locator('[data-tab="collection"]').click();
  const searchButton=await searchTab.boundingBox();
  const tapSearch=()=>page.touchscreen.tap(searchButton.x+searchButton.width/2,searchButton.y+searchButton.height/2);
  await tapSearch();
  await tapSearch();
  assert.equal(await page.locator('#discovery-query').inputValue(),'','Search control returns to Search home');
  assert.equal(await page.locator('#discovery-query').evaluate(input=>input===document.activeElement),true,'double tapping Search focuses the input for keyboard entry');
  await page.locator('#discovery-manual').click();await page.locator('#modal').waitFor({state:'visible'});await page.locator('#close-modal').click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  await navTab('collection').click();
  await page.locator('[data-tab="collection"]').click();
  phase='gallery';
  await page.locator('[data-tab="collection"]').click();
  assert.equal(await page.getByRole('heading',{name:'Next to watch',exact:true}).count(),0);
  assert.equal(await page.locator('[data-gallery-category]').count(),2,'Library offers separate Shows and Films pages');
  assert.equal(await page.locator('.gallery-grid').count(),0);
  await page.evaluate(()=>{mediaItems[0].status='Watched';mediaItems[0].filmReleaseDate='2020-02-14';mediaItems[0].date='2026-09-21';render();});
  await openCategory('Film');await page.locator('#film-status').selectOption('Watched');
  await page.locator('#film-filter').click();
  await page.locator('.library-filter-panel #library-collection-select').waitFor({state:'visible'});
  assert.equal(await page.locator('.library-filter-panel #library-collection-select').isVisible(),true,'status and collection controls share one filter panel');
  const beforeCollectionTest=await page.evaluate(()=>{const prior=structuredClone(mediaItems[0]);mediaItems[0]={...prior,favorite:true,lists:['Weekend & films']};render();return prior;});
  await page.locator('#library-collection-select').selectOption('favourites');
  assert.equal(await page.locator('.gallery-tile').count(),1,'Favourites combines with the Watched status');
  await page.locator('#library-collection-select').selectOption('list:Weekend & films');
  assert.equal(await page.locator('.gallery-tile').count(),1,'user-created collection names filter the library');
  await page.locator('[data-smart-view-save]').click();
  await page.locator('#smart-view-name').fill('Weekend films');
  await page.locator('#confirm-save-smart-view').click();
  await page.locator('#library-collection-select').selectOption('');
  await page.locator('#film-status').selectOption('Paused');
  await page.locator('[data-smart-view-apply]').click();
  assert.equal(await page.locator('#library-collection-select').inputValue(),'list:Weekend & films');
  assert.equal(await page.locator('.filter-pills [aria-pressed=true]').getAttribute('data-filter'),'Watched');
  await page.locator('[data-smart-view-remove]').click();
  assert.equal(await page.locator('[data-smart-view-apply]').count(),0);
  await page.locator('#library-collection-select').selectOption('');
  await page.evaluate(prior=>{mediaItems[0]=prior;render();},beforeCollectionTest);
  assert.equal(await page.locator('.gallery-grid').count(),1,'one Films grid');
  assert.equal(await page.locator('.filter-pills [aria-pressed=true]').getAttribute('data-filter'),'Watched');
  assert.ok(await page.locator('.gallery-grid .badge.watched').isVisible());
  const posterBounds=await page.locator('.gallery-grid .gallery-art').first().boundingBox();
  assert.ok(Math.abs(posterBounds.height/posterBounds.width-1.5)<.02,'the default grid keeps portrait artwork at 2:3');
  assert.match(await page.locator('.gallery-tile small').first().textContent(),/2020/);
  assert.equal(await page.locator('[data-gallery-manage]').count(),1);
  assert.equal(await page.locator('.gallery-section [data-gallery-manage]').count(),0);
  assert.equal(await page.locator('[data-gallery-total-count]').textContent(),'1');
  await page.getByRole('button',{name:'Manage movies titles',exact:true}).click();
  assert.equal(await page.locator('#bulk-title-options label').count(),1);
  assert.match(await page.locator('#bulk-title-options').textContent(),/Browser Test Film/);
  await page.getByRole('button',{name:'Mark watched',exact:true}).click();
  assert.equal(await page.locator('#bulk-manage-status').textContent(),'Select at least one title.');
  await page.getByRole('button',{name:'Close bulk actions',exact:true}).click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  const requestsBeforeOverview=detailRequests.length;
  await page.locator('.gallery-tile').first().click();
  assert.equal(await page.locator('.gallery-detail-tabs').count(),0);assert.equal(await page.locator('#gallery-info-panel').isVisible(),true);
  const sameHeader=await page.evaluate(async()=>{
   const header=document.querySelector('.gallery-detail-header');
   WatchLogGallery.refreshCurrent();
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   return document.querySelector('.gallery-detail-header')===header;
  });
  assert.equal(sameHeader,true,'refreshing an unchanged title keeps its existing dialog DOM');
  assert.ok(detailRequests.length<=requestsBeforeOverview+1,'combined film page needs at most one lookup');
  const beforeFilmAvailability=availabilityRequests.length;

  await page.waitForFunction(()=>document.querySelector('[data-gallery-details]').textContent.includes('coastal town'));
  assert.equal(await page.getByRole('heading',{name:'UK availability',exact:true}).count(),0);
  assert.equal(availabilityRequests.length,beforeFilmAvailability,'viewing Details no longer makes a separate UK availability request');
  assert.equal(await page.locator('[data-gallery-details] dt').last().textContent(),'Platform');
  assert.equal(await page.locator('[data-gallery-details] a').count(),0,'the compact facts panel omits source rows');
  await dismissByHandle('.gallery-detail .sheet-handle');
  await page.waitForFunction(()=>!window.location.hash.startsWith('#/title/'));
  assert.equal(await page.locator('.bottom-tabs').getAttribute('data-active-tab'),'collection');
  assert.equal(await page.locator('.filter-pills [aria-pressed=true]').getAttribute('data-filter'),'Watched','swipe restores the same Library filter');
  await page.locator('#film-status').selectOption('All');await page.locator('[data-library-back]').click();
  // Cinema dates are available independently of the streaming provider response.
  await page.evaluate(async()=>{
   openAdd();
   await selectSuggestion({title:'Dune: Part Three',format:'Film',year:'2026',imdbId:'tt31378509',source:'imdb'});
  });
  await page.waitForFunction(()=>document.querySelector('#uk-platform-note').textContent.includes('No UK streaming'));
  assert.equal(await page.locator('#film-release-date').inputValue(),'2026-12-18');
  assert.equal(await page.locator('#film-release-time').inputValue(),'');
  assert.match(await page.locator('#film-verify-note').textContent(),/UK cinema/);
  assert.equal(await page.locator('#uk-platform option[value="Cinema"]').count(),1);
  assert.equal(await page.locator('#platform').inputValue(),'');
  assert.equal(await page.locator('.weekly-release-preference').isVisible(),false);
  await page.locator('#close-modal').click();
  await page.evaluate(async()=>{
   const item={id:'legacy-film',title:'Dune: Part Three',type:'Film',releaseYear:'2026',imdbId:'tt31378509',
    status:'Planned',filmReleaseDate:'',metadataUpdatedAt:new Date().toISOString()};
   mediaItems.push(item);
   try{await openEdit(item.id);}finally{mediaItems=mediaItems.filter(row=>row.id!==item.id);}
  });
  assert.equal(await page.locator('#film-release-date').inputValue(),'2026-12-18','a fresh but blank saved record is checked again');
  await page.locator('#close-modal').click();
  await page.evaluate(()=>openEdit(mediaItems[0].id));await page.locator('#platform').fill('Cinema');await page.locator('#film-release-time').fill('08:30');await page.locator('#save-btn').click();
  await page.waitForFunction(()=>mediaItems[0]?.platform==='Cinema'&&!cloudSaveInFlight&&!localSaveInFlight&&!queuedCloudSnapshot&&!queuedLocalSnapshot,null,{timeout:10000});assert.equal(items[0].platform,'Cinema');
  assert.equal(items[0].filmReleaseDate,'2020-02-14T08:30:00.000Z','the real film form saves the confirmed GMT instant');
  await page.evaluate(()=>openEdit(mediaItems[0].id));assert.equal(await page.locator('#film-release-date').inputValue(),'2020-02-14');assert.equal(await page.locator('#film-release-time').inputValue(),'08:30');await page.locator('#close-modal').click();
  await page.evaluate(()=>openMediaRow(mediaItems[0].id));
  assert.equal(await page.locator('[data-gallery-watch-summary] p').last().textContent(),'Watched in theatre');
  assert.equal(await page.locator('.gallery-detail [role=tab]').count(),0);
  await page.locator('[data-gallery-details] dt').last().waitFor();
  assert.equal(await page.locator('[data-gallery-details] dd').last().textContent(),'Cinema','Details shows the saved platform without changing theatre wording in Overview');
  await page.locator('[data-gallery-close]').click();
  phase='editor local write races';
  const editor=page.locator('#modal'),save=page.locator('#save-btn'),platform=page.locator('#platform');
  const holdLocalWrite=()=>page.evaluate(()=>{
   const original=saveCache;
   window.finishEditorWrite=null;
   saveCache=async (...args)=>{
    saveCache=original;
    const succeeds=await new Promise(resolve=>{window.finishEditorWrite=resolve;});
    if(!succeeds)throw new Error('Test: on-device save failed');
    return original(...args);
   };
  });
  const waitForHeldWrite=()=>page.waitForFunction(()=>typeof window.finishEditorWrite==='function');
  const finishLocalWrite=succeeds=>page.evaluate(value=>window.finishEditorWrite(value),succeeds);
  const waitForSync=()=>page.waitForFunction(()=>!localSaveInFlight&&!cloudSaveInFlight&&!queuedCloudSnapshot&&!queuedLocalSnapshot);
  await page.evaluate(()=>openEdit(mediaItems[0].id));
  await platform.fill('First platform');
  await holdLocalWrite();await save.click();await waitForHeldWrite();
  assert.equal(await save.isDisabled(),true,'the same draft cannot submit twice during a write');
  await platform.fill('Cinema'); // An intentional revert to the value from before the first save.
  await finishLocalWrite(true);await waitForSync();
  assert.equal(await editor.isVisible(),true,'a newer platform edit must stay open');
  assert.equal(await platform.inputValue(),'Cinema');
  assert.equal(items[0].platform,'First platform','only the submitted value was in the first write');
  await save.click();await editor.waitFor({state:'hidden'});await waitForSync();
  assert.equal(items[0].platform,'Cinema','the next Save persists the revert rather than confusing it with a stale field');

  await page.evaluate(()=>openEdit(mediaItems[0].id));
  await platform.fill('Retry platform');
  await holdLocalWrite();await save.click();await waitForHeldWrite();
  await page.locator('#film-release-date').fill('2020-02-15');
  await page.locator('#film-release-date').fill('2020-02-14');
  const failedWriteNotice=page.waitForEvent('dialog',{timeout:5000}).then(async dialog=>{
   const message=dialog.message();await dialog.accept();return message;
  });
  const [failureMessage]=await Promise.all([failedWriteNotice,finishLocalWrite(false)]);
  assert.equal(failureMessage,'Test: on-device save failed');
  await page.waitForFunction(()=>!document.querySelector('#save-btn').disabled);
  assert.equal(await editor.isVisible(),true,'a failed write still belongs to this draft after its fields change');
  assert.equal(items[0].platform,'Cinema');
  await holdLocalWrite();await save.click();await waitForHeldWrite();
  assert.equal(await editor.isVisible(),true,'retry must wait for a new local write even when the optimistic value matches');
  await finishLocalWrite(true);await editor.waitFor({state:'hidden'});await waitForSync();
  assert.equal(items[0].platform,'Retry platform');
  assert.equal(items[0].filmReleaseDate,'2020-02-14T08:30:00.000Z');

  // Seed a verified schedule through the same persistence code used by imports.
  phase='episode tracking';
  await page.evaluate(async()=>{
   mediaItems.push({id:'show',title:'Test Series',type:'Series',status:'Planned',platform:'Netflix',broadcastPlatform:'Netflix',tvmazeShowId:'12',imdbId:'tt1234568',episodeImages:{1:{1:'https://static.tvmaze.com/episode-one.jpg'}},episodeImagesSource:'TVMaze',episodeScheduleVerified:true,releasedEpisodes:{1:[1,2,3]},airedEpisodeCounts:{1:3},episodeCounts:{1:4},watchedEpisodes:{},metadataUpdatedAt:new Date().toISOString(),seriesReleaseDate:'2020-01-01'});
   await persistLibrary(mediaItems);render();openEpisodeTracker('show');
  });
  await page.locator('#episode-watch-next').click();await page.getByRole('button',{name:'Undo',exact:true}).click();
  await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.equal(await page.locator('#episode-tracker-grid [data-season="1"][data-episode="1"]').getAttribute('aria-pressed'),'false');
  await page.locator('#episode-tracker-grid [data-season="1"][data-episode="2"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[1,2]});
  assert.equal(await page.locator('#episode-tracker-grid [data-episode="1"]').getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{});
  await page.locator('#episode-tracker-grid [data-season="1"][data-episode="2"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  await page.locator('#episode-tracker-grid [data-season="1"][data-episode="1"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[2]});
  await page.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[1,2]});
  await page.locator('#episode-tracker-grid [data-season="1"][data-episode="1"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[2]});
  await page.locator('#episode-tracker-grid [data-season="1"][data-episode="2"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{});
  await page.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[2]},'Undo restores the exact previous map, including gaps');
  await page.locator('#episode-tracker-grid [data-season="1"][data-episode="3"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[1,2,3]});
  await page.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[2]},'Undo keeps episodes watched before catch-up');
  assert.equal(await page.locator('#episode-tracker-grid [data-episode="4"]').count(),0);
  await page.locator('#close-episode-tracker').click();
  phase='episode artwork';
  await page.evaluate(()=>{
   const item=mediaItems.find(row=>row.id==='show');
   item.releasedEpisodes={1:Array.from({length:18},(_,index)=>index+1),2:[1,2,3]};item.airedEpisodeCounts={1:18,2:3};item.episodeCounts={1:18,2:4};
   item.episodeTitles={1:{1:'A Longer Episode Title That Wraps Without Squeezing the Artwork'}};render();
  });
  await openSavedShows();
  phase='category management';
  assert.equal(await page.locator('[data-gallery-manage]').count(),1);
  assert.equal(await page.locator('.gallery-section [data-gallery-manage]').count(),0);
  assert.equal(await page.locator('.bulk-toolbar').count(),0);
  assert.equal(await page.locator('[data-gallery-total-count]').textContent(),'1');
  assert.equal(await page.locator('[data-gallery-total-count]').evaluate(count=>count.nextElementSibling.matches('[data-gallery-manage]')),true);
  for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:844});
   await page.locator('[data-gallery-manage]').scrollIntoViewIfNeeded();
   const layout=await page.locator('[data-gallery-manage]').evaluate(button=>{
    const bounds=button.getBoundingClientRect();
    return {position:getComputedStyle(button).position,width:bounds.width,height:bounds.height,right:bounds.right,overflow:document.documentElement.scrollWidth>innerWidth};
   });
   assert.ok(!['fixed','sticky'].includes(layout.position));
   assert.ok(layout.width>=44&&layout.height>=44&&layout.right<=width);
   assert.equal(layout.overflow,false);
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-filter="Watched"]').click();
  assert.equal(await page.locator('.gallery-tile').count(),0);
  assert.equal(await page.locator('[data-gallery-total-count]').textContent(),'1','total includes tracked titles outside the active filter');
  await page.getByRole('button',{name:'Manage series titles',exact:true}).click();
  assert.equal(await page.locator('#bulk-title-options label').count(),1);
  assert.equal(await page.locator('#bulk-title-options input').inputValue(),'show');
  assert.doesNotMatch(await page.locator('#bulk-title-options').textContent(),/Browser Test Film/);
  await page.getByRole('button',{name:'Close bulk actions',exact:true}).click();
  await page.locator('[data-filter="All"]').click();
  phase='episode artwork';
  await page.locator('[data-gallery-item="show"]').first().click();
  assert.equal(await page.locator('.gallery-season-list').isVisible(),true);assert.equal(await page.locator('.gallery-detail [role=tab]').count(),0);
  assert.equal(await page.locator('.gallery-series-detail').count(),1,'series retain the updated season cards');
  const badge=page.locator('[data-gallery-viewing-status]');
  const originalStatus=await badge.inputValue(),originalProgress=await page.evaluate(()=>JSON.stringify(mediaItems.find(item=>item.id==='show').watchedEpisodes));
  assert.deepEqual(await badge.locator('option').evaluateAll(options=>options.map(option=>option.value)),['Watched','Watching','Planned','Paused','Dropped']);
  assert.equal(await badge.evaluate(select=>select.tagName),'SELECT','status opens the native picker');
  await badge.selectOption('Paused');
  await page.waitForFunction(()=>!episodeLogBusy.size&&!localSaveInFlight&&!cloudSaveInFlight&&!queuedCloudSnapshot&&!queuedLocalSnapshot&&mediaItems.find(item=>item.id==='show').status==='Paused');
  assert.equal(items.find(item=>item.id==='show').status,'Paused');
  assert.equal(await page.locator('#modal').isVisible(),false,'status changes without opening the full editor');
  assert.equal(await page.evaluate(()=>JSON.stringify(mediaItems.find(item=>item.id==='show').watchedEpisodes)),originalProgress);
  await badge.selectOption(originalStatus);
  await page.waitForFunction(status=>!episodeLogBusy.size&&!localSaveInFlight&&!cloudSaveInFlight&&!queuedCloudSnapshot&&!queuedLocalSnapshot&&mediaItems.find(item=>item.id==='show').status===status,originalStatus);
  assert.equal(await badge.inputValue(),originalStatus);
  const synopsisToggle=page.locator('[data-gallery-synopsis]'),moreDetails=page.locator('[data-gallery-more-details]');
  await synopsisToggle.waitFor();assert.equal(await synopsisToggle.getAttribute('aria-expanded'),'false');
  assert.equal(await moreDetails.evaluate(node=>node.open),false);
  assert.equal(await moreDetails.locator('dl').isVisible(),false,'metadata stays collapsed by default');
  await synopsisToggle.click();assert.equal(await synopsisToggle.getAttribute('aria-expanded'),'true');
  assert.equal(await moreDetails.evaluate(node=>node.open),false,'expanding synopsis never opens other metadata');
  await moreDetails.locator('summary').click();assert.equal(await moreDetails.evaluate(node=>node.open),true);
  assert.equal(await synopsisToggle.getAttribute('aria-expanded'),'true','metadata expansion does not change synopsis');
  await synopsisToggle.click();assert.equal(await synopsisToggle.getAttribute('aria-expanded'),'false');
  assert.equal(await moreDetails.evaluate(node=>node.open),true,'collapsing synopsis does not collapse metadata');
  await moreDetails.locator('summary').click();assert.equal(await moreDetails.evaluate(node=>node.open),false);
  assert.equal(await page.locator('.gallery-season-list').isVisible(),true,'episodes remain present throughout both expansions');
  assert.equal(await page.locator('#gallery-info-panel').evaluate(node=>node.nextElementSibling.id),'gallery-watch-panel','episode list follows the compact synopsis');
  assert.equal(await page.locator('.gallery-detail-body>.gallery-art').count(),1,'series retain their main cover above the episode list');
  assert.equal(await page.locator(".gallery-detail").getByText("Where to Watch",{exact:true}).count(),0,"provider card stays removed for titles with a saved platform");
  await page.locator('.gallery-detail-body>.gallery-art img').waitFor({state:'visible'});
  assert.equal(await page.locator('.gallery-detail-body>.gallery-art img').getAttribute('src'),'https://static.tvmaze.com/series-poster.jpg','the main cover uses the show artwork');
  const cover=page.locator('.gallery-detail-body>.gallery-art img');
  const coverBox=await cover.boundingBox(),viewport=page.viewportSize();
  assert.equal(coverBox.width,viewport.width,'series artwork fills the phone width');
  assert.ok(Math.abs(coverBox.height/coverBox.width-1.08)<.02,'cover height follows the phone reference');
  const headerStyle=await cover.evaluate(img=>{
   const header=img.closest('dialog').querySelector('header');
   return [getComputedStyle(img).objectPosition,getComputedStyle(img).filter,
    getComputedStyle(header).backdropFilter||getComputedStyle(header).webkitBackdropFilter||'none'];
  });
  assert.deepEqual(headerStyle,['50% 0%','none','none'],'the top of the poster is visible and sharp behind navigation');
  phase='release banner';
  try{
   await page.waitForFunction(()=>!cloudSyncInFlight&&!cloudSaveInFlight&&!localSaveInFlight&&!metadataRefreshInFlight.size);
   await page.evaluate(()=>{
    clearTimeout(cloudSyncTimer);cloudSyncTimer=null;
    const index=mediaItems.findIndex(item=>item.id==='show'),raw=new Date(Date.now()+3000).toISOString();
    window._releaseBarRestore={item:mediaItems[index],refresh:scheduleMetadataRefresh};
    scheduleMetadataRefresh=async()=>false;
    mediaItems[index]={...mediaItems[index],airingSeason:15,nextSeasonNum:null,nextSeasonDate:'',nextEpisodeNum:5,nextEpisodeDate:raw,scheduledEpisodeReleases:[{season:15,number:5,raw}]};
    WatchLogGallery.refreshCurrent();window._releaseBarSeason=document.querySelector('.gallery-season');
   });
   const bar=page.locator('.gallery-detail .reminder');
   assert.match(await bar.textContent(),/S15 E5 Next Episode/);
   const actionWithBanner=page.locator('[data-gallery-watch-next]');
   const bannerSize=await actionWithBanner.evaluate(button=>({
    button:button.getBoundingClientRect().height,
    reminder:button.parentElement.querySelector(':scope > .reminder')?.getBoundingClientRect().height,
   }));
   assert.ok(bannerSize.reminder>0,'the scheduled fixture has a release banner');
   assert.ok(bannerSize.button<=bannerSize.reminder*2,'Watch next stays within twice the release-banner height');
   assert.equal(await bar.evaluate(node=>node.classList.contains('released')),false);
   await page.waitForFunction(()=>document.querySelector('.gallery-detail .reminder')?.classList.contains('released'));
   assert.match(await bar.textContent(),/S15 E5 Released/);
   const state=await bar.evaluate(node=>{
    const reference=document.createElement('span');reference.style.color='var(--green)';document.body.append(reference);
    const green=getComputedStyle(node).color===getComputedStyle(reference).color;reference.remove();
    return {green,seasonRetained:document.querySelector('.gallery-season')===window._releaseBarSeason};
   });
   assert.deepEqual(state,{green:true,seasonRetained:true},'release changes the bar without rebuilding season controls');
  }finally{
   await page.evaluate(()=>{
    const saved=window._releaseBarRestore;if(!saved)return;
    mediaItems[mediaItems.findIndex(item=>item.id==='show')]=saved.item;scheduleMetadataRefresh=saved.refresh;
    delete window._releaseBarRestore;delete window._releaseBarSeason;WatchLogGallery.refreshCurrent();scheduleCloudSync();
   });
  }
  phase='episode artwork';
  assert.equal(await page.locator('.gallery-season-label small').first().isVisible(),false,'collapsed season cards keep progress copy out of the way');
  assert.match(await page.locator('.gallery-episodes-progress').getAttribute('aria-label'),/\d+ of \d+ released episodes watched/,'overall progress remains accessible');
  assert.equal(await page.locator('[data-gallery-notes-preview]').isVisible(),false);
  assert.equal(await page.locator('[data-gallery-watch-summary]').evaluate(summary=>summary.previousElementSibling.classList.contains('gallery-season-list')),true,'watch summary is below seasons');
  const episodeMeter=page.locator('.watch-summary .watch-meter');
  assert.ok(await episodeMeter.isVisible(),'Show progress is visible above the seasons');
  const previousCount=await episodeMeter.evaluate(node=>node.value);
  const topWatchAction=page.locator('[data-gallery-watch-next]');
  assert.equal(await topWatchAction.evaluate(button=>button.nextElementSibling?.classList.contains('gallery-season-list')),true,'Watch next is above the long season list');
  assert.equal(await topWatchAction.textContent(),'Mark S1 E1 watched');
  const topActionSize=await topWatchAction.evaluate(button=>button.getBoundingClientRect().height);
  assert.ok(topActionSize>=48&&topActionSize<=96,'Watch next stays compact even without a release banner');
  await page.locator('[data-gallery-watch-next]').click();
  assert.equal(await episodeMeter.evaluate(node=>node.value),previousCount+1,'Show progress advances immediately');
  assert.equal(await page.locator('[data-gallery-watch-next]').textContent(),'Mark S1 E3 watched','Watch next advances immediately while saving');
  await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(row=>row.id==='show').watchedEpisodes,{'1':[1,2]});
  assert.equal(await page.locator('.gallery-season[open]').count(),0,'Watch next needs no expanded season');
  await page.locator('.watch-history summary').click();
  await page.waitForFunction(()=>document.querySelector('.watch-history p')?.textContent.includes('S1 E1'));
  await page.locator('.watch-history summary').click();
  assert.equal(await page.locator('[data-gallery-watch-next]').textContent(),'Mark S1 E3 watched','Watch next advances past already-watched episodes');
  await page.waitForFunction(()=>document.querySelector('[data-gallery-details]').textContent.includes('official series description'));
  await page.locator('[data-gallery-more-details] summary').click();
  assert.deepEqual(await page.locator('[data-gallery-details] dt').allTextContents(),['Release date','Released seasons','Status','Platform','IMDb id:']);
  assert.equal(await page.locator('[data-gallery-details] dd').nth(3).textContent(),'Netflix');
  assert.equal(await page.locator('[data-gallery-details] dd').nth(4).textContent(),'tt1234568');
  assert.equal(await page.locator('[data-gallery-details] a[href="https://www.imdb.com/title/tt1234568/"]').count(),1,'IMDb ID has its own linked detail section beneath Platform');
  assert.equal(await page.locator('[data-gallery-details] a').count(),1,'only the IMDb ID link is shown');
  assert.deepEqual(await page.locator('[data-gallery-details] .detail-genre-pill').allTextContents(),['Drama','Action']);


  if(process.env.BROWSER_SCREENSHOT_DIR){
   fs.mkdirSync(process.env.BROWSER_SCREENSHOT_DIR,{recursive:true});
   await page.screenshot({path:path.join(process.env.BROWSER_SCREENSHOT_DIR,engine.name()+'-details.png')});
  }
  assert.equal(await page.locator('.gallery-season-list').isVisible(),true);
  await page.locator('[data-gallery-more-details] summary').click();
  await page.locator('.gallery-season summary').first().click();
  assert.equal(await page.locator('.gallery-season-label small').first().isVisible(),true,'opening a season reveals its exact progress');
  await page.locator('[data-gallery-toggle-episode="1:1"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  await page.locator('[data-gallery-episode="1:1"] img').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-gallery-episode="1:1"] img').getAttribute('src'),'https://wwwimage-us.pplusstatic.com/episode-poster.jpg','a classified episode poster takes priority over its frame');
  await page.waitForFunction(()=>{const img=document.querySelector('[data-gallery-episode="1:1"] img');return img?.complete&&img.naturalWidth>0;});
  await page.locator('[data-gallery-episode="1:1"] img').dispatchEvent('error');
  await page.locator('[data-gallery-episode="1:1"] img').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-gallery-episode="1:1"] img').getAttribute('src'),'https://static.tvmaze.com/episode-one.jpg','a broken poster uses the verified frame for that episode');
  await page.locator('[data-gallery-episode="1:1"] img').dispatchEvent('error');
  assert.equal(await page.locator('[data-gallery-episode="1:1"] .gallery-artwork-placeholder').isVisible(),true,'a placeholder is used only when both episode images fail');
  assert.equal(await page.locator('[data-gallery-episode="1:3"] img').count(),0,'the series cover cannot be substituted for an episode image');
  await page.locator('[data-gallery-season-art="1"] img').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-gallery-season-art="1"] img').getAttribute('src'),'https://static.tvmaze.com/season-one.jpg');
  await page.locator('[data-gallery-season-art="1"] img').evaluate(image=>image.dispatchEvent(new Event('error')));
  assert.equal(await page.locator('[data-gallery-season-art="1"] img').count(),0,'broken season artwork cannot use the show cover');
  assert.equal(await page.locator('[data-gallery-season-art="1"] .gallery-artwork-placeholder').textContent(),'S1');
  assert.equal(await page.locator('[data-gallery-season-art="2"] img').count(),0,'missing season artwork keeps its own placeholder');
  assert.equal(await page.locator('[data-gallery-season-art="2"] .gallery-artwork-placeholder').textContent(),'S2');
  assert.equal(await page.locator('[data-gallery-episode="1:2"] .gallery-episode-copy strong').textContent(),'Episode 2');
  await page.locator('[data-episode-description="1:1"]').click();
  await page.getByRole('dialog',{name:/Episode 1/}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.episode-description p').textContent.includes('difficult case'));
  const episodeMore=page.locator('.episode-description [data-description-toggle]');
  await episodeMore.waitFor({state:'visible'});await episodeMore.click();
  assert.equal(await episodeMore.getAttribute('aria-expanded'),'true');await episodeMore.click();
  assert.equal(await episodeMore.getAttribute('aria-expanded'),'false');

  const compactDescription=await context.newPage();
  await compactDescription.setViewportSize({width:320,height:360});
  await compactDescription.setContent(await page.evaluate(()=>`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">${[...document.querySelectorAll('link[rel="stylesheet"]')].map(link=>link.outerHTML.replace(link.getAttribute('href'),link.href)).join('')}</head><body>${document.querySelector('.episode-description').outerHTML.replace(' open=""','')}</body></html>`));
  assert.equal(await compactDescription.evaluate(()=>innerWidth),320,'compact description uses the mobile layout viewport');
  await compactDescription.evaluate(()=>{const box=document.querySelector('dialog');box.querySelector('p').textContent=box.querySelector('p').textContent.repeat(12);box.querySelector('.description-text').classList.add('expanded');box.showModal();});
  for(const descriptionPage of [page,compactDescription]){
    await descriptionPage.waitForFunction(()=>!document.querySelector('.episode-description').getAnimations().some(animation=>animation.playState==='running'));
    const placement=await descriptionPage.locator('.episode-description').evaluate(node=>{
      const box=node.getBoundingClientRect(),heading=node.querySelector('h3').getBoundingClientRect(),close=node.querySelector('button').getBoundingClientRect(),copy=node.querySelector('[data-episode-description-copy]').getBoundingClientRect();
      return {inside:box.left>=15&&box.top>=15&&box.right<=innerWidth-15&&box.bottom<=innerHeight-15,centered:Math.abs((box.top+box.bottom)/2-innerHeight/2)<3&&Math.abs((box.left+box.right)/2-innerWidth/2)<3,textFits:heading.right<=close.left&&heading.top>=box.top&&copy.top>=heading.bottom&&copy.bottom<=box.bottom};
    });
    assert.equal(placement.inside,true,'episode description stays inside the viewport after scrolling');
    assert.equal(placement.centered,true,'episode description is centred on the viewport');
    assert.equal(placement.textFits,true,'title, close control and description have separate space');
  }
  assert.equal(await compactDescription.locator('[data-episode-description-copy]').evaluate(node=>node.scrollHeight>node.clientHeight),true,'long descriptions scroll within the compact box');
  await compactDescription.close();
  await page.locator('.episode-description header').click({position:{x:24,y:8}});
  assert.equal(await page.locator('.episode-description').isVisible(),true,'tapping inside padding keeps the description open');
  await page.mouse.click(4,4);
  assert.equal(await page.locator('.episode-description').isVisible(),false,'tapping outside closes the description');

  assert.equal(await page.locator('[data-gallery-episode="1:2"] .gallery-episode-title').textContent(),'Crossing Lines','episode titles load even when absent from the saved item');
  assert.equal(await page.locator('[data-gallery-episode="1:2"] .gallery-episode-title').isVisible(),true);
  const episodeDate=page.locator('[data-gallery-episode="1:2"] .gallery-episode-date');
  assert.equal(await episodeDate.textContent(),' · 01/01/20','episode dates use the UTC date even when the source offset crosses midnight');
  assert.equal(await episodeDate.isVisible(),true);
  assert.equal(await episodeDate.evaluate(node=>node.previousElementSibling.classList.contains('gallery-episode-title')),true,'the date sits directly beside its episode name');
  assert.doesNotMatch(await page.locator('.gallery-season-episodes').allTextContents().then(rows=>rows.join(' ')),/\d+\. Episode \d+/);
  const historyWrites=await openGallery.evaluate(node=>{
    const replace=history.replaceState,original=node.scrollTop;
    let writes=0;
    history.replaceState=function(...args){writes++;return replace.apply(this,args);};
    try{
      for(let i=1;i<=16;i++){node.scrollTop=i*3;node.dispatchEvent(new Event('scroll'));}
      const during=writes;
      node.dispatchEvent(new Event('scrollend'));
      return {during,saved:history.state.page.dialogScroll,actual:node.scrollTop};
    }finally{history.replaceState=replace;node.scrollTop=original;}
  });
  assert.equal(historyWrites.during,0,'dragging a sheet does not write history on each scroll');
  assert.ok(historyWrites.actual>0);
  assert.equal(historyWrites.saved,historyWrites.actual,'the final scroll position is saved');
  const firstSeason=page.locator('.gallery-season[data-season="1"]');
  await page.waitForFunction(()=>!document.querySelector('.gallery-season[data-season="1"]')?._seasonMotion);
  if(await firstSeason.getAttribute('open')===null){
   await firstSeason.locator('summary').press('Enter');
   await page.locator('[data-gallery-toggle-episode="1:1"]').waitFor({state:'visible'});
  }
  await firstSeason.locator('summary').press('Enter');
  await page.locator('.gallery-season[data-season="1"]:not([open])').waitFor({state:'attached'});
  await firstSeason.locator('summary').press('Enter');
  await page.locator('[data-gallery-toggle-episode="1:1"]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-gallery-toggle-episode="1:1"]').getAttribute('aria-pressed'),'false','animated keyboard expansion preserves episode progress');
  await page.emulateMedia({reducedMotion:'reduce'});
  await firstSeason.locator('summary').press('Enter');
  assert.equal(await firstSeason.getAttribute('open'),null,'reduced motion collapses a season immediately');
  await firstSeason.locator('summary').press('Enter');
  assert.equal(await firstSeason.getAttribute('open'),'','reduced motion still opens the episode list');
  await page.emulateMedia({reducedMotion:'no-preference'});
  // Restoring motion can restart the open dialog's scale animation in WebKit.
  // Measure the settled hit targets, retaining the full 44px requirement.
  await firstSeason.evaluate(async node=>{
   const dialog=node.closest('dialog');
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   await Promise.allSettled(dialog.getAnimations().filter(a=>a.animationName==='review-dialog-in').map(a=>a.finished));
  });
  for(const episode of [2,3]){
   assert.equal(await page.locator('[data-gallery-episode="1:'+episode+'"] img').count(),0);
   assert.equal(await page.locator('[data-gallery-episode="1:'+episode+'"] .gallery-artwork-placeholder').isVisible(),true);
  }
  for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:844});
   const layout=await page.locator('[data-gallery-episode="1:1"]').evaluate(row=>{
    const bounds=node=>{const rect=node.getBoundingClientRect();return {width:rect.width,height:rect.height,right:rect.right};};
    const dialog=row.closest('dialog');
    return {display:getComputedStyle(row).display,art:bounds(row.querySelector('.gallery-episode-art')),text:bounds(row.querySelector('.gallery-episode-copy')),button:bounds(row.querySelector('.gallery-episode-toggle')),overflow:dialog.scrollWidth>dialog.clientWidth};
   });
   assert.equal(layout.display,'grid');assert.equal(layout.overflow,false);
   // Subtracting fractional DOMRect edges can yield 43.99997 for a 44px button.
   // Keep the visual hit target check to within a thousandth of a CSS pixel.
   assert.ok(layout.button.width>=44-0.001&&layout.button.height>=44-0.001,engine.name()+" at "+width+"px: "+JSON.stringify(layout));
   assert.ok(layout.button.right<=width-24,'watch control leaves a right-hand scroll gutter');
   assert.ok(layout.text.width>=80,'episode title retains readable space');
   assert.ok(Math.abs(layout.art.width/layout.art.height-16/9)<.04,'episode artwork keeps its natural landscape ratio');
  }
  await page.setViewportSize({width:390,height:844});
  const pinnedSeason=await firstSeason.evaluate(node=>{
   const dialog=node.closest('dialog'),header=dialog.querySelector('.gallery-detail-header'),summary=node.querySelector('summary');
   dialog.scrollTop+=summary.getBoundingClientRect().top-header.getBoundingClientRect().bottom+30;
   return {gap:summary.getBoundingClientRect().top-header.getBoundingClientRect().bottom,overflow:dialog.scrollWidth>dialog.clientWidth};
  });
  assert.ok(Math.abs(pinnedSeason.gap)<=2,'expanded season heading remains below the series header while scrolling');
  assert.equal(pinnedSeason.overflow,false,'pinned headers do not introduce sideways scrolling');
  await page.waitForFunction(()=>document.querySelector('.gallery-season.is-pinned .gallery-season-poster')?.offsetWidth===32);
  const pinnedHeader=firstSeason.locator('summary');
  await firstSeason.evaluate(node=>node.closest('dialog').scrollTop+=400);
  await pinnedHeader.click();
  await page.locator('.gallery-season[data-season="1"]:not([open])').waitFor({state:'attached'});
  await page.waitForFunction(()=>document.querySelector('.gallery-season-poster').offsetWidth>48);
  const restored=await firstSeason.locator('.gallery-season-poster').boundingBox();
  const atEnd=await firstSeason.evaluate(node=>{const d=node.closest('dialog');return d.scrollHeight-d.clientHeight-d.scrollTop<2;});
  assert.ok(restored.y>=67&&(restored.y<100||atEnd&&restored.y+restored.height<844),'the full poster returns below the header after a deep collapse');
  assert.ok(Math.abs(restored.width/restored.height-2/3)<.02);
  await pinnedHeader.click();
  await page.waitForFunction(()=>!document.querySelector('.gallery-season[data-season="1"]')._seasonMotion);
  await page.locator('[data-gallery-episode="1:1"] .gallery-episode-art').click();
  assert.equal(await page.locator('[data-gallery-toggle-episode="1:1"]').getAttribute('aria-pressed'),'false','tapping the row does not accidentally mark progress');
  const gutterRow=await page.locator('[data-gallery-episode="1:1"]').boundingBox();
  await page.touchscreen.tap(382,gutterRow.y+gutterRow.height/2);
  assert.equal(await page.locator('[data-gallery-toggle-episode="1:1"]').getAttribute('aria-pressed'),'false');
  if(process.env.BROWSER_SCREENSHOT_DIR){
   fs.mkdirSync(process.env.BROWSER_SCREENSHOT_DIR,{recursive:true});
   await page.locator('.gallery-detail').evaluate(dialog=>{dialog.scrollTop+=dialog.querySelector('.gallery-season-list').getBoundingClientRect().top-dialog.querySelector('header').getBoundingClientRect().bottom-12;});
   await page.evaluate(()=>document.documentElement.dataset.theme='dark');
   await page.screenshot({path:path.join(process.env.BROWSER_SCREENSHOT_DIR,engine.name()+'-tracker-dark.png')});
   await page.evaluate(()=>document.documentElement.dataset.theme='light');
   await page.screenshot({path:path.join(process.env.BROWSER_SCREENSHOT_DIR,engine.name()+'-tracker-light.png')});
   await page.evaluate(()=>document.documentElement.dataset.theme='dark');
  }
  await page.locator('[data-gallery-watch-next]').click();
  await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[1,2]});
  assert.equal(await page.locator('.gallery-season[data-season="1"]').getAttribute('open'),'','Watch next preserves expanded seasons');
  await page.locator('[data-gallery-season="2"]').scrollIntoViewIfNeeded();
   // Clicking may scroll the control away from a sticky header. Capture the
   // user's actual position at pointer-down, after Playwright's actionability scroll.
   await page.locator('[data-gallery-season="2"]').evaluate(button=>{
    button.addEventListener('pointerdown',()=>{button.closest('dialog').dataset.progressScrollStart=String(button.closest('dialog').scrollTop);},{once:true});
   });
  await page.locator('[data-gallery-season="2"]').click();
   const trackerScroll=await page.locator('.gallery-detail').evaluate(dialog=>Number(dialog.dataset.progressScrollStart));
   assert.ok(Number.isFinite(trackerScroll)&&trackerScroll>0,'season save starts from a measured, scrolled position');
  await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[1,2],'2':[1,2,3]});
  assert.equal(await page.locator('.gallery-season[data-season="2"]').getAttribute('open'),null);
   await page.waitForFunction(expected=>Math.abs(document.querySelector('.gallery-detail').scrollTop-expected)<=2,trackerScroll,{timeout:5000});
   const trackerScrollAfter=await page.locator('.gallery-detail').evaluate(dialog=>dialog.scrollTop);
   assert.ok(Math.abs(trackerScrollAfter-trackerScroll)<=2,`saving season progress preserves the scroll position (${trackerScroll} -> ${trackerScrollAfter})`);
  await page.locator('[data-gallery-season="2"]').click();
  await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[1,2]});
  await page.locator('.gallery-season[data-season="2"] summary').click();
  await page.locator('[data-gallery-toggle-episode="2:3"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(x=>x.id==='show').watchedEpisodes,{'1':[1,2],'2':[1,2,3]},'gallery catch-up affects only the selected season');
  assert.equal(await page.locator('[data-gallery-toggle-episode="2:1"]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-gallery-season="2"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  await page.locator('.gallery-season[data-season="2"] summary').click();
  phase='title notes';
  assert.match(await page.locator('[data-gallery-watch-summary]').textContent(),/Watched to: S1 E2/);
  assert.match(await page.locator('[data-gallery-watch-summary]').textContent(),/Watched on: Netflix/);
  const notesUpdatedBefore=await page.evaluate(()=>mediaItems.find(row=>row.id==='show').updatedAt);
  const savedTitleNotes='A note about this series.\nWatch again with family.';
  await page.locator('[data-gallery-menu]').click();
  await page.locator('[data-gallery-notes]').click();
  assert.equal(await page.locator('[data-gallery-notes-field]').evaluate(field=>document.activeElement===field),true);
  const notesPosition=await page.locator('[data-gallery-notes-field]').boundingBox();
  assert.ok(notesPosition.y>=0&&notesPosition.y+notesPosition.height<=844,'Notes opens in the visible viewport');
  await page.locator('[data-gallery-notes-field]').fill(savedTitleNotes);
  await page.locator('[data-notes-rating]').selectOption('10');
  await page.locator('[data-notes-rewatch]').fill('2');
  await page.locator('[data-gallery-save-notes]').click();
  await page.waitForFunction(()=>!cloudSaveInFlight&&!localSaveInFlight&&document.querySelector('[data-gallery-notes-editor]').classList.contains('hidden'));
  assert.equal(items.find(row=>row.id==='show').notes,savedTitleNotes);
  assert.equal(await page.locator('.notes-meta').textContent(),'Rating: 10/10 · Rewatch: 2');
  assert.notEqual(items.find(row=>row.id==='show').updatedAt,notesUpdatedBefore);
  assert.equal(await page.locator('[data-gallery-notes-preview] p').textContent(),savedTitleNotes);
  if(process.env.BROWSER_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.BROWSER_SCREENSHOT_DIR,engine.name()+'-notes.png')});
  assert.equal(await page.locator('[data-gallery-notes-preview]').evaluate(preview=>Boolean(preview.compareDocumentPosition(document.querySelector('#gallery-info-panel'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
  await page.locator('[data-gallery-close]').click();
  await page.locator('[data-gallery-item="show"]').first().click();
  assert.equal(await page.locator('[data-gallery-notes-preview] p').textContent(),savedTitleNotes);
  assert.equal(await page.locator('.gallery-season-list').isVisible(),true);assert.equal(await page.locator('.gallery-detail [role=tab]').count(),0);
  await page.locator('[data-gallery-menu]').click();await page.locator('[data-gallery-notes]').click();
  assert.equal(await page.locator('[data-notes-rating]').inputValue(),'10');
  assert.equal(await page.locator('[data-notes-rewatch]').inputValue(),'2');
  await page.locator('[data-gallery-notes-field]').fill('Unsaved change');
  await page.locator('[data-gallery-cancel-notes]').click();
  assert.equal(await page.locator('[data-gallery-notes-preview] p').textContent(),savedTitleNotes);
  await page.locator('[data-gallery-menu]').click();await page.locator('[data-gallery-notes]').click();
  await page.locator('[data-gallery-notes-field]').fill('');
  await page.locator('[data-notes-rating]').selectOption('0');
  await page.locator('[data-notes-rewatch]').fill('0');
  await page.locator('[data-gallery-save-notes]').click();
  await page.waitForFunction(()=>!cloudSaveInFlight&&!localSaveInFlight&&document.querySelector('[data-gallery-notes-editor]').classList.contains('hidden'));
  assert.equal(await page.locator('[data-gallery-notes-preview]').isVisible(),false);
  assert.equal(items.find(row=>row.id==='show').notes,'');
  await page.locator('[data-gallery-close]').click();
  await page.locator('[data-tab="collection"]').click();
  // Delete/Undo restores just the removed title, preserving other progress.
  await page.evaluate(()=>openEdit(mediaItems[0].id));await page.locator('#delete-btn').click();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await page.waitForFunction(()=>!cloudSaveInFlight&&!localSaveInFlight&&mediaItems.length===2);
  assert.equal(items.length,2);
  // Exercise the Settings menu and each drill-in panel in a mobile browser.
  phase='instant navigation';
  await page.locator('.bottom-tabs [data-tab="calendar"]').click();
  await page.waitForFunction(()=>document.querySelector('.bottom-tabs [data-tab="calendar"]').getAttribute('aria-current')==='page');
  assert.equal(await page.locator('.bottom-tabs').evaluate(node=>node.style.getPropertyValue('--tab-position')),'2','Calendar indicator moves immediately');
  await page.locator('.bottom-tabs [data-tab="collection"]').click();
  await page.waitForFunction(()=>document.querySelector('.bottom-tabs [data-tab="collection"]').getAttribute('aria-current')==='page');
  assert.equal(await page.locator('.bottom-tabs').evaluate(node=>node.style.getPropertyValue('--tab-position')),'1','Library indicator moves immediately');
  assert.equal(await page.locator('.tab-indicator').evaluate(node=>node.getAnimations().some(animation=>animation.playState==='running')),false,'bottom navigation updates without an indicator animation');
  const dragStart=await page.locator('.bottom-tabs [data-tab="collection"]').boundingBox();
  const dragEnd=await page.locator('.bottom-tabs [data-tab="settings"]').boundingBox();
  await page.mouse.move(dragStart.x+dragStart.width/2,dragStart.y+dragStart.height/2);
  await page.mouse.down();
  await page.mouse.move(dragEnd.x+dragEnd.width/2,dragEnd.y+dragEnd.height/2,{steps:8});
  assert.equal(await page.locator('.bottom-tabs').getAttribute('data-active-tab'),'collection','drag previews without opening a page');
  assert.equal(await page.locator('.bottom-tabs').evaluate(node=>node.classList.contains('is-dragging')),true,'horizontal dragging controls the pill');
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('.bottom-tabs').dataset.activeTab==='settings');
  assert.equal(await page.locator('#settings-view').isVisible(),true,'releasing the pill opens Settings');
  if(engine.name()==='chromium'){
    phase='touch navigation capture transfer';
    const touch=await context.newCDPSession(page);
    for(const [from,to] of [['calendar','search'],['search','settings'],['settings','search'],['search','calendar']]){
      // Return the page to the top and let the scroll-driven dock state settle before
      // tapping. Removing the class alone races the pending scroll RAF and can re-collapse it.
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await page.waitForFunction(()=>window.scrollY<40&&!document.querySelector('.bottom-tabs').classList.contains('is-collapsed'));
      await page.locator('.bottom-tabs [data-tab="'+from+'"]').click();
      // Assert the selected tab state, not pixel geometry: the dock uses a CSS
      // position index and flex layout, so the indicator's bounding-box x can differ
      // by sub-pixel amounts across browser engines without navigation being broken.
      await page.waitForFunction(tab=>{
        const dock=document.querySelector('.bottom-tabs');
        const buttons=[...dock.querySelectorAll('[data-tab]')];
        const selected=buttons.find(button=>button.dataset.tab===tab);
        return selected?.getAttribute('aria-current')==='page'&&
          Number(dock.style.getPropertyValue('--tab-position'))===buttons.indexOf(selected);
      },from);
      const a=await page.locator('.bottom-tabs [data-tab="'+from+'"]').boundingBox(),b=await page.locator('.bottom-tabs [data-tab="'+to+'"]').boundingBox();
      const x=a.x+a.width/2,y=a.y+a.height/2,end=b.x+b.width/2;
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
      for(let step=1;step<=8;step++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(end-x)*step/8,y,id:1}]});
      assert.equal(await page.locator('.bottom-tabs').evaluate(node=>node.classList.contains('is-dragging')),true,'implicit button capture must not cancel the touch drag');
      assert.equal(await page.locator('.bottom-tabs').getAttribute('data-active-tab'),from,'touch previews until release');
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.waitForFunction(tab=>document.querySelector('.bottom-tabs').dataset.activeTab===tab,to);
      assert.equal(await page.locator('.bottom-tabs [data-tab="'+to+'"]').getAttribute('aria-current'),'page','touch release selects '+to);
    }
    await touch.detach();
    await page.locator('.bottom-tabs [data-tab="settings"]').click();
  }
  phase='settings visibility';
  const assertSettingsOnly=async()=>{
   for(const selector of ['.top-nav h1','.stats-row','#library-view','#discovery-view']){
    assert.equal(await page.locator(selector).isVisible(),false,selector+' must not be visible in Settings');
   }
  };
  await page.locator('[data-tab="settings"]').click();
  await page.waitForFunction(()=>!document.querySelector('#settings-view').classList.contains('hidden')&&document.querySelector('#library-view').classList.contains('hidden'));
  assert.equal(await page.locator('#settings-category-menu').isVisible(),true,'Settings category menu is visible');
  assert.equal(await page.getByRole('heading',{name:'Settings',exact:true}).isVisible(),true,'Settings has its own page title');
  assert.deepEqual(await page.locator('#settings-category-menu [data-settings-open]:visible').evaluateAll(rows=>rows.map(row=>row.dataset.settingsOpen)),['account','security','general','reminders','sync','data']);
  assert.equal(await page.locator('#settings-footer > :last-child').getAttribute('id'),'logout-btn','Sign Out is the last Settings home action');
  await assertSettingsOnly();
  phase='centred navigation';
  await page.emulateMedia({reducedMotion:'no-preference'});
  for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:844});
   const tabs=['library','collection','calendar','search','settings'];
   let baseline;
   for(const tab of tabs){
    await navTab(tab).click();
    const geometry=await page.evaluate(()=>{
     const bar=document.querySelector('.bottom-tabs'),box=bar.getBoundingClientRect();
     const pill=bar.querySelector('.tab-indicator').getBoundingClientRect(),active=bar.querySelector('[aria-current="page"]').getBoundingClientRect();
     return {x:box.x,y:box.y,width:box.width,centre:box.x+box.width/2,overflow:document.documentElement.scrollWidth>innerWidth,
      pillX:pill.left,pillWidth:pill.width,activeX:active.left,activeWidth:active.width,active:bar.dataset.activeTab,order:[...bar.querySelectorAll('.tab-btn')].map(button=>button.dataset.tab),pillAligned:Math.abs(pill.left-active.left)<1&&Math.abs(pill.width-active.width)<1,
      tapTargets:[...bar.querySelectorAll('.tab-btn')].every(button=>button.offsetWidth>=44&&button.offsetHeight>=44&&button.scrollWidth<=button.clientWidth)};
    });
    assert.deepEqual(geometry.order,tabs,'the tab order does not depend on the page');
    assert.ok(Math.abs(geometry.centre-width/2)<1,'navigation is centred on '+tab+' at '+width+'px');
    assert.equal(geometry.overflow,false,'navigation fits without horizontal page overflow');
    assert.equal(geometry.pillAligned,true,'the selected pill aligns with '+tab+' at '+width+'px: '+JSON.stringify(geometry));
    assert.equal(geometry.tapTargets,true,'all five controls are comfortably tappable');
    const dockBox=[geometry.x,geometry.y,geometry.width];
    if(baseline)assert.deepEqual(dockBox,baseline,'the dock does not move between pages');
    else baseline=dockBox;
    assert.equal(await page.locator('.bottom-tabs').getAttribute('data-active-tab'),tab);
    assert.equal(await navTab(tab).getAttribute('aria-current'),'page');
    if(tab==='collection'){
     const typeDock=await page.locator('#library-entry').boundingBox();
     assert.ok(Math.abs(typeDock.x+typeDock.width/2-geometry.centre)<1,'Shows and Films are centred above the shared dock');
     const collapsed=await page.evaluate(async()=>{
      const nav=document.querySelector('.bottom-tabs'),menu=document.querySelector('#library-entry');
      const settle=async()=>{
       await new Promise(requestAnimationFrame);
       await Promise.all([...nav.getAnimations(),...menu.getAnimations()].map(animation=>animation.finished));
      };
      // Sample both endpoints of the simulated scroll, regardless of frame rate.
      nav.classList.add('is-collapsed');
      await settle();
      const a=menu.getBoundingClientRect(),b=nav.getBoundingClientRect();
      const result={bottomDelta:Math.abs(a.bottom-b.bottom),leftDelta:Math.abs(a.left-b.right-12),rightDelta:Math.abs(a.right-innerWidth+16),visible:getComputedStyle(menu).visibility==='visible'&&getComputedStyle(menu).opacity!=='0'};
      nav.classList.remove('is-collapsed');
      await settle();
      return result;
     });
     assert.ok(collapsed.bottomDelta<2&&collapsed.leftDelta<2&&collapsed.rightDelta<2&&collapsed.visible,'Shows / Films switcher aligns beside the visible Home icon when the main dock collapses: '+JSON.stringify(collapsed));
    }else if(tab==='settings')await assertSettingsOnly();
   }
  }
  await page.setViewportSize({width:390,height:844});
  assert.deepEqual(await page.evaluate(()=>{
   goToTabHome('settings');
   return {tab:currentTab,visible:!settingsView.classList.contains('hidden'),animations:settingsView.getAnimations().length};
  }),{tab:'settings',visible:true,animations:0},'switching pages takes effect immediately without animation');
  const rapid=await page.evaluate(()=>{
   goToTabHome('library');goToTabHome('settings');goToTabHome('library');
   return {tab:currentTab,settingsHidden:settingsView.classList.contains('hidden'),animations:settingsView.getAnimations().length};
  });
  assert.deepEqual(rapid,{tab:'library',settingsHidden:true,animations:0},'rapid switches take effect immediately without starting animations');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await page.evaluate(()=>{goToTabHome('settings');return settingsView.getAnimations().length;}),0,'reduced motion has no page animations to suppress');

  await assertSettingsOnly();
  phase='settings visibility';
  assert.equal(await page.locator('.settings-group:visible').count(),3,'hidden Maintenance leaves no empty card');
  assert.equal(await page.locator('.quick-status').isVisible(),false);
  assert.equal(await page.locator('[data-settings-meta="sync"]').getAttribute('data-state'),await page.locator('#quick-sync-status').getAttribute('data-state'));
  assert.equal(await page.locator('#admin-changelog-button').isVisible(),false,'technical history is not available to ordinary accounts');
  await page.locator('#whats-new-button').click();
  assert.equal(await page.locator('#whats-new-title').innerText(),'What’s New');
  await page.waitForFunction(()=>document.querySelector('#whats-new-status').textContent==='Synced');
  assert.match(await page.locator('.whats-new-entry').first().innerText(),/Live update check/);
  assert.match(await page.locator('.whats-new-entry[data-run="775"]').innerText(),/Cloudflare/);
  assert.doesNotMatch(await page.locator('#whats-new-body').innerText(),/workflow run|commit|[a-f0-9]{7,}/i);
  assert.equal(await page.locator('#changelog-dialog').isVisible(),false);
  const monthFilter=page.locator('#whats-new-month');
  const updateNumbers=()=>page.locator('.whats-new-entry').evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.run)));
  const numbers=await updateNumbers();
  assert.ok(numbers.length>=367);
  assert.deepEqual(numbers,[...new Set(numbers)].sort((a,b)=>b-a));
  assert.equal(numbers.at(-1),1);
  const headers=await page.locator('.whats-new-day').evaluateAll(nodes=>nodes.map(el=>el.dataset.date));
  assert.deepEqual(headers,[...new Set(headers)].sort().reverse());
  assert.equal(await page.locator('.whats-new-entry[data-run="335"] time').innerText(),'00:56 UK');
  assert.equal(await page.locator('.whats-new-entry[data-run="335"]').evaluate(el=>{
   while(el&&!el.matches('.whats-new-day'))el=el.previousElementSibling;
   return el?.dataset.date;
  }),'2026-10-24');
  assert.match(await page.locator('.whats-new-entry[data-run="806"]').innerText(),/four-digit Admin PIN/);
  assert.match(await page.locator('.whats-new-entry[data-run="807"]').innerText(),/detailed changelog/);
  await monthFilter.selectOption('2026-08');
  assert.deepEqual(await updateNumbers(),Array.from({length:17},(_,i)=>17-i));
  assert.equal(await page.locator('#whats-new-total').innerText(),'17 updates');
  assert.match(await page.locator('.whats-new-entry[data-run="4"]').innerText(),/every episode in a season/);
  await monthFilter.selectOption('');
  assert.deepEqual(await updateNumbers(),numbers);
  assert.ok(await page.evaluate(()=>appHasOpenDraft()),'automatic refresh waits while reading release history');
  assert.equal(changelogRequests,0,'What’s New does not request technical workflow history');
  await page.locator('#close-whats-new').click();
  for(const theme of ['dark','light']){
   await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
   await page.waitForTimeout(250);
   const colours=await page.evaluate(()=>{
    const reference=getComputedStyle(document.querySelector('.whats-new-button')).backgroundColor;
    return {reference,panels:[...document.querySelectorAll('.settings-group,.settings-detail-panel>.profile-card')].map(panel=>getComputedStyle(panel).backgroundColor)};
   });
   const dockTop=(await page.locator('.bottom-tabs').boundingBox()).y;
   for(const selector of ['#whats-new-button','#logout-btn']){
    const box=await page.locator(selector).boundingBox();
    assert.ok(box&&box.y>=0&&box.y+box.height<=dockTop,selector+' fits above the dock in '+theme);
   }
   assert.ok(colours.panels.length>=5);
   assert.ok(colours.panels.every(colour=>colour===colours.reference),'all Settings panels match Changelog in '+theme+' mode');
  }
  await page.evaluate(()=>document.documentElement.dataset.theme='dark');
  await page.locator('[data-settings-open="general"]').click();
  assert.equal(await page.locator('#appearance-mode').isVisible(),true,'General opens appearance controls');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'general-settings-heading','Settings moves focus to the active page heading');
  await page.locator('[data-tab="settings"]').click();
  assert.equal(await page.locator('#settings-category-menu').isVisible(),true,'pressing Settings returns to Settings home');
  await page.locator('[data-settings-open="general"]').click();
  await assertSettingsOnly();
  await page.locator('[data-settings-panel="general"] [data-settings-back]').click();
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.settingsOpen),'general','Back returns focus to the category');
  await page.locator('[data-settings-open="reminders"]').click();
  assert.equal(await page.locator('#notification-state').isVisible(),true);assert.equal(await page.locator('#private-reminder-history').count(),0);
  await assertSettingsOnly();
  phase='reminder recovery';
  await page.evaluate(async()=>{
   window._reminderOriginals={notification:Object.getOwnPropertyDescriptor(window,'Notification'),push:Object.getOwnPropertyDescriptor(window,'PushManager'),worker:Object.getOwnPropertyDescriptor(navigator,'serviceWorker')};
   let serial=0;window._reminderSubscription=null;
   const worker={active:{},pushManager:{getSubscription:async()=>window._reminderSubscription,subscribe:async()=>window._reminderSubscription={endpoint:'https://web.push.apple.com/browser-test-'+(++serial),toJSON(){return{endpoint:this.endpoint,keys:{auth:'auth',p256dh:'key'}};},unsubscribe:async()=>{window._reminderSubscription=null;return true;}}}};
   Object.defineProperty(window,'Notification',{configurable:true,value:{permission:'granted'}});
   Object.defineProperty(window,'PushManager',{configurable:true,value:{}});
   Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{getRegistration:async()=>worker,ready:Promise.resolve(worker)}});
   await refreshBackgroundReminderStatus();
  });
  assert.equal(await page.locator('#enable-background-reminders').textContent(),'Enable notifications');
  assert.equal(await page.locator('#disable-background-reminders').isVisible(),false);
  assert.equal(await page.locator('#test-background-reminder').isDisabled(),true);
  await page.locator('#enable-background-reminders').click();
  await page.waitForFunction(()=>document.querySelector('#quick-reminder-status span').textContent==='Notifications on');
  assert.equal(await page.locator('[data-settings-meta="reminders"]').textContent(),'Active');
  assert.equal(await page.locator('#disable-background-reminders').isVisible(),true);
  await page.evaluate(async()=>{window._reminderSubscription=null;await refreshBackgroundReminderStatus();});
  assert.equal(await page.locator('#quick-reminder-status span').textContent(),'Notifications on','a saved device reconnects without another activation');
  await page.locator('#test-background-reminder').click();
  await page.waitForFunction(()=>document.querySelector('#background-reminder-status').textContent.includes('accepted'));
  reminderExpiredTest=true;
  await page.locator('#test-background-reminder').click();
  await page.waitForFunction(()=>!document.querySelector('#test-background-reminder').disabled);
  assert.equal(reminderTests.length,3,'an expired endpoint is renewed and tested once more');
  assert.equal(reminderTests[1].requestId,reminderTests[2].requestId);
  assert.notEqual(reminderTests[1].endpoint,reminderTests[2].endpoint);
  await page.locator('#disable-background-reminders').click();
  await page.waitForFunction(()=>document.querySelector('#quick-reminder-status span').textContent==='Notifications off');
  assert.equal(await page.locator('[data-settings-meta="reminders"]').textContent(),'Inactive');
  assert.equal(reminderEnabled,false);
  assert.equal(await page.locator('#test-background-reminder').isDisabled(),true);
  await page.evaluate(async()=>{
   const original=window._reminderOriginals;
   for(const [object,key,descriptor] of [[window,'Notification',original.notification],[window,'PushManager',original.push],[navigator,'serviceWorker',original.worker]]){if(descriptor)Object.defineProperty(object,key,descriptor);else delete object[key];}
   delete window._reminderOriginals;delete window._reminderSubscription;
   await refreshBackgroundReminderStatus();
  });
  console.log(engine.name()+': reminder reconnect, missing subscription, expired endpoint and device turn-off passed');
  await page.locator('[data-settings-panel="reminders"] [data-settings-back]').click();
  await page.locator('#user-pill').click();
  assert.equal(await page.locator('[data-settings-panel="account"]').isVisible(),true,'profile shortcut opens Account');
  await assertSettingsOnly();
  assert.equal(await page.locator('#profile-email').isVisible(),true);
  for(const selector of ['#sync-now','#new-pin','#logout-btn','#refresh-offline-copy']){
   assert.equal(await page.locator(selector).isVisible(),false,selector+' is not in Account');
  }
  await page.locator('[data-settings-panel="account"] [data-settings-back]').click();
  await page.locator('[data-settings-open="security"]').click();
  assert.equal(await page.getByRole('heading',{name:'Face ID & passkeys',exact:true}).isVisible(),true);
  assert.equal(await page.locator('#recovery-current-pin').isVisible(),true);
  await page.locator('#change-pin').click();
  assert.match(await page.locator('#change-pin-status').textContent(),/exactly 4 digits/);
  await page.locator('[data-settings-panel="security"] [data-settings-back]').click();
  await page.locator('[data-settings-open="sync"]').click();
  await page.locator('#refresh-storage-diagnostics').click();
  await page.waitForFunction(()=>document.querySelector('#storage-diag-status').textContent==='Diagnostics updated.');
  assert.match(await page.locator('#diag-library-size').textContent(),/B · \d+$/);
  const beforeCacheClear=await page.evaluate(()=>JSON.stringify(mediaItems));
  await page.locator('#clear-poster-cache').click();
  await page.waitForFunction(()=>document.querySelector('#storage-diag-status').textContent.includes('Poster cache cleared'));
  assert.equal(await page.evaluate(()=>JSON.stringify(mediaItems)),beforeCacheClear);
  assert.equal(await page.locator('#refresh-offline-copy').isVisible(),true);
  await page.waitForFunction(()=>!cloudSyncInFlight&&!cloudSaveInFlight&&!localSaveInFlight);
  const loadsBeforeTrackSync=loads;
  await page.locator('#sync-now').click();
  for(let attempt=0;attempt<100&&loads===loadsBeforeTrackSync;attempt++)await new Promise(resolve=>setTimeout(resolve,50));
  assert.ok(loads>loadsBeforeTrackSync,'Sync Now performs a cloud library load');
  await page.waitForFunction(()=>!document.querySelector('#sync-now').disabled&&document.querySelector('#sync-status').textContent.includes('Synced.'),null,{timeout:10000});
  await assertSettingsOnly();
  await page.locator('[data-tab="collection"]').click();
  await searchTab.click();
  assert.equal(await page.locator('#discovery-view').isVisible(),true,'Search opens after leaving Settings');
  assert.equal(await page.locator('#library-view').isVisible(),false,'the Library stays hidden while Search is open');
  const outerSearchScroll=await page.evaluate(async()=>{window.scrollTo({top:300,behavior:'instant'});await new Promise(requestAnimationFrame);return window.scrollY;});
  assert.equal(outerSearchScroll,0,'the Search screen itself does not scroll; only the results do');
  await assertDockAligned('The dock stays put when entering Search after Settings');
  await navTab('collection').click();
  await page.locator('[data-tab="settings"]').click();
  await assertSettingsOnly();
  await page.locator('[data-tab="collection"]').click();
  await page.waitForFunction(()=>document.querySelector('#settings-view').classList.contains('hidden')&&!document.querySelector('#library-view').classList.contains('hidden')&&document.querySelector('#library-category-title')?.textContent.trim()==='Shows'&&!document.querySelector('#library-shows').classList.contains('hidden'));
  assert.equal(await page.locator('#library-shows .shows-controls').isVisible(),true,'Library opens directly to Shows');
  assert.equal(await page.locator('.stats-row').isVisible(),false,'Home omits Library totals');
  assert.equal(await category('Series').isVisible(),true,'Library links to the dedicated Shows page');
  for(const selector of ['.profile-card','#sync-now','#logout-btn','#appearance-mode','#background-reminder-status','#enable-background-reminders']){
    assert.equal(await page.locator(selector).first().isVisible(),false,selector+' must not be visible in Library');
  }
  // Force a pending memory change: refresh must save it before navigation.
  phase='recurring weekly schedule';
  await page.evaluate(async()=>{
   const item=mediaItems.find(row=>row.id==='show'),air=Date.now()-3600000;
   const episodes=[-7,0,7].map((days,index)=>({season:2,number:index+1,raw:new Date(air+days*86400000).toISOString()}));
   item.recurringWeeklySchedule=weeklyReleasePattern(episodes);item.scheduledEpisodeReleases=episodes.slice(1);
   await persistLibrary(mediaItems);
   await WatchLogRegionalReleases.refresh([item],{country:releaseViewingCountry()},async()=>({ok:true,json:async()=>episodes.map(ep=>({season:ep.season,number:ep.number,airdate:ep.raw.slice(0,10),airtime:'20:00',airstamp:ep.raw,_embedded:{show:{id:Number(item.tvmazeShowId),externals:{imdb:item.imdbId},webChannel:{name:item.platform,country:{code:releaseViewingCountry()}}}}}))}),Date.now()+6*3600000);
   render();
  });
  const recurring=page.locator('#recurring-weekly-dashboard');
  const calendarView=page.locator('#library-dashboard');
  assert.equal(await page.locator('[data-shows-section="Watchlist"]').isVisible(),true,'Series shows their Watchlist section');
  assert.equal(await page.locator('[data-home-section="recurring"]').isVisible(),false,'Recurring shows are removed from Library');
  assert.equal(await calendarView.isVisible(),false);
  await page.locator('[data-tab="calendar"]').click();
  assert.equal(await calendarView.isVisible(),true);assert.equal(await recurring.isVisible(),false);
  await page.waitForFunction(()=>document.querySelector('#library-dashboard .calendar-period')&&document.querySelector('#library-dashboard .release-week-list [data-dashboard-open="show"]'));
  assert.ok(await calendarView.locator('.calendar-period').count(),'Calendar headings render after the immediate page switch');
  assert.ok(await calendarView.locator('.release-week-list [data-dashboard-open="show"]').count(),'Calendar cards render after the immediate page switch');
  assert.equal(new URL(page.url()).hash,'#/calendar');
  await page.locator('[data-tab="collection"]').click();
  assert.equal(await page.locator('#list-toolbar').isVisible(),false,'Library does not repeat the title filters');
  assert.equal(await calendarView.isVisible(),false);
  await openRecurring();
  assert.equal(new URL(page.url()).hash,'#/recurring');
  assert.equal(await page.getByRole('heading',{name:'Recurring shows',exact:true}).isVisible(),true);
  assert.equal(await recurring.isVisible(),true);
  assert.equal(await page.locator('#library-entry').isVisible(),false);
  assert.equal(await searchTab.isVisible(),true,'Search remains available from Recurring shows');
  await page.locator('[data-schedule-open="calendar"]').click();
  assert.equal(new URL(page.url()).hash,'#/calendar');
  await page.locator('[data-schedule-open="recurring"]').click();
  for(const width of [320,390,768]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-tab="calendar"]').click();await page.goBack();await page.waitForFunction(()=>calendarOnlyPage&&selectedScheduleView==='recurring'&&currentTab==='library');
  assert.equal(await recurring.isVisible(),true);assert.equal(await calendarView.isVisible(),false);
  assert.equal(await recurring.locator('.release-week-list [data-recurring-open="show"]').first().isVisible(),true);
  assert.equal(await recurring.locator('[data-recurring-day]').count(),7,'recurring shows have their own Monday–Sunday layout');
  const recurringDays=await recurring.locator('[data-recurring-day]').evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.recurringDay)));
  assert.deepEqual(recurringDays,[1,2,3,4,5,6,0],'weekdays run Monday to Sunday');
  assert.match(await recurring.locator('.calendar-period').textContent(),/Monday–Sunday/);
  assert.equal(await recurring.locator('[data-release-day]').count(),0,'the recurring view does not repeat calendar dates');
  const releaseKeys=await recurring.locator('.release-week-list [data-recurring-open="show"]').evaluateAll(nodes=>nodes.map(node=>node.dataset.releaseAt));
  assert.ok(releaseKeys.length>0);assert.equal(new Set(releaseKeys).size,releaseKeys.length,'each actual release occurs once');
  assert.match(await recurring.textContent(),/S2 E2/);
  const recurringMarker=()=>recurring.locator('[data-recurring-open="show"] .release-progress-dot').first();
  assert.equal(await recurringMarker().getAttribute('data-behind-level'),'red');
  const savedMarkerProgress=await page.evaluate(()=>structuredClone(mediaItems.find(item=>item.id==='show').watchedEpisodes));
  for(const behind of [0,1,2,3]){
   await page.evaluate(behind=>{
    const item=mediaItems.find(item=>item.id==='show'),releases=releasedEpisodeMap(item);
    const episodes=Object.entries(releases).flatMap(([season,numbers])=>numbers.map(episode=>[season,episode]));
    item.watchedEpisodes={};
    for(const [season,episode] of episodes.slice(behind))(item.watchedEpisodes[season]||=[]).push(episode);
    render();
   },behind);
   if(!behind){
    assert.equal(await recurringMarker().getAttribute('data-behind-level'),'green','caught-up shows are neon green');
    assert.equal(await recurringMarker().evaluate(dot=>getComputedStyle(dot).backgroundColor),'rgb(57, 255, 20)');
   }
   else{
    assert.equal(await recurringMarker().getAttribute('data-behind-level'),behind>2?'red':'amber');
    assert.equal(await recurringMarker().textContent(),'','only the coloured marker is visible, not a count');
    assert.equal(await recurringMarker().getAttribute('role'),'img');
   }
  }
  const savedGraceSchedule=await page.evaluate(()=>{const item=mediaItems.find(item=>item.id==='show');return {recurring:structuredClone(item.recurringWeeklySchedule),scheduled:structuredClone(item.scheduledEpisodeReleases)};});
  await page.evaluate(async()=>{
   const item=mediaItems.find(item=>item.id==='show'),releases=releasedEpisodeMap(item);
   item.watchedEpisodes=Object.fromEntries(Object.entries(releases).map(([season,episodes])=>[season,[...episodes]]));
   item.watchedEpisodes[2]=item.watchedEpisodes[2].filter(episode=>episode!==2);
   const raw=new Date(Date.now()-86400000+3000).toISOString();
   for(const rows of [item.recurringWeeklySchedule.episodes,item.scheduledEpisodeReleases])for(const episode of rows)if(episode.season===2&&episode.number===2)episode.raw=raw;
   await WatchLogRegionalReleases.refresh([item],{country:releaseViewingCountry()},async()=>({ok:true,json:async()=>item.scheduledEpisodeReleases.map(ep=>({season:ep.season,number:ep.number,airdate:ep.raw.slice(0,10),airtime:'20:00',airstamp:ep.raw,_embedded:{show:{id:Number(item.tvmazeShowId),webChannel:{name:item.platform,country:{code:releaseViewingCountry()}}}}}))}),Date.now()+12*3600000);
   render();
  });
  assert.equal(await recurringMarker().getAttribute('data-behind-level'),'green','new episodes stay green during their grace period');
  await page.waitForFunction(()=>document.querySelector('#recurring-weekly-dashboard [data-recurring-open="show"] .release-progress-dot')?.dataset.behindLevel==='amber');
  assert.equal(await recurringMarker().textContent(),'','automatic expiry still shows colour only');
  await page.evaluate(async({progress,schedule})=>{
   const item=mediaItems.find(item=>item.id==='show');item.watchedEpisodes=progress;
   item.recurringWeeklySchedule=schedule.recurring;item.scheduledEpisodeReleases=schedule.scheduled;
   await WatchLogRegionalReleases.refresh([item],{country:releaseViewingCountry()},async()=>({ok:true,json:async()=>item.scheduledEpisodeReleases.map(ep=>({season:ep.season,number:ep.number,airdate:ep.raw.slice(0,10),airtime:'20:00',airstamp:ep.raw,_embedded:{show:{id:Number(item.tvmazeShowId),webChannel:{name:item.platform,country:{code:releaseViewingCountry()}}}}}))}),Date.now()+18*3600000);render();
  },{progress:savedMarkerProgress,schedule:savedGraceSchedule});
  const scheduleText=await recurring.textContent();
  await page.locator('[data-tab="calendar"]').click();
  assert.equal(await calendarView.isVisible(),true);assert.equal(await recurring.isVisible(),false);
  assert.equal(await page.locator('[data-calendar-range],.calendar-range').count(),0);
  assert.equal(new URL(page.url()).hash,'#/calendar');
  await openCategory('Series');
  assert.equal(await page.locator('[data-shows-section="Episode Queue"]').count(),1);
  assert.equal(await page.locator('.top-nav h1').isVisible(),false,'Series shows its category heading without the app title');
  await page.locator('[data-saved-shows]').click();
  await page.locator('[data-filter="Watched"]').click();
  await page.locator('#sort-mode').selectOption('platform');
  await searchTab.click();
  await page.locator('#discovery-query').fill('No matching title at all');
  await page.waitForFunction(()=>discoveryQuery==='No matching title at all');
  assert.equal(await page.locator('#discovery-library').isVisible(),false,'searching from a category uses the full Search page');
  assert.equal(await recurring.isVisible(),false,'The search sheet hides the Library behind it');
  assert.equal(await recurring.textContent(),scheduleText,'Library status, search and sorting cannot remove recurring shows');
  await page.evaluate(()=>history.back());
  await page.waitForFunction(()=>currentTab==='library'&&searchQuery==='');
  await page.locator('[data-filter="All"]').click();await page.locator('#sort-mode').selectOption('current');
  await page.locator('[data-tab="collection"]').click();
  assert.equal(await recurring.isVisible(),false,'Recurring shows stay outside Library');
  await openRecurring();
  await recurring.locator('.release-week-list [data-recurring-open="show"]').first().waitFor({state:'visible'});
  assert.equal(await recurring.locator('.release-week-list [data-recurring-open="show"]').first().isVisible(),true);
  await page.evaluate(()=>{const item=mediaItems.find(row=>row.id==='show');item.platform+=' test';render();item.platform=item.platform.slice(0,-5);render();});
  assert.equal(await recurring.locator('.release-week-list [data-recurring-open="show"]').first().isVisible(),true,'metadata updates retain the dedicated view');
  for(const width of [320,390,768]){
   await page.setViewportSize({width,height:844});
   assert.equal(await recurring.evaluate(root=>root.scrollWidth<=root.clientWidth),true,'recurring schedule fits the viewport');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  await page.setViewportSize({width:390,height:844});
  if(process.env.BROWSER_SCREENSHOT_DIR)await recurring.screenshot({path:path.join(process.env.BROWSER_SCREENSHOT_DIR,engine.name()+'-recurring.png')});
  await recurring.locator('.release-week-list [data-recurring-open="show"]').first().click();
  assert.equal(await page.locator('.gallery-season-list').isVisible(),true,'recurring shows open the combined Details and Episodes page');
  assert.equal(await page.locator('#episode-tracker-modal').isVisible(),false,'old tracker stays closed');
  await page.waitForFunction(()=>document.querySelector('[data-gallery-details]').textContent.includes('official series description'));
  await page.locator('[data-gallery-close]').click();
  await page.waitForFunction(()=>document.activeElement?.matches('#recurring-weekly-dashboard [data-recurring-open="show"]'));
  await page.waitForFunction(()=>location.hash.startsWith('#/recurring'));
  await page.locator('[data-tab="calendar"]').click();
  assert.equal(await page.locator('#library-dashboard [data-dashboard-open="show"] .release-progress-dot').first().getAttribute('data-behind-level'),'red','release calendar uses the same marker rules');
  await page.locator('[data-tab="calendar"]').click();
  await page.locator('#library-dashboard [data-dashboard-open="show"]').first().click();
  assert.equal(await page.locator('.gallery-season-list').isVisible(),true,'upcoming releases open the combined Details and Episodes page');
  assert.equal(await page.locator('#episode-tracker-modal').isVisible(),false);
  await page.locator('[data-gallery-watch-next]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  assert.deepEqual(items.find(row=>row.id==='show').watchedEpisodes,{'1':[1,2,3]});
  for(const season of [1,2]){
   await page.locator('[data-gallery-season="'+season+'"]').click();await page.waitForFunction(()=>!episodeLogBusy.size&&!cloudSaveInFlight);
  }
  assert.equal(await page.locator('[data-gallery-watch-next]').count(),0,'unreleased episodes are never offered by Watch next');
  assert.equal(await page.locator('.gallery-caught-up').textContent(),'All released episodes watched');
  await page.locator('[data-gallery-close]').click();
  await page.waitForFunction(()=>!document.querySelector('.gallery-detail[open]'));
  assert.equal(await page.locator('[data-calendar-range]').count(),0,'closing details keeps the clean filter-free calendar');
  assert.equal(await page.locator('#library-dashboard [data-dashboard-open="show"] .release-progress-dot').first().getAttribute('data-behind-level'),'green','watching released episodes makes the release-calendar marker green');
  await openRecurring();
  await recurring.locator('.release-week-list .release-progress-dot[data-behind-level="green"]').first().waitFor({state:'visible'});
  assert.equal(await recurringMarker().getAttribute('data-behind-level'),'green','opening the recurring page shows the saved progress immediately');
  await page.locator('[data-tab="collection"]').click();
  phase='duplicate prevention';
  await searchTab.click();await page.locator('#discovery-query').fill('Browser Test Series');
  await page.locator('[data-discovery-filter="Series"]').click();
  await page.locator('#discovery-library-results [data-library-result="show"]').waitFor();
  assert.equal(await page.locator('#discovery-results [data-discovery-add]').count(),0,'a shared TVMaze ID is saved even when the catalogue IMDb ID differs');
  await navTab('collection').click();
  await page.locator('[data-tab="collection"]').click();
  const beforeDuplicate=await page.evaluate(()=>mediaItems.length),beforeDuplicateSaves=saves;
  await page.evaluate(()=>{openAdd();titleInput.value='Test Series';typeSelect.value='Series';$('tvmaze-id').value='12';$('imdb-id').value='tt7654321';$('release-year').value='2021';});
  await page.locator('#save-btn').click();await page.locator('#duplicate-warning').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>mediaItems.length),beforeDuplicate);assert.equal(saves,beforeDuplicateSaves,'duplicate form submissions do not write to the cloud');
  await page.locator('#open-duplicate').click();await page.locator('.gallery-detail[open]').waitFor();
  await page.locator('[data-gallery-close]').click();
  phase='refresh';
  const refreshItemId=await page.evaluate(()=>{const item=mediaItems.find(item=>item.id==='show');item.platform='Saved before refresh';item.broadcastPlatform=item.platform;return item.id;});
  const before=loads;
  async function forceRefresh(){
    const previous=await page.evaluate(()=>window.__refreshTestDocument=crypto.randomUUID());
    const oldRefresh=new URL(page.url()).searchParams.get('refresh');
    await Promise.all([
      page.waitForURL(url=>url.searchParams.has('refresh')&&url.searchParams.get('refresh')!==oldRefresh,{timeout:15000}),
      page.locator('#refresh-app').click()
    ]);
    assert.notEqual(await page.evaluate(()=>window.__refreshTestDocument),previous,'Refresh replaces the entire document');
  }
  await forceRefresh();
  await page.waitForFunction(id=>mediaItems.find(item=>item.id===id)?.platform==='Saved before refresh',refreshItemId,{timeout:10000});
  assert.equal(items.find(item=>item.id===refreshItemId)?.platform,'Saved before refresh');
  assert.equal(await page.locator('[data-gallery-category]').count(),2,'Library restores both page shortcuts');
  await openRecurring();
  await page.waitForFunction(()=>document.querySelectorAll('#recurring-weekly-dashboard .release-week-list [data-recurring-open="show"]').length>0);
  assert.ok(await page.locator('#recurring-weekly-dashboard .release-week-list [data-recurring-open="show"]').count()>0,'confirmed releases survive reload');
  await page.locator('[data-tab="collection"]').click();
  assert.equal(await recurring.isVisible(),false);
  await openRecurring();
  assert.equal(await recurring.isVisible(),true);assert.equal(await calendarView.isVisible(),false);
  assert.ok(loads>before,'app reload loads the account again');
  phase='quick add and Recent';
  const quickAdded=await page.evaluate(async()=>{
    await addDiscoveryTitle({title:'New Planned Series',format:'Series',tvmazeId:'9988',imdbId:'tt9999888',year:'2026'});
    await addDiscoveryTitle({title:'New Planned Series',format:'Series',tvmazeId:'9988',imdbId:'tt9999888',year:'2026'});
    const item=mediaItems.find(row=>row.tvmazeShowId==='9988');
    return {id:item.id,status:item.status,createdAt:item.createdAt,count:mediaItems.filter(row=>row.tvmazeShowId==='9988').length};
  });
  if(await page.locator('.gallery-detail[open]').count()){await page.locator('[data-gallery-close]').click();await page.waitForFunction(()=>!window.location.hash.startsWith('#/title/'));}
  assert.equal(quickAdded.status,'Planned');assert.equal(quickAdded.count,1);
  await openSavedShows();
  assert.equal(await page.locator('.gallery-tile').first().getAttribute('data-gallery-item'),quickAdded.id);
  assert.equal(await page.locator('#sort-mode').isDisabled(),true,'Recent always orders by addition date');
  await page.locator('[data-gallery-item="'+quickAdded.id+'"]').click();
  assert.equal(await page.locator('[data-gallery-action-menu] button').filter({hasText:/Edit/}).count(),0);
  await page.getByRole('button',{name:'Edit show',exact:true}).click();
  await page.locator('#status').selectOption('Watching');await page.locator('#save-btn').click();
  await page.waitForFunction(id=>mediaItems.find(row=>row.id===id)?.status==='Watching'&&!localSaveInFlight&&!cloudSaveInFlight,quickAdded.id);
  assert.equal(await page.evaluate(id=>mediaItems.find(row=>row.id===id).createdAt,quickAdded.id),quickAdded.createdAt);
  assert.equal(await page.locator('.gallery-tile').first().getAttribute('data-gallery-item'),quickAdded.id,'adjusting status keeps the title in Recent');
  assert.match(new URL(page.url()).hash,/filter=Recent/);
  await page.locator('[data-filter="All"]').click();assert.equal(await page.locator('#sort-mode').isEnabled(),true);
  await page.locator('[data-tab="collection"]').click();
  // A failed cloud save must leave the current page and edit intact.
  phase='failed save';
  // Reload starts background metadata persistence. Finish that successful
  // save before injecting the failure intended for the explicit refresh.
  await page.waitForFunction(()=>!appRefreshInFlight&&!localSaveInFlight&&!cloudSaveInFlight&&!queuedLocalSnapshot&&!queuedCloudSnapshot);
  failSave=true;const failedLoads=loads;
  await page.evaluate(id=>{const item=mediaItems.find(item=>item.id===id);if(!item)throw Error('Refresh fixture missing: '+JSON.stringify({id,ids:mediaItems.map(row=>row.id),user:currentUser?.id,revision:cloudRevision,visible:document.visibilityState}));item.platform='Keep this change';},refreshItemId);await page.locator('#refresh-app').click();
  await page.waitForFunction(()=>document.querySelector('#app-toast').textContent.includes('Refresh paused')).catch(async error=>{console.error('Failed refresh state',await page.evaluate(()=>({toast:document.querySelector('#app-toast').textContent,refresh:!!appRefreshInFlight,local:!!localSaveInFlight,cloud:!!cloudSaveInFlight,modal:!modal.classList.contains('hidden'),saveDisabled:saveBtn.disabled})));throw error;});
  assert.equal(loads,failedLoads);assert.equal(await page.evaluate(id=>mediaItems.find(item=>item.id===id)?.platform,refreshItemId),'Keep this change');
  phase='consistent release clock';
  const releaseClock=await page.evaluate(()=>{
    // Use an explicit UK airtime; midnight UTC denotes date-only data.
    const broadcast=new Date(Date.now()+86400000);broadcast.setUTCHours(8,0,0,0);
    const raw=broadcast.toISOString(),fixture={type:'Series',title:'Release clock regression',airingSeason:2,nextEpisodeNum:3,nextEpisodeDate:raw,scheduledEpisodeReleases:[{season:2,number:3,raw}]};
    const event=regionalScheduleEvent(fixture,{raw,kind:'episode',season:2,number:3});
    const popup=document.createElement('div');popup.innerHTML=reminderMarkup(fixture,false);
    const input=document.createElement('input');input.type='datetime-local';
    setReleaseInput(input,fixture,raw,{kind:'episode',season:2,number:3});
    return {expected:Date.parse(event.raw),upcoming:upcomingSortInfo(fixture).time,current:currentSortInfo(fixture).time,
      popup:popup.querySelector('small').textContent,formatted:formatLocalDateTime(new Date(event.raw)),
      input:input.value,expectedInput:toLocalInput(event.raw),saved:storedReleaseInput(input),raw};
  });
  assert.equal(releaseClock.upcoming,releaseClock.expected);
  assert.equal(releaseClock.current,releaseClock.expected);
  assert.equal(releaseClock.popup,releaseClock.formatted);
  assert.equal(releaseClock.input,releaseClock.expectedInput);
  assert.equal(releaseClock.saved,releaseClock.raw);
  const recoveredDetails=await page.evaluate(()=>fetchOfficialTitleDetails({title:'NCIS: New York',type:'Series',tvmazeShowId:'91405',imdbId:'tt41814550',releaseYear:'2026'}));
  assert.equal(recoveredDetails.state,'ready');
  assert.equal(recoveredDetails.status,'Running');
  assert.match(recoveredDetails.description,/major city and port/);
  await page.locator('[data-tab="collection"]').click();
  assert.match(new URL(page.url()).hash,/^#\/collection/);
  assert.equal(await page.locator('[data-gallery-category]').count(),2);
  assert.equal(await page.getByRole('heading',{name:'Shows',exact:true}).isVisible(),true,'Library opens on the Series page');
  assert.equal(await page.locator('[data-gallery-category="Series"]').getAttribute('aria-current'),'page');
  assert.equal(await page.locator('[data-home-section]').first().isVisible(),false);
  await openSavedShows();
  assert.equal(await page.locator('#sort-mode').isVisible(),true);
  assert.equal(await page.locator('#sort-mode').isDisabled(),true,'Recent keeps newest additions first');
  await page.locator('[data-filter="Watching"]').click();
  await page.locator('#sort-mode').selectOption('title');
  assert.match(new URL(page.url()).hash,/collection\/series/);
  assert.equal(await page.locator('#continue-watching').isVisible(),false);
  await page.locator('[data-tab="collection"]').click();
  await page.waitForFunction(()=>document.querySelector('#library-category-title')?.textContent.trim()==='Shows'&&!document.querySelector('#library-shows')?.classList.contains('hidden')&&document.querySelector('[data-shows-section="Watchlist"]')?.getClientRects().length);
  assert.equal(await page.locator('[data-home-section]').first().isVisible(),false);
  assert.equal(await page.locator('[data-shows-section="Watchlist"]').isVisible(),true);
  assert.equal(await page.locator('[data-gallery-category]').count(),2);
  phase='Trakt import and export';
  await page.locator('[data-tab="settings"]').click();
  await page.locator('[data-settings-open="data"]').click();
  assert.equal(await page.getByRole('heading',{name:'Import & Export',exact:true}).isVisible(),true);
  assert.equal(await page.locator('#new-pin').isVisible(),false);
  const importFixture=await page.evaluate(()=>{
    const show=mediaItems.find(item=>item.id==='show');
    return {count:mediaItems.length,id:show.id,row:{type:'episode',show:{title:show.title,year:Number(show.releaseYear),ids:{imdb:show.imdbId}},episode:{season:1,number:1},watched_at:'2026-10-01T10:00:00Z'}};
  });
  const importChooser=page.waitForEvent('filechooser');
  await page.getByRole('button',{name:'Import',exact:true}).focus();
  await page.keyboard.press('Enter');await page.locator('[data-accept]').first().click();
  await (await importChooser).setFiles({name:'history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([importFixture.row]))});
  await page.getByRole('dialog',{name:'Import library'}).waitFor();
  await page.locator('[data-trakt-confirm]').click();
  await page.waitForFunction(()=>!cloudSaveInFlight&&!localSaveInFlight);
  assert.equal(await page.evaluate(()=>mediaItems.length),importFixture.count,'Trakt matches an existing title without adding a duplicate');
  assert.ok(await page.evaluate(id=>mediaItems.find(item=>item.id===id).watchedEpisodes[1].includes(1),importFixture.id));
  const exported=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export',exact:true}).click();await page.getByRole('button',{name:'Export JSON backup',exact:true}).click();
  assert.match((await exported).suggestedFilename(),/backup.*\.json$/);
  phase='automatic deployment refresh';
  failSave=false;
  await page.evaluate(async()=>{await synchronizeCloudLibrary({manual:true});});
  await page.waitForFunction(()=>!cloudSaveInFlight&&!localSaveInFlight&&!queuedCloudSnapshot&&!queuedLocalSnapshot);
  await page.evaluate(()=>{openAdd();titleInput.value='Unsaved draft';});
  advertisedBuild='f'.repeat(40);
  await page.evaluate(()=>checkForAppUpdate());
  await page.waitForFunction(()=>pendingAppUpdate&&appUpdateApplyTimer===null);
  assert.equal(updateNavigations,0,'a deployment cannot reload over an open draft');
  assert.equal(await page.locator('#title').inputValue(),'Unsaved draft');
  await page.evaluate(()=>closeEditor());
  await page.waitForURL(url=>url.searchParams.get('build')===advertisedBuild.slice(0,12));
  await page.waitForFunction(sha=>currentDeploymentSha===sha&&currentUser?.id==='browser-test',advertisedBuild);
  assert.equal(updateNavigations,1,'the verified build reloads exactly once when safe');
  phase='episode metadata during reauthentication';
  const recovery=await page.evaluate(async()=>{
    const show=structuredClone(mediaItems.find(row=>row.id==='show')),normal=galleryOptions(false);
    let releaseArtwork;const artwork=new Promise(resolve=>{releaseArtwork=resolve;});
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const host=document.createElement('div');
    WatchLogGallery.mount(host,[],{...normal,showsRoot:null,dashboardOnly:true,
      refreshEpisodes:undefined,items:()=>[show],trackerArtwork:()=>artwork});
    if(!show||!WatchLogGallery.open(show.id))throw new Error('Expected a tracked series');
    const detail=document.querySelector('.gallery-detail'),season=detail.querySelector('.gallery-season[data-season="1"]');
    season.open=true;detail._populateSeason(season);
    const original=detail.querySelector('.gallery-detail-header');
    pauseDialogsForAuth();
    if(detail.open||!detail._authPaused)throw new Error('Expected authentication to pause the open title');
    await frame();
    releaseArtwork({episodeTitles:{1:{1:'Recovered verified episode'}}});
    await frame();
    resumeDialogsAfterAuth();
    const result={same:detail.querySelector('.gallery-detail-header')===original,open:detail.open,
      title:detail.querySelector('[data-gallery-episode="1:1"] .gallery-episode-title')?.textContent};
    detail.close();render();
    return result;
  });
  assert.deepEqual(recovery,{same:true,open:true,title:'Recovered verified episode'},'a late response is applied to the original title across sign-in');
  phase='viewer preferences and calendar';
  await page.locator('[data-tab="calendar"]').click();

  await page.locator('[data-month-day]').first().waitFor();
  assert.ok(await page.locator('[data-month-day]').count()>=28);
  await page.locator('[data-month-day="1"]').click();
  assert.equal(await page.locator('[data-month-day="1"]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-month-step="1"]').click();
  await page.locator('[data-month-step="-1"]').click();
  await page.locator('[data-tab="settings"]').click();
  await page.locator('[data-settings-open="general"]').first().click();
  assert.equal(await page.locator('[data-pref="seriesTab"]').count(),0,'the combined page replaces the obsolete opening-tab preference');
  await page.locator('[data-pref="compact"]').check();
  await page.locator('[data-pref="start"]').selectOption('calendar');
  await page.locator('[data-pref="calendarContrast"]').check();
  assert.equal(await page.evaluate(()=>document.body.classList.contains('calendar-contrast')),true);
  await page.locator('#viewer-options summary').click();
  await page.locator('[data-name="calendar"][data-move="-1"]').click();
  assert.equal(await page.evaluate(()=>tabBtns[1].dataset.tab),'calendar');
  assert.equal(await page.evaluate(()=>document.body.classList.contains('compact-library')),true);
  phase='restore Calendar and navigate through every tab';
  failSave=false;
  const navigationDock=page.locator('.bottom-tabs');
  if(await navigationDock.evaluate(dock=>dock.classList.contains('is-collapsed'))){
    await navigationDock.locator('.tab-btn.active').click();
    assert.equal(await navigationDock.evaluate(dock=>dock.classList.contains('is-collapsed')),false,
      'tapping the collapsed dock expands it');
    assert.equal(await navigationDock.getAttribute('data-active-tab'),'settings',
      'expanding the collapsed dock does not activate a hidden tab');
  }
  await page.locator('.bottom-tabs [data-tab="calendar"]').click();
  await page.locator('#library-dashboard .calendar-period').waitFor();
  let interruptedHome=false,interruptedLibrary=false;
  await page.route(/\/assets\/js\/(library-runtime|catalogue)\.js(\?|$)/,async route=>{
    if(!interruptedLibrary){interruptedLibrary=true;return route.abort();}
    return route.continue();
  });
  await page.route('**/assets/js/experience.js*',async route=>{
    if(!interruptedHome){interruptedHome=true;return route.abort();}
    return route.continue();
  });
  await page.reload();
  assert.equal(interruptedHome,true);
  assert.equal(interruptedLibrary,true);
  await page.locator('#library-dashboard .calendar-period').waitFor({state:'visible',timeout:15000});
  for(const [tab,selector] of [['library','#home-view .home-section'],['collection','#library-shows [data-shows-section="Recents"]'],['search','#discovery-query'],['settings','#settings-category-menu']]){
    await page.locator('.bottom-tabs [data-tab="'+tab+'"]').click();
    await page.locator(selector).first().waitFor({state:'visible',timeout:5000});
    await page.locator('.bottom-tabs [data-tab="calendar"]').click();
    await page.locator('#library-dashboard .calendar-period').waitFor({state:'visible',timeout:5000});
  }
  assert.equal(await page.evaluate(()=>migratePlannedStatuses([{status:'Saved',type:'Film'}]).rows[0].status),'Planned');
  await forceRefresh();
  await page.locator('#library-dashboard .calendar-period').waitFor({state:'visible',timeout:15000});
  assert.equal(await page.locator('#home-view [data-home-link]').count(),0);
  assert.ok(saves>=4);assert.deepEqual(errors,[]);
  console.log(`${engine.name()}: visual search, filters, descriptions, duplicate badges, add/edit, episode mark/undo, unreleased guard and refresh persistence passed`);
 }finally{await browser.close();}
 }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
