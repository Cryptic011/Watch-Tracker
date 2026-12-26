import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const gallery=fs.readFileSync(path.join(root,'library-gallery.js'),'utf8');
const editor=fs.readFileSync(path.join(root,'index.html'),'utf8');

test('IMDb ID has its own non-editable row immediately below Platform for TV series',()=>{
  const platform=gallery.indexOf("['Platform',String(item.platform||'').trim()||'Not specified']");
  const imdb=gallery.indexOf("...(!isFilm(item)&&imdbId?[['IMDb id:',imdbId]]:[])");
  assert.ok(gallery.includes("const imdbId=!isFilm(item)&&/^tt\\\\d{5,12}$/.test"));
  assert.ok(platform>=0&&imdb>platform,'IMDb id row must follow Platform');
  assert.ok(gallery.includes("label==='IMDb id:'?"));
  assert.ok(gallery.includes('detail-platform-imdb'));
  assert.match(editor,/<input id="imdb-id" type="hidden"\\s*\\/>/);
});
test('IMDb links use the validated series identifier and canonical title URL',()=>{
  assert.ok(gallery.includes("https://www.imdb.com/title/'+encodeURIComponent(imdbId)"));
  assert.ok(gallery.includes("rel=\"noopener noreferrer\""));
});
