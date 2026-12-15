import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {readAppSource} from './app-source.mjs';

const source=readAppSource();
const suite=fs.readFileSync(new URL('./app-behavior.test.mjs',import.meta.url),'utf8');
const helper=suite.slice(suite.indexOf('function extractFunction'),suite.indexOf('test("Current'));
const {extractFunction}=new Function('html','assert','vm',helper+'\nreturn {extractFunction};')(source,assert,vm);
const functions=(...names)=>names.map(name=>extractFunction(source,name)).join('\n');
const copy=value=>JSON.parse(JSON.stringify(value));
const films=[
 {title:'Example',format:'Film',source:'imdb',externalId:'tt1111111',year:'1990'},
 {title:'Example',format:'Film',source:'imdb',externalId:'tt2222222',year:'2020'}
];
function filmVerifier(imdbRows=films,appleRows=[]){
 const context=vm.createContext({console,searchIMDbTitles:async()=>imdbRows,searchAppleMovies:async()=>appleRows,suggestionScore:()=>1});
 vm.runInContext(functions('normalizeTitle','bestIMDbFilmMatch','bestAppleFilmMatch','isFutureDateOnly','verifiedFilmReleaseData'),context);
 return context;
}

test('Cleanup retains a manually logged film and its same-name television adaptation',()=>{
 const context=vm.createContext({});
 vm.runInContext(functions('normalizeTitle','isWeakFilmRecord','cleanShadowTitleEntries'),context);
 const film={id:'film',title:'Example',type:'Film',status:'Watched',platform:'',notes:'Keep my film notes'};
 const series={id:'series',title:'Example',type:'Series',imdbId:'tt3333333'};
 const rows=context.cleanShadowTitleEntries([film,series]);
 assert.deepEqual(copy(rows),[film,series]);
 assert.equal(rows[0],film,'cleanup does not replace or discard the manual record');
});

test('Film release verification enforces the selected year and refuses ambiguous remakes',async()=>{
 const context=filmVerifier();
 const result=await context.verifiedFilmReleaseData('Example',{year:'1990'});
 assert.equal(result.imdbId,'tt1111111');assert.equal(result.year,'1990');
 const ambiguous=await context.verifiedFilmReleaseData('Example');
 assert.equal(ambiguous.imdbId,'');assert.equal(ambiguous.year,'');
 const missing=await context.verifiedFilmReleaseData('Example',{year:'1980'});
 assert.equal(missing.imdbId,'');assert.equal(missing.year,'1980');
 const wrongTitle=await context.verifiedFilmReleaseData('Different title',{year:'2020'});
 assert.equal(wrongTitle.imdbId,'');
});

test('An existing IMDb identity never switches to a different suggestion when its result is absent',async()=>{
 const context=filmVerifier();
 const result=await context.verifiedFilmReleaseData('Example',{imdbId:'tt9999999',year:'1980'});
 assert.equal(result.imdbId,'tt9999999');assert.equal(result.year,'1980');
 assert.deepEqual(copy(result.sources),[]);
 assert.equal(context.bestAppleFilmMatch([{title:'Different',format:'Film',year:'1980'}],'Example','1980'),null);
 assert.equal(context.bestAppleFilmMatch([{title:'Example',format:'Film',year:'2020'}],'Example','1990'),null);
});

test('Only UK film listings supply UK release dates and impossible days are rejected',async()=>{
 const us={title:'Example',format:'Film',year:'2020',country:'US',releaseDate:'2099-03-10'};
 const check=rows=>filmVerifier(films,rows).verifiedFilmReleaseData('Example',{year:'2020'});
 assert.equal((await check([us])).date,'');
 assert.equal((await check([{...us,country:'GB',releaseDate:'2099-02-29'}])).date,'');
 assert.equal((await check([us,{...us,country:'GB',releaseDate:'2099-04-02'}])).date,'2099-04-02');
});
test('A stale next pointer cannot skip episodes, duplicate an episode or reverse a reschedule',()=>{
 const c=vm.createContext({});
 vm.runInContext(functions('providerEpisodes','episodeAirTime','analyzeTVSchedule','episodeReleaseTimestamp'),c);
 const rows=[{season:1,number:1,airstamp:'2026-10-01T19:00:00Z'},
   {season:1,number:2,airdate:'2026-10-08',airstamp:'2026-10-08T20:00:00+01:00'},
   {season:1,number:3,airdate:'2026-10-15',airstamp:'2026-10-15T19:00:00Z'}];
 const check=nextepisode=>c.analyzeTVSchedule([],rows,{_embedded:{nextepisode}},Date.parse('2026-10-03T00:00:00Z'));
 assert.equal(check(rows[2]).nextEpisode.number,2);
 const result=check({...rows[1],airstamp:'2026-10-09T21:00:00Z'});
 assert.equal(result.episodes.length,3);
 assert.equal(c.episodeReleaseTimestamp(result.nextEpisode),'2026-10-08T19:00:00.000Z');
});
test('Missing offsets, invalid dates and unnumbered rows never become confirmed release times',()=>{
 const c=vm.createContext({});
 vm.runInContext(functions('providerEpisodes','episodeReleaseTimestamp'),c);
 const row={season:1,number:1,airdate:'2026-12-22',airstamp:'2026-12-22T08:00:00'};
 const rows=c.providerEpisodes([row,{...row,number:null},{...row,number:2,airdate:'2026-02-30',airstamp:'2026-02-30T11:00:00Z'}]);
 assert.equal(rows.length,2);assert.equal(c.episodeReleaseTimestamp(rows[0]),row.airdate);
 assert.equal(c.episodeReleaseTimestamp(rows[1]),'');
 assert.equal(c.providerEpisodes([row],{...row,airstamp:row.airstamp+'Z'})[0].airstamp,row.airstamp+'Z');
});

test('A film date-only refresh in the editor preserves a confirmed clock only for the same date',async()=>{
 const c=filmVerifier(films,[{title:'Example',format:'Film',year:'2020',country:'GB',releaseDate:'2099-03-10'}]);
 const selected={year:'2020',seedDate:'2099-03-10T09:30:00Z',seedTimeConfirmed:true,seedSource:'Studio'};
 const verified=await c.verifiedFilmReleaseData('Example',selected);
 assert.equal(verified.date,selected.seedDate);assert.equal(verified.releaseTimeConfirmed,true);
 assert.equal((await c.verifiedFilmReleaseData('Example',{...selected,seedDate:'2099-03-09T09:30:00Z'})).date,'2099-03-10');
});

test('The UK cinema lookup rejects other parts, shows, mismatched IDs, remakes and ambiguous dates',async()=>{
 const c=filmVerifier();
 c.document=c.window={addEventListener(){}};
 c.WATCHLOG_BUILD={ukCinema:[{title:'First & Last',date:'2027-03-03'},{title:'Again',date:'2027-03-12'},
   {title:'Again',date:'2027-03-05'},{title:'Impossible',date:'2027-02-29'}]};
 vm.runInContext(fs.readFileSync(new URL('../assets/js/region-settings.js',import.meta.url),'utf8'),c);
 const item={type:'Film',title:'Dune - Part Three',releaseYear:'2026',imdbId:'tt31378509'};
 assert.equal(c.ukCinemaRelease(item).date,'2026-12-18');
 for(const changes of [{title:'Dune: Part Two'},{type:'Series'},{imdbId:'tt9999999'},{releaseYear:'1984'},{releaseYear:'',imdbId:''}]){
   assert.equal(c.ukCinemaRelease({...item,...changes}),null);
 }
 const check=title=>c.verifiedFilmReleaseData(title,{year:'2027'});
 assert.equal((await check('First & Last')).date,'2027-03-03');
 assert.equal((await check('Again')).date,'');
 assert.equal((await check('Impossible')).date,'');
 const timed=await c.verifiedFilmReleaseData(item.title,{year:'2026',seedDate:'2026-12-18T18:30:00Z',seedTimeConfirmed:true});
 assert.equal(timed.date,'2026-12-18T18:30:00Z');
 assert.equal(timed.releaseTimeConfirmed,true);
});

test('An already released UK film can fill an empty date without replacing a saved date',async()=>{
 const c=filmVerifier(films,[{format:'Film',country:'GB',title:'Example',year:'2020',releaseDate:'2020-03-20'}]);
 assert.equal((await c.verifiedFilmReleaseData('Example',{year:'2020'})).date,'2020-03-20');
 assert.equal((await c.verifiedFilmReleaseData('Example',{year:'2020',seedDate:'2020-02-01'})).date,'');
});

test('A TVMaze year can identify a show without inventing a January premiere',async()=>{
 const c=vm.createContext({searchTVMaze:async()=>[{title:'Example',year:'2020',tvmazeId:'12'}]});
 vm.runInContext(functions('normalizeTitle','titleTokens','exactTVMazeShow'),c);
 const result=await c.exactTVMazeShow('Example',{year:'2020'});
 assert.equal(result.id,'12');
 assert.equal(result.premiered,undefined);
 assert.equal(await c.exactTVMazeShow('Example',{year:'1990'}),null);
});
