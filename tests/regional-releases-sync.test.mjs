import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Browser and reminder worker use byte-identical regional release rules',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url));
  const browser=read('assets/js/regional-releases.js');
  const worker=read('supabase/functions/watchlog-reminders/regional-releases.js');
  assert.ok(browser.equals(worker),'Regional release rules diverged. Copy assets/js/regional-releases.js to supabase/functions/watchlog-reminders/regional-releases.js before deploying.');
});


test('Shared regional release rules sync automatically before the test suite',()=>{
  const packageJson=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  assert.equal(packageJson.scripts['sync:shared'],'node scripts/sync-shared.mjs');
  assert.equal(packageJson.scripts.pretest,'npm run sync:shared');
  const script=readFileSync(new URL('../scripts/sync-shared.mjs',import.meta.url),'utf8');
  assert.ok(script.includes('assets/js/regional-releases.js'));
  assert.ok(script.includes('supabase/functions/watchlog-reminders/regional-releases.js'));
});
