import test from 'node:test';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import vm from 'node:vm';

const source=readFileSync(new URL('../supabase/functions/watchlog-pin/index.ts',import.meta.url),'utf8');
const script=stripTypeScriptTypes(source.replace(/^import .*$/gm,''));
const owner='12345678-0000-4000-8000-000000000000';
async function adminApi(t){
  const pg=new PGlite();
  t.after(()=>pg.close());
  const migration=name=>readFileSync(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
  await pg.exec('create role anon;create role authenticated;create role service_role bypassrls;');
  await pg.exec(migration('20260905090346_create_pin_backend').replace(/create extension[^;]+;/,''));
  await pg.exec('alter table watchlog_pin_library add column revision bigint default 0;create table watchlog_pin_titles(account_id uuid);');
  await pg.exec(migration('20261230000927_admin_console'));
  await pg.exec(migration('20261230002651_admin_sessions_and_summary'));
  await pg.query("insert into watchlog_pin_accounts(id,email,pin_hash,pin_salt) values($1,'owner@example.test','hash','salt')",[owner]);
  await pg.query("insert into watchlog_pin_sessions(token_hash,account_id,expires_at) values('current',$1,now()+interval '1 day'),('old',$1,now()-interval '1 day')",[owner]);
  await pg.query("insert into watchlog_pin_library(account_id) values($1)",[owner]);
  await pg.query("insert into watchlog_pin_titles values($1),($1)",[owner]);

  // Run the actual Edge handler and SQL against an isolated database.
  const db={
    async rpc(name,params={}){
      const args=Object.keys(params).map((k,i)=>k+'=> $'+(i+1)).join(',');
      const {rows}=await pg.query('select public.'+name+'('+args+') as data',Object.values(params));
      return rows[0];
    },
    from(name){
      const values=[],where=[];
      return {
        select(){return this;},
        eq(k,v){where.push(k+'=$'+values.push(v));return this;},
        gt(k,v){where.push(k+'>$'+values.push(v));return this;},
        async maybeSingle(){
          const {rows}=await pg.query('select * from '+name+' where '+where.join(' and '),values);
          return {data:rows[0]??null};
        },
        async insert(row){
          const keys=Object.keys(row);
          return pg.query('insert into '+name+'('+keys.join(',')+') values('+keys.map((_,i)=>'$'+(i+1)).join(',')+')',Object.values(row));
        }
      };
    }
  };
  const context=vm.createContext({crypto,Request,Response,TextEncoder,btoa,atob,console,
    Deno:{env:{get:()=>''},serve(){}},createClient:()=>db});
  vm.runInContext(script,context);
  context.getSession=async req=>({accountId:req.headers.get('x-watchlog-session'),tokenHash:'current'});
  context.isMaintenanceAdmin=async id=>id===owner;
  context.readMaintenance=async()=>({enabled:false});
  const call=async(action,payload={},account=owner)=>{
    const response=await context.handleRequest(new Request('https://example.test/',{
      method:'POST',headers:{'x-watchlog-session':account},body:JSON.stringify({action,...payload})
    }));
    return {status:response.status,...await response.json()};
  };
  return {call,pg,db};
}

test('Admin requires the owner and exactly four digits for creation, verification and rotation',async t=>{
  const {call,pg,db}=await adminApi(t);
  for(const action of ['admin_pin_status','admin_pin_setup','admin_pin_verify']){
    assert.equal((await call(action,{pin:'0123'},'other')).status,403);
  }
  assert.equal((await call('admin_pin_status')).configured,false);
  for(const pin of ['123','123456','12a4',null,['1234']]){
    const result=await call('admin_pin_setup',{pin});
    assert.equal(result.status,400);
    assert.match(result.error,/4 digits/);
  }
  assert.equal((await call('admin_pin_setup',{pin:'0123'})).status,200);
  assert.equal((await call('admin_pin_status')).configured,true);
  assert.equal((await call('admin_pin_setup',{pin:'4567'})).status,409);
  assert.equal((await call('admin_pin_verify',{pin:'123456'})).status,400);
  const {adminToken}=await call('admin_pin_verify',{pin:'0123'});
  assert.ok(adminToken);
  assert.equal((await call('admin_pin_change',{pin:'4567'})).status,403);
  assert.equal((await call('admin_pin_change',{pin:'123456',adminToken})).status,400);
  const changed=await call('admin_pin_change',{pin:'4567',adminToken});
  assert.equal(changed.status,200);
  assert.notEqual(changed.adminToken,adminToken);
  assert.equal((await call('admin_pin_change',{pin:'7890',adminToken})).status,403);
  assert.equal((await call('admin_pin_verify',{pin:'0123'})).status,401);
  assert.equal((await call('admin_pin_verify',{pin:'4567'})).status,200);
  for(let i=1;i<=5;i++)assert.equal((await call('admin_pin_verify',{pin:'0000'})).status,i===5?429:401);
  assert.equal((await call('admin_pin_verify',{pin:'4567'})).status,429);
  assert.equal((await call('admin_pin_status')).locked,true);
  assert.equal((await pg.query('select * from watchlog_admin_sessions')).rows.length,2);
  const {data}=await db.rpc('watchlog_admin_summary');
  assert.deepEqual(data.stats,{accounts:1,accountsShown:1,titles:2,activeSessions:1});
  assert.equal(data.users[0].titleCount,2);
  assert.equal(data.users[0].activeSessions,1);
  for(const fn of ['watchlog_admin_session(uuid,text,text,text,boolean,text,text,text)','watchlog_admin_summary()']){
    const {rows}=await pg.query("select has_function_privilege('anon',$1,'execute') anon,has_function_privilege('authenticated',$1,'execute') auth,has_function_privilege('service_role',$1,'execute') backend",[fn]);
    assert.deepEqual(rows[0],{anon:false,auth:false,backend:true});
  }
});
