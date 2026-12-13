import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {readAppSource} from './app-source.mjs';

const source=readAppSource();
const suite=fs.readFileSync(new URL('./app-behavior.test.mjs',import.meta.url),'utf8');
const helper=suite.slice(suite.indexOf('function extractFunction'),suite.indexOf('test("Current'));
const {extractFunction}=new Function('html','assert','vm',helper+'\nreturn {extractFunction};')(source,assert,vm);
const functions=(...names)=>names.map(name=>extractFunction(source,name)).join('\n');
const copy=value=>JSON.parse(JSON.stringify(value));
const films=[
 {title:'Example',format:'Film',source:'imdb',externalId:'tt1111111',year:'1990'},
 {title:'Example',format:'Film',source:'imdb',externalId:'tt2222222',year:'2020'}
];
function filmVerifier(imdbRows=films,appleRows=[]){
 const context=vm.createContext({console,searchIMDbTitles:async()=>imdbRows,searchAppleMovies:async()=>appleRows,suggestionScore:()=>1});
 vm.runInContext(functions('normalizeTitle','bestIMDbFilmMatch','bestAppleFilmMatch','isFutureDateOnly','verifiedFilmReleaseData'),context);
 return context;
}

test('Cleanup retains a manually logged film and its same-name television adaptation',()=>{
 const context=vm.createContext({});
 vm.runInContext(functions('normalizeTitle','isWeakFilmRecord','cleanShadowTitleEntries'),context);
 const film={id:'film',title:'Example',type:'Film',status:'Watched',platform:'',notes:'Keep my film notes'};
 const series={id:'series',title:'Example',type:'Series',imdbId:'tt3333333'};
 const rows=context.cleanShadowTitleEntries([film,series]);
 assert.deepEqual(copy(rows),[film,series]);
 assert.equal(rows[0],film,'cleanup does not replace or discard the manual record');
});

test('Film release verification enforces the selected year and refuses ambiguous remakes',async()=>{
 const context=filmVerifier();
 const result=await context.verifiedFilmReleaseData('Example',{year:'1990'});
 assert.equal(result.imdbId,'tt1111111');assert.equal(result.year,'1990');
 const ambiguous=await context.verifiedFilmReleaseData('Example');
 assert.equal(ambiguous.imdbId,'');assert.equal(ambiguous.year,'');
 const missing=await context.verifiedFilmReleaseData('Example',{year:'1980'});
 assert.equal(missing.imdbId,'');assert.equal(missing.year,'1980');
 const wrongTitle=await context.verifiedFilmReleaseData('Different title',{year:'2020'});
 assert.equal(wrongTitle.imdbId,'');
});

test('An existing IMDb identity never switches to a different suggestion when its result is absent',async()=>{
 const context=filmVerifier();
 const result=await context.verifiedFilmReleaseData('Example',{imdbId:'tt9999999',year:'1980'});
 assert.equal(result.imdbId,'tt9999999');assert.equal(result.year,'1980');
 assert.deepEqual(copy(result.sources),[]);
 assert.equal(context.bestAppleFilmMatch([{title:'Different',format:'Film',year:'1980'}],'Example','1980'),null);
 assert.equal(context.bestAppleFilmMatch([{title:'Example',format:'Film',year:'2020'}],'Example','1990'),null);
});
