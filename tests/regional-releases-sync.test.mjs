import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Browser and reminder worker use byte-identical regional release rules',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url));
  const browser=read('assets/js/regional-releases.js');
  const worker=read('supabase/functions/watchlog-reminders/regional-releases.js');
  assert.ok(browser.equals(worker),'Regional release rules diverged. Copy assets/js/regional-releases.js to supabase/functions/watchlog-reminders/regional-releases.js before deploying.');
});
