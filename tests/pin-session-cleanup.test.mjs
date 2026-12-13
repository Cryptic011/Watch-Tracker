import test from "node:test";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const source=fs.readFileSync(path.join(root,"supabase/functions/watchlog-pin/index.ts"),"utf8");
const start=source.indexOf("async function createSession(");
const end=source.indexOf("\nasync function getSession",start);
assert.notEqual(start,-1);assert.notEqual(end,-1);
const createSessionSource=stripTypeScriptTypes(source.slice(start,end));

test("successful PIN session creation removes only expired sessions for the signed-in account",async()=>{
 const calls=[];
 const db={from(table){
  assert.equal(table,"watchlog_pin_sessions");
  return {
   delete(){return {eq:(field,id)=>({lt:async(column,value)=>{calls.push({operation:"delete",field,id,column,value});return {error:null};}})}},
   insert:async row=>{calls.push({operation:"insert",row});return {error:null};}
  };
 }};
 const context=vm.createContext({Date,SESSION_DAYS:30,randomToken:()=>"test-token",sha256:async token=>"hashed:"+token,db,console:{warn(){}}});
 vm.runInContext(createSessionSource,context);
 const session=await context.createSession("test-account");
 assert.equal(session.token,"test-token");
 assert.equal(calls.length,2);
 assert.equal(calls[0].operation,"insert");
 assert.equal(calls[0].row.token_hash,"hashed:test-token");
 assert.equal(calls[0].row.account_id,"test-account");
 assert.equal(calls[1].operation,"delete");
 assert.equal(calls[1].field,"account_id");
 assert.equal(calls[1].id,"test-account");
 assert.equal(calls[1].column,"expires_at");
});

test("expired-session cleanup failure does not block a valid login session",async()=>{
 let inserted=false;
 const db={from(){return {
  delete(){return {eq:()=>({lt:async()=>{throw Error("cleanup unavailable");}})};},
  insert:async()=>{inserted=true;return {error:null};}
 };}};
 const context=vm.createContext({Date,SESSION_DAYS:30,randomToken:()=>"test-token",sha256:async()=>"hash",db,console:{warn(){}}});
 vm.runInContext(createSessionSource,context);
 const session=await context.createSession("test-account");
 assert.equal(inserted,true);
 assert.equal(session.token,"test-token");
});
