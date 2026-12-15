import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../assets/js/continuity.js',import.meta.url),'utf8');
function harness(){
 const cache=new Map(),calls=[],applied=[];
 const element={after(){},addEventListener(){}};
 const c=vm.createContext({$:()=>element,navigator:{onLine:true},currentUser:{id:'old'},cloudSessionToken:'old-token',
  document:{addEventListener(){},createElement:()=>({addEventListener(){}})},window:{addEventListener(){}},
  sortMode:element,activeFilter:'All',activeSort:'current',SORT_KEY:'sort',APPEARANCE_KEY:'appearance',
  safeReadJSON:(key,fallback)=>cache.get(key)??fallback,safeWriteJSON:(key,value)=>cache.set(key,structuredClone(value)),
  applyAppearance:mode=>applied.push(mode),clearTimeout,setTimeout,
  pinApi:(action,payload,token)=>new Promise(resolve=>calls.push({action,payload,token,resolve}))});
 vm.runInContext(source,c);
 return {c,cache,calls,applied};
}

test('A preference request for an old sign-in cannot overwrite the replacement session',async()=>{
 for(const replacementId of ['new','old']){
  const {c,calls,applied}=harness();
  const original=c.syncAccountPreferences();
  c.currentUser={id:replacementId};c.cloudSessionToken='new-token';
  await c.syncAccountPreferences();
  calls[0].resolve({preferences:{appearance:'dark'}});
  await original;
  assert.deepEqual(applied,[]);
  assert.deepEqual(calls.map(call=>call.token),['old-token','new-token']);
  calls[1].resolve({preferences:{appearance:'light'}});
  await new Promise(setImmediate);
  assert.deepEqual(applied,['light']);
 }
});

test('Every Library sort shown in the UI is accepted by the preference endpoint',()=>{
 const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const edge=fs.readFileSync(new URL('../supabase/functions/watchlog-pin/index.ts',import.meta.url),'utf8');
 const sorts=[...html.match(/<select id="sort-mode".*?<\/select>/s)[0].matchAll(/<option value="([^"]+)"/g)].map(s=>s[1]);
 const supported=JSON.parse(edge.match(/(\["current",[^\]]+\])\.includes\(patch\.sort\)/)[1]);
 assert.ok(sorts.length>=9);assert.deepEqual(sorts.filter(sort=>!supported.includes(sort)),[]);
});
