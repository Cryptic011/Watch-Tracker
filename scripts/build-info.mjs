import {publicHistory,publicChanges,publicEntry} from './whats-new.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const rows=execFileSync('git',['log','--topo-order','--format=%H%x09%cs%x09%s%x09%(trailers:key=Release-Notes,valueonly,separator=%x2C)%x09%(trailers:key=Whats-New,valueonly,separator=%x20)'],{encoding:'utf8'}).trim().split('\n');
const archive=JSON.parse(readFileSync('whats-new.json','utf8'));
const publicNotes=new Map();
const notes=JSON.parse(readFileSync('release-notes.json','utf8'));
// Release notes belong to an exact commit, never whichever commit is newest.
// Identity and chronology always come from Git, even for curated notes.
const commits=rows.map((row,index)=>{const [commit,date,title,noteId,publicNote]=row.split('\t');if(publicNote)publicNotes.set(commit,publicNote);const note=notes[commit]||(/^[a-f0-9]{40}$/.test(noteId||'')?notes[noteId]:null);return {number:rows.length-index+7,commit,date,title,changes:Array.isArray(note?.changes)&&note.changes.length?note.changes:[title]};});
const releaseNumber=commits.length+7;
const repository=process.env.GITHUB_REPOSITORY||'Cryptic011/Watch-Tracker';
let runNumber=Number(process.env.GITHUB_RUN_NUMBER)||null;
let runAttempt=Number(process.env.GITHUB_RUN_ATTEMPT)||1;
const cloudflareBuild=process.env.CF_PAGES==='1';
const checkoutCount=commits.length;
let workflowRuns=[];
if(cloudflareBuild||(process.env.GITHUB_ACTIONS==='true'&&commits[0]?.commit===process.env.GITHUB_SHA)){
  try{
    for(let page=1;page<=100;page++){
      const headers={Accept:'application/vnd.github+json'};
      if(process.env.GH_TOKEN)headers.Authorization='Bearer '+process.env.GH_TOKEN;
      const response=await fetch('https://api.github.com/repos/'+repository+'/actions/workflows/pages.yml/runs?per_page=100&page='+page,{headers,signal:AbortSignal.timeout(10000)});
      if(!response.ok)break;
      const rows=(await response.json()).workflow_runs||[];
      workflowRuns.push(...rows.filter(run=>run.head_branch==='main'&&run.path==='.github/workflows/pages.yml'&&/^[a-f0-9]{40}$/i.test(run.head_sha||'')));
      if(rows.length<100)break;
    }
  }catch(error){console.warn('Using embedded workflow run metadata for this build.');}
}
// Cloudflare may only have the newest commit in its shallow checkout. Package
// verified historical runs too, so the Admin changelog is useful even offline.
for(const run of workflowRuns){
  const note=String(run.head_commit?.message||'').match(/^Whats-New:[ \t]*(.+)$/im);
  if(note&&!publicNotes.has(run.head_sha))publicNotes.set(run.head_sha,note[1]);
}
if(cloudflareBuild){
  const published=new Set(commits.map(entry=>entry.commit));
  for(const run of workflowRuns){
    if(published.has(run.head_sha))continue;
    const title=String(run.head_commit?.message||run.display_title||'Repository change').split(/\r?\n/)[0].trim()||'Repository change';
    const note=notes[run.head_sha],date=String(run.head_commit?.timestamp||run.created_at||'').slice(0,10);
    commits.push({commit:run.head_sha,date,title,changes:Array.isArray(note?.changes)&&note.changes.length?note.changes:[title]});
    published.add(run.head_sha);
  }
  const current=workflowRuns.filter(run=>run.head_sha===commits[0].commit).sort((a,b)=>b.run_number-a.run_number||b.run_attempt-a.run_attempt)[0];
  if(current){runNumber=current.run_number;runAttempt=current.run_attempt;}
}
for(const entry of commits){
  const runs=workflowRuns.filter(run=>run.head_sha===entry.commit).map(run=>({workflowRunNumber:run.run_number,workflowRunAttempt:run.run_attempt,workflowRunId:run.id,pushedAt:run.created_at,manual:run.event==="workflow_dispatch",status:run.conclusion||run.status})).sort((a,b)=>b.workflowRunNumber-a.workflowRunNumber||b.workflowRunAttempt-a.workflowRunAttempt);
  if(entry===commits[0]&&runNumber&&!runs.length)runs.push({workflowRunNumber:runNumber,workflowRunAttempt:runAttempt,workflowRunId:Number(process.env.GITHUB_RUN_ID)||null,status:'in_progress'});
  if(runs.length){entry.workflowRuns=runs;entry.workflowRunNumber=runs[0].workflowRunNumber;entry.status=runs[0].status;}
}
if(Number.isInteger(releaseNumber)&&commits[0])commits[0].number=releaseNumber;
const ukCinema=process.env.GITHUB_ACTIONS==='true'&&existsSync('scripts/uk-cinema.mjs')
  ?await (await import('./uk-cinema.mjs')).ukCinemaSchedule():[];
const whatsNew=publicHistory(archive,commits,publicNotes);
// Only a published GitHub Pages artifact can confirm its own run. Other
// hosts display the verified archive and sync with this public file on open.
if(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_SHA===commits[0]?.commit&&runNumber){
  const current=commits[0];
  if(!whatsNew.some(entry=>entry.number===runNumber)){
    const run=current.workflowRuns?.find(item=>item.workflowRunNumber===runNumber);
    const pushedAt=run?.pushedAt||execFileSync('git',['log','-1','--format=%cI'],{encoding:'utf8'}).trim();
    whatsNew.push(publicEntry(runNumber,current.date,publicChanges(current,publicNotes),pushedAt,run?.manual||process.env.GITHUB_EVENT_NAME==='workflow_dispatch'));
    whatsNew.sort((a,b)=>b.number-a.number);
  }
}
writeFileSync('assets/whats-new.json',JSON.stringify(whatsNew));
const metadata=JSON.stringify({whatsNew,ukCinema,count:checkoutCount,releaseNumber,runNumber,runAttempt,repository,sha:commits[0].commit,commits,releaseNotes:notes}).replaceAll('<','\\u003c');
writeFileSync('build-info.js','window.WATCHLOG_BUILD='+metadata+';\n');
// Embed metadata so the page and changelog cannot cache different revisions.
let html=readFileSync('index.html','utf8');
// Keep the cascade identical to the unbuilt development page.
const styles=['assets/css/app.css','assets/css/dashboard.css','assets/css/discovery.css','library-gallery.css','assets/css/experience.css'];
const links=[...html.matchAll(/<link rel="stylesheet" href="([^"?]+)(?:\?[^"]*)?">/g)]
  .filter(link=>!link[1].includes('://'));
if(links.length!==styles.length||links.some((link,i)=>link[1]!==styles[i])){
  throw Error('Local stylesheet order changed. Update the Pages bundle list.');
}
const css=styles.map(path=>readFileSync(path,'utf8')).join('\n');
writeFileSync('assets/css/app-bundle.css',css);
for(const [index,link] of links.entries()){
  html=html.replace(link[0],index===0?'<link rel="stylesheet" href="assets/css/app-bundle.css">':'');
}
// Sync calls the library migration and identity helpers on every write.
// Ship them as one deferred classic script so a missing request cannot
// leave persistence running without its dependencies.
const units=['sync','library','catalogue'];
const tags=units.map(name=>[...html.matchAll(/<script defer src="assets\/js\/([\w-]+)\.js(?:\?[^"]*)?"><\/script>/g)].find(match=>match[1]===name));
if(tags.some(tag=>!tag))throw Error('Missing library runtime source');
const block=html.slice(tags[0].index,tags[2].index+tags[2][0].length);
if(block.replace(/\s+/g,'')!==tags.map(tag=>tag[0]).join('').replace(/\s+/g,''))throw Error('Library script order changed');
const runtime=units.map(name=>readFileSync('assets/js/'+name+'.js','utf8')).join('\n;\n');
if(!runtime.includes('function migratePlannedStatuses('))throw Error('Library migration missing');
writeFileSync('assets/js/library-runtime.js',runtime);
html=html.replace(block,'<script defer src="assets/js/library-runtime.js"></script>');
// Stamp the loaded HTML so the version remains readable even if startup fails.
const badge='v'+(runNumber||releaseNumber)+':'+commits[0].commit.slice(0,7);
html=html.replace(/(<span id="quick-build" class="quick-status-chip">)[^<]*<\/span>/,(_,open)=>open+badge+'</span>');
const marker='<script defer src="build-info.js"></script>';
if(!html.includes(marker))throw new Error('Build metadata script marker missing');
// Each deployment must request its own scripts/styles, including files whose
// hand-written query version was not changed. Keep external URLs untouched.
const versionedHtml=html.replace(/\b(src|href)="([^"?#]+\.(?:js|css))(?:\?[^"#]*)?"/g,(attribute,name,path)=>
  /^(?:[a-z]+:|\/\/)/i.test(path)?attribute:`${name}="${path}?v=${commits[0].commit}"`);
writeFileSync('index.html',versionedHtml.replace(`<script defer src="build-info.js?v=${commits[0].commit}"></script>`,()=>'<script type="application/json" id="watchlog-build">'+metadata+'</script>'));

const builtHtml=readFileSync('index.html','utf8');
const shellAssets=['index.html',...new Set([...builtHtml.matchAll(/\b(?:src|href)="([^"#]+\.(?:js|css|png|svg|webmanifest)(?:\?[^"#]*)?)"/g)].map(match=>match[1]).filter(path=>! /^(?:[a-z]+:|\/\/)/i.test(path)&&!path.startsWith('build-info.js')))];
writeFileSync('asset-manifest.json',JSON.stringify({version:commits[0].commit,assets:shellAssets}));
if(existsSync('sw.js'))writeFileSync('sw.js',readFileSync('sw.js','utf8').replace('__WATCHLOG_BUILD__',commits[0].commit));
