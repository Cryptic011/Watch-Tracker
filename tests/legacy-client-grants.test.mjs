import test from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const migration=fs.readFileSync(path.join(root,"supabase/migrations/20261210012200_revoke_legacy_watchlog_client_grants.sql"),"utf8");

test("legacy client tables retain only RLS-governed authenticated CRUD privileges",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await db.exec("create table public.watchlog_items(id text primary key); create table public.watchlog_profiles(id text primary key);");
  await db.exec("alter table public.watchlog_items enable row level security; alter table public.watchlog_profiles enable row level security;");
  await db.exec("grant all on public.watchlog_items,public.watchlog_profiles to anon,authenticated,service_role;");
  await db.exec(migration);
  const {rows}=await db.query(`select
   has_table_privilege('anon','public.watchlog_items','select') anon_select,
   has_table_privilege('anon','public.watchlog_items','truncate') anon_truncate,
   has_table_privilege('authenticated','public.watchlog_items','select') auth_select,
   has_table_privilege('authenticated','public.watchlog_items','insert') auth_insert,
   has_table_privilege('authenticated','public.watchlog_items','update') auth_update,
   has_table_privilege('authenticated','public.watchlog_items','delete') auth_delete,
   has_table_privilege('authenticated','public.watchlog_items','truncate') auth_truncate,
   has_table_privilege('authenticated','public.watchlog_items','trigger') auth_trigger,
   has_table_privilege('service_role','public.watchlog_items','truncate') service_truncate`);
  assert.deepEqual(rows[0],{anon_select:false,anon_truncate:false,auth_select:true,auth_insert:true,auth_update:true,auth_delete:true,auth_truncate:false,auth_trigger:false,service_truncate:true});
 }finally{await db.close();}
});
