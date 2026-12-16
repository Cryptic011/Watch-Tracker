import { readAppSource } from "./app-source.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = readAppSource();
const suite=fs.readFileSync(new URL("./app-behavior.test.mjs",import.meta.url),"utf8");
const helper=suite.slice(suite.indexOf("function extractFunction"),suite.indexOf('test("Current'));
const {extractFunction}=new Function("html","assert","vm",helper+"\nreturn {extractFunction};")(html,assert,vm);
const schedule={highest:4,latestAired:3,currentEpisode:3,completedSeasons:2,episodeScheduleAvailable:true,
  episodeCounts:{1:10,2:6,3:8,4:10},airedEpisodeCounts:{1:10,2:6,3:3},
  releasedEpisodes:{1:[1,2,3,4,5,6,7,8,9,10],2:[1,2,3,4,5,6],3:[1,3]}};
function harness(){
  // Select values must exist in their options, just as in the browser.
  const nodes=new Map();
  const $=id=>{
    if(!nodes.has(id)){
      const node={value:"",innerHTML:"",removeAttribute(key){delete this[key];}};
      if(["cur-season","cur-ep"].includes(id)){
        let value="0",markup='<option value="0">None</option>';
        Object.defineProperties(node,{
          innerHTML:{get:()=>markup,set:next=>{markup=next;value=(next.match(/value="([^"]*)"/)||[])[1]||"";}},
          value:{get:()=>value,set:next=>{value=markup.includes(`value="${next}"`)?String(next):"";}}
        });
      }
      nodes.set(id,node);
    }
    return nodes.get(id);
  };
  const app=vm.createContext({console,$,progressVerifyNote:{},updateSeasonVerifyNote(){},updateAiringFields(){},rememberEditorVerification(){}});
  vm.runInContext("let episodeCountsForForm={},releasedEpisodesForForm={};\n"+["normalizeReleasedEpisodeMap","refreshEpisodeOptions","configureProgressOptions","applySeasonDataResult"].map(name=>extractFunction(html,name)).join("\n"),app);
  return{app,$};
}
test("New show metadata fills the schedule but leaves all watched progress at zero",()=>{
  const {app,$}=harness();
  app.applySeasonDataResult(schedule);
  for(const id of ["cur-season","cur-ep","watched-seasons"])assert.equal($(id).value,"0");
  assert.equal($("cur-ep").disabled,true);
  assert.ok(!$("cur-season").innerHTML.includes('value="4"'));
});
test("Changing seasons offers that season's released episodes and clears the old episode",()=>{
  const {app,$}=harness();app.configureProgressOptions(schedule,{season:1,episode:10});
  assert.equal($("cur-ep").value,"10");
  $("cur-season").value="2";app.refreshEpisodeOptions(0);
  assert.equal($("cur-season").value,"2");assert.equal($("cur-ep").value,"0");
  assert.ok($("cur-ep").innerHTML.includes('value="6"'));
  assert.ok(!$("cur-ep").innerHTML.includes('value="7"'));
  $("cur-ep").value="6";app.applySeasonDataResult(schedule,{preserveProgress:true});
  assert.equal($("cur-season").value,"2");assert.equal($("cur-ep").value,"6");
});
test("Missing and future episodes cannot be selected or move the season to one",()=>{
  const {app,$}=harness();app.configureProgressOptions(schedule,{season:3,episode:3});
  assert.ok(!$("cur-ep").innerHTML.includes('value="2"'));
  assert.ok(!$("cur-ep").innerHTML.includes('value="4"'));
  app.refreshEpisodeOptions(99);
  assert.equal($("cur-season").value,"3");assert.equal($("cur-ep").value,"0");
  app.configureProgressOptions({...schedule,latestAired:0,completedSeasons:0,airedEpisodeCounts:{},releasedEpisodes:{}},{season:0,episode:0});
  assert.equal($("cur-season").value,"0");assert.equal($("cur-ep").disabled,true);
});
test("Opening an existing show populates options before restoring saved progress",()=>{
  const {app,$}=harness();app.configureProgressOptions(schedule,{season:2,episode:5});
  assert.equal($("cur-season").value,"2");assert.equal($("cur-ep").value,"5");
  app.applySeasonDataResult(schedule,{preserveProgress:true});
  assert.equal($("cur-season").value,"2");assert.equal($("cur-ep").value,"5");
});

test("Saving a new show records zero ticks, then only the selected season's episodes",async()=>{
  const {app,$}=harness();
  Object.assign(app,{currentUser:{id:"test"},editorApplyRevision:0,mediaForm:{querySelectorAll:()=>[]},saveBtn:{},mediaItems:[],uuid:()=>"new-show",
    nowISO:()=>"2026-09-08T12:00:00Z",localISODate:()=>"2026-09-08",
    freshEditorVerification:()=>schedule,pendingEditorVerification:()=>null,scheduleMetadataRefresh(){},
    findTrackedDuplicate:()=>null,normalizeTitle:value=>value.toLowerCase(),sameRecordWithoutUpdateTime:()=>false,
    render(){},closeEditor(){},showAppToast(){},persistLibrary:async()=>{},alert:message=>{throw Error(message);}});
  const names=["canonicalRecordJSON","sameSyncValue","mergeEpisodeSetChanges","mergeEpisodeHistory","mergeRecordChanges","toMillis","toLocalInput","storedDateFromInput","storedReleaseInput","storedReleaseTimeConfirmed","episodeReleaseTimestamp","positiveEpisodeMap","isEpisodeTrackable","releasedEpisodeMap","normalizeWatchedEpisodeMap","progressWatchedEpisodeMap","highestWatchedEpisode","migratePlannedStatuses","knownSeasonTotal","isWeakFilmRecord"];
  vm.runInContext(names.map(name=>extractFunction(html,name)).join("\n")+"\n"+extractFunction(html,"submitMediaForm"),app);
  $("title").value="Example";$("type").value="Series";$("status").value="Planned";
  app.applySeasonDataResult(schedule);
  await app.submitMediaForm({preventDefault(){}});
  assert.equal(app.mediaItems[0].watchedSeasons,0);
  assert.deepEqual(JSON.parse(JSON.stringify(app.mediaItems[0].watchedEpisodes)),{});
  $("item-id").value="new-show";$("cur-season").value="2";app.refreshEpisodeOptions(0);$("cur-ep").value="4";
  await app.submitMediaForm({preventDefault(){}});
  assert.equal(app.mediaItems[0].curSeason,2);assert.equal(app.mediaItems[0].curEp,4);
  assert.deepEqual(JSON.parse(JSON.stringify(app.mediaItems[0].watchedEpisodes)),{2:[1,2,3,4]});
});

test("Only Planned to Watched completes a non-airing show, preserving sparse episode numbers",async()=>{
  const finished={...schedule,highest:2,latestAired:2,completedSeasons:2,currentEpisode:3,
    episodeCounts:{1:2,2:3},airedEpisodeCounts:{1:2,2:3},releasedEpisodes:{1:[1,2],2:[1,3]}};
  for(const [from,to,extra,complete] of [
    ["Planned","Watched",{},true],
    ["Planned","Watched",{scheduledEpisodeReleases:[{season:3,number:1,raw:"2099-01-01"}]},true],
    ["Watching","Watched",{},false],
    ["Planned","Watching",{},false],
    ["Watched","Watched",{},false],
    ["Planned","Watched",{airingSeason:2},false],
    ["Planned","Watched",{scheduledEpisodeReleases:[{season:2,number:4,raw:"2099-01-01"}]},false]
  ]){
    const {app,$}=harness();
    const previous={id:"show",title:"Example",type:"Series",status:from,watchedEpisodes:{1:[2]},...extra};
    Object.assign(app,{currentUser:{id:"test"},editorApplyRevision:0,mediaForm:{querySelectorAll:()=>[]},saveBtn:{},mediaItems:[previous],
      nowISO:()=>"2026-09-08T12:00:00Z",localISODate:()=>"2026-09-08",freshEditorVerification:()=>finished,
      findTrackedDuplicate:()=>null,sameRecordWithoutUpdateTime:()=>false,render(){},closeEditor(){},
      showAppToast(){},persistLibrary:async()=>{},alert:message=>assert.fail(message)});
    const names=["mergeEpisodeSetChanges","toMillis","toLocalInput","storedDateFromInput","storedReleaseInput","storedReleaseTimeConfirmed","episodeReleaseTimestamp","positiveEpisodeMap","isEpisodeTrackable","releasedEpisodeMap","normalizeWatchedEpisodeMap","progressWatchedEpisodeMap","highestWatchedEpisode","migratePlannedStatuses","knownSeasonTotal","completePlannedShow","submitMediaForm"];
    vm.runInContext(names.map(name=>extractFunction(html,name)).join("\n"),app);
    $("item-id").value="show";$("title").value="Example";$("type").value="Series";$("status").value=to;
    app.applySeasonDataResult(finished);
    $("airing-season").value=extra.airingSeason||"";
    await app.submitMediaForm({preventDefault(){}});
    const saved=app.mediaItems[0];
    assert.equal(saved.status,to);
    assert.deepEqual(JSON.parse(JSON.stringify(saved.watchedEpisodes)),complete?finished.releasedEpisodes:{1:[2]});
    if(complete)assert.deepEqual([saved.watchedSeasons,saved.curSeason,saved.curEp],[2,2,3]);
  }
});
