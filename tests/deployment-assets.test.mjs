import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

test('Each deployed script and stylesheet uses the current commit URL',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watchlog-build-'));
  try{
    const original=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8')
      .replace(/<script>window\.WATCHLOG_BUILD=[\s\S]*?<\/script>/,'<script defer src="build-info.js"></script>')
      .replace(/<script defer src="assets\/js\/library-runtime\.js(?:\?[^"]*)?"><\/script>/,['sync','library','catalogue'].map(name=>'<script defer src="assets/js/'+name+'.js"></script>').join('\n'));
    fs.mkdirSync(path.join(dir,'assets/js'),{recursive:true});
    for(const name of ['sync','library','catalogue']){
      fs.copyFileSync(new URL('../assets/js/'+name+'.js',import.meta.url),path.join(dir,'assets/js',name+'.js'));
    }
    const html=original+'\n<script src="https://example.test/external.js?v=1"></script>';
    fs.writeFileSync(path.join(dir,'index.html'),html);
    fs.writeFileSync(path.join(dir,'release-notes.json'),'{}');
    fs.copyFileSync(new URL('../scripts/build-info.mjs',import.meta.url),path.join(dir,'build-info.mjs'));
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
      assert.equal(assets.length,21);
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
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
