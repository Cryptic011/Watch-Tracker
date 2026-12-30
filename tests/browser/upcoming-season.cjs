const assert=require('node:assert/strict');

module.exports=async function checkUpcomingSeason(browser,base){
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',colorScheme:'dark'});
  try{
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{ok:true,maintenance:false}}));
    await page.goto(base);
    await page.evaluate(()=>{
      setAuthScreenVisible(false);
      const item={id:'preview-test',title:'Upcoming series',type:'Series',status:'Planned',releasedEpisodes:{1:[]}};
      WatchLogGallery.mount(document.createElement('div'),[],{
        ...galleryOptions(false,true),showsRoot:null,features:null,items:()=>[item],
        released:()=>item.releasedEpisodes,watched:()=>({}),next:()=>null,last:()=>null,reminder:()=>'',
        trackerArtwork:(_item,receive)=>{window.deliverPreview=receive;return null;},
        refreshEpisodes:()=>true,titleDetails:async()=>({})
      });
      WatchLogGallery.open(item.id);
    });
    const empty=page.locator('[data-gallery-episodes-empty]'),retry=empty.locator('button');
    await retry.waitFor();
    assert.ok(await empty.evaluate(node=>node.querySelector('button').getBoundingClientRect().top-node.querySelector('p').getBoundingClientRect().bottom>=12));
    await retry.click();
    assert.equal(await retry.isEnabled(),true,'refresh stays available when no details were found');
    await page.evaluate(()=>{
      const preview={episodeTitles:{1:{1:'Pilot'}},episodeDescriptions:{1:{1:'The first case.'}},episodeReleaseDates:{1:{1:'2099-01-07T03:00:00Z'}}};
      window.deliverPreview(preview);
      window.deliverPreview(preview);
    });
    const season=page.locator('.gallery-season');
    assert.equal(await season.count(),1,'repeated previews must not duplicate the season');
    assert.equal(await empty.isVisible(),false,'the unavailable message and retry must disappear together');
    assert.equal(await season.locator('[data-gallery-season]').count(),0);
    for(const width of [320,390,440]){
      await page.setViewportSize({width,height:844});
      const heading=await page.locator('.gallery-episodes-heading').boundingBox();
      const poster=await season.locator('.gallery-season-poster').boundingBox();
      assert.ok(poster.y-heading.y-heading.height>=12,'poster has room above it at '+width+'px');
      assert.ok(Math.abs(poster.height-poster.width*1.5)<1);
    }
    await season.locator('summary').click();
    await season.locator('[data-gallery-episode="1:1"]').waitFor();
    assert.equal(await season.locator('[data-gallery-toggle-episode]').count(),0,'unreleased episodes cannot be marked as watched');
    assert.deepEqual(errors,[]);
    console.log(browser.browserType().name()+': upcoming season replaces empty episode card with space above the poster');
  }finally{await page.close();}
};
