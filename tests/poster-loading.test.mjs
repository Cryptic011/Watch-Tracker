import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(process.env.GALLERY_SOURCE||new URL('../library-gallery.js',import.meta.url),'utf8');
function gallery({observer=true,imageEvent='load',results=[],item={id:'film',type:'Film',title:'The Batman',releaseYear:2022,imdbId:'tt1877830'},fetchImpl=()=>{throw Error('Unexpected direct lookup');}}={}){
  const observed=[],lookups=[];
  const img={addEventListener(name,fn){this[name]=fn;},getAttribute(){return this.url;},hidden:true,dataset:{art:`${item.type}:${item.imdbId||item.tvmazeShowId||item.id}`} ,set src(url){this.url=url;this[imageEvent]?.();}};
  const box={querySelector:()=>img};img.parentElement=box;
  const host={classList:{add(){}},addEventListener(){},querySelectorAll:()=>[img]};
  let clock=Date.now();
  const context={window:{},URL,AbortSignal,Date:class extends Date{static now(){return clock;}},document:{querySelectorAll:()=>[img]},fetch:fetchImpl};
  if(observer)context.IntersectionObserver=class{constructor(callback){this.callback=callback;}disconnect(){}unobserve(){}observe(target){observed.push(target);if(target!==img)queueMicrotask(()=>this.callback([{isIntersecting:true,target}]));}};
  vm.runInNewContext(source,context);
  const mount=()=>context.window.WatchLogGallery.mount(host,[item],{items:()=>[item],last:()=>null,artwork:async item=>{lookups.push(item.imdbId);return typeof results==='function'?results(item):results;}});
  mount();
  return {img,box,observed,lookups,mount,advance:ms=>{clock+=ms;}};
}
const poster='https://m.media-amazon.com/images/M/batman.jpg';
test('The poster shimmer ends after a missing result, a cached load or an image error',async()=>{
  let finish;
  const pending=gallery({results:()=>new Promise(resolve=>{finish=resolve;})});
  await new Promise(setImmediate);
  assert.equal(pending.img.dataset.loading,'');
  finish([]);
  await new Promise(setImmediate);
  assert.equal(pending.img.dataset.loading,undefined);

  const item={id:'film',type:'Film',title:'The Batman',posterUrl:poster};
  const saved=gallery({item});
  assert.equal(saved.img.hidden,false);
  assert.equal(saved.img.dataset.loading,undefined);
  const broken=gallery({item,imageEvent:'error'});
  assert.equal(broken.img.hidden,true);
  assert.equal(broken.img.dataset.loading,undefined);
});
test('Saved teaser artwork is replaced by the current poster for the exact IMDb identity',async()=>{
  const app=gallery({item:{id:'film',type:'Film',title:'The Batman',releaseYear:2022,imdbId:'tt1877830',posterUrl:'https://m.media-amazon.com/teaser.jpg'},results:[{imdbId:'tt1877830',title:'The Batman',format:'Film',year:'2022',posterUrl:poster}]});
  await new Promise(setImmediate);assert.equal(app.img.url,poster);assert.deepEqual(app.lookups,['tt1877830']);
});
test('A saved poster survives a provider failure or a mismatched search result',async()=>{
  const app=gallery({item:{id:'film',type:'Film',title:'The Batman',imdbId:'tt1877830',posterUrl:poster},results:[{imdbId:'tt0000000',posterUrl:'https://m.media-amazon.com/wrong.jpg'}]});
  await new Promise(setImmediate);assert.equal(app.img.url,poster);
});
test('Hidden images load when their visible poster cards enter the viewport',async()=>{
  const app=gallery({results:[{imdbId:'tt1877830',title:'The Batman',format:'Film',year:'2022',posterUrl:poster}]});
  await new Promise(setImmediate);
  assert.equal(app.observed[0],app.box);
  assert.deepEqual(app.lookups,['tt1877830']);
  assert.equal(app.img.url,poster);assert.equal(app.img.hidden,false);
  assert.equal(app.img.loading,'eager','visibility is managed on the parent, never by a hidden lazy image');
});
test('Both calendars keep watching offscreen covers through Home renders',async()=>{
  let intersect,disconnects=0;
  const watched=new Set(),requests=[],images=[12,13].map(id=>{
    const img={addEventListener(name,fn){this[name]=fn;},getAttribute(){return this.url;},hidden:true,isConnected:true,dataset:{art:`Series:${id}`},set src(url){assert.equal(this.loading,'eager');this.url=url;this.load();}};
    img.parentElement={getClientRects:()=>[{}],querySelector:()=>img};return img;
  });
  const items=[12,13].map(id=>({id:String(id),type:'Series',title:'Show '+id,tvmazeShowId:String(id)}));
  const app={window:{},URL,AbortSignal,document:{visibilityState:'visible'},
    IntersectionObserver:class{constructor(callback){intersect=callback;}observe(box){watched.add(box);}unobserve(box){watched.delete(box);}disconnect(){disconnects++;watched.clear();}},
    fetch:async url=>{requests.push(url);const id=Number(url.split('/').at(-1));return {ok:true,json:async()=>({id,image:{original:`https://static.tvmaze.com/${id}.jpg`}})};}};
  vm.runInNewContext(source,app);
  const gallery=app.window.WatchLogGallery;
  for(const img of images)gallery.observeScheduleArtwork({querySelectorAll:()=>[img]},items);
  gallery.mount({classList:{add(){}},childNodes:[]},[],{dashboardOnly:true});
  assert.equal(disconnects,0);assert.equal(watched.size,2);assert.equal(requests.length,0,'offscreen provider lookups wait until scrolling');
  intersect([{isIntersecting:true,target:images[0].parentElement}]);await new Promise(setImmediate);
  assert.equal(images[0].hidden,false);assert.equal(images[1].hidden,true);
  intersect([{isIntersecting:true,target:images[1].parentElement}]);await new Promise(setImmediate);
  assert.equal(images[1].hidden,false);assert.equal(images[1].url,'https://static.tvmaze.com/13.jpg');
  assert.equal(requests.length,2);
});
test('Posters also load when IntersectionObserver is unavailable',async()=>{
  const app=gallery({observer:false,results:[{imdbId:'tt1877830',title:'The Batman',format:'Film',year:'2022',posterUrl:poster}]});
  await new Promise(setImmediate);assert.equal(app.img.url,poster);
});
test('A missing poster is retried after a short cooldown, rather than on every render',async()=>{
  const results=[],app=gallery({results});
  await new Promise(setImmediate);assert.equal(app.lookups.length,1);
  app.mount();await new Promise(setImmediate);assert.equal(app.lookups.length,1);
  results.push({imdbId:'tt1877830',title:'The Batman',format:'Film',year:'2022',posterUrl:poster});app.advance(5*60*1000+1);
  app.mount();await new Promise(setImmediate);assert.equal(app.lookups.length,2);assert.equal(app.img.url,poster);
});
test('Saved artwork appears while an official poster refresh is still pending',async()=>{
  let finish;
  const app=gallery({item:{id:'film',type:'Film',title:'The Batman',releaseYear:2022,imdbId:'tt1877830',posterUrl:poster},results:()=>new Promise(resolve=>{finish=resolve;})});
  await new Promise(setImmediate);assert.equal(app.img.url,poster);
  const updated='https://m.media-amazon.com/updated.jpg';finish([{imdbId:'tt1877830',title:'The Batman',format:'Film',year:'2022',posterUrl:updated}]);
  await new Promise(setImmediate);assert.equal(app.img.url,updated);
});
const reboot={id:'reboot',type:'Series',title:'Prison Break',tvmazeShowId:'83211'};
const original={imdbId:'tt0455275',title:'Prison Break',format:'Series',year:'2005',posterUrl:'https://m.media-amazon.com/original.jpg'};
const response=show=>async()=>({ok:true,json:async()=>show});
test('A known TVMaze series without an IMDb identity cannot borrow same-name catalogue artwork',async()=>{
  const app=gallery({item:reboot,fetchImpl:response({id:83211,image:null,externals:{}}),results:[original]});
  await new Promise(setImmediate);assert.equal(app.img.url,undefined);assert.deepEqual(app.lookups,[]);
});
test('The verified TVMaze IMDb ID selects only the reboot poster, even when the original ranks first',async()=>{
  const rebootPoster='https://m.media-amazon.com/reboot.jpg';
  const app=gallery({item:reboot,fetchImpl:response({id:83211,image:null,externals:{imdb:'tt29730749'}}),results:[original,{...original,imdbId:'tt29730749',posterUrl:rebootPoster}]});
  await new Promise(setImmediate);assert.equal(app.img.url,rebootPoster);assert.deepEqual(app.lookups,['tt29730749']);assert.equal(reboot.imdbId,undefined);
});
test('An exact saved TVMaze identity can repair a stale IMDb link without using an unrelated poster',async()=>{
  const item={id:'show',type:'Series',title:'Prison Break',releaseYear:'2005',tvmazeShowId:'83211',imdbId:'tt0455275'};
  const poster='https://image.tmdb.org/t/p/w500/reboot.jpg';
  const app=gallery({item,fetchImpl:response({id:83211,name:'Prison Break',premiered:'2005-08-29',image:null,externals:{imdb:'tt29730749'}}),
    results:requested=>[{...original,imdbId:requested.imdbId,year:'2005',format:'Series',posterUrl:poster}]});
  await new Promise(setImmediate);assert.equal(app.img.url,poster);assert.deepEqual(app.lookups,['tt29730749']);
  const wrongYear=gallery({item:{...item,releaseYear:'1995'},fetchImpl:response({id:83211,name:'Prison Break',premiered:'2005-08-29',image:null,externals:{imdb:'tt29730749'}}),
    results:[{...original,imdbId:'tt0455275',posterUrl:poster}]});
  await new Promise(setImmediate);assert.equal(wrongYear.img.url,undefined);
});
test('An unavailable TVMaze lookup does not downgrade a known identity to a title search',async()=>{
  const app=gallery({item:reboot,fetchImpl:async()=>{throw Error('offline');},results:[original]});
  await new Promise(setImmediate);assert.equal(app.img.url,undefined);assert.deepEqual(app.lookups,[]);
});
test('Title-only series lookup rejects ambiguous remakes from both providers',async()=>{
  const app=gallery({item:{id:'unknown',title:'Prison Break',type:'Series'},fetchImpl:response([{show:{id:541,name:'Prison Break'}},{show:{id:83211,name:'Prison Break'}}]),results:[original,{...original,imdbId:'tt29730749'}]});
  await new Promise(setImmediate);assert.equal(app.img.url,undefined);
});
test('A different IMDb identity cannot supply a films poster',async()=>{
  const app=gallery({results:[{imdbId:'tt0000000',title:'The Batman',posterUrl:poster}]});
  await new Promise(setImmediate);assert.equal(app.img.url,undefined);
});
test('TMDb artwork is selected only for the exact media type, title, year and IMDb identity',async()=>{
  const tmdb='https://image.tmdb.org/t/p/w500/the-batman.jpg';
  const app=gallery({results:[
    {source:'tmdb',imdbId:'tt1877830',title:'The Batman',format:'Series',year:'2022',posterUrl:'https://image.tmdb.org/t/p/w500/wrong-type.jpg'},
    {source:'tmdb',imdbId:'tt1877830',title:'The Batman',format:'Film',year:'2021',posterUrl:'https://image.tmdb.org/t/p/w500/wrong-year.jpg'},
    {source:'tmdb',imdbId:'tt0000000',title:'The Batman',format:'Film',year:'2022',posterUrl:'https://image.tmdb.org/t/p/w500/wrong-id.jpg'},
    {source:'tmdb',imdbId:'tt1877830',title:'The Batman',format:'Film',year:'2022',posterUrl:tmdb}
  ]});
  await new Promise(setImmediate);assert.equal(app.img.url,tmdb);
});
test('Title-only poster matching rejects ambiguous same-year TMDb results',async()=>{
  const app=gallery({item:{id:'film',type:'Film',title:'Carrie',releaseYear:'2013'},results:[
    {source:'tmdb',externalId:'1',title:'Carrie',format:'Film',year:'2013',posterUrl:'https://image.tmdb.org/t/p/w500/one.jpg'},
    {source:'tmdb',externalId:'2',title:'Carrie',format:'Film',year:'2013',posterUrl:'https://image.tmdb.org/t/p/w500/two.jpg'}
  ]});
  await new Promise(setImmediate);assert.equal(app.img.url,undefined);
});
test('Exact title and year can use an Apple poster when IMDb has no image',async()=>{
  const apple='https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/poster.jpg';
  const app=gallery({item:{id:'film',type:'Film',title:'Carrie',releaseYear:'2013'},results:[
    {source:'imdb',imdbId:'tt1939659',title:'Carrie',format:'Film',year:'2013',posterUrl:''},
    {source:'apple',externalId:'123',title:'Carrie',format:'Film',year:'2013',posterUrl:apple}
  ]});
  await new Promise(setImmediate);assert.equal(app.img.url,apple);
});
test('Non-Latin titles are matched by their actual title rather than an empty ASCII normalization',async()=>{
  const app=gallery({item:{id:'film',type:'Film',title:'君の名は',releaseYear:'2016'},results:[
    {source:'tmdb',externalId:'1',title:'Another Film',format:'Film',year:'2016',posterUrl:'https://image.tmdb.org/t/p/w500/wrong.jpg'}
  ]});
  await new Promise(setImmediate);assert.equal(app.img.url,undefined);
});
test('Server catalogue retains the official IMDb poster and rejects arbitrary hosts',()=>{
  const server=fs.readFileSync(new URL('../supabase/functions/watchlog-pin/index.ts',import.meta.url),'utf8');
  const fn=server.slice(server.indexOf('function imdbSuggestion('),server.indexOf('async function searchCatalog(')).replace('row: any','row');
  const ctx={catalogText:(v,n=200)=>String(v||'').slice(0,n)};vm.createContext(ctx);vm.runInContext(fn,ctx);
  assert.equal(ctx.imdbSuggestion({id:'tt1877830',l:'The Batman',i:{imageUrl:poster}}).posterUrl,poster);
  assert.equal(ctx.imdbSuggestion({id:'tt1877830',i:{imageUrl:'https://example.com/a.jpg'}}).posterUrl,'');
});

test('A sharp verified show cover falls back to its own smaller image on failure',async()=>{
 const image={original:'https://static.tvmaze.com/full.jpg',medium:'https://static.tvmaze.com/thumb.jpg'};
 const app=gallery({item:reboot,fetchImpl:response({id:83211,name:reboot.title,image})});
 await new Promise(setImmediate);
 assert.equal(app.img.url,image.original);
 app.img.error();
 assert.equal(app.img.url,image.medium);
 assert.equal(app.img.hidden,false);
});
test('Conflicting title and year cannot replace the saved artwork for a TVMaze-only entry',async()=>{
 const app=gallery({item:{...reboot,releaseYear:'2026',posterUrl:poster},fetchImpl:response({id:83211,name:'Another show',premiered:'2005-05-01',image:{original:'https://static.tvmaze.com/wrong.jpg'}})});
 await new Promise(setImmediate);assert.equal(app.img.url,poster);
});
