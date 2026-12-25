const assert=require('node:assert/strict');

module.exports=async function checkOwnerSignIn(browser,base){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  try{
    const owner={id:'owner',email:'owner@example.test',displayName:'Robert Test'};
    const other={id:'other',email:'other@example.test',displayName:owner.displayName};
    const attempts=[],errors=[];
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
      if(!req.url().includes('/functions/v1/watchlog-pin'))return reply({ok:true,enabled:false});
      const body=req.postDataJSON(),token=req.headers()['x-watchlog-session'];
      if(body.action==='login'){
        attempts.push(body.email);
        const account=body.email===owner.email?owner:other;
        if(body.pin!=='1234')return reply({code:'invalid_login',error:'Email or PIN is incorrect.'},401);
        return reply({ok:true,account,items:[],revision:0,sessionToken:account.id});
      }
      if(body.action==='load')return reply({ok:true,account:token===owner.id?owner:other,items:[],revision:0});
      if(body.action==='maintenance_admin_status')return token===owner.id?reply({ok:true,canManage:true}):reply({code:'forbidden'},403);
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
    await page.evaluate(()=>noteCloudSyncFailure({status:401},{
      accountId:String(currentUser.id),token:cloudSessionToken,generation:persistenceGeneration
    }));
    await page.getByRole('heading',{name:'Welcome back, Robert'}).waitFor();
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
    await email.fill(other.email);await login();await logout();
    assert.equal(await email.isVisible(),true);
    assert.equal(await hint(),null,'a matching display name does not grant the shortcut');
    await page.reload();await email.waitFor();
    assert.equal(await page.locator('#auth-toggle').textContent(),'Create an account');
    assert.deepEqual(errors,[]);
    console.log(browser.browserType().name()+': owner PIN-only return, PIN rejection, switch account and ordinary sign-in passed');
  }finally{await context.close();}
};
