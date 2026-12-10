import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const root=process.cwd();
const migrationDir=path.join(root,'supabase','migrations');
const ledger=JSON.parse(fs.readFileSync(path.join(migrationDir,'ledger.json'),'utf8'));

test('all applied Supabase migrations are present and byte-for-byte ledger-verified',()=>{
 const actual=fs.readdirSync(migrationDir).filter(name=>name.endsWith('.sql')).sort();
 const applied=new Map(ledger.entries.map(entry=>[path.basename(entry.path),entry]));
 const latestApplied=Math.max(...ledger.entries.map(entry=>Number(path.basename(entry.path).slice(0,14))));
 assert.equal(ledger.entries.length,20);
 const versions=new Set();
 for(const filename of actual){
  assert.match(filename,/^\d{14}_.+\.sql$/);
  const version=Number(filename.slice(0,14));
  assert.equal(versions.has(version),false,`duplicate migration version ${version}`);
  versions.add(version);
  const entry=applied.get(filename);
  if(!entry){
   assert.ok(version>latestApplied,`${filename} is not in the applied production ledger and cannot be inserted into migration history`);
   continue;
  }
  const bytes=fs.readFileSync(path.join(migrationDir,filename));
  const hash=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  assert.equal(hash,entry.blob_sha,`${filename} differs from the SQL recorded as applied in production`);
 }
 for(const filename of applied.keys())assert.ok(actual.includes(filename),`applied migration ${filename} is missing from source control`);
});
