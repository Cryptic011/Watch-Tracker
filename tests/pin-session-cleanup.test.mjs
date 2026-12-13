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

test("successful PIN session creation opportunistically removes expired sessions first",async()=>{
 const calls=[];
 const db={from(table){
  assert.equal(table,"watchlog_pin_sessions");
  return {
   delete(){return {lt:async(column,value)=>{calls.push({operation:"delete",column,value});return {error:null};}}},
   insert:async row=>{calls.push({operation:"insert",row});return {error:null};}
  };
 }};
 const context=vm.createContext({Date,SESSION_DAYS:30,randomToken:()=>"test-token",sha256:async token=>"hashed:"+token,db,console:{warn(){}}});
 vm.runInContext(createSessionSource,context);
 const session=await context.createSession("test-account");
 assert.equal(session.token,"test-token");
 assert.equal(calls.length,2);
 assert.equal(calls[0].operation,"delete");
 assert.equal(calls[0].column,"expires_at");
 assert.equal(calls[1].operation,"insert");
 assert.equal(calls[1].row.token_hash,"hashed:test-token");
 assert.equal(calls[1].row.account_id,"test-account");
});

test("expired-session cleanup failure does not block a valid login session",async()=>{
 let inserted=false;
 const db={from(){return {
  delete(){return {lt:async()=>({error:new Error("cleanup unavailable")})};},
  insert:async()=>{inserted=true;return {error:null};}
 };}};
 const context=vm.createContext({Date,SESSION_DAYS:30,randomToken:()=>"test-token",sha256:async()=>"hash",db,console:{warn(){}}});
 vm.runInContext(createSessionSource,context);
 const session=await context.createSession("test-account");
 assert.equal(inserted,true);
 assert.equal(session.token,"test-token");
});
