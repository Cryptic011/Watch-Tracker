import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
const source=fs.readFileSync(new URL('../assets/js/discovery.js',import.meta.url),'utf8');
function harness(){
  const nodes=new Map(),calls=[];
  const element=()=>({value:'',textContent:'',innerHTML:'',dataset:{},attributes:{},open:false,
    classList:{hidden:false,add(){this.hidden=true;},toggle(_name,value){this.hidden=value;}},
    listeners:{},addEventListener(name,fn){this.listeners[name]=fn;},setAttribute(name,value){this.attributes[name]=value;},
    querySelector:()=>null,querySelectorAll:()=>[],replaceChildren(){this.innerHTML='';},focus(){this.focused=true;},blur(){this.focused=false;},showModal(){this.open=true;},close(){this.open=false;}});
  const $=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
  const filters=['All','Film','Series'].map(type=>Object.assign(element(),{dataset:{discoveryFilter:type}}));
  const c=vm.createContext({URL,AbortController,setTimeout,clearTimeout,console,$,currentUser:{id:'a'},currentTab:'search',mediaItems:[],searchInput:element(),searchQuery:'',
    document:{querySelectorAll:()=>filters},esc:value=>String(value).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x])),
    findTrackedDuplicate:()=>null,searchAllTitles:async()=>[],openAdd:()=>calls.push('new'),selectSuggestion:item=>calls.push(item.title),openEdit:id=>calls.push('edit:'+id),openMediaRow:id=>calls.push('details:'+id),
    switchTab:tab=>calls.push(tab),titleInput:element()});
  vm.runInContext(source,c);c.activateTitleSearch();
  return {c,$,calls,filters};
}
test('Search home has no filter selection until the user enters a query',()=>{
 const {c,$}=harness(),input=$('discovery-query');
 assert.equal($('discovery-format-filters').classList.hidden,true);
 input.value='A saved title';c.mediaItems=[{id:'saved',title:input.value,type:'Series'}];input.listeners.input();
 assert.equal($('discovery-format-filters').classList.hidden,false);
 c.resetTitleSearch();c.activateTitleSearch();
 assert.equal(input.value,'');assert.equal(input.placeholder,'Search movies and series');
 assert.equal($('discovery-format-filters').classList.hidden,true);
 const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/data-browse-format|id="discovery-browse"/);
});
test('Search viewport follows keyboard height and discards stale offsets after dismissal',()=>{
 const {c}=harness();
 for(const [viewport,layout,height,top] of [[{height:380,offsetTop:60},844,380,60],[{height:844,offsetTop:60},844,844,0],[{height:380,offsetTop:-5},844,380,0],[null,844,844,0]]){
  const bounds=c.titleSearchViewportBounds(viewport,layout);assert.equal(bounds.height,height);assert.equal(bounds.top,top);
 }
});
test('Search resizes independently without changing the shared root layout',()=>{
 const {c,$}=harness(),properties=new Map(),scrolls=[],classes=new Set();
 const styles={position:'relative',top:'2px',left:'',width:'',overflow:''};
 c.document.body={style:{...styles}};c.document.documentElement={clientHeight:844,classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name),remove:name=>classes.delete(name)}};
 $('discovery-view').style={setProperty:(key,value)=>properties.set(key,value),removeProperty:key=>properties.delete(key)};
 c.window={innerHeight:844,scrollX:0,scrollY:280,visualViewport:{height:844,offsetTop:0},scrollTo:options=>scrolls.push(options)};
 c.setTitleSearchSheetOpen(true);assert.deepEqual(c.document.body.style,styles);
 c.window.scrollY=0;c.setTitleSearchSheetOpen(true);
 c.window.visualViewport={height:380,offsetTop:60};c.updateTitleSearchViewport();
 assert.equal(classes.has('search-keyboard-open'),true);
 assert.equal(properties.get('--search-viewport-height'),'380px');assert.equal(properties.get('--search-viewport-top'),'60px');
 c.setTitleSearchSheetOpen(false);assert.equal(classes.has('search-keyboard-open'),false);assert.deepEqual(c.document.body.style,styles);
 assert.deepEqual(scrolls,[]);assert.equal(properties.size,0);
 c.updateTitleSearchViewport();assert.equal(properties.size,0,'closed search cannot move the Library on a late keyboard resize');
});
test('Escape dismisses the keyboard without leaving the Search page',()=>{
 const {c,$,calls}=harness(),input=$('discovery-query');let prevented=false;
 c.document.activeElement=input;input.blur=()=>{c.document.activeElement=null;};input.value='NCIS';
 $('discovery-view').listeners.keydown({key:'Escape',preventDefault(){prevented=true;}});
 assert.equal(c.document.activeElement,null);assert.equal(input.value,'NCIS');assert.deepEqual(calls,[]);assert.equal(prevented,true);
});
test('Newer queries win even when the cancelled provider replies late',async()=>{
  const {c,$}=harness(),requests=[];
  c.searchAllTitles=(query,options)=>new Promise(resolve=>requests.push({query,options,resolve}));
  $('discovery-query').value='Old';const old=c.runTitleSearch();
  $('discovery-query').value='New';const next=c.runTitleSearch();
  assert.equal(requests[0].options.signal.aborted,true);
  requests[1].resolve([{title:'New result',format:'Series'}]);await next;
  requests[0].resolve([{title:'Old result',format:'Series'}]);await old;
  assert.match($('discovery-results').innerHTML,/New result/);assert.doesNotMatch($('discovery-results').innerHTML,/Old result/);
});
test('Filters retain the query and full descriptions expand using native details',async()=>{
  const {c,$,filters}=harness();$('discovery-query').value='Title';
  c.searchAllTitles=async()=>[{title:'Series title',format:'Series',description:'Full description &amp; more.'},{title:'Film title',format:'Film'}];
  await c.runTitleSearch();assert.match($('discovery-results').innerHTML,/<details/);
  $('discovery-format-filters').listeners.click({target:{closest:()=>filters[1]}});assert.match($('discovery-results').innerHTML,/Film title/);assert.doesNotMatch($('discovery-results').innerHTML,/Series title/);
  assert.equal($('discovery-query').value,'Title');assert.equal(c.discoveryDescription({description:'A &amp; B'}),'A & B');
});
test('Unchanged results do not rebuild posters or focused controls',async()=>{
  const {c,$}=harness(),results=$('discovery-results');let writes=0,markup=results.innerHTML;
  Object.defineProperty(results,'innerHTML',{get:()=>markup,set:value=>{writes++;markup=value;}});
  $('discovery-query').value='Title';c.searchAllTitles=async()=>[{title:'Title',format:'Series',description:'A story.'}];
  await c.runTitleSearch();await c.runTitleSearch();assert.equal(writes,1);
});
test('Global result loading does not prefetch title descriptions',async()=>{
  const {c,$}=harness();let details=0;
  c.fetchOfficialTitleDetails=async()=>{details++;return {description:'A synopsis'};};
  c.searchAllTitles=async()=>[{title:'Film',format:'Film',imdbId:'tt1234567'}];$('discovery-query').value='Film';
  await c.runTitleSearch();assert.equal(details,0);assert.match($('discovery-results').innerHTML,/Film/);
});
test('Provider text is escaped and only allowed HTTPS artwork is rendered',()=>{
  const {c}=harness();const html=c.discoveryCard({title:'<img onerror=evil()>',format:'Film',description:'&lt;script&gt;evil()&lt;/script&gt;',posterUrl:'javascript:evil()'},0);
  assert.doesNotMatch(html,/<script>|<img/);assert.match(html,/&lt;script&gt;/);
  assert.equal(c.discoveryImage('https://static.tvmaze.com.evil.test/poster.jpg'),'');
  assert.equal(c.discoveryImage('https://is1-ssl.mzstatic.com/poster.jpg'),'https://is1-ssl.mzstatic.com/poster.jpg');
});
function quickHarness(){
 const h=harness(),c=h.c;c.persistenceGeneration=1;c.uuid=()=>String(c.mediaItems.length+1);
 c.nowISO=()=>new Date().toISOString();c.localISODate=()=>new Date().toISOString().slice(0,10);
 c.render=()=>{};c.persistLibrary=async()=>true;c.scheduleMetadataRefresh=async()=>true;c.showAppToast=()=>{};
 return h;
}
test('Adding verified UK Paramount titles saves their streaming platform; broadcast shows keep their network',async()=>{
 const {c}=quickHarness();c.releaseViewingCountry=()=> 'GB';
 vm.runInContext(fs.readFileSync(new URL('../assets/js/regional-releases.js',import.meta.url),'utf8'),c);
 for(const item of [
  {title:'Marshals',format:'Series',tvmazeId:'84526',platform:'CBS'},
  {title:'Sheriff Country',format:'Series',tvmazeId:'76568',platform:'CBS'},
  {title:'FBI',format:'Series',tvmazeId:'33628',platform:'CBS'}
 ])assert.equal(await c.addDiscoveryTitle(item),true);
 assert.deepEqual(Array.from(c.mediaItems,row=>row.platform),['CBS','Paramount+','Paramount+']);
 assert.equal(c.mediaItems.find(row=>row.title==='Marshals').broadcastPlatform,'CBS');
 assert.equal(c.mediaItems.find(row=>row.title==='Sheriff Country').broadcastPlatform,'CBS');
});
test('Add saves a Planned show immediately without opening the editor; duplicates open the saved title',async()=>{
 const {c,calls,$}=quickHarness();let writes=0;c.persistLibrary=async()=>{writes++;return true;};
 const item={title:'Reacher',format:'Series',tvmazeId:'12',imdbId:'tt1234568',year:'2022'};
 assert.equal(await c.addDiscoveryTitle(item),true);assert.deepEqual(calls,[]);assert.equal(writes,1);
 const saved=c.mediaItems[0];assert.equal(saved.status,'Planned');assert.equal(saved.curEp,0);assert.equal(saved.tvmazeShowId,'12');assert.ok(saved.createdAt);
 assert.equal(Object.keys(saved.watchedEpisodes).length,0);
 $('discovery-detail').open=true;c.findTrackedDuplicate=()=>saved;
 assert.equal(await c.addDiscoveryTitle(item),false);assert.deepEqual(calls,['details:'+saved.id]);assert.equal(writes,1);
 assert.equal($('discovery-detail').open,false);
});
test('Fast double taps cannot add duplicate records while the first local save is pending',async()=>{
 const {c}=quickHarness();let finish,writes=0;
 c.findTrackedDuplicate=item=>c.mediaItems.find(row=>row.title===item.title);
 c.persistLibrary=()=>{writes++;return new Promise(resolve=>finish=resolve);};
 const item={title:'A show',format:'Series'};
 const pending=c.addDiscoveryTitle(item);assert.equal(c.mediaItems.length,1);
 assert.equal(await c.addDiscoveryTitle(item),false);assert.equal(writes,1);finish(true);assert.equal(await pending,true);
});
test('A pending quick add never refreshes metadata or shows success in a different account',async()=>{
 const {c}=quickHarness();let finish,updates=0,notices=0;
 c.persistLibrary=()=>new Promise(resolve=>finish=resolve);c.scheduleMetadataRefresh=()=>updates++;c.showAppToast=()=>notices++;
 const pending=c.addDiscoveryTitle({title:'A film',format:'Film',imdbId:'tt1234567'});
 c.persistenceGeneration++;c.currentUser={id:'other'};c.mediaItems=[];finish(true);await pending;
 assert.equal(updates,0);assert.equal(notices,0);assert.equal(c.mediaItems.length,0);
});
test('Leaving search cancels pending results and changing account clears the previous query',async()=>{
  const {c,$}=harness();let resolve;
  c.searchAllTitles=()=>new Promise(r=>resolve=r);$('discovery-query').value='Reacher';const request=c.runTitleSearch();
  c.pauseTitleSearch();resolve([{title:'Late result',format:'Series'}]);await request;
  assert.doesNotMatch($('discovery-results').innerHTML,/Late result/);
  c.currentUser={id:'other'};c.refreshTitleSearchBadges();assert.equal($('discovery-query').value,'');assert.equal($('discovery-results').innerHTML,'');
});
test('Search errors expose a retry and clearing input removes results',async()=>{
  const {c,$}=harness();$('discovery-query').value='Reacher';c.searchAllTitles=async()=>{throw Error('Offline');};
  await c.runTitleSearch();assert.equal($('discovery-retry').classList.hidden,false);assert.match($('discovery-status').textContent,/unavailable/);
  $('discovery-query').value='';await c.runTitleSearch();assert.equal($('discovery-retry').classList.hidden,true);assert.equal($('discovery-results').innerHTML,'');
});
test('Artwork and update connections are allowed by CSP',()=>{
  const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/connect-src[^;]*wss:\/\/okkwteywtgfsnlrjdyhv\.supabase\.co/);
  assert.match(html,/img-src[^;]*https:\/\/\*\.mzstatic\.com/);
  assert.doesNotMatch(html.match(/connect-src[^;]*/)[0],/(?:wikipedia|wikidata|wikimedia)/i);
});
test('Film description enrichment uses the verified gateway and never makes direct Wikipedia requests',async()=>{
  const {c}=harness(),calls=[];
  c.fetch=()=>{throw Error('No direct external description requests');};
  c.fetchOfficialTitleDetails=async item=>{calls.push(item);return {description:'A verified film synopsis.',source:'IMDb',sources:[{name:'IMDb',url:'https://www.imdb.com/title/tt1234567/'}]};};
  const item={title:'Example',format:'Film',imdbId:'tt1234567'};
  assert.equal(await c.fetchDiscoveryDescription(item,new AbortController().signal),'A verified film synopsis.');
  assert.equal(calls[0].imdbId,'tt1234567');assert.equal(calls[0].type,'Film');assert.equal(item.verifiedDetails.source,'IMDb');
  const controller=new AbortController();controller.abort();assert.equal(await c.fetchDiscoveryDescription(item,controller.signal),'');assert.equal(calls.length,1);
});
test('Catalogue gateway includes TVMaze show summaries alongside film descriptions',async()=>{
  const backend=fs.readFileSync(new URL('../supabase/functions/watchlog-pin/index.ts',import.meta.url),'utf8');
  const part=stripTypeScriptTypes(backend.slice(backend.indexOf('function catalogText('),backend.indexOf('async function readMaintenance(')));
  const c=vm.createContext({URL,AbortController,setTimeout,clearTimeout,catalogCache:new Map(),CATALOG_TIMEOUT_MS:1000,CATALOG_CACHE_MS:60000,MAX_CATALOG_RESULTS_PER_SOURCE:30,
    fetch:async url=>({ok:true,json:async()=>url.includes('tvmaze')?[{show:{id:1,name:'Reacher',summary:'<p>Jack <b>Reacher</b> investigates.</p>',image:{medium:'https://static.tvmaze.com/poster.jpg'}}}]:url.includes('itunes')?{results:[{trackName:'Film',longDescription:'Full film plot',artworkUrl100:'https://is1-ssl.mzstatic.com/image/100x100bb.jpg'}]}:{d:[]}})});
  vm.runInContext(part,c);const rows=await c.searchCatalog('Reacher','gb');
  assert.match(rows.find(r=>r.format==='Series').description,/Jack.*Reacher.*investigates/);
  assert.equal(rows.find(r=>r.format==='Film').description,'Full film plot');
  assert.match(rows.find(r=>r.format==='Film').posterUrl,/400x600bb.jpg$/);
});

test('Retired History and Watchlist tabs are removed and cannot be activated',()=>{
  const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const library=fs.readFileSync(new URL('../assets/js/library.js',import.meta.url),'utf8');
  assert.doesNotMatch(html,/data-tab="(?:history|watchlist)"/);
  assert.match(library,/if\(!PRIMARY_TAB_ORDER\.includes\(tab\)&&tab!=="recurring"\)tab="library"/);
});

test('Library matches render immediately on input without any global search',async()=>{
 const {c,$}=harness();let remote=0;c.searchAllTitles=async()=>{remote++;return [];};
 c.mediaItems=[{id:'s',title:'Reacher',type:'Series',status:'Watching',platform:'Prime Video',curSeason:2,curEp:3}];
 $('discovery-query').value='Reach';$('discovery-query').listeners.input();
 assert.match($('discovery-library-results').innerHTML,/Reacher/);assert.match($('discovery-library-results').innerHTML,/S2 E3/);assert.equal(remote,0);
 await c.runTitleSearch();assert.equal(remote,0);assert.equal($('discovery-search-global').classList.hidden,false);
});
test('Local matching ranks exact titles first and finds accents, platform names and archives',()=>{
 const {c}=harness();c.mediaItems=[{id:'a',title:'Reacher: Extras',type:'Film'},{id:'b',title:'Reacher',type:'Series'},{id:'c',title:'Amélie',type:'Film',platform:'Cinema',archived:true}];
 assert.deepEqual(Array.from(c.discoveryLibraryMatches('Reacher'),row=>row.id),['b','a']);
 assert.equal(c.discoveryLibraryMatches('amelie')[0].id,'c');assert.equal(c.discoveryLibraryMatches('cinema')[0].id,'c');
});
test('Global search is optional with local matches, and local cards survive streamed results and failures',async()=>{
 const {c,$}=harness();c.mediaItems=[{id:'s',title:'Reacher',type:'Series',imdbId:'tt1234567'}];let remote=0,resolve;
 c.findTrackedDuplicate=row=>row.imdbId==='tt1234567'?c.mediaItems[0]:null;
 c.searchAllTitles=(_query,{onProgress})=>{remote++;onProgress([{title:'Reacher',format:'Series',imdbId:'tt1234567'}]);return new Promise(r=>resolve=r);};
 $('discovery-query').value='Reacher';await c.runTitleSearch();assert.equal(remote,0);
 const pending=c.runTitleSearch({global:true});assert.equal(remote,1);assert.match($('discovery-library-results').innerHTML,/Reacher/);assert.equal($('discovery-results').innerHTML,'');
 resolve([{title:'Reacher',format:'Series',imdbId:'tt1234567'},{title:'Reacher bonus',format:'Series'}]);await pending;
 assert.match($('discovery-results').innerHTML,/Reacher bonus/);assert.doesNotMatch($('discovery-results').innerHTML,/tt1234567/);
 c.searchAllTitles=async()=>{throw Error('Offline');};await c.runTitleSearch({global:true});
 assert.match($('discovery-library-results').innerHTML,/Reacher/);assert.equal($('discovery-retry').classList.hidden,false);
});
test('A missing local match runs global search, while a one-character local query stays offline',async()=>{
 const {c,$}=harness();let remote=0;c.mediaItems=[{id:'s',title:'Reacher',type:'Series'}];c.searchAllTitles=async()=>{remote++;return [];};
 $('discovery-query').value='R';await c.runTitleSearch();assert.equal(remote,0);assert.match($('discovery-library-results').innerHTML,/Reacher/);
 $('discovery-query').value='Unknown';await c.runTitleSearch();assert.equal(remote,1);assert.equal($('discovery-library').classList.hidden,true);
});
test('Format filters search globally when that format has no local match',async()=>{
 const {c,$,filters}=harness();let remote=0;c.mediaItems=[{id:'s',title:'Reacher',type:'Series'}];c.searchAllTitles=async()=>{remote++;return [{title:'Reacher film',format:'Film'}];};
 $('discovery-query').value='Reacher';await c.runTitleSearch();$('discovery-format-filters').listeners.click({target:{closest:()=>filters[1]}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(remote,1);assert.equal($('discovery-library').classList.hidden,true);assert.match($('discovery-results').innerHTML,/Reacher film/);
});
test('Opening a local result uses the saved record directly',()=>{
 const {c,$,calls}=harness();c.mediaItems=[{id:'saved',title:'Reacher',type:'Series'}];
 $('discovery-library-results').listeners.click({target:{closest:()=>({dataset:{libraryOpen:'saved'}})}});
 assert.deepEqual(calls,['details:saved']);
});
test('A synced library edit updates local matches without starting global requests',async()=>{
 const {c,$}=harness();let remote=0;c.searchAllTitles=async()=>{remote++;return [];};c.mediaItems=[{id:'s',title:'Reacher',type:'Series'}];
 $('discovery-query').value='Reacher';await c.runTitleSearch();c.mediaItems[0].title='Reacher updated';c.refreshTitleSearchBadges();
 assert.match($('discovery-library-results').innerHTML,/Reacher updated/);assert.equal(remote,0);
});

test('Typing a Library match cancels the old global lookup and ignores its late response',async()=>{
 const {c,$}=harness();let remote=0,resolve,signal;
 c.mediaItems=[{id:'s',title:'Reacher',type:'Series'}];c.searchAllTitles=(_query,options)=>{remote++;signal=options.signal;return new Promise(r=>resolve=r);};
 $('discovery-query').value='Other title';const pending=c.runTitleSearch();
 $('discovery-query').value='Reach';$('discovery-query').listeners.input();assert.equal(signal.aborted,true);
 resolve([{title:'Other title',format:'Series'}]);await pending;
 assert.equal(remote,1);assert.match($('discovery-library-results').innerHTML,/Reacher/);assert.equal($('discovery-results').innerHTML,'');
});

test('Submitting search dismisses text entry while automatic results keep typing focused',async()=>{
 const {c,$}=harness(),input=$('discovery-query');let prevented=false,blurred=0;
 c.document.activeElement=input;input.blur=()=>{blurred++;c.document.activeElement=null;};input.value='NCIS';
 c.mediaItems=[{id:'ncis',title:'NCIS',type:'Series'}];
 input.listeners.input();assert.equal(blurred,0,'typing and local results retain focus');
 c.refreshTitleSearchBadges();assert.equal(blurred,0,'background sync does not dismiss typing');
 $('discovery-form').listeners.submit({preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.equal(blurred,1);assert.equal(input.value,'NCIS');
 assert.match($('discovery-library-results').innerHTML,/NCIS/);
});

test('A vertical results swipe dismisses the keyboard without cancelling native scrolling',()=>{
 const {c,$}=harness(),input=$('discovery-query'),view=$('discovery-view');let blurred=0;
 c.document.activeElement=input;input.blur=()=>{blurred++;c.document.activeElement=null;};
 const touch=(x,y)=>({touches:[{clientX:x,clientY:y}],target:{closest:()=>null},preventDefault(){throw Error('Native scrolling must remain available');}});
 view.listeners.touchstart(touch(100,300));view.listeners.touchmove(touch(103,294));assert.equal(blurred,0,'small movements remain taps');
 view.listeners.touchmove(touch(104,270));assert.equal(blurred,1);
 view.listeners.touchmove(touch(104,240));assert.equal(blurred,1,'dismiss once per gesture');
});

test('Input selection, horizontal gestures, pinch zoom and cancelled touches keep typing focused',()=>{
 const {c,$}=harness(),input=$('discovery-query'),view=$('discovery-view');let blurred=0;
 c.document.activeElement=input;input.blur=()=>blurred++;
 const touch=(x,y,editable=false)=>({touches:[{clientX:x,clientY:y}],target:{closest:()=>editable?input:null}});
 view.listeners.touchstart(touch(100,300,true));view.listeners.touchmove(touch(100,200));
 view.listeners.touchstart(touch(100,300));view.listeners.touchmove(touch(140,298));view.listeners.touchend();
 view.listeners.touchstart(touch(100,300));view.listeners.touchmove({touches:[{},{}]});view.listeners.touchmove(touch(100,200));
 view.listeners.touchstart(touch(100,300));view.listeners.touchcancel();view.listeners.touchmove(touch(100,200));
 assert.equal(blurred,0);
});

test('Leaving search and opening saved results dismiss the keyboard without clearing the query',()=>{
 const {c,$,calls}=harness(),input=$('discovery-query');let blurred=0;
 input.value='NCIS';input.blur=()=>{blurred++;c.document.activeElement=null;};c.document.activeElement=input;
 c.pauseTitleSearch();assert.equal(blurred,1);assert.equal(input.value,'NCIS');
 c.document.activeElement=input;c.mediaItems=[{id:'ncis',title:'NCIS',type:'Series'}];
 $('discovery-library-results').listeners.click({target:{closest:()=>({dataset:{libraryOpen:'ncis'}})}});
 assert.equal(blurred,2);assert.deepEqual(calls,['details:ncis']);
});

test('Quick Add cannot create an unverified film shadow of an existing series',async()=>{
 const {c}=quickHarness();c.mediaItems=[{id:'show',title:'A show',type:'Series'}];
 c.normalizeTitle=value=>String(value||'').toLowerCase();c.isWeakFilmRecord=item=>item.type==='Film'&&!item.imdbId&&!item.releaseYear&&!item.filmReleaseDate;
 let saves=0;c.persistLibrary=()=>{saves++;};
 assert.equal(await c.addDiscoveryTitle({title:'A show',format:'Film'}),false);
 assert.equal(saves,0);assert.equal(c.mediaItems.length,1);
});

test('Saved TMDb poster URLs render and stay attached when a title is added',async()=>{
 const {c}=quickHarness(),poster='https://image.tmdb.org/t/p/w500/realArtwork123.jpg';
 assert.equal(c.discoveryImage(poster),poster);
 assert.equal(c.discoveryImage('https://image.tmdb.org/other/asset.jpg'),'');
 assert.match(c.discoveryLibraryCard({id:'saved',title:'Film',type:'Film',posterUrl:poster}),/src="https:\/\/image\.tmdb\.org/);
 assert.equal(await c.addDiscoveryTitle({title:'Film',format:'Film',posterUrl:poster}),true);
 assert.equal(c.mediaItems[0].posterUrl,poster);
});

test('A cached broken discovery poster stops loading and shows its fallback',()=>{
 const {c}=harness(),img={dataset:{loading:''},hidden:false,complete:true,naturalWidth:0,addEventListener(){}};
 c.wireDiscoveryImages({querySelectorAll:()=>[img]});
 assert.equal(img.hidden,true);
 assert.equal(Object.hasOwn(img.dataset,'loading'),false);
});

test('An open description follows its result when providers reorder the search',async()=>{
 const {c,$}=harness(),results=$('discovery-results'),first={title:'First',format:'Series',description:'First plot'},second={title:'Second',format:'Series',description:'Second plot'};
 $('discovery-query').value='Series';
 let finish;
 c.searchAllTitles=async(_query,{onProgress})=>{
  onProgress([first,second]);return new Promise(resolve=>finish=resolve);
 };
 const search=c.runTitleSearch();
 let oldRows=true;
 const opened=[{open:false},{open:false}];
 results.querySelectorAll=()=>oldRows
  ?[{dataset:{discoveryRow:'0',discoveryKey:c.discoveryResultKey(first)},querySelector:()=>({open:true})}]
  :[second,first].map((item,i)=>({dataset:{discoveryRow:String(i),discoveryKey:c.discoveryResultKey(item)},querySelector:()=>opened[i]}));
 let markup=results.innerHTML;
 Object.defineProperty(results,'innerHTML',{get:()=>markup,set:value=>{markup=value;oldRows=false;}});
 finish([second,first]);await search;
 assert.deepEqual(opened.map(x=>x.open),[false,true]);
});

test('Quick add saves a UK cinema date before metadata requests, without assuming a viewing or clock time',async()=>{
 const {c}=quickHarness();
 c.document.addEventListener=()=>{};
 c.window={addEventListener(){}};
 vm.runInContext(fs.readFileSync(new URL('../assets/js/region-settings.js',import.meta.url),'utf8'),c);
 const film={format:'Film',title:'Dune: Part Three',year:'2026',source:'imdb',externalId:'tt31378509',releaseDate:''};
 assert.equal(c.discoveryReleaseLabel(film),'UK cinema 18/12/2026');
 const adding=c.addDiscoveryTitle(film);
 const [saved]=c.mediaItems;
 assert.equal(saved.filmReleaseDate,'2026-12-18');
 assert.match(saved.filmReleaseSource,/UK cinema/);
 assert.equal(saved.platform,'');
 assert.equal(saved.status,'Planned');
 assert.ok(!saved.filmReleaseTimeConfirmed);
 assert.equal(await adding,true);
});

test('Discovery shelves filter by genre and keep saved and recommended actions distinct',()=>{
 const {c,$,calls}=quickHarness();
 c.mediaItems=[{id:'local',title:'Saved series',type:'Series',genres:['Drama']}];
 c.searchRecommendations=()=>[{title:'New film',format:'Film',genres:['Comedy']}];
 c.renderTitleSearch();
 const shelves=$('discovery-shelves');
 const click=dataset=>shelves.listeners.click({target:{closest:()=>({dataset})}});
 assert.match(shelves.innerHTML,/aria-label="Add New film to library"/);
 click({shelfGenre:'Drama'});
 assert.match(shelves.innerHTML,/Saved series/);
 assert.doesNotMatch(shelves.innerHTML,/data-shelf-add/);
 click({shelfOpen:'0'});
 assert.deepEqual(calls,['details:local']);
 click({shelfGenre:'Comedy'});
 assert.doesNotMatch(shelves.innerHTML,/Saved series/);
 click({shelfAdd:'0'});
 assert.equal(c.mediaItems.filter(item=>item.title==='New film').length,1);
});

test('Local search reflects in-place title, platform and collection edits',()=>{
 const {c}=harness(),row={id:'a',title:'Original',platform:'Cinema',lists:['Family']};
 c.mediaItems=[row];
 assert.equal(c.discoveryLibraryMatches('Original Cinema Family').length,1);
 row.title='Updated';row.platform='Stream';row.lists[0]='Friends';
 assert.equal(c.discoveryLibraryMatches('Original').length,0);
 assert.equal(c.discoveryLibraryMatches('Updated Stream Friends').length,1);
});

test('Recently Added in Search includes the whole library in descending order',()=>{
 const {c,$}=quickHarness();
 c.mediaItems=Array.from({length:55},(_,i)=>({id:String(i),title:'Title '+i,type:i%2?'Film':'Series',createdAt:i}));
 c.recentAdditionTime=item=>item.createdAt;
 c.renderTitleSearch();
 const html=$('discovery-shelves').innerHTML;
 assert.equal((html.match(/data-shelf-open=/g)||[]).length,55);
 assert.ok(html.indexOf('Title 54')<html.indexOf('Title 0'));
});
