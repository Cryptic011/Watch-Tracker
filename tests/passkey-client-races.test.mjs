import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../assets/js/passkeys.js',import.meta.url),'utf8');
function setup(signedIn){
 const elements=new Map(),calls=[];
 const element=()=>({disabled:false,value:'1234',children:[],addEventListener(event,fn){this[event]=fn},after(node){elements.set(node.id,node)},before(){},append(...nodes){this.children.push(...nodes)},replaceChildren(){this.children=[]}});
 const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
 let finish,entered=0;
 const credential=new Promise(resolve=>finish=resolve);
 const c=vm.createContext({$,
  currentUser:signedIn?{id:'original'}:null,cloudSessionToken:signedIn?'original-token':'',persistenceGeneration:1,
  window:{PublicKeyCredential:true,isSecureContext:true},navigator:{onLine:true,credentials:{get:()=>credential,create:()=>credential}},
  document:{createElement:element},authForm:$('auth-form'),authSubmit:$('auth-submit'),authToggle:$('auth-toggle'),newPinInput:$('new-pin'),
  atob,btoa,Uint8Array,hideMessage(){},showMessage(){},formatLocalDate(){return 'today'},
  async pinApi(action,payload,token){calls.push({action,token});if(action==='passkey_list')return {passkeys:[{id:'abc',label:'Passkey',created_at:'2026-01-01'}]};return {options:{challenge:'AA'},challengeId:'challenge',account:{id:'original'}};},
  async establishCloudSession(){entered++}
 });
 vm.runInContext(source,c);
 return {c,$,calls,finish:()=>finish({id:'cred',rawId:new Uint8Array([1]),response:{},getClientExtensionResults:()=>({})}),entered:()=>entered,
  switchAccount(){c.currentUser={id:'other'};c.cloudSessionToken='other-token';c.persistenceGeneration++}};
}
test('Pending passkey sign-in prevents simultaneous PIN sign-in and ignores an account switch',async()=>{
 const app=setup(false),pending=app.$('passkey-sign-in').click();
 assert.equal(app.$('auth-submit').disabled,true);
 await Promise.resolve();app.switchAccount();app.finish();await pending;
 assert.deepEqual(app.calls.map(row=>row.action),['passkey_auth_options']);
 assert.equal(app.entered(),0);
 assert.equal(app.$('auth-submit').disabled,false);
});
test('Pending passkey creation and stale removal controls cannot act on a switched account',async()=>{
 const app=setup(true);await app.c.window.refreshAccountPasskeys();
 const remove=app.$('passkey-list').children[0].children[1];
 const pending=app.$('passkey-create').click();
 await Promise.resolve();app.switchAccount();app.$('passkey-current-pin').value='9876';app.finish();await pending;
 await remove.click();
 assert.deepEqual(app.calls.map(row=>[row.action,row.token]),[['passkey_list','original-token'],['passkey_register_options','original-token']]);
 assert.equal(app.$('passkey-current-pin').value,'9876');
});
