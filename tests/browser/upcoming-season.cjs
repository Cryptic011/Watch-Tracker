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
    for(const width of [320,390,440,680,320]){
      await page.setViewportSize({width,height:844});
      // Read the heading and poster in the same frame while the sheet moves.
      // Check both the resize itself and the final size after the transition.
      const frames=await page.locator('.gallery-season-list').evaluate(async list=>{
        const poster=list.querySelector('.gallery-season-poster'),heading=list.querySelector('.gallery-episodes-heading');
        const measure=()=>{
          const box=poster.getBoundingClientRect();
          return {gap:box.top-heading.getBoundingClientRect().bottom,width:box.width,height:box.height};
        };
        const initial=measure();
        await new Promise(requestAnimationFrame);
        const next=measure();
        await Promise.all(poster.getAnimations().map(animation=>animation.finished));
        return [initial,next,measure()];
      });
      for(const frame of frames){
        assert.ok(frame.gap>=12,'poster gap at '+width+'px was '+frame.gap+'px');
        assert.ok(Math.abs(frame.height-frame.width*1.5)<1);
      }
      assert.ok(Math.abs(frames.at(-1).width-Math.min(70,Math.max(48,width*.136)))<1,'poster retains responsive dimensions');
    }
    await season.locator('summary').click();
    await season.locator('[data-gallery-episode="1:1"]').waitFor();
    assert.equal(await season.locator('[data-gallery-toggle-episode]').count(),0,'unreleased episodes cannot be marked as watched');
    assert.deepEqual(errors,[]);
    console.log(browser.browserType().name()+': upcoming season replaces empty episode card with space above the poster');
  }finally{await page.close();}
};
