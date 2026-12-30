import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

function load(name,hash){
  const path=new URL('../supabase/functions/'+name+'/index.ts',import.meta.url);
  const source=readFileSync(path,'utf8').replace(/^import[\s\S]*?;\n/gm,'');
  let handle;
  const context=vm.createContext({TextEncoder,Response,URL,createClient:()=>({}),
    Deno:{env:{get:key=>key==='WATCHLOG_MAINTENANCE_ADMIN_HASH'?hash:undefined},serve:fn=>{handle=fn;}}});
  vm.runInContext(stripTypeScriptTypes(source),context);
  const request=(origin,method='OPTIONS',body)=>handle(new Request('https://example.test',{
    method,body,headers:origin===undefined?{}:{Origin:origin}
  }));
  return {context,request};
}

for(const name of ['watchlog-pin','watchlog-reminders']){
  test(name+' reflects only allowed origins on preflight and error responses',async()=>{
    const {request}=load(name);
    const origins=['https://cryptic011.github.io','http://localhost','http://localhost:5173','http://127.0.0.1','http://127.0.0.1:65535'];
    for(const origin of origins)for(const method of ['OPTIONS','GET']){
      const response=await request(origin,method);
      assert.equal(response.status,method==='OPTIONS'?200:405);
      assert.equal(response.headers.get('access-control-allow-origin'),origin);
      assert.equal(response.headers.get('vary'),'Origin');
    }
    for(const origin of ['null','https://cryptic011.github.io.example.org','http://localhost.evil','http://127.0.0.1:65536','https://localhost','http://localhost:8000/path']){
      const response=await request(origin,'POST');
      assert.equal(response.status,403);
      assert.equal(response.headers.get('access-control-allow-origin'),null);
      assert.equal(response.headers.get('vary'),'Origin');
    }
    const job=await request(undefined,'GET');
    assert.equal(job.status,405);
    assert.equal(job.headers.get('access-control-allow-origin'),null);
  });
}

test('Maintenance checks deny missing and empty secrets, and compare the configured digest',async()=>{
  const digest='a'.repeat(64);
  for(const missing of [undefined,'']){
    const {context}=load('watchlog-pin',missing);
    assert.equal(context.matchesMaintenanceAdmin(''),false);
    assert.equal(context.matchesMaintenanceAdmin(digest),false);
    assert.equal(await context.isMaintenanceAdmin('unused'),false);
  }
  const {context}=load('watchlog-pin',digest);
  assert.equal(context.matchesMaintenanceAdmin(digest),true);
  assert.equal(context.matchesMaintenanceAdmin('b'.repeat(64)),false);
});

for(const name of ['watchlog-pin','watchlog-reminders']){
 test(name+' rejects invalid JSON value types without accessing account data',async()=>{
  const {request}=load(name);
  for(const body of ['null','[]','true','123','"login"','{']){
   const response=await request('https://watch-tracker-cmn.pages.dev','POST',body);
   assert.equal(response.status,400);
   assert.equal(response.headers.get('cache-control'),'no-store');
   assert.equal(response.headers.get('access-control-allow-origin'),'https://watch-tracker-cmn.pages.dev');
  }
 });
}
