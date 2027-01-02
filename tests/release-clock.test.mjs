import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {readAppSource} from './app-source.mjs';
const html=readAppSource();
const suite=fs.readFileSync(new URL('./app-behavior.test.mjs',import.meta.url),'utf8');
const helper=suite.slice(suite.indexOf('function extractFunction'),suite.indexOf('test("Current'));
const {extractFunction}=new Function('html','assert','vm',helper+'\nreturn {extractFunction};')(html,assert,vm);
function app(){
 const c=vm.createContext({Date,Intl,URL,AbortSignal});
 vm.runInContext(fs.readFileSync(new URL('../assets/js/regional-releases.js',import.meta.url),'utf8'),c);
 vm.runInContext('const releaseClockItems=new WeakSet();\n'+['releaseViewingCountry','regionalScheduleItem','regionalScheduleEvent','releaseTimelineItem','releaseAvailableEpisodeMap','releaseSortInfo','currentSortInfo','upcomingSortInfo','isEpisodeTrackable','toLocalInput','storedDateFromInput','setReleaseInput','storedReleaseInput','episodeReleaseTimestamp','analyzeTVSchedule'].map(n=>extractFunction(html,n)).join('\n'),c);
 return c;
}
const broadcast='2026-10-30T01:00:00Z',release=broadcast;
const item={type:'Series',title:'9-1-1: Nashville',airingSeason:2,nextEpisodeNum:3,nextEpisodeDate:broadcast,scheduledEpisodeReleases:[{season:2,number:3,raw:broadcast}]};
test('Title reminder, Upcoming, release sorting and current status share the notification release clock',()=>{
 const c=app(),before=JSON.stringify(item),now=Date.parse('2026-10-29T23:01:00Z');
 const resolved=c.regionalScheduleEvent(item,{kind:'episode',raw:broadcast,season:2,number:3});
 assert.equal(resolved.raw,release);
 assert.equal(c.upcomingSortInfo(item,now).dateOnly,false);
 assert.equal(c.upcomingSortInfo(item,now).time,Date.parse(release));
 assert.equal(c.upcomingSortInfo(item,now).season,2);
 assert.equal(c.releaseSortInfo(item,now).time,Date.parse(release));
 const between=Date.parse('2026-10-30T03:00:00Z');
 assert.equal(c.currentSortInfo(item,between).kind,'aired');
 assert.equal(c.currentSortInfo(item,Date.parse(release)+1).kind,'aired');
 assert.equal(JSON.stringify(item),before);
 const projected=c.releaseTimelineItem(item);
 assert.equal(c.releaseTimelineItem(projected),projected);
 assert.equal(c.upcomingSortInfo(projected,now).time,Date.parse(release));
});
test('Release editor saves the entered airtime without applying a hidden delay',()=>{
 const c=app(),input={value:'',dataset:{}};
 c.setReleaseInput(input,item,broadcast,{kind:'episode',season:2,number:3});
 assert.equal(input.value,'2026-10-30T01:00');
 assert.equal(c.storedReleaseInput(input),broadcast);
 input.value='2026-10-30T06:00';
 const stored=c.storedReleaseInput(input);
 assert.equal(c.regionalScheduleEvent(item,{raw:stored,kind:'episode',season:2,number:3}).raw,'2026-10-30T06:00:00.000Z');
 c.setReleaseInput(input,item,'2026-10-31',{kind:'episode',season:2,number:3});
 assert.equal(c.storedReleaseInput(input),'2026-10-31');
 c.setReleaseInput(input,{type:'Series',title:'Marshals',tvmazeShowId:'84526'},'2026-11-02T01:00:00Z',{kind:'episode',season:2,number:3});
 assert.equal(input.value,'2026-11-02T01:00');
 assert.equal(c.storedReleaseInput(input),'2026-11-02T01:00:00Z');
 c.setReleaseInput(input,{type:'Series',title:'Wrong platform',platform:'Prime Video',broadcastPlatform:'CBS'},'2026-11-16T01:00:00Z',{kind:'episode',season:2,number:3});
 assert.equal(input.value,'');assert.equal(c.storedReleaseInput(input),'','a CBS airtime must not be copied into a Prime Video release field');
});
test('Season premieres, date-only events and Marshals source airtimes retain their meaning',()=>{
 const c=app(),now=Date.parse('2026-10-29T23:01:00Z');
 assert.equal(c.upcomingSortInfo({...item,nextEpisodeDate:'',nextSeasonNum:3,nextSeasonDate:broadcast,scheduledEpisodeReleases:[]},now).time,Date.parse(release));
 assert.equal(c.upcomingSortInfo({...item,nextEpisodeDate:'2026-10-30',scheduledEpisodeReleases:[]},now).dateOnly,true);
 const marshals={...item,title:'Marshals',tvmazeShowId:'84526',nextEpisodeDate:'2026-11-02T01:00:00Z',scheduledEpisodeReleases:[]};
 assert.equal(c.upcomingSortInfo(marshals,now).dateOnly,false);
 assert.equal(new Date(c.upcomingSortInfo(marshals,now).time).toISOString(),'2026-11-02T01:00:00.000Z');
});
test('A saved broadcaster-released episode stays unavailable until release without deleting watched history',()=>{
 const c=app(),now=Date.parse('2026-10-30T00:30:00Z');
 const map={2:[1,2,3]};
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(item,map,now)[2]),[1,2]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap({...item,watchedEpisodes:{2:[3]}},map,now)[2]),[1,2,3]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap({...item,watchedEpisodes:{2:{3:true}}},map,now)[2]),[1,2,3]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(item,map,Date.parse(release))[2]),[1,2,3]);
});

test('Regional streaming listings cannot override source airtimes anywhere in the timeline',async()=>{
 const c=app(),now=Date.now(),verified='2026-10-30T08:00:00Z',tracked={...item,tvmazeShowId:'123'};
 await c.WatchLogRegionalReleases.refresh([tracked],{country:'GB'},async()=>({ok:true,json:async()=>[{season:2,number:3,airdate:'2026-10-30',airtime:'08:00',airstamp:verified,_embedded:{show:{id:123,webChannel:{name:'Verified stream',country:{code:'GB'}}}}}]}),now);
 const timeline=c.releaseTimelineItem(tracked);
 assert.equal(timeline.nextEpisodeDate,broadcast);
 assert.equal(c.upcomingSortInfo(tracked,Date.parse('2026-10-29T23:01:00Z')).dateOnly,false);
 assert.equal(c.upcomingSortInfo(tracked,Date.parse('2026-10-29T23:01:00Z')).time,Date.parse(broadcast));
 const input={value:'',dataset:{}};
 c.setReleaseInput(input,tracked,broadcast,{kind:'episode',season:2,number:3});
 assert.equal(input.value,'2026-10-30T01:00');
 assert.equal(c.storedReleaseInput(input),broadcast);
});

test('The episode bar turns green at the confirmed release instant and labels Chicago Fire as released',()=>{
 const c=app();c.esc=String;c.formatLocalDateTime=date=>date.toISOString();c.formatLocalWeekdayDate=date=>date.toISOString().slice(0,10);
 vm.runInContext(extractFunction(html,'reminderMarkup'),c);
 const raw='2026-11-05T02:00:00Z',show={type:'Series',title:'Chicago Fire',airingSeason:15,nextEpisodeNum:5,nextEpisodeDate:raw,scheduledEpisodeReleases:[{season:15,number:5,raw}]};
 const before=c.reminderMarkup(show,false,Date.parse(raw)-1);
 assert.match(before,/S15 E5 Next Episode/);assert.doesNotMatch(before,/class="reminder released"/);
 for(const now of [Date.parse(raw),Date.parse('2026-11-05T17:26:00Z')]){
  const released=c.reminderMarkup(show,false,now);
  assert.match(released,/class="reminder released"/);assert.match(released,/S15 E5 Released/);assert.match(released,/2026-11-05T02:00:00\.000Z/);assert.doesNotMatch(released,/Next Episode/);
 }
 const uncertain=c.reminderMarkup({...show,nextEpisodeDate:'2026-11-05',scheduledEpisodeReleases:[]},false,Date.parse('2026-11-05T17:26:00Z'));
 assert.doesNotMatch(uncertain,/class="reminder released"|data-reminder-release-at/);
 const offset={...show,nextEpisodeDate:'2026-11-05T03:00:00+01:00',scheduledEpisodeReleases:[]};
 assert.match(c.reminderMarkup(offset,false,Date.parse(raw)),/S15 E5 Released/,'offset airtimes use the same UTC instant');
});

test('Unverified Paramount+ broadcasts never become confirmed release times',()=>{
 const c=app();c.esc=String;c.formatLocalDateTime=date=>date.toISOString();c.formatLocalWeekdayDate=date=>date.toISOString().slice(0,10);
 vm.runInContext(extractFunction(html,'reminderMarkup'),c);
 const raw='2026-11-16T01:00:00Z',show={type:'Series',title:'Marshals',tvmazeShowId:'84526',platform:'Paramount+',airingSeason:2,latestEpisodeNum:3,latestEpisodeDate:raw,nextEpisodeNum:3,nextEpisodeDate:raw,scheduledEpisodeReleases:[{season:2,number:3,raw}]};
 const early=Date.parse('2026-11-16T07:59:59Z');
 assert.equal(c.upcomingSortInfo(show,early).rank,0);
 assert.equal(c.releaseSortInfo(show,early).bucket,0);
 assert.equal(c.currentSortInfo(show,early).kind,'tba');
 assert.doesNotMatch(c.reminderMarkup(show,false,early),/class="reminder released"/);
 assert.doesNotMatch(c.reminderMarkup(show,false,Date.parse('2026-11-16T08:00:00Z')),/class="reminder released"/);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,{2:[1,2,3]},early)[2]),[1,2]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,{2:[1,2,3]},Date.parse('2026-11-16T08:00:00Z'))[2]),[1,2]);
});
test('A confirmed release date without a confirmed time stays pending only through that date',()=>{
 const c=app(),show={type:'Series',title:'Sheriff Country',tvmazeShowId:'76568',imdbId:'tt32268630',platform:'Paramount+',airingSeason:2,
  nextEpisodeNum:7,nextEpisodeDate:'2026-12-12',scheduledEpisodeReleases:[{season:2,number:7,raw:'2026-12-12',releaseDateConfirmed:true}]};
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,{2:[1,2,3,4,5,6,7]},Date.parse('2026-12-12T23:00:00Z'))[2]),[1,2,3,4,5,6]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,{2:[1,2,3,4,5,6,7]},Date.parse('2026-12-13T00:00:00Z'))[2]),[1,2,3,4,5,6,7]);
});
test('The official Harry Potter schedule stays correct through Home release sorting',()=>{
 const c=app(),item={type:'Series',title:"Harry Potter and the Philosopher's Stone",platform:'HBO Max',airingSeason:1,nextEpisodeNum:3,
  nextEpisodeDate:'2027-01-03T12:00:00.000Z',scheduledEpisodeReleases:[{season:1,number:3,raw:'2027-01-03T12:00:00.000Z'}]};
 const release=Date.parse('2027-01-04T01:00:00Z'),before=Date.parse('2027-01-03T23:00:00Z');
 const upcoming=c.upcomingSortInfo(item,before);
 assert.equal(upcoming.time,release);
 assert.equal(upcoming.dateOnly,false);
 assert.equal(c.releaseTimelineItem(item).nextEpisodeDate,'2027-01-04T01:00:00Z');
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(item,{1:[1,2,3]},before)[1]),[1,2]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(item,{1:[1,2,3]},release)[1]),[1,2,3]);
});
test('An unverified broadcast schedule stays pending when the provider advances to next week',()=>{
 const c=app();c.esc=String;c.formatLocalDateTime=date=>date.toISOString();c.formatLocalWeekdayDate=date=>date.toISOString().slice(0,10);
 vm.runInContext(extractFunction(html,'reminderMarkup'),c);
 const show={title:'Marshals',type:'Series',tvmazeShowId:'84526',platform:'Paramount+',airingSeason:2,latestEpisodeNum:6,latestEpisodeDate:'2026-11-16T01:00:00Z',nextEpisodeNum:7,nextEpisodeDate:'2026-11-23T01:30:00Z'};
 const early=Date.parse('2026-11-16T02:24:00Z');
 assert.equal(c.upcomingSortInfo(show,early).rank,0);
 assert.equal(c.currentSortInfo(show,early).kind,'tba');
 assert.doesNotMatch(c.reminderMarkup(show,false,early),/class="reminder released"/);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,{2:[1,2,3,4,5,6]},early)[2]),[1,2,3,4,5]);
 assert.equal(c.currentSortInfo({...show,platform:'CBS',broadcastPlatform:'CBS'},early).kind,'aired');
});
test('A different selected service cannot turn a broadcast into a released streaming episode',()=>{
 const c=app();c.esc=String;c.formatLocalDateTime=date=>date.toISOString();c.formatLocalWeekdayDate=date=>date.toISOString().slice(0,10);
 vm.runInContext(extractFunction(html,'reminderMarkup'),c);
 const show={title:'Marshals',type:'Series',tvmazeShowId:'84526',platform:'Prime Video',broadcastPlatform:'CBS',airingSeason:2,nextEpisodeNum:6,latestEpisodeNum:6,nextEpisodeDate:'2026-11-16T01:00:00Z',latestEpisodeDate:'2026-11-16T01:00:00Z'};
 const now=Date.parse('2026-11-16T02:24:00Z'),before=JSON.stringify(show);
 const markup=c.reminderMarkup(show,false,now);
 assert.match(markup,/Availability to be confirmed/);assert.doesNotMatch(markup,/class="reminder released"|data-reminder-release-at|01:00/);
 assert.equal(c.currentSortInfo(show,now).kind,'tba');
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,{2:[1,2,3,4,5,6]},now)[2]),[1,2,3,4,5]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap({...show,watchedEpisodes:{2:[6]}},{2:[1,2,3,4,5,6]},now)[2]),[1,2,3,4,5,6]);
 assert.equal(JSON.stringify(show),before);
});

test('A confirmed noon release stays timed in the Library and unlocks at noon',()=>{
 const c=app(),raw='2026-12-16T12:00:00.000Z',noon=Date.parse(raw),progress={2:[1,2,3]};
 const show={title:'Noon release',type:'Series',platform:'Disney+',broadcastPlatform:'Disney+',airingSeason:2,
  latestEpisodeNum:3,latestEpisodeDate:raw,latestEpisodeTimeConfirmed:true,
  nextEpisodeNum:3,nextEpisodeDate:raw,nextEpisodeTimeConfirmed:true,
  nextSeasonNum:3,nextSeasonDate:'2027-02-01T12:00:00.000Z',nextSeasonTimeConfirmed:true};
 const timeline=c.releaseTimelineItem(show);
 assert.equal(timeline.latestEpisodeDate,raw);
 assert.equal(timeline.nextEpisodeDate,raw);
 assert.equal(timeline.nextSeasonDate,show.nextSeasonDate);
 assert.equal(c.upcomingSortInfo(show,noon-1).dateOnly,false);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,progress,noon-1)[2]),[1,2]);
 assert.deepEqual(Array.from(c.releaseAvailableEpisodeMap(show,progress,noon)[2]),[1,2,3]);
 assert.equal(c.releaseTimelineItem({...show,nextEpisodeTimeConfirmed:false}).nextEpisodeDate,'2026-12-16');
});
