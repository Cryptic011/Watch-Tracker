import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const regionSource=fs.readFileSync(new URL('../assets/js/region-settings.js',import.meta.url),'utf8');

function createHarness(refresh){
  const context=vm.createContext({
    currentUser:{id:'qa-account'},
    navigator:{onLine:true},
    document:{visibilityState:'visible',addEventListener(){}},
    window:{addEventListener(){}},
    homeSchedulesVisible:()=>true,
    DEVICE_TIME_ZONE:'UTC',
    WatchLogRegionalReleases:{refresh},
    renderCount:0,
    render(){this.renderCount++;},
    console:{debug(){}},
    AbortController
  });
  vm.runInContext(regionSource,context);
  return context;
}

test('Calendar refresh signature is linear and an unchanged source never invalidates page caches',async()=>{
  const context=createHarness(async()=>{context.refreshCalls++;return false;});
  vm.runInContext(`
    var refreshCalls=0;
    mediaItems=Array.from({length:12000},(_,index)=>({
      id:String(index),
      tvmazeShowId:String(index+1000),
      nextEpisodeDate:'2026-12-09T20:00:00.000Z'
    }));
    Array.prototype.sort=function(){throw new Error('Regional refresh must not sort the entire library');};
  `,context);

  vm.runInContext('refreshRegionalReleaseSources()',context);
  await new Promise(resolve=>setTimeout(resolve,0));

  assert.equal(context.refreshCalls,1);
  assert.equal(context.renderCount,0,'an unchanged refresh must not run the full renderer');
  vm.runInContext('refreshRegionalReleaseSources()',context);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(context.refreshCalls,1,'the unchanged source remains under the one-hour refresh cooldown');
  assert.equal(context.renderCount,0);
});

test('A refresh rerenders once only when schedule data actually changed',async()=>{
  let finish;
  const context=createHarness(()=>new Promise(resolve=>{finish=resolve;}));
  vm.runInContext(`
    mediaItems=[{id:'ncis',tvmazeShowId:'123',nextEpisodeDate:'2026-12-09T20:00:00.000Z'}];
  `,context);

  vm.runInContext('refreshRegionalReleaseSources()',context);
  finish(true);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(context.renderCount,1);

  const rejected=createHarness(()=>Promise.reject(new Error('provider temporarily unavailable')));
  vm.runInContext(`mediaItems=[{id:'ncis',tvmazeShowId:'123',nextEpisodeDate:'2026-12-09T20:00:00.000Z'}];`,rejected.context);
  vm.runInContext('refreshRegionalReleaseSources()',rejected.context);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(rejected.metrics.renders,0,'a failed fetch must not force a render');
});
