/* Trakt exports are read locally. Importing is an explicit, previewed merge. */
(function(root){
  function csvRows(text){
    const rows=[];let row=[],field='',quoted=false;
    for(let i=0;i<text.length;i++){
      const char=text[i];
      if(char==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
      else if(!quoted&&(char===','||char==='\n'||char==='\r')){row.push(field);field='';if(char!==','){rows.push(row);row=[];if(char==='\r'&&text[i+1]==='\n')i++;}}
      else field+=char;
    }
    if(quoted)throw Error('The CSV has an unfinished quoted field.');
    if(field||row.length){row.push(field);rows.push(row);}
    const headers=(rows.shift()||[]).map(value=>value.replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'_'));
    return rows.filter(row=>row.some(Boolean)).map(row=>Object.fromEntries(headers.map((name,index)=>[name,row[index]||''])));
  }
  function rowsFrom(value,label='',depth=0){
    if(depth>8)throw Error('The export is nested too deeply.');
    if(Array.isArray(value))return value.map(row=>({row,label}));
    if(!value||typeof value!=='object')throw Error('This is not a Trakt export.');
    const rows=[];
    for(const [name,entries]of Object.entries(value)){
      if(Array.isArray(entries)){for(const row of rowsFrom(entries,label+' '+name,depth+1))rows.push(row);}
      else if(entries&&typeof entries==='object'&&!['ids','user'].includes(name)){
        try{for(const row of rowsFrom(entries,label+' '+name,depth+1))rows.push(row);}catch(error){if(/deeply/.test(error.message))throw error;}
      }
    }
    if(!rows.length)throw Error('No titles were found in this Trakt export.');
    return rows;
  }
  function importId(key){
    const id='trakt:'+key;
    if(id.length<=200)return id;
    // Match the sync API's ID limit without truncating different titles to
    // the same key. Short IDs stay unchanged for existing imports.
    let hash=14695981039346656037n;
    for(const char of key)hash=BigInt.asUintN(64,(hash^BigInt(char.codePointAt(0)))*1099511628211n);
    return 'trakt:long:'+hash.toString(16).padStart(16,'0');
  }
  function mapExternalStatus(raw){
    const s=String(raw||'').toLowerCase().replace(/[^a-z]/g,'');
    if(s==='watching'||s==='current')return 'Watching';
    if(s==='completed'||s==='watched')return 'Watched';
    if(s==='hold'||s==='onhold'||s==='paused')return 'Paused';
    if(s==='dropped'||s==='notinteresting')return 'Dropped';
    return 'Planned';
  }
  function isLetterboxdCSV(rows,filename){
    if(!Array.isArray(rows)||!rows.length)return false;
    const sample=rows[0]||{};
    return 'letterboxd_uri' in sample||('watched_date' in sample&&'name' in sample)||/letterboxd/i.test(filename)||(/^(?:watched|diary|ratings|reviews|watchlist)\.csv$/i.test(String(filename).split('/').pop()||'')&&'name' in sample);
  }
  function parseLetterboxd(rows,filename){
    const base=String(filename||'').split('/').pop()||'';
    const isWatchlist=/watchlist/i.test(base)||/(?:^|\/)lists\//i.test(filename);
    const listMatch=String(filename||'').match(/(?:^|\/)lists\/([^/]+)\.csv$/i);
    const listName=listMatch?decodeURIComponent(listMatch[1]).replace(/[-_]+/g,' ').trim().slice(0,40):'';
    const groups=new Map();let skipped=0;
    for(const row of rows){
      const title=String(row.name||row.title||'').trim();
      if(!title||title.length>300){skipped++;continue;}
      const year=String(row.year||'').slice(0,4);
      const rawImdb=String(row.imdbid||row.imdb_id||row.imdb||'').trim().toLowerCase();
      const imdb=/^tt\d{5,12}$/.test(rawImdb)?rawImdb:'';
      const tmdb=String(row.tmdbid||row.tmdb_id||'').trim();
      const key='Film:'+(imdb?'imdb:'+imdb:tmdb?'tmdb:'+tmdb:'title:'+title.toLowerCase()+':'+year);
      let item=groups.get(key);
      if(!item){
        item={id:importId('lb:'+key),title,type:'Film',status:isWatchlist?'Planned':'Watched',imdbId:imdb,tmdbId:tmdb||null,releaseYear:year,createdAt:row.date?String(row.date).slice(0,10)+'T12:00:00Z':new Date().toISOString(),watchedEpisodes:{},episodeHistory:[],lists:[],rewatchCount:0};
        groups.set(key,item);
      }
      const dateStr=String(row.watched_date||row.date||'').slice(0,10);
      if(!isWatchlist&&/^\d{4}-\d{2}-\d{2}$/.test(dateStr)){item.date=dateStr;item.status='Watched';}
      const r10=Number(row.rating10||row.rating_10),r5=Number(row.rating);
      if(Number.isFinite(r10)&&r10>0)item.personalRating=Math.min(10,Math.max(1,Math.round(r10)));
      else if(Number.isFinite(r5)&&r5>0)item.personalRating=Math.min(10,Math.max(1,Math.round(r5*2)));
      if(/^(?:yes|true|1)$/i.test(String(row.rewatch||'').trim()))item.rewatchCount=(item.rewatchCount||0)+1;
      if(row.review&&String(row.review).trim())item.notes=String(row.review).trim().slice(0,4000);
      if(row.tags){
        for(const tag of String(row.tags).split(',').map(t=>t.trim().slice(0,40)).filter(Boolean))if(!item.lists.includes(tag)&&item.lists.length<20)item.lists.push(tag);
      }
      if(listName&&!item.lists.includes(listName)&&item.lists.length<20)item.lists.push(listName);
    }
    if(!groups.size)throw Error('No supported films were found in this Letterboxd export.');
    return {items:[...groups.values()],skipped,source:'Letterboxd'};
  }
  function isSimklJSON(input,filename){
    if(!input||typeof input!=='object'||Array.isArray(input))return false;
    const hasBucket=['movies','shows','anime'].some(k=>Array.isArray(input[k]));
    if(!hasBucket)return false;
    return /simkl/i.test(filename)||['movies','shows','anime'].some(k=>Array.isArray(input[k])&&input[k].some(r=>r&&(r.show?.ids?.simkl||r.movie?.ids?.simkl||r.anime?.ids?.simkl||r.ids?.simkl||r.user_rating!==undefined||r.memo!==undefined||r.memos!==undefined)));
  }
  function parseSimkl(input){
    const groups=new Map();let skipped=0;
    const buckets=[['movies','Film'],['shows','Series'],['anime','Anime']];
    for(const [bucket,defaultType] of buckets){
      const rows=Array.isArray(input[bucket])?input[bucket]:[];
      for(const row of rows){
        if(!row||typeof row!=='object'){skipped++;continue;}
        const meta=row.show||row.movie||row.anime||row;
        const title=String(meta.title||row.title||'').trim();
        if(!title||title.length>300){skipped++;continue;}
        const ids=meta.ids||row.ids||{};
        const rawImdb=String(ids.imdb||'').trim().toLowerCase(),imdb=/^tt\d{5,12}$/.test(rawImdb)?rawImdb:'';
        const simkl=String(ids.simkl||'').trim(),tvdb=Number(ids.tvdb||0);
        const year=String(meta.year||row.year||'').slice(0,4);
        const key=defaultType+':'+(imdb?'imdb:'+imdb:simkl?'simkl:'+simkl:tvdb?'tvdb:'+tvdb:'title:'+title.toLowerCase()+':'+year);
        const item={id:importId('simkl:'+key),title,type:defaultType,status:mapExternalStatus(row.status),imdbId:imdb,tvdbId:tvdb||null,simklId:simkl||null,releaseYear:year,createdAt:row.added_to_watchlist_at||row.last_watched_at||new Date().toISOString(),watchedEpisodes:{},episodeHistory:[],lists:[]};
        if(row.last_watched_at)item.date=String(row.last_watched_at).slice(0,10);
        const rating=Number(row.user_rating);
        if(Number.isFinite(rating)&&rating>0)item.personalRating=Math.min(10,Math.max(1,Math.round(rating)));
        const memo=typeof row.memo==='string'?row.memo:(Array.isArray(row.memos)?row.memos.map(m=>typeof m==='string'?m:m?.text||'').filter(Boolean).join('\n'):'');
        if(memo.trim())item.notes=memo.trim().slice(0,4000);
        if(defaultType!=='Film'&&Array.isArray(row.seasons)){
          for(const season of row.seasons){
            const sNum=Number(season?.number);if(!Number.isInteger(sNum)||sNum<1)continue;
            for(const ep of Array.isArray(season?.episodes)?season.episodes:[]){
              const eNum=Number(ep?.number);if(!Number.isInteger(eNum)||eNum<1)continue;
              (item.watchedEpisodes[sNum]||(item.watchedEpisodes[sNum]=[])).push(eNum);
              const ts=ep?.watched_at||row.last_watched_at||'';
              item.episodeHistory.push({id:`simkl:${sNum}:${eNum}:${ts}`,season:sNum,episode:eNum,kind:'mark',watchedAt:ts});
              if(ts&&Date.parse(ts)>Date.parse(item.lastEpisodeWatchedAt||'1970-01-01'))item.lastEpisodeWatchedAt=ts;
            }
          }
        }
        groups.set(key,item);
      }
    }
    if(!groups.size)throw Error('No supported titles were found in this Simkl export.');
    return {items:[...groups.values()],skipped,source:'Simkl'};
  }
  function isSimklCSV(rows,filename){
    if(!Array.isArray(rows)||!rows.length)return false;
    const sample=rows[0]||{};
    return 'simkl_id' in sample||(/simkl/i.test(filename)&&'title' in sample);
  }
  function parseSimklCSV(rows){
    const groups=new Map();let skipped=0;
    for(const row of rows){
      const title=String(row.title||row.name||'').trim();
      if(!title||title.length>300){skipped++;continue;}
      const rawType=String(row.type||row.media_type||'').toLowerCase();
      const type=rawType.includes('anime')?'Anime':/show|tv|series/.test(rawType)?'Series':'Film';
      const rawImdb=String(row.imdb_id||row.imdb||'').trim().toLowerCase(),imdb=/^tt\d{5,12}$/.test(rawImdb)?rawImdb:'';
      const simkl=String(row.simkl_id||'').trim(),year=String(row.year||'').slice(0,4);
      const key=type+':'+(imdb?'imdb:'+imdb:simkl?'simkl:'+simkl:'title:'+title.toLowerCase()+':'+year);
      const item={id:importId('simkl:'+key),title,type,status:mapExternalStatus(row.status),imdbId:imdb,simklId:simkl||null,releaseYear:year,createdAt:new Date().toISOString(),watchedEpisodes:{},episodeHistory:[],lists:[]};
      if(row.last_watched_at||row.watched_date)item.date=String(row.last_watched_at||row.watched_date).slice(0,10);
      const rating=Number(row.user_rating||row.rating);
      if(Number.isFinite(rating)&&rating>0)item.personalRating=Math.min(10,Math.max(1,Math.round(rating)));
      if(row.memo||row.notes)item.notes=String(row.memo||row.notes).trim().slice(0,4000);
      groups.set(key,item);
    }
    if(!groups.size)throw Error('No supported titles were found in this Simkl CSV export.');
    return {items:[...groups.values()],skipped,source:'Simkl'};
  }
  function parse(text,filename='export.json'){
    const isCSV=/\.csv$/i.test(filename)||(!/^[\s\uFEFF]*[\[{]/.test(text)&&text.split(/[\r\n]/,1)[0].includes(','));
    const input=isCSV?csvRows(text):JSON.parse(text);
    if(input?.format==='watchlog-library-backup'){
      if(input.version!==1||!Array.isArray(input.items)||input.items.some(item=>!item||typeof item.title!=='string'||!item.title.trim()))throw Error('This is not a supported Watch Tracker backup.');
      return {items:input.items,skipped:0,source:'Watch Tracker'};
    }
    if(isCSV&&input[0]?.title&&!['season','episode','episode_number','trakt_id'].some(key=>key in input[0])
        &&('const' in input[0]||'personal_rating' in input[0]||'status' in input[0])&&!isSimklCSV(input,filename)){
      const items=[],imdbExport='const' in input[0];
      for(const row of input){
        const title=row.title?.trim();
        if(!title||title.length>300||/episode/i.test(row.title_type||row.type))continue;
        const type=/series|show|^tv$/i.test(row.title_type||row.type)?'Series':row.type==='Anime'?'Anime':'Film';
        const year=String(row.release_year||row.year||'').slice(0,4);
        const imdbId=/^tt\d{5,12}$/.test(row.const||row.imdb_id)?row.const||row.imdb_id:'';
        const rating=Number(row.your_rating||row.personal_rating);
        const item={id:importId('csv:'+type+':'+(imdbId||title.toLowerCase()+':'+year)),title,type,releaseYear:year,imdbId,
          status:mapExternalStatus(row.status),createdAt:row.added||row.created||row.date_rated||new Date().toISOString(),
          watchedEpisodes:{},episodeHistory:[],lists:[]};
        if(Number.isInteger(rating)&&rating>0&&rating<=10)item.personalRating=rating;
        if(row.notes)item.notes=row.notes;
        if(row.platform)item.platform=row.platform;
        if(row.genres)item.genres=row.genres.split(',').map(g=>g.trim()).filter(Boolean);
        if(/^\d+$/.test(row.tvmaze_id))item.tvmazeShowId=row.tvmaze_id;
        if(Number(row.rewatches)>0)item.rewatchCount=Math.min(999,Math.floor(Number(row.rewatches)));
        items.push(item);
      }
      return {items,skipped:input.length-items.length,source:imdbExport?'IMDb':'CSV'};
    }
    if(isCSV&&isLetterboxdCSV(input,filename))return parseLetterboxd(input,filename);
    if(isCSV&&isSimklCSV(input,filename))return parseSimklCSV(input);
    if(!isCSV&&isSimklJSON(input,filename))return parseSimkl(input);
    const groups=new Map();let skipped=0;
    for(const {row,label}of rowsFrom(input,filename)){
      if(!row||typeof row!=='object'||Array.isArray(row)){skipped++;continue;}
      const series=row.show&&typeof row.show==="object"?row.show:row.series&&typeof row.series==="object"?row.series:null,film=row.movie&&typeof row.movie==="object"?row.movie:null;
      const kind=series?'Series':film?'Film':/episode|show|series/i.test(row.type||row.media_type||label)?'Series':'Film';
      const titleRow=series||film||row;
      const title=String(row.show_title||(typeof row.show==='string'?row.show:'')||row.movie_title||titleRow.title||'').trim();
      const ids=titleRow.ids||{},rawImdb=String(ids.imdb||row.imdb_id||row.imdb||'').trim().toLowerCase(),imdb=/^tt\d{5,12}$/.test(rawImdb)?rawImdb:'',tvdb=Number(ids.tvdb||row.tvdb_id||0),trakt=Number(ids.trakt||row.trakt_id||0);
      const year=String(titleRow.year||row.year||'').slice(0,4);
      if(!title||title.length>300){skipped++;continue;}
      const key=kind+':'+(imdb?'imdb:'+imdb:tvdb?'tvdb:'+tvdb:trakt?'trakt:'+trakt:'title:'+title.toLowerCase()+':'+year);
      let item=groups.get(key);
      if(!item){item={id:importId(key),title,type:kind,status:'Planned',imdbId:imdb,tvdbId:tvdb||null,traktId:trakt||null,releaseYear:year,createdAt:row.listed_at||row.collected_at||new Date().toISOString(),watchedEpisodes:{},episodeHistory:[],lists:[]};groups.set(key,item);}
      const date=String(row.watched_at||row.last_watched_at||row.completed_at||'');
      const mark=(season,episode,watchedAt)=>{
        season=Number(season);episode=Number(episode);
        if(!Number.isInteger(season)||season<1||!Number.isInteger(episode)||episode<1)return;
        const numbers=item.watchedEpisodes[season]||(item.watchedEpisodes[season]=[]);
        if(!numbers.includes(episode)){numbers.push(episode);item.episodeHistory.push({id:'trakt:'+season+':'+episode+':'+watchedAt,season,episode,kind:'mark',watchedAt:watchedAt||date||''});}
        item.status='Watching';
        if(Date.parse(watchedAt)>Date.parse(item.lastEpisodeWatchedAt||'1970-01-01'))item.lastEpisodeWatchedAt=watchedAt;
      };
      if(kind==='Series'){
        if(row.episode)mark(row.episode.season,row.episode.number,date);
        if(row.season||row.season_number)mark(row.season||row.season_number,row.episode_number||row.number||(typeof row.episode!=='object'?row.episode:0),date);
        for(const season of Array.isArray(row.seasons)?row.seasons:[])for(const episode of Array.isArray(season?.episodes)?season.episodes:[])if(episode&&(episode.plays===undefined||Number(episode.plays)>0))mark(season.number,episode.number,episode.last_watched_at||date);
      }else if(date||Number(row.plays)>0||/watched|history/i.test(label)){item.status='Watched';item.date=date.slice(0,10);}
      if(row.list?.name)item.lists.push(String(row.list.name).slice(0,40));
    }
    if(!groups.size)throw Error('No supported shows or films were found.');
    return {items:[...groups.values()],skipped,source:'Trakt'};
  }
  async function readFiles(files){
    const exports=[];
    let expandedTotal=0;
    for(const file of files){
      if(!/\.zip$/i.test(file.name)){exports.push(file);continue;}
      const buffer=await file.arrayBuffer(),view=new DataView(buffer);
      let end=view.byteLength-22;
      while(end>=Math.max(0,view.byteLength-65557)&&view.getUint32(end,true)!==0x06054b50)end--;
      if(end<0||end<view.byteLength-65557)throw Error('This ZIP export could not be read.');
      const entries=view.getUint16(end+10,true),directory=view.getUint32(end+16,true);
      if(entries>10000)throw Error('This archive contains too many files.');
      let offset=directory;
      for(let index=0;index<entries;index++){
        if(offset+46>view.byteLength||view.getUint32(offset,true)!==0x02014b50)throw Error('This ZIP export is incomplete.');
        const flags=view.getUint16(offset+8,true),method=view.getUint16(offset+10,true),compressed=view.getUint32(offset+20,true),expanded=view.getUint32(offset+24,true),nameLength=view.getUint16(offset+28,true),extraLength=view.getUint16(offset+30,true),commentLength=view.getUint16(offset+32,true),local=view.getUint32(offset+42,true);
        const nextOffset=offset+46+nameLength+extraLength+commentLength;
        if(nextOffset>end)throw Error('This ZIP export is incomplete.');
        const name=new TextDecoder().decode(new Uint8Array(buffer,offset+46,nameLength));
        offset=nextOffset;
        if(!/\.(json|csv)$/i.test(name)||name.includes('__MACOSX'))continue;
        if(flags&1)throw Error('Use a ZIP export without a password.');
        if(expanded>20*1024*1024||expandedTotal+expanded>50*1024*1024)throw Error('The uncompressed export is too large.');
        if(local+30>view.byteLength||view.getUint32(local,true)!==0x04034b50)throw Error('The ZIP export is incomplete.');
        const start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
        if(start+compressed>view.byteLength)throw Error('The ZIP export is incomplete.');
        const bytes=new Uint8Array(buffer,start,compressed);
        let content;
        if(method===0)content=bytes;
        else if(method===8){
          if(typeof DecompressionStream==='undefined')throw Error('Unzip this export and choose its JSON or CSV files.');
          const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
          const chunks=[];let size=0;
          while(true){
            const next=await reader.read();if(next.done)break;
            size+=next.value.length;
            if(size>20*1024*1024||expandedTotal+size>50*1024*1024){await reader.cancel();throw Error('The uncompressed export is too large.');}
            chunks.push(next.value);
          }
          content=new Uint8Array(size);let cursor=0;for(const chunk of chunks){content.set(chunk,cursor);cursor+=chunk.length;}
        }else throw Error('Unzip this export and choose its JSON or CSV files.');
        if(content.length!==expanded)throw Error('This ZIP export is incomplete.');
        expandedTotal+=content.length;
        const value=new TextDecoder().decode(content).replace(/^\uFEFF/,'');
        exports.push({name,size:content.length,text:async()=>value});
      }
    }
    if(!exports.length)throw Error('No JSON or CSV files were found in this export.');
    return exports;
  }
  root.WatchLogTrakt={parse,readFiles};

  if(typeof document==='undefined')return;
  const dialog=document.createElement('dialog');dialog.className='changelog-dialog feature-dialog';dialog.dataset.blockRefresh='';dialog.setAttribute('aria-label','Import library');
  dialog.innerHTML='<header class="changelog-heading"><h2>Import library</h2><button class="close-btn" data-trakt-cancel aria-label="Cancel import">×</button></header><div class="changelog-body"><p data-trakt-summary></p><div data-trakt-preview></div><p data-trakt-status role="status"></p><button class="btn btn-primary btn-full" data-trakt-confirm>Import titles and watched history</button></div>';
  document.body.append(dialog);
  let pending=[],owner='',generation=0,previewSequence=0;
  root.WatchLogTrakt.previewFiles=async files=>{
    const account=String(currentUser?.id||''),sessionGeneration=persistenceGeneration,sequence=++previewSequence;
    const active=()=>Boolean(account)&&String(currentUser?.id||'')===account&&persistenceGeneration===sessionGeneration&&sequence===previewSequence;
    try{
      if(!active())return;
      if(files.reduce((total,file)=>total+file.size,0)>20*1024*1024)throw Error('Choose export files totalling under 20 MB.');
      const imported=[],sources=new Set(),byKey=new Map();
      const mergeKey=item=>item.type+':'+(item.imdbId?'imdb:'+item.imdbId:item.title.toLowerCase()+':'+(item.releaseYear||''));
      for(const file of await readFiles(files)){
        if(!active())return;
        try{
          const text=await file.text();if(!active())return;
          const result=parse(text,file.name);
          if(result.source)sources.add(result.source);
          for(const item of result.items){
            const k=mergeKey(item),prev=byKey.get(k);
            if(!prev){byKey.set(k,item);continue;}
            const status=prev.status==='Watched'||item.status==='Watched'?'Watched':(prev.status==='Paused'||prev.status==='Dropped')?prev.status:(item.status==='Paused'||item.status==='Dropped')?item.status:prev.status||item.status;
            const lists=[...new Set([...(prev.lists||[]),...(item.lists||[])])].slice(0,20);
            const personalRating=Number(item.personalRating)>0?item.personalRating:(prev.personalRating??null);
            const rewatchCount=(Number(prev.rewatchCount)||0)+(Number(item.rewatchCount)||0);
            const notes=item.notes&&(!prev.notes||item.notes.length>prev.notes.length)?item.notes:prev.notes;
            // A watchlist file may follow a history file for the same show.
            const watchedEpisodes=mergeEpisodeSetChanges({},prev.watchedEpisodes,item.watchedEpisodes);
            const episodeHistory=mergeEpisodeHistory([],prev.episodeHistory,item.episodeHistory);
            byKey.set(k,{...prev,...item,status,lists,personalRating,rewatchCount,watchedEpisodes,episodeHistory,...(notes?{notes}:{}),date:item.date||prev.date});
          }
        }catch(error){if(!/No titles|No supported|not a Trakt export/.test(error.message))throw error;}
      }
      imported.push(...byKey.values());
      if(!active())return;
      if(!imported.length)throw Error('No supported shows or films were found in these exports.');
      pending=deduplicateLibrary(imported).items;owner=account;generation=sessionGeneration;
      const ratedCount=pending.filter(i=>Number(i.personalRating)>0).length;
      const sourceLabel=sources.size?[...sources].join(', '):'export';
      dialog.querySelector('[data-trakt-summary]').textContent=`${pending.length} titles found (${sourceLabel})${ratedCount?' · '+ratedCount+' rated':''}. Existing watch progress is merged, and matching titles are kept together.`;
      dialog.querySelector('[data-trakt-preview]').textContent=pending.slice(0,12).map(item=>item.title+' · '+item.type).join(' • ');
      dialog.querySelector('[data-trakt-status]').textContent='';
      dialog.showModal();
    }catch(error){if(active())$('library-backup-status').textContent=error.message;}
  };
  dialog.addEventListener('click',async event=>{
    if(event.target.closest('[data-trakt-cancel]'))return dialog.close();
    const button=event.target.closest('[data-trakt-confirm]');
    if(!button||button.disabled)return;
    button.disabled=true;
    const account=owner,sessionGeneration=generation;
    const active=()=>Boolean(account)&&String(currentUser?.id||'')===account&&persistenceGeneration===sessionGeneration;
    try{
      if(!active()){dialog.close();return;}
      const importedCount=pending.length;
      mediaItems=deduplicateLibrary(mergeImportedLibrary(mediaItems,pending)).items;
      const onDevice=Boolean(cacheDB);
      const saved=await persistLibrary(mediaItems,{background:onDevice,precleaned:true});
      if(!active())return;
      if(!saved)throw Error('Import is still open. Retry when cloud sync is available.');
      render();dialog.close();$('library-backup-status').textContent='Imported '+importedCount+' titles and merged watched history. '+(onDevice?'Changes are saved on this device and queued to sync.':'Changes were saved to your cloud library.');
      pending=[];
    }catch(error){if(active())dialog.querySelector('[data-trakt-status]').textContent=error.message||'Import could not be saved. Retry when storage is available.';}
    finally{button.disabled=false;}
  });
  dialog.addEventListener('close',()=>{pending=[];setTimeout(applyPendingAppUpdate,0);});
})(typeof window==='undefined'?globalThis:window);
