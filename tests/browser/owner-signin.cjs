const assert=require('node:assert/strict');

module.exports=async function checkOwnerSignIn(browser,base){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  try{
    const owner={id:'owner',email:'owner@example.test',displayName:'Robert Test'};
    const other={id:'other',email:'other@example.test',displayName:owner.displayName};
    const attempts=[],errors=[];
    let adminPin='',adminToken='',created=0,changelogRequests=0;
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror',error=>errors.push(error.message));
    await context.route('**/*',async route=>{
      const req=route.request();
      if(req.url().startsWith(base))return route.continue();
      const headers={'access-control-allow-origin':base,'access-control-allow-methods':'POST, GET, OPTIONS',
        'access-control-allow-headers':req.headers()['access-control-request-headers']||'content-type,x-watchlog-session'};
      const reply=(json,status=200)=>route.fulfill({headers,json,status});
      if(req.method()==='OPTIONS')return route.fulfill({headers,status:204,body:''});
      if(new URL(req.url()).hostname==='api.github.com'){changelogRequests++;const run=(id,sha,n)=>({id,head_sha:sha,head_branch:'main',path:'.github/workflows/pages.yml',run_number:n,run_attempt:1,conclusion:'success',created_at:'2026-10-23T23:56:13Z',head_commit:{message:'Verified prior deployment '+n}});return reply({workflow_runs:[run(1,'a'.repeat(40),800),run(2,'b'.repeat(40),775)]});}
      if(!req.url().includes('/functions/v1/watchlog-pin'))return reply({ok:true,enabled:false});
      const body=req.postDataJSON(),token=req.headers()['x-watchlog-session'];
      if(body.action==='login'){
        attempts.push(body.email);
        const account=body.email===owner.email?owner:other;
        if(body.pin!=='1234')return reply({code:'invalid_login',error:'Email or PIN is incorrect.'},401);
        return reply({ok:true,account,items:[],revision:0,sessionToken:account.id});
      }
      if(body.action==='load')return reply({ok:true,account:token===owner.id?owner:other,items:[],revision:0});
      if(body.action.startsWith('admin_')||body.action==='maintenance_admin_status'){
        if(token!==owner.id)return reply({code:'forbidden'},403);
        if(body.action==='admin_pin_status')return reply({ok:true,configured:!!adminPin,locked:false});
        if(body.action==='admin_pin_setup'){
          created++;
          if(adminPin)return reply({code:'already_configured'},409);
          adminPin=body.pin;return reply({ok:true,configured:true});
        }
        if(body.action==='admin_pin_verify'||body.action==='admin_pin_change'){
          if(body.action==='admin_pin_change'&&adminToken&&body.adminToken===adminToken)adminPin=body.pin;
          if(body.pin!==adminPin)return reply({error:'Incorrect Admin PIN.',code:'invalid_pin'},401);
          adminToken+='unlocked';
          return reply({ok:true,adminToken,expiresAt:new Date(Date.now()+1200000).toISOString()});
        }
        if(!adminToken||body.adminToken!==adminToken)return reply({code:'admin_locked'},403);
        if(body.action==='admin_dashboard')return reply({ok:true,stats:{accounts:2,titles:13,activeSessions:1},users:[other],audit:[]});
        if(body.action==='maintenance_admin_status')return reply({ok:true,maintenance:false,message:'Test message'});
      }
      return reply({ok:true,results:[]});
    });
    const email=page.locator('#auth-email'),pin=page.locator('#auth-pin'),submit=page.locator('#auth-submit');
    const login=async()=>{
      await pin.fill('1234');await submit.click();
      await page.locator('#auth-screen').waitFor({state:'hidden'});
      await page.waitForFunction(()=>!document.getElementById('auth-submit').disabled);
    };
    const logout=async()=>{
      await page.locator('.bottom-tabs [data-tab="settings"]').click();
      await page.locator('#logout-btn').click();
      await pin.waitFor();
    };
    await page.goto(base);
    await email.fill(owner.email);await login();
    await page.locator('.bottom-tabs [data-tab="settings"]').click();
    await page.locator('#admin-settings-button').click();
    const adminInput=page.locator('#admin-pin');
    assert.equal(await page.locator('#admin-changelog-button').isVisible(),false);
    await page.evaluate(()=>document.getElementById('admin-changelog-button').click());
    assert.equal(await page.locator('#changelog-dialog').isVisible(),false,'locked Admin cannot open technical history');
    assert.equal(changelogRequests,0);
    await adminInput.fill('012');
    await page.locator('#admin-pin-setup').click();
    assert.match(await page.locator('#admin-lock-status').innerText(),/four digits/);
    assert.equal(created,0);
    await adminInput.fill('0123');
    await page.locator('#admin-pin-setup').click();
    await page.locator('#admin-system-health').getByText('Operational').waitFor();
    assert.equal(adminPin,'0123');
    assert.equal(await page.locator('#admin-stat-titles').innerText(),'13');
    assert.equal(await page.locator('[data-settings-meta="changelog"]').textContent(),(await page.locator('#quick-build').textContent()).trim());
    await page.locator('#admin-changelog-button').click();
    await page.waitForFunction(()=>!pushStatusesInFlight&&document.querySelector('.changelog-entry'));
    assert.equal(changelogRequests,1,'workflow history loads only after Admin unlock');
    assert.match(await page.locator('#changelog-history-status').innerText(),/\d+ successful deployments/);
    assert.equal(await page.locator('.changelog-entry[data-commit-sha="'+('a'.repeat(40))+'"]').count(),1);
    assert.equal(await page.locator('.changelog-entry[data-commit-sha="'+('b'.repeat(40))+'"]').count(),1);
    assert.match(await page.locator('.changelog-entry[data-commit-sha="'+('a'.repeat(40))+'"] .changelog-date').textContent(),/24 October 2026.*00:56 UK/);
    await page.locator('.changelog-entry summary').first().click();
    await page.evaluate(()=>{pushStatusesLoadedAt=0;return loadPushStatuses();});
    assert.equal(await page.locator('.changelog-entry').first().getAttribute('open'),'','status refresh preserves the expanded release');
    await page.evaluate(()=>lockAdmin());
    await page.locator('#admin-unlock').waitFor();
    assert.equal(await page.locator('#changelog-dialog').isVisible(),false,'locking Admin closes an open technical changelog');
    assert.equal(await page.locator('.changelog-entry').count(),0,'locking Admin clears rendered history');
    await adminInput.fill('0123');await adminInput.press('Enter');
    await page.locator('#admin-system-health').getByText('Operational').waitFor();
    await page.locator('#admin-new-pin').fill('4567');
    await page.locator('#admin-change-pin').click();
    await page.locator('#admin-pin-change-status').getByText(/Admin PIN changed/).waitFor();
    assert.equal(adminPin,'4567');
    await page.locator('#admin-lock-now').click();
    await page.locator('#admin-unlock').waitFor();
    assert.equal(await page.locator('#admin-users-list').textContent(),'');
    assert.equal(await adminInput.inputValue(),'');
    await adminInput.fill('0123');await adminInput.press('Enter');
    await page.locator('#admin-lock-status').getByText('Incorrect Admin PIN.').waitFor();
    await adminInput.fill('4567');await adminInput.press('Enter');
    await page.locator('#admin-system-health').getByText('Operational').waitFor();
    assert.equal(created,1);
    await page.evaluate(()=>noteCloudSyncFailure({status:401},{
      accountId:String(currentUser.id),token:cloudSessionToken,generation:persistenceGeneration
    }));
    await page.getByRole('heading',{name:'Welcome back, Robert'}).waitFor();
    assert.equal(await page.locator('#admin-users-list').textContent(),'');
    assert.equal(await page.evaluate(()=>adminToken),'');
    assert.equal(await email.inputValue(),'','session expiry must not repopulate the hidden email');
    await page.locator('#forgot-pin').click();
    assert.equal(await page.locator('#recover-email').inputValue(),'','recovery after expiry keeps the owner address private');
    await page.locator('#close-recover-account').click();
    await login();await logout();
    assert.equal(await email.isVisible(),false);
    const hint=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('watchlog_owner_hint_v1')));
    assert.deepEqual(await hint(),{email:owner.email,firstName:'Robert'});
    await page.reload();
    await page.getByRole('heading',{name:'Welcome back, Robert'}).waitFor();
    assert.equal(await email.isVisible(),false);
    assert.equal(await pin.inputValue(),'');
    assert.equal(await email.inputValue(),'');
    await page.locator('#forgot-pin').click();
    assert.equal(await page.locator('#recover-email').inputValue(),'');
    await page.locator('#close-recover-account').click();
    await page.evaluate(()=>localStorage.clear());
    await page.reload();
    await email.waitFor();
    assert.equal(await email.inputValue(),'');
    await email.fill(owner.email);await login();await logout();
    await pin.fill('0000');await submit.click();
    await page.locator('#auth-message.error').waitFor();
    assert.equal(await pin.inputValue(),'');
    await login();
    assert.deepEqual(attempts,Array(5).fill(owner.email),'every PIN must reach normal account verification');
    await logout();
    await pin.fill('12');
    await page.getByRole('button',{name:'Switch account'}).click();
    assert.equal(await email.inputValue(),'');
    assert.equal(await pin.inputValue(),'');
    assert.equal(await hint(),null);
    await email.fill(other.email);await login();
    await page.locator('.bottom-tabs [data-tab="settings"]').click();
    assert.equal(await page.locator('#admin-settings-button').isVisible(),false);
    assert.equal(await page.locator('#admin-changelog-button').isVisible(),false);
    await page.locator('#whats-new-button').click();
    assert.equal(await page.locator('#whats-new-title').innerText(),'What’s New');
    await page.locator('#close-whats-new').click();
    await logout();
    assert.equal(await email.isVisible(),true);
    assert.equal(await hint(),null,'a matching display name does not grant the shortcut');
    await page.reload();await email.waitFor();
    assert.equal(await page.locator('#auth-toggle').textContent(),'Create an account');
    assert.deepEqual(errors,[]);
    console.log(browser.browserType().name()+': owner PIN-only return, PIN rejection, switch account and ordinary sign-in passed');
  }finally{await context.close();}
};
