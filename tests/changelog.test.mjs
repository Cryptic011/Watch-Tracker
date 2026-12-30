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
 for(const entry of c.notes){assert.match(entry.date,/^\d{4}-\d{2}-\d{2}$/);assert.ok(entry.title&&entry.changes.length);for(const change of entry.changes)assert.doesNotMatch(change,/workflow run|commit|[a-f0-9]{7,}/i);}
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

import {publicHistory} from '../scripts/whats-new.mjs';

test('What’s New preserves the verified archive through shallow builds and API outages',()=>{
 const archive=JSON.parse(fs.readFileSync(new URL('../whats-new.json',import.meta.url),'utf8'));
 const history=publicHistory(archive,[],new Map());
 const runs=archive.flatMap(day=>day.runs);
 assert.equal(new Set(runs).size,runs.length);
 assert.equal(runs.filter(n=>n<=807).length,365);
 assert.equal(history.days.at(-1).date,'2026-08-28');
 assert.equal(history.days.reduce((sum,day)=>sum+day.count,0),runs.length);
 assert.deepEqual(history.days.map(d=>d.date),[...new Set(archive.map(d=>d.date))].sort().reverse());
 assert.ok(!JSON.stringify(history).includes('workflowRun'));
});

test('Only successful releases contribute, and retries and matching notes are grouped once',()=>{
 const row=(commit,number,status,title='Internal workflow fix')=>({commit,title,date:'2027-01-02',workflowRuns:[{workflowRunNumber:number,status}]});
 const current=row('current',901,'in_progress');
 const prior=row('prior',900,'success');
 prior.workflowRuns.push({workflowRunNumber:900,status:'failure'});
 const history=publicHistory([{date:'2026-12-30',title:'Earlier',runs:[807],changes:['Earlier entry.']}],[
  current,prior,row('again',900,'success'),row('next',899,'success'),row('failed',898,'failure'),row('cancelled',897,'cancelled'),
  row('archived',807,'success'),row('other',896,'success','Restore Calendar clock')
 ],new Map([['current','Find updates by month.'],['prior','Choose a platform.'],['next','Choose a platform.'],['other','commit deadbeef']]));
 assert.deepEqual(history.pending,{date:'2027-01-02',change:'Find updates by month.'});
 assert.equal(history.days.length,2);
 assert.equal(history.days[0].count,3);
 assert.deepEqual(history.days[0].changes,['Choose a platform.','Updated how upcoming releases appear in Calendar.']);
 assert.equal(history.days[1].count,1);
 assert.doesNotMatch(JSON.stringify(history),/workflow|deadbeef|cancelled|failed/i);
});
