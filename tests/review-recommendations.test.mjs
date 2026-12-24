import test from 'node:test';
import assert from 'node:assert/strict';
import {getRecommendations} from '../supabase/functions/watchlog-pin/recommendations.mjs';
test('Recommendations use library genres and exclude saved identities',async()=>{
 const seed={id:12,name:'Saved',genres:['Crime'],externals:{imdb:'tt1234567'}};
 const rows=[seed,{id:13,name:'Relevant',genres:['Crime','Drama'],rating:{average:8},image:{medium:'https://static.tvmaze.com/13.jpg'}},{id:14,name:'Unrelated',genres:['Comedy'],rating:{average:9},image:{medium:'https://static.tvmaze.com/14.jpg'}}];
 const result=await getRecommendations([{tvmazeId:'12',imdbId:'tt1234567',title:'Saved'}],async url=>url.includes('/shows/12')?seed:rows);
 assert.ok(result.length>0);
 assert.ok(result.every(row=>row.title==='Relevant'));
 assert.match(result[0].reason,/Crime/);
});
test('Recommendations match specific library themes and exclude titles outside the seed subset',async()=>{
 const seed={id:99121,name:'Space watch',type:'Scripted',genres:['Drama','Science-Fiction'],summary:'Explorers travel through space aboard a starship.',language:'English'};
 const shows=[{id:99122,name:'Starship voyage',type:'Scripted',genres:['Drama','Science-Fiction'],summary:'Explorers aboard a starship travel through space.',image:{medium:'https://static.tvmaze.com/a.jpg'},rating:{average:7}},{id:99123,name:'Generic drama',genres:['Drama'],summary:'A family struggles with money.',image:{medium:'https://static.tvmaze.com/b.jpg'},rating:{average:10}},{id:99124,name:'Already in library',genres:['Science-Fiction'],image:{medium:'https://static.tvmaze.com/c.jpg'}}];
 const result=await getRecommendations([{title:seed.name,tvmazeId:'99121',weight:6}],async url=>url.endsWith('/shows/99121')?seed:shows,{exclude:[{title:'Already in library',tvmazeId:'99124'}]});
 assert.equal(result[0].title,'Starship voyage');assert.match(result[0].reason,/Space watch/);assert.ok(!result.some(row=>row.title==='Already in library'));
});
test('Film library genres influence show recommendations and feed failures keep matching results usable',async()=>{
 const candidate={id:99201,name:'Detective anthology',genres:['Crime'],image:{medium:'https://static.tvmaze.com/d.jpg'}};
 const result=await getRecommendations([{title:'Saved crime film',type:'Film',genres:['Crime'],weight:3}],async url=>{if(url.includes('/schedule'))throw Error('Provider unavailable');return [candidate];});
 assert.equal(result[0].title,candidate.name);assert.match(result[0].reason,/Saved crime film/);
});

test('Picked for you uses account-specific feedback and does not run on Home',async()=>{
 const fs=await import('node:fs'),vm=await import('node:vm');
 const source=fs.readFileSync(new URL('../assets/js/experience.js',import.meta.url),'utf8');
 const root={innerHTML:'',addEventListener(){}},cache=new Map(),requests=[];
 const c=vm.createContext({$:()=>root,currentUser:{id:'a'},currentTab:'library',libraryOnlyPage:false,calendarOnlyPage:false,
  navigator:{onLine:true},window:{},mediaItems:[{id:'a',title:'Favourite',type:'Film',personalRating:10,genres:['Crime']},{id:'b',title:'Disliked',type:'Film',personalRating:1}],
  recentAdditionTime:()=>1,isEpisodeTrackable:()=>false,esc:String,calendarEvents:()=>({events:[]}),
  safeReadJSON:key=>cache.get(key),safeWriteJSON:(key,value)=>cache.set(key,value),
  renderDiscoveryShelves(){},pinApi:async(_,args)=>{requests.push(args);return{results:[{title:'Recommendation'}]};}});
 vm.runInContext(source,c);c.renderHomeDashboard();
 assert.equal(requests.length,0);
 assert.doesNotMatch(root.innerHTML,/data-home-mark|Recommended for you|Up Next/);
 c.currentTab='search';c.searchRecommendations();await new Promise(setImmediate);
 assert.equal(requests[0].seeds.length,1);
 assert.equal(requests[0].seeds[0].genres[0],'Crime');
 assert.ok(requests[0].seeds[0].weight>1);
 assert.equal(c.searchRecommendations()[0].title,'Recommendation');
 c.currentUser={id:'b'};
 assert.equal(c.searchRecommendations().length,0);
});

test('Local feedback ranks cached picks without mutating provider order or repeating titles',async()=>{
 const fs=await import('node:fs'),vm=await import('node:vm');
 const source=fs.readFileSync(new URL('../assets/js/experience.js',import.meta.url),'utf8');
 const c=vm.createContext({$:()=>({addEventListener(){}})});
 vm.runInContext(source,c);
 const rows=[{title:'A',genres:['Crime']},{title:'B',genres:['Drama']},{title:' b ',genres:['Drama']}];
 const rank=items=>Array.from(c.personalPicks(rows,items),row=>row.title);
 assert.deepEqual(rank([{genres:['Drama'],favorite:true}]),['B','A']);
 assert.deepEqual(rank([{genres:['Drama'],favorite:true,personalRating:2}]),['A','B']);
 assert.deepEqual(rank([{genres:['Crime'],status:'Dropped'}]),['B','A']);
 assert.deepEqual(rank([]),['A','B']);
});
