import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../assets/js/reminders.js',import.meta.url),'utf8').split('  async function pinApi(')[0];
function harness({permission='granted',missing=false}={}){
  const node=()=>({textContent:'',disabled:false,dataset:{},style:{},listeners:{},classList:{values:new Set(),toggle(name,on){on?this.values.add(name):this.values.delete(name);},contains(name){return this.values.has(name);}},addEventListener(name,callback){this.listeners[name]=callback;}});
  const enable=node(),disable=node(),status=node(),testButton=node(),quick=node(),label=node();quick.querySelector=()=>label;
  const nodes={'test-background-reminder':testButton,'quick-reminder-status':quick};
  let subscription,serial=0,registered=0,permissionRequests=0,subscribes=0,serverEnabled=!missing,failStatus=false,expireTest=false,localFailure=false,statusGate=null,testGate=null;
  const calls=[],prefs=new Map();
  const testTimeout=(fn,ms,...args)=>ms===60000?0:setTimeout(fn,ms,...args);
  const makeSubscription=()=>({endpoint:`https://web.push.apple.com/${++serial}`,toJSON(){return {endpoint:this.endpoint,keys:{auth:'auth',p256dh:'key'}};},unsubscribe:async()=>{if(localFailure)throw Error('Device unavailable');subscription=null;return true;}});
  subscription=missing?null:makeSubscription();
  const worker={active:{},pushManager:{getSubscription:async()=>subscription,subscribe:async()=>{subscribes++;return subscription||=makeSubscription();}}};
  const Notification={permission,requestPermission:async()=>{permissionRequests++;return Notification.permission='granted';}};
  const window={Notification,PushManager:{},addEventListener(){},matchMedia:()=>({matches:true})};
  const navigator={userAgent:'iPhone',standalone:true,serviceWorker:{getRegistration:async()=>worker,register:async()=>{registered++;throw Error('Update download failed');},ready:Promise.resolve(worker)}};
  const context=vm.createContext({window,navigator,Notification,document:{visibilityState:'visible',addEventListener(){},querySelectorAll:()=>[],getElementById:id=>nodes[id]},backgroundReminderStatus:status,enableBackgroundReminders:enable,disableBackgroundReminders:disable,currentUser:{id:'account'},cloudSessionToken:'session',DEVICE_TIME_ZONE:'Europe/London',USER_LOCALE:'en-GB',REMINDER_API:'https://example.test/reminders',CLOUD_REQUEST_TIMEOUT_MS:1000,AbortController,setTimeout:testTimeout,clearTimeout,setInterval:()=>0,Uint8Array,atob,crypto:{randomUUID:()=> '12345678-1234-1234-1234-123456789012'},localStorage:{getItem:key=>prefs.get(key)||null,setItem:(key,value)=>prefs.set(key,value)},fetch:async(_url,request)=>{
    const body=JSON.parse(request.body);calls.push(body);
    if(body.action==='status'&&statusGate)await statusGate;
    if(body.action==='test_reminder'&&testGate)await testGate;
    let data={ok:true},code=200;
    if(body.action==='public_key')data.publicKey='AQID';
    if(body.action==='subscribe')serverEnabled=true;
    if(body.action==='unsubscribe')serverEnabled=false;
    if(body.action==='status'){if(failStatus)throw Error('offline');data.enabled=serverEnabled;}
    if(body.action==='test_reminder'&&expireTest){expireTest=false;data={error:'Expired',code:'push_subscription_expired'};code=410;}
    return {ok:code===200,status:code,json:async()=>data};
  }});
  vm.runInContext(source,context);
  return {context,enable,disable,status,testButton,label,calls,worker,
    check:()=>context.refreshBackgroundReminderStatus(),
    reconnect:()=>enable.listeners.click(),test:()=>testButton.listeners.click(),off:()=>disable.listeners.click(),
    loseSubscription:()=>subscription=null,failStatus:()=>failStatus=true,expireTest:()=>expireTest=true,failLocal:()=>localFailure=true,
    disconnectServer:()=>serverEnabled=false,
    gateStatus:()=>{let release;statusGate=new Promise(resolve=>release=resolve);return release;},
    gateTest:()=>{let release;testGate=new Promise(resolve=>release=resolve);return release;},
    stats:()=>({registered,permissionRequests,serverEnabled,subscription,serial,subscribes}),
  };
}

test('A saved activation silently restores a lost subscription without another permission prompt',async()=>{const h=harness();await h.check();h.loseSubscription();assert.equal(await h.check(),true);assert.equal(h.label.textContent,'Notifications on');assert.equal(h.stats().serial,2);assert.equal(h.stats().permissionRequests,0);assert.equal(h.enable.classList.contains('hidden'),true);});

test('A test repairs a disappeared subscription without depending on library saves',async()=>{
  const h=harness();await h.check();h.loseSubscription();await h.test();
  assert.equal(h.calls.filter(row=>row.action==='test_reminder').length,1);
  assert.equal(h.stats().serial,2);assert.equal(h.label.textContent,'Notifications on');
  assert.match(h.status.textContent,/accepted/);
});

test('An expired push endpoint is renewed once and the same test request is retried',async()=>{
  const h=harness();await h.check();h.expireTest();await h.test();
  const tests=h.calls.filter(row=>row.action==='test_reminder');
  assert.equal(tests.length,2);assert.equal(tests[0].requestId,tests[1].requestId);
  assert.notEqual(tests[0].endpoint,tests[1].endpoint);assert.equal(h.stats().serial,2);
  assert.equal(h.testButton.disabled,false);
});

test('Reconnect preserves and re-registers the existing browser subscription',async()=>{
  const h=harness();await h.check();h.disconnectServer();await h.check();
  assert.equal(h.label.textContent,'Notifications on');const oldEndpoint=h.stats().subscription.endpoint;
  await h.reconnect();
  assert.equal(h.stats().subscription.endpoint,oldEndpoint);
  assert.equal(h.stats().serverEnabled,true);assert.equal(h.label.textContent,'Notifications on');
});

test('Prepared reconnect calls subscribe in the tap before awaiting any network work',async()=>{
  const h=harness({missing:true});await h.check();
  const requests=h.calls.length,connecting=h.reconnect();
  assert.equal(h.stats().subscribes,1,'subscribe starts synchronously in the click handler');
  assert.equal(h.calls.length,requests,'no key fetch or server request precedes subscribe');
  await connecting;assert.equal(h.label.textContent,'Notifications on');
});

test('Permission refusal blocks reminders while temporary network failure preserves the subscription',async()=>{
  const blocked=harness({permission:'denied'});await blocked.check();
  assert.equal(blocked.enable.disabled,true);assert.equal(blocked.testButton.disabled,true);
  assert.equal(blocked.disable.classList.contains('hidden'),true);assert.match(blocked.status.textContent,/blocked/);
  const h=harness();await h.check();h.failStatus();await h.check();
  assert.equal(h.disable.classList.contains('hidden'),false);assert.equal(h.enable.classList.contains('hidden'),true);
  assert.equal(h.testButton.disabled,true);assert.match(h.label.textContent,/awaiting connection/);
  assert.equal(h.stats().serial,1);
});

test('Turning reminders off wins over an older status response',async()=>{
  const h=harness();await h.check();const release=h.gateStatus();
  const checking=h.check();await new Promise(resolve=>setImmediate(resolve));
  const turningOff=h.off();release();await Promise.all([checking,turningOff]);
  assert.equal(h.stats().serverEnabled,false);assert.equal(h.stats().subscription,null);
  assert.equal(h.label.textContent,'Notifications off');assert.equal(h.disable.classList.contains('hidden'),true);
  assert.equal(h.testButton.disabled,true);
});

test('Signing back in does not silently restore a deliberately disabled device',async()=>{
  const h=harness();await h.check();h.failLocal();await h.off();
  await h.context.syncExistingBackgroundPush();
  assert.equal(h.calls.filter(row=>row.action==='subscribe').length,0);
  assert.equal(h.stats().serverEnabled,false);assert.equal(h.testButton.disabled,true);
});

test('Permission is requested synchronously from the enable action',async()=>{
  const h=harness({permission:'default',missing:true});const connecting=h.reconnect();
  assert.equal(h.stats().permissionRequests,1);await connecting;
  assert.equal(h.label.textContent,'Notifications on');
});

test('A test response from a previous account cannot re-enable reminder controls',async()=>{
  const h=harness();await h.check();const release=h.gateTest(),sending=h.test();
  await new Promise(resolve=>setImmediate(resolve));
  h.context.cloudSessionToken='another-account-session';h.context.currentUser={id:'other-account'};
  h.context.setBackgroundReminderStatus('Sign in to manage background reminders.');
  release();await sending;
  assert.equal(h.label.textContent,'Notifications off');assert.equal(h.disable.classList.contains('hidden'),true);
  assert.equal(h.testButton.disabled,true);
});


test('Missing server registration repairs automatically without replacing the phone subscription',async()=>{
  const h=harness();await h.check();const endpoint=h.stats().subscription.endpoint;
  h.disconnectServer();await h.check();
  assert.equal(h.stats().serverEnabled,true);assert.equal(h.stats().subscription.endpoint,endpoint);
  assert.equal(h.stats().subscribes,0);assert.equal(h.stats().permissionRequests,0);
});

test('Offline status preserves device subscription and makes no service requests',async()=>{
  const h=harness();h.context.navigator.onLine=false;await h.check();
  assert.equal(h.calls.length,0);assert.match(h.status.textContent,/saved/);
  assert.equal(h.enable.classList.contains('hidden'),true);
  h.context.navigator.onLine=true;await h.check();assert.equal(h.label.textContent,'Notifications on');
});
test('An IndexedDB activation restores a missing localStorage preference after reopening',async()=>{
 const h=harness({missing:true});h.context.cacheGet=async()=>({userId:'account',value:'on'});h.context.cachePut=async()=>true;
 assert.equal(await h.check(),true);assert.equal(h.stats().subscribes,1);assert.equal(h.stats().permissionRequests,0);
});
test('Safari can request one restoration tap without losing the saved activation',async()=>{
 const h=harness();await h.check();h.loseSubscription();const subscribe=h.worker.pushManager.subscribe;
 h.worker.pushManager.subscribe=async()=>{const error=Error('Gesture required');error.name='NotAllowedError';throw error;};
 assert.equal(await h.check(),false);assert.match(h.status.textContent,/activation is saved/);assert.equal(h.enable.textContent,'Reconnect');assert.equal(h.stats().permissionRequests,0);
 h.worker.pushManager.subscribe=subscribe;await h.reconnect();assert.equal(h.label.textContent,'Notifications on');
});
test('A temporary first-activation service failure preserves the device intent and recovers automatically',async()=>{
 const h=harness({missing:true}),fetch=h.context.fetch;
 h.context.fetch=async(url,request)=>{if(JSON.parse(request.body).action==='subscribe')throw Error('Offline');return fetch(url,request);};
 await h.reconnect();assert.match(h.status.textContent,/activation is saved/i);
 h.context.fetch=fetch;await h.check();assert.equal(h.label.textContent,'Notifications on');assert.equal(h.stats().permissionRequests,0);
});

test('A fresh device with granted browser permission still needs its own initial activation',async()=>{const h=harness({missing:true});await h.check();assert.equal(h.stats().subscribes,0);assert.equal(h.enable.textContent,'Enable notifications');await h.reconnect();h.loseSubscription();await h.check();assert.equal(h.stats().serial,2);assert.equal(h.stats().permissionRequests,0);});

test('Sign-out pauses server delivery and preserves the same activated phone connection for sign-in',async()=>{
 const h=harness();await h.check();const original=h.stats().subscription;
 let finishLogout;const logoutGate=new Promise(resolve=>finishLogout=resolve);
 Object.assign(h.context,{logoutBtn:{addEventListener(name,fn){this[name]=fn;}},localSaveInFlight:null,cloudSaveInFlight:null,authPin:{value:''},updateAuthMode(){},showAuth(){},pinApi:async action=>{assert.equal(action,'logout');await logoutGate;},clearUserState:async()=>{h.context.currentUser=null;h.context.cloudSessionToken='';}});
 h.context.localStorage.removeItem=()=>{};h.context.PIN_SESSION_KEY='session';
 const sync=fs.readFileSync(new URL('../assets/js/sync.js',import.meta.url),'utf8');
 vm.runInContext(sync.slice(sync.indexOf('  logoutBtn.addEventListener'),sync.indexOf('  syncNowBtn.addEventListener')),h.context);
 const signingOut=h.context.logoutBtn.click();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(await h.check(),false,'a foreground repair cannot re-enable delivery during sign-out');
 assert.equal(h.stats().serverEnabled,false);
 finishLogout();await signingOut;
 assert.equal(h.stats().serverEnabled,false,'signed-out device receives no account reminders');
 assert.equal(h.stats().subscription,original,'sign-out does not revoke the Apple subscription');
 h.context.currentUser={id:'account'};h.context.cloudSessionToken='new-session';
 assert.equal(h.context.backgroundReminderPreference(),'on');
 await h.context.syncExistingBackgroundPush();
 assert.equal(h.stats().serverEnabled,true);assert.equal(h.stats().subscription,original);
 assert.equal(h.stats().subscribes,0);assert.equal(h.stats().permissionRequests,0);
});

test('Sign-out revokes locally if server pause fails, while saved activation can repair on sign-in',async()=>{
 const h=harness();await h.check();const fetch=h.context.fetch;
 h.context.fetch=async(url,request)=>{if(JSON.parse(request.body).action==='unsubscribe')throw Error('Offline');return fetch(url,request);};
 await h.context.removeBackgroundPush({preserveActivation:true});
 assert.equal(h.stats().subscription,null,'a failed server pause cannot leave the signed-out connection active');
 assert.equal(h.context.backgroundReminderPreference(),'on');
 h.context.fetch=fetch;await h.check();
 assert.ok(h.stats().subscription);assert.equal(h.stats().permissionRequests,0);
});

test('Signing out cannot undo an explicit reminder opt-out',async()=>{
 const h=harness();await h.check();await h.off();
 await h.context.removeBackgroundPush({preserveActivation:true});await h.context.syncExistingBackgroundPush();
 assert.equal(h.context.backgroundReminderPreference(),'off');assert.equal(h.stats().subscription,null);
 assert.equal(h.stats().serverEnabled,false);assert.equal(h.stats().subscribes,0);
});
