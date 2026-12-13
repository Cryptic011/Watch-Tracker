import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const context={window:{}};
vm.runInNewContext(fs.readFileSync(new URL('../library-gallery.js',import.meta.url),'utf8'),context);
const {sections}=context.window.WatchLogGallery;
test('Shared title-detail navigation safely ignores unknown or uninitialised titles',()=>{
 assert.equal(typeof context.window.WatchLogGallery.open,'function');
 assert.equal(context.window.WatchLogGallery.open('missing',null),false);
});
test('Watched groups use original release years, never added or watched dates',()=>{
  const rows=[{id:'old',type:'Series',seriesReleaseDate:'2003-09-23',date:'2026-09-21',releaseYear:2026},{id:'new',type:'Film',filmReleaseDate:'2024-07-25',date:'2020-01-01'},{id:'year',type:'Series',releaseYear:2022},{id:'unknown',type:'Film',date:'2026-01-01'}];
  const groups=context.window.WatchLogGallery.releaseGroups(rows);
  assert.equal(groups.map(g=>g.year).join(','),'2024,2022,2003,Date unknown');
  assert.equal(groups[2].rows[0].id,'old');assert.equal(rows[0].id,'old');
});
const now=Date.parse('2026-09-15T12:00:00Z');
const upcoming=item=>item.event||{rank:0,time:Infinity};
test('A released series also appears in upcoming when its next episode is scheduled',()=>{
  const show={id:'a',type:'Series',seriesReleaseDate:'2022-01-01',event:{rank:2,time:now+100}};
  const result=sections([show],upcoming,now);
  assert.equal(result.future[0],show);assert.equal(result.released[0],show);assert.equal(result.remaining.length,0);
});
test('Upcoming dates sort before TBA independent of watched status',()=>{
  const rows=[{id:'tba',status:'Watching',event:{rank:1,time:Infinity}},{id:'late',status:'Planned',event:{rank:2,time:now+200}},{id:'soon',status:'Watched',event:{rank:2,time:now+100}}];
  assert.equal(sections(rows,upcoming,now).future.map(x=>x.id).join(','),'soon,late,tba');
});
test('Unknown releases stay separate and future films are not marked released',()=>{
  const rows=[{id:'future',type:'Film',filmReleaseDate:'2027-01-01',event:{rank:2,time:now+100}},{id:'old',type:'Film',releaseYear:'2024'},{id:'unknown',type:'Film',status:'Watched'}];
  const result=sections(rows,upcoming,now);
  assert.equal(result.released.map(x=>x.id).join(','),'old');assert.equal(result.remaining.map(x=>x.id).join(','),'unknown');
});

test('Gallery calculates upcoming metadata once per title with a consistent clock',()=>{
 const rows=Array.from({length:500},(_,i)=>({id:String(i),type:'Film',event:{rank:2,time:now+500-i}})),calls=[];
 const result=sections(rows,(item,time)=>{calls.push([item.id,time]);return item.event;},now);
 assert.equal(calls.length,rows.length);assert.ok(calls.every(([,time])=>time===now));
 assert.equal(result.future[0].id,'499');assert.equal(result.future.at(-1).id,'0');
 assert.equal(rows[0].id,'0');
});

test('Shows sections separate the released queue, seven-day episodes and future season returns',()=>{
 const now=Date.parse('2026-11-03T12:00:00Z'),show={id:'show',type:'Series',title:'Example',nextSeasonNum:3,nextSeasonDate:'2027-01-05'},film={id:'film',type:'Film',title:'Film'};
 const callbacks={upcoming:()=>({rank:2,time:now+8*86400000,kind:'episode',season:2,number:6}),released:()=>({2:[1,2]}),watched:()=>({2:[1]}),next:()=>({season:2,episode:2}),showEvents:items=>({events:items.flatMap(item=>[2,8].map(days=>({item,season:2,episode:days,date:new Date(now+days*86400000)})))})};
 const sections=context.window.WatchLogGallery.showSections([show,film],callbacks,now);
 assert.equal(sections.watchlist.length,1);assert.equal(sections.hasWatchlist,true);assert.equal(sections.queue.length,0);assert.equal(sections.upcoming.length,1);assert.equal(sections.upcoming[0].event.number,2);assert.equal(sections.seasons[0].event.number,3);
 const caught=context.window.WatchLogGallery.showSections([show],{...callbacks,next:()=>null},now);assert.equal(caught.queue.length,0);
});

test('Shows countdown calls a release later on the current day Today',()=>{
 const now=Date.parse('2026-11-03T01:30:00Z'),countdown=context.window.WatchLogGallery.showCountdown;
 assert.equal(countdown({time:Date.parse('2026-11-03T02:00:00Z')},now),'Today');
 assert.equal(countdown({time:Date.parse('2026-11-04T01:00:00Z')},now),'1 day');
 assert.equal(countdown({time:Infinity},now),'Date TBA');
});

test('Episode queue contains only unstarted shows, including legacy progress',()=>{const next=()=>({season:1,episode:1}),callbacks={upcoming:()=>({rank:0}),released:()=>({1:[1,2]}),watched:item=>item.watchedEpisodes||{},next};const rows=[{id:'new',type:'Series'},{id:'tick',type:'Series',watchedEpisodes:{1:[1]}},{id:'legacy',type:'Series',curSeason:1,curEp:2},{id:'seasons',type:'Series',watchedSeasons:1},{id:'later',type:'Series',curSeason:2}];assert.equal(context.window.WatchLogGallery.showSections(rows,callbacks).queue.map(row=>row.item.id).join(','),'new');});

test('Recents keeps the latest fifteen added shows and ignores later edits and films',()=>{
 const callbacks={upcoming:()=>({rank:0}),released:()=>({}),watched:()=>({}),next:()=>null,added:item=>Date.parse(item.createdAt)||0};
 const rows=Array.from({length:18},(_,index)=>({id:String(index),type:'Series',title:'Show '+index,createdAt:new Date(Date.UTC(2026,0,index+1)).toISOString(),updatedAt:new Date(Date.UTC(2027,0,18-index)).toISOString()}));
 rows.push({id:'film',type:'Film',createdAt:'2028-01-01T00:00:00Z'},{id:'legacy',type:'Series',title:'Legacy',updatedAt:'2029-01-01T00:00:00Z'});
 const result=context.window.WatchLogGallery.showSections(rows,callbacks).recent;
 assert.equal(result.length,15);
 assert.equal(result.map(row=>row.item.id).join(','),Array.from({length:15},(_,index)=>String(17-index)).join(','));
 assert.equal(rows[0].id,'0','sorting does not mutate the library');
});

test('Empty Watchlist is identified separately so the Library can omit its heading',()=>{
 const item={id:'no-upcoming',type:'Series',title:'No upcoming episodes'};
 const callbacks={upcoming:()=>({rank:0,time:Infinity}),released:()=>({}),watched:()=>({}),next:()=>null,showEvents:()=>({events:[]})};
 const result=context.window.WatchLogGallery.showSections([item],callbacks,now);
 assert.equal(result.watchlist.length,0);
 assert.equal(result.hasWatchlist,false);
 assert.equal(result.recent.length,1,'Recents remains available when Watchlist is empty');
 assert.equal(result.queue.length,0);
});
