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
 const expected=ledger.entries.map(entry=>path.basename(entry.path)).sort();
 assert.deepEqual(actual,expected,'the repository migration set must exactly match the applied production ledger');
 assert.equal(ledger.entries.length,20);
 for(const entry of ledger.entries){
  const filename=path.basename(entry.path);
  assert.match(filename,/^\\d{14}_.+\\.sql$/);
  const bytes=fs.readFileSync(path.join(migrationDir,filename));
  const hash=createHash('sha1').update(`blob ${bytes.length}\\0`).update(bytes).digest('hex');
  assert.equal(hash,entry.blob_sha,`${filename} differs from the SQL recorded as applied in production`);
 }
});
