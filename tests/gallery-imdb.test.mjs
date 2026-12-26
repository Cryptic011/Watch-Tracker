import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const gallery=fs.readFileSync(path.join(root,'library-gallery.js'),'utf8');
const editor=fs.readFileSync(path.join(root,'index.html'),'utf8');

test('IMDb identity is shown only beneath the Platform fact for verified TV series',()=>{
  assert.ok(gallery.includes('const imdbId=!isFilm(item)&&/^tt\\d{5,12}$/.test'));
  assert.ok(gallery.includes("['Platform',String(item.platform||'').trim()||'Not specified']"));
  assert.ok(gallery.includes("label==='Platform'&&imdbId?"));
  assert.ok(gallery.includes('detail-platform-imdb'));
  assert.doesNotMatch(gallery,/\['IMDb',/);
  assert.match(editor,/<input id="imdb-id" type="hidden"\s*\/>/);
});

test('IMDb links use the validated series identifier and canonical title URL',()=>{
  assert.ok(gallery.includes("https://www.imdb.com/title/'+encodeURIComponent(imdbId)"));
  assert.ok(gallery.includes("rel=\"noopener noreferrer\""));
});
