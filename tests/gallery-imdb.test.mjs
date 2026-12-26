import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const gallery=fs.readFileSync(path.join(root,'library-gallery.js'),'utf8');
const editor=fs.readFileSync(path.join(root,'index.html'),'utf8');

test('IMDb identity is shown only beneath the Platform fact for verified TV series',()=>{
  assert.match(gallery,/const imdbId=!isFilm\(item\)&&\/\^tt\\\\d\{5,12\}\$\//);
  assert.match(gallery,/\['Platform',String\(item\.platform\|\|''\)\.trim\(\)\|\|'Not specified'\]/);
  assert.match(gallery,/label==='Platform'&&imdbId\?/);
  assert.match(gallery,/detail-platform-imdb/);
  assert.doesNotMatch(gallery,/\['IMDb',/);
  assert.match(editor,/<input id="imdb-id" type="hidden"\s*\/>/);
});

test('IMDb identity is validated before constructing an IMDb title link',()=>{
  assert.match(gallery,/^tt\\\\d\{5,12\}\$/);
  assert.match(gallery,/https:\/\/www\.imdb\.com\/title\/\'+encodeURIComponent\(imdbId\)/);
});
