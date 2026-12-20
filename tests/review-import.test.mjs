import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {deflateRawSync} from 'node:zlib';
const context=vm.createContext({Blob,TextDecoder,DecompressionStream});
vm.runInContext(fs.readFileSync(new URL('../assets/js/library-import.js',import.meta.url),'utf8'),context);
const parse=(rows,name)=>JSON.parse(JSON.stringify(context.WatchLogTrakt.parse(typeof rows==='string'?rows:JSON.stringify(rows),name)));
test('Trakt watched exports retain season, episode and watch date without duplicate history',()=>{
 const rows=[{show:{title:'Example',year:2021,ids:{imdb:'tt1234567',trakt:42}},seasons:[{number:2,episodes:[{number:3,plays:1,last_watched_at:'2026-11-01T10:00:00Z'}]}]}];
 const {items}=parse(rows,'watched-shows.json');
 assert.deepEqual(items[0].watchedEpisodes,{'2':[3]});
 assert.equal(items[0].imdbId,'tt1234567');
 assert.equal(items[0].lastEpisodeWatchedAt,'2026-11-01T10:00:00Z');
});
test('Trakt history rows merge watched episodes for a single show',()=>{
 const show={title:'Example',ids:{trakt:42}};
 const rows=[1,2,2].map(number=>({type:'episode',show,episode:{season:1,number},watched_at:'2026-11-01T10:00:00Z'}));
 const {items}=parse(rows,'history.json');
 assert.equal(items.length,1);assert.deepEqual(items[0].watchedEpisodes,{'1':[1,2]});assert.equal(items[0].episodeHistory.length,2);
});
test('Quoted CSV titles and nested Trakt watchlists remain importable',()=>{
 const csv='type,title,year,imdb_id,watched_at\nmovie,"A title, with a comma",2020,tt1234567,2026-11-01T10:00:00Z\n';
 const film=parse(csv,'movies.csv').items[0];
 assert.equal(film.title,'A title, with a comma');assert.equal(film.status,'Watched');
 const result=parse({watchlist:[{type:'show',show:{title:'Saved',ids:{trakt:55}}}]});
 assert.equal(result.items[0].type,'Series');assert.equal(result.items[0].status,'Planned');
});
test('Nested exports and CSV episode numbers preserve show identity and progress',()=>{
 const nested=parse({watched:{shows:[{show:{title:'Nested',ids:{trakt:10}},seasons:[{number:1,episodes:[{number:1,plays:1}]}]}]}});
 assert.deepEqual(nested.items[0].watchedEpisodes,{'1':[1]});
 const csv=parse('type,show,episode,season,watched_at\nepisode,Example,2,3,2026-11-01T10:00:00Z','episodes.csv');
 assert.equal(csv.items[0].title,'Example');assert.deepEqual(csv.items[0].watchedEpisodes,{'3':[2]});
});

test('A standard compressed Trakt ZIP exposes its JSON export without extracting paths',async()=>{
 const name=Buffer.from('history.json'),payload=Buffer.from(JSON.stringify([{type:'movie',movie:{title:'ZIP title',ids:{trakt:1}},watched_at:'2026-11-01T10:00:00Z'}])),compressed=deflateRawSync(payload);
 const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(8,8);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(payload.length,22);local.writeUInt16LE(name.length,26);
 const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(8,10);central.writeUInt32LE(compressed.length,20);central.writeUInt32LE(payload.length,24);central.writeUInt16LE(name.length,28);
 const directory=local.length+name.length+compressed.length;
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(directory,16);
 const bytes=Buffer.concat([local,name,compressed,central,name,end]);
 const files=await context.WatchLogTrakt.readFiles([{name:'trakt-export.zip',arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}]);
 assert.equal(files.length,1);assert.equal(parse(await files[0].text(),'history.json').items[0].title,'ZIP title');
});

test('Import skips malformed rows without losing valid shows and films',()=>{
 const parsed=parse([null,42,[],{show:{title:'Valid'},seasons:[null,{episodes:[null]}]},{movie:{title:'Film'},watched_at:20261101}]);
 assert.equal(parsed.skipped,3);
 assert.deepEqual(parsed.items.map(item=>item.title),['Valid','Film']);
});

test('Invalid IMDb placeholders do not combine separate titles and CR-only CSV still imports',()=>{
 const films=parse([{title:'One',imdb_id:'N/A'},{title:'Two',imdb_id:'N/A'}]).items;
 assert.deepEqual(films.map(item=>item.title),['One','Two']);
 assert.equal(parse('type,title\rmovie,First\rmovie,Second\r','movies.csv').items.length,2);
});

test('Long titles with no provider ID get stable and distinct IDs within the cloud limit',()=>{
 const one='A'.repeat(220)+' one',two='A'.repeat(220)+' two';
 const items=parse([{title:one},{title:two}]).items;
 assert.equal(items.length,2);
 assert.ok(items.every(item=>item.id.length<=200));
 assert.notEqual(items[0].id,items[1].id);
 assert.equal(parse([{title:one}]).items[0].id,items[0].id);
});

test('Large nested Trakt histories do not hit the browser argument limit',()=>{
 const repeats=150_000,entry={type:'episode',show:{title:'Long-running show'},episode:{season:1,number:1}};
 const text=JSON.stringify({history:{episodes:Array(repeats).fill(entry)}});
 assert.ok(Buffer.byteLength(text)<20*1024*1024,'fixture stays within the accepted import size');
 const {items}=parse(text,'history.json');
 assert.equal(items.length,1);
 assert.deepEqual(items[0].watchedEpisodes,{'1':[1]});
 assert.equal(items[0].episodeHistory.length,1);
});
test('Letterboxd keeps diary activity and treats a list alone as planned',()=>{
 const [film]=parse('Name,Year,Letterboxd URI,Rating,Rewatch,Watched Date\n"Example, Film",2025,https://boxd.it/a,4.5,Yes,2026-02-03','diary.csv').items;
 assert.equal(film.personalRating,9);
 assert.equal(film.rewatchCount,1);
 assert.equal(film.date,'2026-02-03');
 const [planned]=parse('Name,Year,Letterboxd URI\nExample,2024,x','lists/family-night.csv').items;
 assert.equal(planned.status,'Planned');
 assert.deepEqual(planned.lists,['family night']);
});
test('Simkl preserves paused progress, ratings and dropped titles',()=>{
 const [show]=parse({shows:[{show:{title:'Example',ids:{simkl:12}},status:'on hold',user_rating:7,seasons:[{number:1,episodes:[{number:2,watched_at:'2025-01-01'}]}]}]},'simkl.json').items;
 assert.equal(show.status,'Paused');
 assert.equal(show.personalRating,7);
 assert.deepEqual(show.watchedEpisodes[1],[2]);
 assert.equal(parse('Title,Type,Simkl ID,Status\nLost,TV,7,dropped','simkl.csv').items[0].status,'Dropped');
});

test('Watch Tracker CSV restores editable fields and status',()=>{
 const item=parse('Title,Type,Status,Personal Rating,Rewatches,Notes,Release Year\nExample,Series,Paused,10,2,Hello,2025','watch-tracker.csv').items[0];
 assert.equal(item.type,'Series');
 assert.equal(item.status,'Paused');
 assert.equal(item.personalRating,10);
 assert.equal(item.rewatchCount,2);
 assert.equal(item.notes,'Hello');
 assert.equal(item.releaseYear,'2025');
});
test('IMDb ratings CSV matches a series by its IMDb ID',()=>{
 const item=parse('Const,Your Rating,Title,Title Type,Year\ntt1234567,8,Example,TV Series,2025','ratings.csv').items[0];
 assert.equal(item.type,'Series');
 assert.equal(item.personalRating,8);
 assert.equal(item.imdbId,'tt1234567');
});
