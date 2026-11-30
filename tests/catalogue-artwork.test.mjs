import test from 'node:test';
import assert from 'node:assert/strict';
import {searchTMDbArtwork} from '../supabase/functions/watchlog-pin/catalogue-artwork.mjs';

const response=value=>new Response(JSON.stringify(value));

test('IMDb artwork lookup returns only typed TMDb posters with safe image paths',async()=>{
  const calls=[];
  const rows=await searchTMDbArtwork('tt1234567',async(url,init)=>{
    calls.push({url,init});
    return response({movie_results:[
      {id:42,title:'Example Film',release_date:'2025-03-01',poster_path:'/film.jpg'},
      {id:43,title:'Unsafe poster',release_date:'2025-03-01',poster_path:'https://evil.test/image.jpg'}
    ],tv_results:[{id:84,name:'Example Series',first_air_date:'2025-03-01',poster_path:'/series.webp'}]});
  },'token');

  assert.deepEqual(rows,[
    {source:'tmdb',externalId:'42',imdbId:'tt1234567',title:'Example Film',format:'Film',year:'2025',posterUrl:'https://image.tmdb.org/t/p/w500/film.jpg'},
    {source:'tmdb',externalId:'84',imdbId:'tt1234567',title:'Example Series',format:'Series',year:'2025',posterUrl:'https://image.tmdb.org/t/p/w500/series.webp'}
  ]);
  assert.equal(calls.length,1);
  assert.match(calls[0].url,/find\/tt1234567\?external_source=imdb_id$/);
  assert.equal(calls[0].init.redirect,'error');
  assert.equal(calls[0].init.headers.Authorization,'Bearer token');
});

test('Title artwork search exposes candidate years for exact client-side matching',async()=>{
  const urls=[];
  const rows=await searchTMDbArtwork('Carrie',async url=>{
    urls.push(url);
    return response(url.includes('/search/movie')?{results:[{id:1,title:'Carrie',release_date:'2013-10-18',poster_path:'/carrie.jpg'}]}:
      {results:[{id:2,name:'Carrie',first_air_date:'2002-11-04',poster_path:'/series.jpg'}]});
  },'token');

  assert.deepEqual(rows.map(({format,year})=>({format,year})),[{format:'Film',year:'2013'},{format:'Series',year:'2002'}]);
  assert.equal(urls.length,2);
});

test('TMDb is not contacted when artwork lookup has no configured token',async()=>{
  let called=false;
  assert.deepEqual(await searchTMDbArtwork('tt1234567',async()=>{called=true;return response({});},''),[]);
  assert.equal(called,false);
});
