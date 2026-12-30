import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

test('Each deployed script and stylesheet uses the current commit URL',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watchlog-build-'));
  try{
    const styles=["assets/css/app.css","assets/css/dashboard.css","assets/css/discovery.css","library-gallery.css","assets/css/experience.css"];
    const styleTags=styles.map(file=>'<link rel="stylesheet" href="'+file+'">').join('\n');
    fs.mkdirSync(path.join(dir,'assets/css'),{recursive:true});
    for(const file of styles)fs.copyFileSync(new URL('../'+file,import.meta.url),path.join(dir,file));
    const original=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8')
      .replace(/<script type="application\/json" id="watchlog-build">[\s\S]*?<\/script>/,'<script defer src="build-info.js"></script>')
      .replace(/<link rel="stylesheet" href="assets\/css\/app-bundle\.css[^"]*">/,styleTags)
      .replace(/<script defer src="assets\/js\/library-runtime\.js(?:\?[^"]*)?"><\/script>/,['sync','library','catalogue'].map(name=>'<script defer src="assets/js/'+name+'.js"></script>').join('\n'));
    fs.mkdirSync(path.join(dir,'assets/js'),{recursive:true});
    for(const name of ['sync','library','catalogue']){
      fs.copyFileSync(new URL('../assets/js/'+name+'.js',import.meta.url),path.join(dir,'assets/js',name+'.js'));
    }
    const html=original+'\n<script src="https://example.test/external.js?v=1"></script>';
    fs.writeFileSync(path.join(dir,'index.html'),html);
    fs.writeFileSync(path.join(dir,'release-notes.json'),'{}');
    fs.copyFileSync(new URL('../scripts/build-info.mjs',import.meta.url),path.join(dir,'build-info.mjs'));
    fs.copyFileSync(new URL('../scripts/whats-new.mjs',import.meta.url),path.join(dir,'whats-new.mjs'));
    fs.writeFileSync(path.join(dir,'whats-new.json'),'[]');
    const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
    git('init');git('add','.');
    git('-c','user.name=Test','-c','user.email=test@example.test','commit','-m','First build');
    const run=()=>{
      fs.writeFileSync(path.join(dir,'index.html'),html);
      execFileSync(process.execPath,['build-info.mjs'],{cwd:dir});
      const built=fs.readFileSync(path.join(dir,'index.html'),'utf8'),sha=git('rev-parse','HEAD');
      const assets=[...built.matchAll(/(?:src|href)="([^"?]+\.(?:js|css))\?v=([^"#]+)"/g)].filter(m=>!m[1].startsWith('https:'));
      const build=JSON.parse(fs.readFileSync(path.join(dir,'build-info.js'),'utf8').slice('window.WATCHLOG_BUILD='.length).trim().replace(/;$/,''));
      assert.ok(built.includes('<span id="quick-build" class="quick-status-chip">v'+(build.runNumber||build.releaseNumber)+':'+sha.slice(0,7)+'</span>'));
      assert.equal(assets.length,17);
      assert.match(built,/script-src 'self';/);
      assert.doesNotMatch(built,/\son(?:click|change|submit|error|load|toggle|keydown)\s*=/i);
      assert.deepEqual(assets.filter(asset=>asset[1].endsWith('.css')).map(asset=>asset[1]),['assets/css/app-bundle.css']);
      assert.equal(fs.readFileSync(path.join(dir,'assets/css/app-bundle.css'),'utf8'),styles.map(file=>fs.readFileSync(path.join(dir,file),'utf8')).join('\n'));
      const manifest=JSON.parse(fs.readFileSync(path.join(dir,'asset-manifest.json'),'utf8'));
      assert.deepEqual(manifest.assets.filter(file=>file.includes('.css')),['assets/css/app-bundle.css?v='+sha]);
      const embedded=built.match(/<script type="application\/json" id="watchlog-build">([\s\S]*?)<\/script>/);
      assert.deepEqual(JSON.parse(embedded[1]),build);
      assert.doesNotMatch(built,/<script>window\.WATCHLOG_BUILD/);
      assert.equal(assets.filter(m=>m[1]==='assets/js/library-runtime.js').length,1);
      const runtime=fs.readFileSync(path.join(dir,'assets/js/library-runtime.js'),'utf8');
      for(const fn of ['migratePlannedStatuses','cleanLibraryRecords','persistLibrary','render'])assert.ok(runtime.includes('function '+fn+'('));
      assert.ok(JSON.parse(fs.readFileSync(path.join(dir,'asset-manifest.json'),'utf8')).assets.includes('assets/js/library-runtime.js?v='+sha));
      for(const asset of assets)assert.equal(asset[2],sha,asset[1]);
      assert.ok(built.includes(`"sha":"${sha}"`));
      assert.ok(built.includes('https://example.test/external.js?v=1'));
      assert.ok(!built.includes('<script src="build-info.js'));
      return assets[0][0];
    };
    const first=run();
    const firstSha=git('rev-parse','HEAD');
    fs.writeFileSync(path.join(dir,'release-notes.json'),JSON.stringify({
      __current:{title:'Unrelated stale task',changes:['Old unrelated changes']},
      [firstSha]:{title:'First build notes',changes:['First commit only'],commit:'wrong-sha',number:999,date:'1900-01-01'}
    }));
    git('-c','user.name=Test','-c','user.email=test@example.test','commit','--allow-empty','-m','Second build');
    assert.notEqual(run(),first);
    const metadata=JSON.parse(fs.readFileSync(path.join(dir,'build-info.js'),'utf8').slice('window.WATCHLOG_BUILD='.length).trim().replace(/;$/,''));
    assert.equal(metadata.commits[0].title,'Second build');
    assert.deepEqual(metadata.commits[0].changes,['Second build']);
    const older=metadata.commits.find(entry=>entry.commit===firstSha);
    assert.equal(older.title,'First build');
    assert.deepEqual(older.changes,['First commit only']);
    assert.notEqual(older.number,999);assert.notEqual(older.date,'1900-01-01');
    const noteId='c'.repeat(40),notes=JSON.parse(fs.readFileSync(path.join(dir,'release-notes.json'),'utf8'));
    notes[noteId]={changes:['One consolidated change']};
    fs.writeFileSync(path.join(dir,'release-notes.json'),JSON.stringify(notes));
    git('-c','user.name=Test','-c','user.email=test@example.test','commit','--allow-empty','-m','Third build','-m','Release-Notes: '+noteId);
    run();
    const third=JSON.parse(fs.readFileSync(path.join(dir,'build-info.js'),'utf8').slice('window.WATCHLOG_BUILD='.length).trim().replace(/;$/,''));
    assert.equal(third.commits[0].commit,git('rev-parse','HEAD'));
    assert.deepEqual(third.commits[0].changes,['One consolidated change']);
    assert.deepEqual(third.commits[1].changes,['Second build']);
    // A Cloudflare checkout can lack the deployed history. Store prior verified
    // Pages results in the build, without misattributing unrelated workflows.
    const remoteSha='b'.repeat(40),head=git('rev-parse','HEAD');
    const makeRun=(sha,n,workflow)=>({head_sha:sha,head_branch:'main',path:workflow,run_number:n,run_attempt:1,id:n,conclusion:'success',created_at:'2026-12-29T00:00:00Z',head_commit:{message:'Older verified release'}});
    const rows=[makeRun(head,806,'.github/workflows/pages.yml'),makeRun(remoteSha,775,'.github/workflows/pages.yml'),makeRun('d'.repeat(40),999,'.github/workflows/browser.yml')];
    rows[1].head_commit.message+='\n\nWhats-New: Browse the weekly schedule.';
    const setup='globalThis.fetch=async()=>({ok:true,json:async()=>({workflow_runs:'+JSON.stringify(rows)+'})});';
    fs.writeFileSync(path.join(dir,'index.html'),html);
    execFileSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(setup),'build-info.mjs'],{cwd:dir,env:{...process.env,CF_PAGES:'1'}});
    const cloudflare=JSON.parse(fs.readFileSync(path.join(dir,'build-info.js'),'utf8').slice('window.WATCHLOG_BUILD='.length).trim().replace(/;$/,''));
    assert.equal(cloudflare.whatsNew.length,2);
    assert.ok(cloudflare.whatsNew.some(entry=>entry.number===775&&entry.changes.includes('Browse the weekly schedule.')));
    const feed=JSON.parse(fs.readFileSync(path.join(dir,'assets/whats-new.json'),'utf8'));
    assert.deepEqual(feed,cloudflare.whatsNew);
    assert.deepEqual(feed.map(entry=>entry.number),[806,775]);
    assert.equal(cloudflare.sha,head);assert.equal(cloudflare.runNumber,806);
    assert.equal(cloudflare.commits.find(entry=>entry.commit===remoteSha).workflowRunNumber,775);
    assert.equal(cloudflare.commits.find(entry=>entry.commit===remoteSha).status,'success');
    assert.equal(cloudflare.commits.some(entry=>entry.commit==='d'.repeat(40)),false);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
