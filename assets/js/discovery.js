  // Catalogue discovery shares the existing search and editor; it never writes
  // a library record until the user saves through the normal editor.
  let discoveryRows=[],discoveryFilter="All",discoveryQuery="",discoveryOwner="";
  let discoveryRequest=0,discoveryController=null,discoveryTimer=null,discoveryLoading=false,discoveryError=false;
  let discoveryDetailItem=null,discoveryReturnFocus=null,discoveryGlobalRequestedQuery="",discoveryGlobalCompleteQuery="";
  const discoveryInput=$("discovery-query"),discoveryResults=$("discovery-results"),discoveryStatus=$("discovery-status"),discoveryDialog=$("discovery-detail");

  function dismissTitleSearchKeyboard(){
    if(document.activeElement===discoveryInput)discoveryInput.blur();
  }
  // End text entry when the user starts browsing. Blurring on scroll itself
  // would also react to iOS moving the viewport as its keyboard opens.
  let discoveryTouchStart=null;
  $("discovery-view").addEventListener("touchstart",event=>{
    discoveryTouchStart=currentTab==="search"&&document.activeElement===discoveryInput&&event.touches.length===1&&!event.target.closest('input,textarea,[contenteditable="true"]')
      ?{x:event.touches[0].clientX,y:event.touches[0].clientY}:null;
  },{passive:true});
  $("discovery-view").addEventListener("touchmove",event=>{
    if(!discoveryTouchStart)return;
    if(event.touches.length!==1){discoveryTouchStart=null;return;}
    const dx=Math.abs(event.touches[0].clientX-discoveryTouchStart.x),dy=Math.abs(event.touches[0].clientY-discoveryTouchStart.y);
    if(dy>=12&&dy>dx){discoveryTouchStart=null;dismissTitleSearchKeyboard();}
  },{passive:true});
  for(const name of ["touchend","touchcancel"])$("discovery-view").addEventListener(name,()=>{discoveryTouchStart=null;},{passive:true});

  function discoveryImage(value){
    if(!value)return "";
    try{const url=new URL(value);return url.protocol==="https:"&&(/^(?:static\.tvmaze\.com|m\.media-amazon\.com|images-na\.ssl-images-amazon\.com)$/.test(url.hostname)||/^[a-z0-9.-]+\.mzstatic\.com$/.test(url.hostname)||url.hostname==="image.tmdb.org"&&/^\/t\/p\/w500\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname))?url.href:"";}catch(_){return"";}
  }
  function discoveryDescription(item){
    const entities={amp:"&",quot:'"',apos:"'",lt:"<",gt:">",nbsp:" "};
    return String(item.description||"").replace(/<[^>]*>/g," ").replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|quot|apos|lt|gt|nbsp));/gi,(whole,decimal,hex,name)=>{
      if(name)return entities[name.toLowerCase()];
      const code=parseInt(decimal||hex,decimal?10:16);return code>0&&code<=0x10ffff?String.fromCodePoint(code):whole;
    }).replace(/\s+/g," ").trim();
  }
  function discoveryDuplicate(item){
    return findTrackedDuplicate({title:item.title,type:item.format,imdbId:item.imdbId||(item.source==="imdb"?item.externalId:""),tvmazeShowId:item.tvmazeId||(item.source==="tvmaze"?item.externalId:""),releaseYear:item.year});
  }
  function discoverySearchKey(value){return String(value||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();}
  const discoveryIndex=new WeakMap(),discoveryOrder=new Intl.Collator("en-GB");
  function discoveryFields(item){
    // Compare the raw searchable fields, including in-place list edits from sync.
    const text=[item.title,item.platform,item.releaseYear,item.imdbId,item.tvmazeShowId,...(Array.isArray(item.lists)?item.lists:[])].filter(Boolean).join(" ");
    const entry=discoveryIndex.get(item);
    if(entry&&entry.text===text&&entry.name===item.title)return entry;
    const updated={name:item.title,text,title:discoverySearchKey(item.title),fields:discoverySearchKey(text)};
    discoveryIndex.set(item,updated);
    return updated;
  }
  function discoveryLibraryMatches(query=discoveryQuery){
    if(!currentUser||!query.trim())return [];
    const words=discoverySearchKey(query).split(/\s+/).filter(Boolean),key=words.join(" ");if(!words.length)return [];
    return mediaItems.filter(item=>discoveryFilter==="All"||(discoveryFilter==="Film"?item.type==="Film":["Series","Anime"].includes(item.type))).flatMap(item=>{
      const {title,fields}=discoveryFields(item);
      if(!words.every(word=>fields.includes(word)))return [];
      const score=title===key?0:title.startsWith(key)?1:title.includes(key)?2:words.every(word=>title.includes(word))?3:4;
      return [{item,score}];
    }).sort((a,b)=>a.score-b.score||discoveryOrder.compare(a.item.title,b.item.title)).map(row=>row.item);
  }
  function discoveryLibraryCard(item){
    const id=esc(item.id),image=item.posterUrl||item.imageUrl||item.poster||item.image?.original||item.image?.medium;
    const progress=item.type!=="Film"&&Number(item.curSeason)>0?`S${item.curSeason}${Number(item.curEp)>0?` E${item.curEp}`:""}`:"";
    const status=item.status==="Saved"?"Planned":item.status||"Planned";
    const meta=[item.releaseYear,item.type,progress,item.archived?"Archived":""].filter(Boolean).join(" · ");
    return `<article class="discovery-card" data-library-result="${id}"><button type="button" class="discovery-poster-button" data-library-open="${id}" aria-label="Open ${esc(item.title)}">${discoveryPoster({...item,posterUrl:image})}</button><div class="discovery-copy"><button type="button" class="discovery-title" data-library-open="${id}">${esc(item.title)}</button><p class="discovery-meta">${esc(meta)}</p>${item.platform?`<p class="discovery-meta">${esc(item.platform)}</p>`:""}<div class="discovery-actions"><span class="discovery-added badge ${esc(status.toLowerCase())}">${esc(status)}</span><button type="button" data-library-open="${id}">View details</button></div></div></article>`;
  }
  function discoveryAttribution(item){
    if(typeof titleDetailsSourceLinks==="function"){
      const details=item.verifiedDetails||{sources:item.source==="apple"&&item.storeUrl?[{name:"Apple TV",url:item.storeUrl}]:item.imdbId?[{name:"IMDb",url:`https://www.imdb.com/title/${item.imdbId}/`}]:[]};
      const links=titleDetailsSourceLinks(details);if(links)return `<span class="discovery-source">Sources: ${links}</span>`;
    }
    return "";
  }
  function discoveryPoster(item){
    const image=discoveryImage(item.posterUrl),initials=String(item.title||"?").split(/\s+/).slice(0,2).map(word=>word[0]).join("");
    return `<span class="discovery-poster"><span aria-hidden="true">${esc(initials)}</span>${image?`<img data-loading src="${esc(image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:""}</span>`;
  }
  function discoveryDescriptionMarkup(item){
    const description=discoveryDescription(item);
    return description?`<details class="discovery-description"><summary aria-label="Description of ${esc(item.title)}"><span class="discovery-preview">${esc(description)}</span><span class="discovery-more" aria-hidden="true"></span></summary><p>${esc(description)}</p>${discoveryAttribution(item)}</details>`:'<p class="discovery-unavailable">Open details for the description.</p>';
  }
  function discoveryResultKey(item){
    const identity=item.imdbId||item.tvmazeId&&"tvmaze:"+item.tvmazeId||discoverySearchKey(item.title);
    return JSON.stringify([item.format,identity,item.year||""]);
  }
  function discoveryReleaseLabel(item){
    const cinema=globalThis.ukCinemaRelease?.(item);
    return cinema?"UK cinema "+cinema.date.split("-").reverse().join("/"):item.year;
  }
  function discoveryCard(item,index){
    const duplicate=discoveryDuplicate(item),meta=[discoveryReleaseLabel(item),item.format,item.detail&&!/^(?:film|series|tv series|tvseries)$/i.test(item.detail)?item.detail:""].filter(Boolean).join(" · ");
    return `<article class="discovery-card" data-discovery-row="${index}" data-discovery-key="${esc(discoveryResultKey(item))}"><button type="button" class="discovery-poster-button" data-discovery-open="${index}" aria-label="Details for ${esc(item.title)}">${discoveryPoster(item)}</button><div class="discovery-copy"><button type="button" class="discovery-title" data-discovery-open="${index}">${esc(item.title)}</button><p class="discovery-meta">${esc(meta)}</p>${discoveryDescriptionMarkup(item)}<div class="discovery-actions"><span class="discovery-added${duplicate?"":" hidden"}" data-discovery-badge="${index}">✓ Already added</span><button type="button" data-discovery-add="${index}" aria-label="Add ${esc(item.title)} to library">${duplicate?"View in library":"+ Add"}</button></div></div></article>`;
  }
  function wireDiscoveryImages(root){
    root.querySelectorAll(".discovery-poster img").forEach(img=>{
      const reveal=()=>delete img.dataset.loading;
      const fallback=()=>{img.hidden=true;reveal();};
      if(img.complete){if(img.naturalWidth)reveal();else fallback();}
      else{
        img.addEventListener("load",reveal,{once:true});
        img.addEventListener("error",fallback,{once:true});
      }
    });
  }
  // Browse uses existing account-scoped recommendations and saved artwork.
  // Keep these indices separate from the asynchronous search results.
  const shelves=$("discovery-shelves");
  let shelfGenre="",shelfTitles=[];
  function renderDiscoveryShelves(){
    shelves.hidden=Boolean(discoveryQuery||!currentUser);
    if(shelves.hidden)return;
    const candidates=typeof searchRecommendations==='function'?searchRecommendations():[];
    const picks=candidates.filter(row=>row?.title&&!discoveryDuplicate(row)).slice(0,12);
    const saved=mediaItems.slice();
    const genres=item=>[item.genres,item.verifiedDetails?.genres].find(Array.isArray)?.map(g=>g?.name||g)||[];
    const categories=[...new Set([...saved,...picks].flatMap(genres).filter(g=>typeof g==="string"&&g))];
    if(!categories.includes(shelfGenre))shelfGenre="";
    const chips=categories.length?`<div class="genre-rail" role="group" aria-label="Browse by genre">${["",...categories].map(genre=>
      `<button type="button" data-shelf-genre="${esc(genre)}" aria-pressed="${genre===shelfGenre}">${esc(genre||"All genres")}</button>`).join("")}</div>`:"";
    shelfTitles=[];
    function shelf(label,rows,local){
      const cards=rows.filter(row=>!shelfGenre||genres(row).includes(shelfGenre)).map(item=>{
        const i=shelfTitles.push({item,local})-1;
        const poster=discoveryPoster({...item,posterUrl:item.posterUrl||item.poster});
        return `<article class="browse-tile"><button type="button" data-shelf-open="${i}">${poster}<b>${esc(item.title)}</b>
          <small>${esc([item.year||item.releaseYear,item.type||item.format].filter(Boolean).join(" · "))}</small></button>
          ${local?"":`<button class="poster-add" type="button" data-shelf-add="${i}" aria-label="Add ${esc(item.title)} to library">+</button>`}</article>`;
      }).join("");
      return cards?`<section class="discovery-section"><h3>${label}</h3><div class="poster-rail" data-shelf-key="${local?'local':'picks'}">${cards}</div></section>`:"";
    }
    const recent=saved;
    if(typeof recentAdditionTime==="function"){
      const added=new Map(recent.map(item=>[item,recentAdditionTime(item)]));
      recent.sort((a,b)=>added.get(b)-added.get(a));
    }
    const today=new Date().toISOString().slice(0,10);
    const cinema=shelfGenre?[]:(globalThis.WATCHLOG_BUILD?.ukCinema||[]).filter(row=>row.date>=today).slice(0,8);
    const openings=cinema.length?`<section class="discovery-section"><h3>Coming to UK cinemas</h3><div class="cinema-rail">${cinema.map(row=>
      `<button type="button" data-cinema-title="${esc(row.title)}"><time datetime="${esc(row.date)}">${esc(row.date.split("-").reverse().slice(0,2).join("/"))}</time>${esc(row.title)}</button>`).join("")}</div></section>`:"";
    const markup=chips+shelf("Picked for you",picks,false)+shelf("Recently added",recent,true)+openings;
    if(markup===shelves._markup)return;
    const focused=shelves.contains?.(document.activeElement)?document.activeElement.dataset.shelfGenre:undefined;
    const scroll=$('search-sheet-results'),top=scroll.scrollTop;
    const railLeft=shelves.querySelector('.genre-rail')?.scrollLeft||0;
    const positions=new Map([...shelves.querySelectorAll('[data-shelf-key]')].map(row=>[row.dataset.shelfKey,row.scrollLeft]));
    shelves._markup=markup;shelves.innerHTML=markup;wireDiscoveryImages(shelves);
    const rail=shelves.querySelector('.genre-rail');
    if(rail)rail.scrollLeft=railLeft;
    for(const row of shelves.querySelectorAll('[data-shelf-key]'))row.scrollLeft=positions.get(row.dataset.shelfKey)||0;
    scroll.scrollTop=top;
    if(focused!==undefined)[...shelves.querySelectorAll("[data-shelf-genre]")].find(button=>button.dataset.shelfGenre===focused)?.focus({preventScroll:true});
  }
  shelves.addEventListener("click",event=>{
    const button=event.target.closest("button");if(!button||discoveryOwner!==String(currentUser?.id||""))return;
    const {shelfGenre:genre,shelfOpen,shelfAdd,cinemaTitle}=button.dataset;
    dismissTitleSearchKeyboard();
    if(genre!==undefined){shelfGenre=genre;renderDiscoveryShelves();return;}
    if(cinemaTitle){discoveryInput.value=cinemaTitle;discoveryFilter="All";$("search-sheet-results").scrollTop=0;void runTitleSearch({global:true});return;}
    const row=shelfTitles[Number(shelfOpen??shelfAdd)];if(!row)return;
    if(row.local)openMediaRow(row.item.id,button);
    else if(shelfAdd!==undefined)void addDiscoveryTitle(row.item);
    else showDiscoveryDetail(row.item,button);
  });

  // Paint the first screens immediately. Subsequent keystrokes cancel unfinished
  // work, while history restoration renders the entire list before scrolling.
  let libraryBatchTimer;
  function renderLocalMatches(rows,typing){
    clearTimeout(libraryBatchTimer);
    const root=$("discovery-library-results"),batch=24;
    const first=typing?Math.min(rows.length,batch):rows.length;
    const markup=rows.slice(0,first).map(discoveryLibraryCard).join("");
    if(root._discoveryMarkup!==markup){
      root.innerHTML=markup;root._discoveryMarkup=markup;wireDiscoveryImages(root);
    }
    if(first===rows.length)return;
    let offset=first;
    function appendBatch(){
      const template=document.createElement("template");
      template.innerHTML=rows.slice(offset,offset+batch).map(discoveryLibraryCard).join("");
      wireDiscoveryImages(template.content);
      root.append(template.content);
      root._discoveryMarkup=null;
      offset+=batch;
      if(offset<rows.length)libraryBatchTimer=setTimeout(appendBatch,32);
    }
    libraryBatchTimer=setTimeout(appendBatch,120);
  }
  function renderTitleSearch(local=discoveryLibraryMatches(),typing=false){
    renderDiscoveryShelves();
    $("discovery-format-filters")?.classList.toggle("hidden",!discoveryQuery.trim());
    const expanded=new Set([...discoveryResults.querySelectorAll("[data-discovery-row]")].filter(row=>row.querySelector("details")?.open).map(row=>row.dataset.discoveryKey));
    const localIDs=new Set(local.map(item=>String(item.id)));
    const visible=discoveryRows.map((item,index)=>({item,index})).filter(({item})=>["Film","Series"].includes(item.format)&&(discoveryFilter==="All"||item.format===discoveryFilter)).filter(({item})=>{
      const saved=discoveryDuplicate(item);if(!saved)return true;
      if(!localIDs.has(String(saved.id))){local.push(saved);localIDs.add(String(saved.id));}return false;
    });
    renderLocalMatches(local,typing);
    $("discovery-library").classList.toggle("hidden",!local.length);
    const markup=visible.map(({item,index})=>discoveryCard(item,index)).join("");
    if(discoveryResults._discoveryMarkup!==markup){
      discoveryResults.innerHTML=markup;discoveryResults._discoveryMarkup=markup;
      discoveryResults.querySelectorAll("[data-discovery-row]").forEach(row=>{if(expanded.has(row.dataset.discoveryKey)&&row.querySelector("details"))row.querySelector("details").open=true;});
      wireDiscoveryImages(discoveryResults);
    }
    $("discovery-global").classList.toggle("hidden",!visible.length);
    discoveryResults.setAttribute("aria-busy",String(discoveryLoading));
    $("discovery-retry").classList.toggle("hidden",!discoveryError);
    $("discovery-search-global").classList.toggle("hidden",discoveryQuery.length<2||discoveryLoading||discoveryError||discoveryGlobalCompleteQuery===discoveryQuery);
    document.querySelectorAll("[data-discovery-filter]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.discoveryFilter===discoveryFilter)));
    const localStatus=local.length?`${local.length} in your library`:"";
    if(discoveryLoading)discoveryStatus.textContent=[localStatus,"Searching all titles…"].filter(Boolean).join(" · ");
    else if(discoveryError)discoveryStatus.textContent=[localStatus,"Global search is unavailable right now. Please try again."].filter(Boolean).join(" · ");
    else if(discoveryQuery.length<2)discoveryStatus.textContent=localStatus||"Search your library instantly. Enter at least two characters to search all titles.";
    else if(localStatus)discoveryStatus.textContent=[localStatus,discoveryGlobalCompleteQuery===discoveryQuery?`${visible.length} additional result${visible.length===1?"":"s"}`:""].filter(Boolean).join(" · ");
    else if(visible.length)discoveryStatus.textContent=`${visible.length} result${visible.length===1?"":"s"} for “${discoveryQuery}”`;
    else discoveryStatus.textContent=discoveryGlobalCompleteQuery===discoveryQuery?"No matching titles. Try another spelling or choose All.":"No matches in your library. Search all titles to find more.";
  }
  function pauseTitleSearch(){
    clearTimeout(libraryBatchTimer);
    dismissTitleSearchKeyboard();discoveryTouchStart=null;
    clearTimeout(discoveryTimer);discoveryTimer=null;discoveryController?.abort();discoveryController=null;discoveryRequest++;discoveryLoading=false;
    if(discoveryDialog.open)discoveryDialog.close();
  }
  function resetTitleSearch(){
    shelfGenre="";shelfTitles=[];shelves._markup=null;shelves.replaceChildren();shelves.hidden=true;
    pauseTitleSearch();$("search-sheet-results").scrollTop=0;discoveryRows=[];discoveryQuery="";discoveryOwner=String(currentUser?.id||"");discoveryInput.value="";discoveryInput.placeholder="Search movies and series";discoveryFilter="All";discoveryError=false;discoveryDetailItem=null;discoveryGlobalRequestedQuery="";discoveryGlobalCompleteQuery="";
    discoveryResults.replaceChildren();discoveryResults._discoveryMarkup=null;$("discovery-library-results").replaceChildren();$("discovery-library-results")._discoveryMarkup=null;$("discovery-library").classList.add("hidden");$("discovery-detail-body").replaceChildren();
    $("discovery-detail-art").replaceChildren();
    $("discovery-detail-title").textContent="Title details";
    $("discovery-detail-meta").textContent="";
  }
  function activateTitleSearch(){
    if(discoveryOwner!==String(currentUser?.id||""))resetTitleSearch();
    renderTitleSearch();
    const query=discoveryInput.value.trim();
    if(query.length>=2&&!discoveryLoading&&discoveryGlobalCompleteQuery!==query&&(discoveryGlobalRequestedQuery===query||!discoveryLibraryMatches(query).length))void runTitleSearch({global:discoveryGlobalRequestedQuery===query});
  }
  async function runTitleSearch({global=false}={}){
    clearTimeout(discoveryTimer);discoveryController?.abort();
    const query=discoveryInput.value.trim(),request=++discoveryRequest,owner=String(currentUser?.id||"");
    if(discoveryQuery!==query){discoveryRows=[];discoveryGlobalRequestedQuery="";discoveryGlobalCompleteQuery="";}
    discoveryQuery=query;discoveryError=false;
    if(!currentUser||query.length<2){discoveryRows=[];discoveryLoading=false;renderTitleSearch();return;}
    if(!global&&discoveryGlobalRequestedQuery!==query&&discoveryLibraryMatches(query).length){discoveryLoading=false;renderTitleSearch();if(typeof recordAppNavigation==="function")recordAppNavigation(true);return;}
    discoveryGlobalRequestedQuery=query;
    const controller=new AbortController();discoveryController=controller;discoveryLoading=true;renderTitleSearch();
    if(typeof recordAppNavigation==="function")recordAppNavigation(true);
    const isCurrent=()=>request===discoveryRequest&&currentTab==="search"&&String(currentUser?.id||"")===owner&&discoveryInput.value.trim()===query;
    try{
      const rows=await searchAllTitles(query,{signal:controller.signal,isCurrent,onProgress:partial=>{
        if(isCurrent()){discoveryRows=partial;renderTitleSearch();}
      }});
      if(isCurrent()){
        discoveryRows=rows;discoveryLoading=false;discoveryGlobalCompleteQuery=query;renderTitleSearch();
      }
    }catch(error){
      if(isCurrent()&&!controller.signal.aborted){discoveryLoading=false;discoveryError=true;renderTitleSearch();}
    }finally{if(discoveryController===controller)discoveryController=null;}
  }
  async function fetchDiscoveryDescription(item,signal){
    if(signal?.aborted||typeof fetchOfficialTitleDetails!=="function")return "";
    const details=await fetchOfficialTitleDetails({...item,type:item.format});
    if(details.description&&!signal?.aborted){item.verifiedDetails=details;return details.description;}
    return "";
  }
  function refreshTitleSearchBadges(){
    if(discoveryOwner!==String(currentUser?.id||"")){resetTitleSearch();return;}
    if(currentTab!=="search")return;
    renderTitleSearch();
  }

  async function addDiscoveryTitle(item){
    if(!item||!currentUser)return false;
    item=globalThis.WatchLogRegionalReleases?.catalogueItem(item,{country:releaseViewingCountry()})||item;
    const cinema=globalThis.ukCinemaRelease?.(item);
    if(cinema)item={...item,releaseDate:cinema.date,releaseSource:cinema.source,imdbId:cinema.imdbId,year:cinema.date.slice(0,4)};
    dismissTitleSearchKeyboard();
    if(discoveryDialog.open)discoveryDialog.close();
    const duplicate=discoveryDuplicate(item);
    if(duplicate){openMediaRow(duplicate.id);return false;}
    const type=item.format||item.type,title=String(item.title||'').trim();
    if(!title||!['Film','Series','Anime'].includes(type))return false;
    const account=String(currentUser.id),generation=persistenceGeneration,stamp=nowISO();
    const saved={id:uuid(),title,type,status:'Planned',
      ...(item.genres?.length?{genres:item.genres}:{}),...(Number(item.runtime)>0?{runtime:Number(item.runtime)}:{}),createdAt:stamp,updatedAt:stamp,date:localISODate(),
      imdbId:item.imdbId||(item.source==='imdb'?item.externalId:'')||'',
      tvmazeShowId:type==='Film'?'':String(item.tvmazeId||item.tvmazeShowId||(item.source==='tvmaze'?item.externalId:'')||''),
      releaseYear:String(item.year||item.releaseYear||''),platform:item.platform||'',...(item.broadcastPlatform?{broadcastPlatform:item.broadcastPlatform}:{}),posterUrl:discoveryImage(item.posterUrl),
      filmReleaseDate:type==='Film'?(item.releaseDate||''):'',filmReleaseSource:type==='Film'&&item.releaseDate?(item.releaseSource||item.source||'Catalogue'):'',
      watchedSeasons:type==='Film'?null:0,curSeason:type==='Film'?null:0,curEp:type==='Film'?null:0,
      watchedEpisodes:{},episodeHistory:[],episodeCounts:{},airedEpisodeCounts:{},releasedEpisodes:{},episodeScheduleVerified:false};
    if(typeof isWeakFilmRecord==='function'&&isWeakFilmRecord(saved)&&mediaItems.some(row=>row.type!=='Film'&&normalizeTitle(row.title)===normalizeTitle(title))){
      showAppToast('Choose a verified film result with a year or release date for this title.','warn');return false;
    }
    // Insert before the first await: a second tap sees the existing identity.
    mediaItems.unshift(saved);render();
    try{
      await persistLibrary(mediaItems,{background:true,precleaned:true});
      if(generation!==persistenceGeneration||String(currentUser?.id)!==account)return true;
      showAppToast('Added to Planned. Find it in Library → Recent.','success');
      const current=mediaItems.find(row=>String(row.id)===String(saved.id));
      if(current)void scheduleMetadataRefresh(current);
      return true;
    }catch(error){
      if(generation===persistenceGeneration&&String(currentUser?.id)===account)showAppToast('Adding needs attention. Your title is still open; retry Sync.','warn');
      return false;
    }
  }
  function showDiscoveryDetail(item,trigger){
    if(!item)return;dismissTitleSearchKeyboard();discoveryDetailItem=item;discoveryReturnFocus=trigger;
    $("discovery-detail-title").textContent=item.title;
    const saved=discoveryDuplicate(item);
    $("discovery-detail-art").innerHTML=discoveryPoster(item);
    wireDiscoveryImages($("discovery-detail-art"));
    $("discovery-detail-meta").textContent=[discoveryReleaseLabel(item),item.format,item.detail].filter(Boolean).join(" · ");
    $("discovery-detail-status").dataset.saved=String(Boolean(saved));
    $("discovery-detail-status").textContent=saved?"✓ Already added":"Not in library";
    $("discovery-detail-add").textContent=saved?"View in library":"Add to library";
    $("discovery-detail-body").innerHTML=`<div data-discovery-description>${window.WatchLogGallery.descriptionMarkup(discoveryDescription(item)||"Checking verified sources…")}</div><p data-discovery-detail-source>${discoveryAttribution(item)}</p>`;
    discoveryDialog.scrollTop=0;
    discoveryDialog.showModal();
    $("discovery-detail-body").querySelector("[data-discovery-description] p").classList.add("discovery-full-description");
    window.WatchLogGallery.wireDescriptions($("discovery-detail-body"));
    if(typeof fetchOfficialTitleDetails==="function")void fetchDiscoveryDescription(item).then(description=>{
      if(!discoveryDialog.open||discoveryDetailItem!==item)return;
      if(description)item.description=description;
      const body=$("discovery-detail-body");body.querySelector('[data-discovery-description]').innerHTML=window.WatchLogGallery.descriptionMarkup(discoveryDescription(item)||"A verified description is temporarily unavailable.");body.querySelector("[data-discovery-description] p").classList.add("discovery-full-description");window.WatchLogGallery.wireDescriptions(body);
      body.querySelector('[data-discovery-detail-source]').innerHTML=discoveryAttribution(item);
    }).catch(()=>{});
  }
  discoveryInput.addEventListener("input",()=>{
    clearTimeout(discoveryTimer);discoveryController?.abort();discoveryRequest++;discoveryRows=[];discoveryQuery=discoveryInput.value.trim();discoveryError=false;discoveryGlobalRequestedQuery="";discoveryGlobalCompleteQuery="";
    $("search-sheet-results").scrollTop=0;
    const local=discoveryLibraryMatches();
    discoveryLoading=discoveryQuery.length>=2&&!local.length;renderTitleSearch(local,true);
    if(typeof recordAppNavigation==="function")recordAppNavigation(true,0);
    if(discoveryLoading)discoveryTimer=setTimeout(()=>void runTitleSearch(),350);
  });
  $("discovery-form").addEventListener("submit",event=>{event.preventDefault();dismissTitleSearchKeyboard();void runTitleSearch();});
  $("discovery-retry").addEventListener('click',()=>{dismissTitleSearchKeyboard();void runTitleSearch({global:true});});
  $("discovery-search-global").addEventListener('click',()=>{dismissTitleSearchKeyboard();void runTitleSearch({global:true});});
  $("discovery-library-results").addEventListener("click",event=>{const button=event.target.closest("[data-library-open]");if(button&&mediaItems.some(item=>String(item.id)===button.dataset.libraryOpen)){dismissTitleSearchKeyboard();openMediaRow(button.dataset.libraryOpen,button);}});
  $("discovery-manual").addEventListener('click',()=>{if(!currentUser)return;openAdd();titleInput.value=discoveryInput.value.trim();titleInput.focus();});
  $('discovery-format-filters').addEventListener('click',event=>{
    const button=event.target.closest('[data-discovery-filter]');
    if(!button)return;
    dismissTitleSearchKeyboard();discoveryFilter=button.dataset.discoveryFilter;renderTitleSearch();if(discoveryInput.value.trim().length>=2&&!discoveryLoading&&discoveryGlobalCompleteQuery!==discoveryQuery&&!discoveryLibraryMatches().length)void runTitleSearch();if(typeof recordAppNavigation==="function")recordAppNavigation(true);});
  discoveryResults.addEventListener("click",event=>{
    const add=event.target.closest("[data-discovery-add]");if(add){addDiscoveryTitle(discoveryRows[Number(add.dataset.discoveryAdd)]);return;}
    const open=event.target.closest("[data-discovery-open]");if(open)showDiscoveryDetail(discoveryRows[Number(open.dataset.discoveryOpen)],open);
  });
  if(typeof window!=="undefined"){
    const bindArtwork=window.WatchLogGallery?.bindSheetDismiss?.(discoveryDialog,()=>discoveryDialog.close());
    bindArtwork?.(discoveryDialog.querySelector(".discovery-detail-intro"));
  }
  $("discovery-close").addEventListener('click',()=>discoveryDialog.close());
  discoveryDialog.addEventListener("click",event=>{
    if(event.target.closest('[data-detail-add]'))addDiscoveryTitle(discoveryDetailItem);
    else if(event.target===discoveryDialog)discoveryDialog.close();
  });
  discoveryDialog.addEventListener("close",()=>{if(discoveryReturnFocus?.isConnected)discoveryReturnFocus.focus({preventScroll:true});discoveryReturnFocus=null;});

  $("discovery-view").addEventListener("keydown",event=>{
    if(event.key==="Escape"&&document.activeElement===discoveryInput){event.preventDefault();dismissTitleSearchKeyboard();}
  });

  // Keyboard and browser chrome resize the visual viewport independently of
  // the layout viewport. Keep only results scrollable and preserve the page.
  let titleSearchSheetOpen=false,lastTitleSearchTop=-1,lastTitleSearchHeight=-1,lastTitleSearchKeyboardOpen=null;
  function titleSearchViewportBounds(viewport,layoutHeight){
    const height=Math.max(1,Number(viewport?.height)||Number(layoutHeight)||1);
    const maximumOffset=Math.max(0,Number(layoutHeight)-height);
    return {height,top:Math.max(0,Math.min(Number(viewport?.offsetTop)||0,maximumOffset))};
  }
  function updateTitleSearchViewport(){
    if(!titleSearchSheetOpen)return;
    const layoutHeight=Math.max(window.innerHeight||0,document.documentElement.clientHeight||0);
    const bounds=titleSearchViewportBounds(window.visualViewport,layoutHeight),sheet=$("discovery-view");
    const keyboardOpen=layoutHeight-bounds.height>120;
    if(bounds.top===lastTitleSearchTop&&bounds.height===lastTitleSearchHeight&&keyboardOpen===lastTitleSearchKeyboardOpen)return;
    lastTitleSearchTop=bounds.top;lastTitleSearchHeight=bounds.height;lastTitleSearchKeyboardOpen=keyboardOpen;
    sheet.style.setProperty('--search-viewport-top',bounds.top+'px');
    sheet.style.setProperty('--search-viewport-height',bounds.height+'px');
    document.documentElement.classList?.toggle('search-keyboard-open',keyboardOpen);
  }
  function setTitleSearchSheetOpen(open){
    if(open){
      titleSearchSheetOpen=true;
      updateTitleSearchViewport();
    }else if(titleSearchSheetOpen){
      titleSearchSheetOpen=false;
      lastTitleSearchTop=-1;lastTitleSearchHeight=-1;lastTitleSearchKeyboardOpen=null;
      const sheet=$("discovery-view");
      sheet.style.removeProperty('--search-viewport-top');
      sheet.style.removeProperty('--search-viewport-height');
      document.documentElement.classList?.remove('search-keyboard-open');
    }
  }
  if(typeof window!=='undefined'){
    window.visualViewport?.addEventListener('resize',updateTitleSearchViewport);
    window.visualViewport?.addEventListener('scroll',updateTitleSearchViewport);
    window.addEventListener?.('resize',updateTitleSearchViewport);
  }
