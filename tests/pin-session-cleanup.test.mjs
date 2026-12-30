import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const root=new URL('../supabase/migrations/',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root),'utf8');
const migration=fs.readdirSync(root).find(name=>name.endsWith('_atomic_passkey_operations.sql'));
test('Passkey sessions and registration serialize against PIN reset and check ownership',async()=>{
 const db=new PGlite();
 try{
  await db.exec('create role anon;create role authenticated;create role service_role bypassrls;');
  await db.exec(read('20260905090346_create_pin_backend.sql').replace(/create extension[^;]+;/,''));
  await db.exec(read('20261104200824_review_passkeys_and_preferences.sql'));
  await db.exec(read('20261117215357_atomic_pin_change.sql'));
  await db.exec(read('20261230000927_admin_console.sql'));
  await db.exec(read(migration));
  const {rows:[{id:owner},{id:other}]}=await db.query("insert into public.watchlog_pin_accounts(email,pin_hash,pin_salt) values('one@example.test','old','salt'),('two@example.test','other','salt') returning id");
  await db.query("insert into public.watchlog_pin_sessions(token_hash,account_id,expires_at) values('current',$1,now()+interval '1 day'),('expired-own',$1,now()-interval '1 day'),('expired-other',$2,now()-interval '1 day')",[owner,other]);
  await db.query("insert into public.watchlog_passkeys(id,account_id,public_key,counter,device_type) values('key',$1,'public-key',1,'singleDevice')",[owner]);
  const issue=(id,counter,token)=>db.query("select public.watchlog_create_passkey_session($1,'key','public-key',$2,3,$3,now()+interval '1 day') as ok",[id,counter,token]).then(r=>r.rows[0].ok);
  assert.equal(await issue(other,1,'foreign'),false);
  assert.equal(await issue(owner,0,'stale-counter'),false);
  assert.equal(await issue(owner,1,'valid'),true);
  assert.deepEqual((await db.query('select token_hash from public.watchlog_pin_sessions order by token_hash')).rows.map(r=>r.token_hash),['current','expired-other','valid']);
  const challenge=(hash,token='current')=>db.query("select public.watchlog_create_passkey_challenge($1,$2,$3,'salt','challenge') as id",[owner,token,hash]).then(r=>r.rows[0].id);
  assert.equal(await challenge('old','foreign'),null);
  const pending=await challenge('old');assert.ok(pending);
  await db.query("select public.watchlog_change_pin($1,'current','new','new-salt')",[owner]);
  assert.equal(await issue(owner,3,'after-reset'),false);
  assert.equal(await challenge('old'),null);
  const details={id:'new-key',public_key:'public-key',counter:0,transports:[],device_type:'singleDevice',backed_up:false};
  const register=(id,token='current')=>db.query("select public.watchlog_register_passkey($1,$2,$3,'challenge',$4::jsonb) as ok",[owner,token,id,JSON.stringify(details)]).then(r=>r.rows[0].ok);
  assert.equal(await register(pending),false);
  const {rows:[fresh]}=await db.query("select public.watchlog_create_passkey_challenge($1,'current','new','new-salt','challenge') as id",[owner]);
  assert.ok(fresh.id);
  assert.equal(await register(fresh.id,'foreign'),false);
  assert.equal(await register(fresh.id),true);
  assert.equal(await register(fresh.id),false);
  assert.deepEqual((await db.query('select id from public.watchlog_passkeys')).rows,[{id:'new-key'}]);
  const {rows}=await db.query("select proname,has_function_privilege('anon',oid,'execute') as anon,has_function_privilege('authenticated',oid,'execute') as auth,has_function_privilege('service_role',oid,'execute') as backend from pg_proc where proname in ('watchlog_create_passkey_session','watchlog_create_passkey_challenge','watchlog_register_passkey')");
  assert.equal(rows.length,3);for(const row of rows){assert.equal(row.anon,false);assert.equal(row.auth,false);assert.equal(row.backend,true);}
 }finally{await db.close();}
});
