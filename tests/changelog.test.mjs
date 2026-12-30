import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('Workflow refresh joins deployment results by exact commit without replacing task notes',async()=>{
  const source=fs.readFileSync(new URL('../assets/js/app-core.js',import.meta.url),'utf8');
  const code=source.slice(source.indexOf('  let pushStatusesInFlight=null;'),source.indexOf('  adminChangelogButton.addEventListener'));
  const entries=[{commit:'a'.repeat(40),title:'Safari notification connection',changes:['Start subscription from the tap']},{commit:'b'.repeat(40),title:'Series navigation',changes:['Keep episode headings pinned']}];
  const run=(sha,number,path,conclusion)=>({head_sha:sha,head_branch:'main',run_number:number,run_attempt:1,id:number,path,conclusion,created_at:'2026-10-25T02:00:00Z',head_commit:{message:'Remote run title'}});
  const c=vm.createContext({AbortSignal,currentBuild:{commits:entries},APP_CHANGELOG_FULL:entries,statusBySha:new Map(),renderChangelogEntries(){},fetch:async url=>{assert.match(url,/workflows\/pages\.yml\/runs\?branch=main/);return {ok:true,json:async()=>({workflow_runs:[run(entries[0].commit,999,'.github/workflows/browser.yml','failure'),run(entries[0].commit,395,'.github/workflows/pages.yml','success'),run(entries[1].commit,394,'.github/workflows/pages.yml','failure')]})};}});
  vm.runInContext(code+'\nthis.load=loadPushStatuses;',c);await c.load();
  const actual=JSON.parse(JSON.stringify(c.APP_CHANGELOG_FULL));
  assert.equal(actual[0].workflowRunNumber,395);
  assert.equal(actual[0].workflowRuns.length,1);
  assert.equal(actual[0].status,'success');assert.equal(actual[1].status,'failure');
  for(let i=0;i<entries.length;i++){assert.equal(actual[i].title,entries[i].title);assert.deepEqual(actual[i].changes,entries[i].changes);}
});

test('Curated release notes use commit hashes or explicit release-note trailer identifiers',()=>{
  const notes=JSON.parse(fs.readFileSync(new URL('../release-notes.json',import.meta.url),'utf8'));
  for(const sha of Object.keys(notes))assert.match(sha,/^[a-f0-9]{40}$/);
});

test('A partial deploy history refresh keeps older packaged runs and release notes',async()=>{
 const source=fs.readFileSync(new URL('../assets/js/app-core.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('  let pushStatusesInFlight=null;'),source.indexOf('  adminChangelogButton.addEventListener'));
 const older={workflowRunNumber:375,workflowRunAttempt:1,workflowRunId:4,status:'failure'};
 const entries=[
  {commit:'a',workflowRuns:[older],workflowRunNumber:375,changes:['one']},
  {commit:'b',workflowRuns:[{...older,workflowRunNumber:374}],workflowRunNumber:374,changes:['two']},
 ];
 const context=vm.createContext({AbortSignal,currentBuild:{commits:entries},APP_CHANGELOG_FULL:entries,statusBySha:new Map(),renderChangelogEntries(){},
  fetch:async()=>({ok:true,json:async()=>({workflow_runs:[{head_sha:'a',head_branch:'main',path:'.github/workflows/pages.yml',run_number:375,run_attempt:2,id:4,conclusion:'success'}]})})});
 vm.runInContext(code+'\nthis.load=loadPushStatuses;',context);
 await context.load();
 assert.deepEqual(Array.from(context.APP_CHANGELOG_FULL[0].workflowRuns,run=>run.workflowRunAttempt),[2,1]);
 assert.equal(context.APP_CHANGELOG_FULL[0].status,'success');
 assert.equal(context.APP_CHANGELOG_FULL[1],entries[1]);
});


test('Public notes are curated separately from the technical Admin history',()=>{
 const source=fs.readFileSync(new URL('../assets/js/app-core.js',import.meta.url),'utf8');
 const c={notes:JSON.parse(fs.readFileSync(new URL('../whats-new.json',import.meta.url),'utf8'))};
 assert.ok(c.notes.length);
 for(const entry of c.notes){assert.match(entry.date,/^\d{4}-\d{2}-\d{2}$/);assert.ok(entry.number&&entry.changes.length);for(const change of entry.changes)assert.doesNotMatch(change,/workflow run|commit|[a-f0-9]{7,}/i);}
 assert.ok(c.notes.some(entry=>entry.changes.some(change=>change.includes('Cloudflare'))));
 assert.match(source,/adminChangelogButton.addEventListener\('click',\(\)=>\{\s*if\(!canOpenAdminChangelog\(\)\)return/);
 assert.match(source,/whatsNewButton.setAttribute\("aria-controls","whats-new-dialog"\)/);
});


test('Shallow Cloudflare history recovers verified older pushes, preserves notes and cached runs',async()=>{
 const source=fs.readFileSync(new URL('../assets/js/app-core.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('  let pushStatusesInFlight=null;'),source.indexOf('  adminChangelogButton.addEventListener'));
 const latest='a'.repeat(40),older='b'.repeat(40),ignored='c'.repeat(40),failed='d'.repeat(40);
 const entry={commit:latest,date:'2026-12-30',title:'Newest build',changes:['Keep my local notes']};
 const run=(sha,n,path,conclusion,branch='main')=>({head_sha:sha,head_branch:branch,path,run_number:n,run_attempt:1,id:n,conclusion,created_at:'2026-12-29T00:00:00Z',head_commit:{message:'Actual title\nBody',timestamp:'2026-12-29T00:00:00Z'}});
 let rows=[run(latest,806,'.github/workflows/pages.yml','success'),run(older,775,'.github/workflows/pages.yml','success'),run(failed,774,'.github/workflows/pages.yml','failure'),run(ignored,777,'.github/workflows/browser.yml','success'),run('e'.repeat(40),776,'.github/workflows/pages.yml','success','feature')];
 const c=vm.createContext({AbortSignal,currentBuild:{sha:latest,commits:[entry],releaseNotes:{[older]:{changes:['Curated older note']}}},APP_CHANGELOG_FULL:[entry],statusBySha:new Map(),renderChangelogEntries(){},fetch:async()=>({ok:true,json:async()=>({workflow_runs:rows})})});
 vm.runInContext(code+'\nthis.load=loadPushStatuses;this.expire=()=>pushStatusesLoadedAt=0;',c);await c.load();
 let result=JSON.parse(JSON.stringify(c.APP_CHANGELOG_FULL));
 assert.deepEqual(result.map(x=>[x.commit,x.workflowRunNumber,x.status]),[[latest,806,'success'],[older,775,'success'],[failed,774,'failure']]);
 assert.deepEqual(result[0].changes,entry.changes);assert.deepEqual(result[1].changes,['Curated older note']);assert.equal(result[1].title,'Actual title');
 rows=[run(latest,807,'.github/workflows/pages.yml','success')];c.expire();await c.load();
 result=JSON.parse(JSON.stringify(c.APP_CHANGELOG_FULL));assert.equal(result.length,3);assert.equal(result[0].workflowRunNumber,807);assert.equal(result[1].workflowRunNumber,775);
});

import {publicHistory,publicEntry} from '../scripts/whats-new.mjs';

test('What’s New preserves the verified archive through shallow builds and API outages',()=>{
 const archive=JSON.parse(fs.readFileSync(new URL('../whats-new.json',import.meta.url),'utf8'));
 const history=publicHistory(archive,[],new Map());
 const runs=archive.map(item=>item.number);
 assert.equal(new Set(runs).size,runs.length);
 assert.equal(runs.filter(n=>n<=808).length,366);
 assert.equal(history.at(-1).date,'2026-08-28');
 assert.equal(history.length,runs.length);
 assert.deepEqual(history.map(item=>item.number),[...runs].sort((a,b)=>b-a));
 assert.ok(!JSON.stringify(history).includes('commit'));
 assert.match(history.find(item=>item.number===806).changes.join(' '),/four-digit Admin PIN/);
 assert.match(history.find(item=>item.number===807).changes.join(' '),/detailed changelog/);
});

test('Separate pushes on one date keep their own text, number and order, even with retries',()=>{
 const row=(commit,number,status,title='Fix Calendar scrolling')=>({commit,title,date:'2027-01-02',workflowRuns:[{workflowRunNumber:number,status}]});
 const prior=row('prior',900,'success');
 prior.workflowRuns.push({workflowRunNumber:900,status:'failure'});
 const history=publicHistory([{date:'2026-12-30',commit:'archived',number:807,changes:['Earlier entry.']}],[
  row('current',901,'in_progress'),row('next',899,'success'),prior,row('again',900,'success'),
  row('failed',898,'failure'),row('cancelled',897,'cancelled'),row('archived',807,'success'),row('other',896,'success')
 ],new Map([['prior','Choose a platform.'],['next','Choose a platform.'],['other','commit deadbeef']]));
 assert.deepEqual(history.map(item=>item.number),[900,899,896,807]);
 assert.deepEqual(history.map(item=>item.changes[0]),['Choose a platform.','Choose a platform.','Fixed Calendar scrolling.','Earlier entry.']);
 assert.throws(()=>publicHistory([{number:807,commit:'x'}],[row('wrong',807,'success')],new Map()),/Mismatched/);
});

test('UK release dates follow the push timestamp through summer time, midnight and retries',()=>{
 const entries=JSON.parse(fs.readFileSync(new URL('../whats-new.json',import.meta.url),'utf8'));
 for(const row of entries){
  assert.ok(row.pushedAt);
  assert.equal(publicEntry(row.number,'',row.changes,row.pushedAt).date,row.date);
 }
 const run={workflowRunNumber:888,status:'success',pushedAt:'2026-10-23T23:56:23Z'};
 const row={commit:'x',date:'2026-10-21',title:'Fix release dates',workflowRuns:[run]};
 const [entry]=publicHistory([],[row],new Map());
 assert.equal(entry.date,'2026-10-24');
 assert.equal(entry.pushedAt,run.pushedAt);
 assert.equal(publicEntry(1,'',[],'2026-12-29T23:56:00Z').date,'2026-12-29');
 assert.equal(entries.find(e=>e.number===335).date,'2026-10-24');
 assert.equal(entries.find(e=>e.number===662).manual,true);
});

test('An incomplete or outdated feed cannot erase UK times or falsely report a full sync',()=>{
 const source=fs.readFileSync(new URL('../assets/js/app-core.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('  const publicUpdates='),source.indexOf('  function renderPublicUpdates('));
 const context=vm.createContext({});
 vm.runInContext(code+'\nthis.entries=publicUpdates;',context);
 const row=(number,changes)=>({number,date:'2026-10-24',pushedAt:'2026-10-23T23:56:13Z',changes});
 const one=row(335,['First.']),two=row(336,['Second.']);
 const merge=items=>context.mergePublicUpdates(items,true);
 assert.equal(merge([one,two]).complete,true);
 assert.equal(merge([two]).complete,false);
 assert.equal(merge([one,two]).changed,false);
 assert.equal(merge([{...one,date:'2026-10-23',pushedAt:null},two]).complete,false);
 assert.equal(context.entries.get(335).date,'2026-10-24');
 assert.equal(merge([row(337,['Third.']),{...two,date:'2026-02-30'}]),null);
 assert.equal(merge([one,one]),null);
 assert.equal(context.entries.size,2);
 assert.equal(merge([row(335,['Correction.']),two]).changed,true);
 assert.equal(context.entries.get(335).changes[0],'Correction.');
});

test('Offline reopening preserves corrections from a newer verified publication feed',()=>{
 const source=fs.readFileSync(new URL('../assets/js/app-core.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('  const publicUpdates='),source.indexOf('  function renderPublicUpdates('));
 const row=(number,changes,date='2026-10-24')=>({number,date,changes});
 const run=(embedded,cached)=>{
  const c=vm.createContext({embedded,cached});
  vm.runInContext(code+'\nrestorePublicUpdates(embedded,cached);this.entries=publicUpdates;',c);
  return c.entries;
 };
 const old=[row(335,['Old description.'],'2026-10-23')],corrected=[row(335,['Accurate description.']),row(336,['New update.'])];
 assert.equal(run(old,corrected).get(335).date,'2026-10-24');
 assert.equal(run(old,corrected).get(335).changes[0],'Accurate description.');
 assert.equal(run(corrected,old).get(335).changes[0],'Accurate description.');
 assert.equal(run(old,[{number:999,date:'invalid',changes:['Bad.']}]).size,1);
});
