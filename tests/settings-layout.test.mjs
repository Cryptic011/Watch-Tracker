import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');

test('Settings puts account identity, security, sync and data in separate destinations',()=>{
 const html=read('index.html'),core=read('assets/js/app-core.js'),passkeys=read('assets/js/passkeys.js');
 const library=html.slice(html.indexOf('<div id="library-view"'),html.indexOf('<div id="settings-view"'));
 const settings=html.slice(html.indexOf('<div id="settings-view"'),html.indexOf('<section id="discovery-view"'));
 assert.doesNotMatch(library,/id="(?:sync-now|logout-btn|profile-name)"/);
 const home=settings.slice(0,settings.indexOf('data-settings-panel'));
 assert.deepEqual([...home.matchAll(/data-settings-open="([^"]+)"/g)].map(m=>m[1]),['account','security','general','reminders','sync','data','maintenance']);
 assert.match(home,/<footer id="settings-footer"><button id="logout-btn"[^>]*>Sign Out<\/button>/);
 for(const [name,ids] of Object.entries({account:['profile-name','profile-email'],security:['new-pin','change-pin-status','recovery-current-pin'],sync:['sync-now','refresh-offline-copy'],data:['settings-data-card']})){
   const panel=settings.split('data-settings-panel="'+name+'"')[1]?.split('data-settings-panel=')[0];
   for(const id of ids)assert.ok(panel.includes('id="'+id+'"'),id+' belongs in '+name);
 }
 assert.match(core,/settingsView\.appendChild\(maintenanceAdminSection\)/);
 assert.ok(core.includes('$("logout-btn").before(whatsNewButton)'));
 assert.ok(core.includes('$("settings-data-card").appendChild(backupSection)'));
 assert.ok(passkeys.includes("$('account-recovery').before(section)"));
});

test('Settings categories use scalable icons and Prior Releases reserves readable metadata width',()=>{
 const html=read('index.html'),dashboard=read('assets/js/dashboard.js'),css=read('assets/css/dashboard.css'),appCss=read('assets/css/app.css'),core=read('assets/js/app-core.js');
 assert.match(html,/settings-category-icon[^>]*aria-hidden="true"><svg viewBox=/);
 assert.ok(dashboard.includes("<strong class=\"release-show-title\"><span>${esc(event.item.title)}</span>${scheduleProgressMarker(event.item,progressMarkers)}</strong><span>${esc(event.label)}"));
 assert.match(css,/\.prior-releases \.release-tba-item\{grid-template-columns:minmax\(0,1fr\) minmax\(145px,40%\)/);
 assert.match(appCss,/\.settings-category-icon svg\{width:24px;height:24px;fill:none;stroke:currentColor/);
 assert.match(appCss,/\.settings-category-row\[data-settings-open="general"\] \.settings-category-icon\{background:linear-gradient/);
 assert.match(css,/@media\(max-width:390px\)\{\.prior-releases \.release-tba-item\{grid-template-columns:minmax\(0,1fr\) minmax\(132px,42%\)/);
 assert.match(html,/id="maintenance-settings-button"[^>]*data-settings-open="maintenance"/);
 assert.match(core,/selected\.dataset\.authorized!=="true"/);
 assert.match(core,/maintenanceAdminSection\.dataset\.settingsPanel="maintenance"/);
 assert.match(read('assets/js/reminders.js'),/maintenanceAdminSection\.dataset\.authorized="true"[\s\S]*maintenance-settings-button/);
});

test('Settings surfaces share the Changelog theme colour rather than fixed lighter greys',()=>{
 const css=read('assets/css/app.css');
 assert.ok(css.includes('.settings-category-menu{background:var(--card)'));
 assert.ok(css.includes('.settings-detail-panel>.profile-card{border-radius:25px;background:var(--card)'));
 assert.ok(!css.includes('background:#292929')&&!css.includes('background:#2b2b2d'));
});

test('Search is a dedicated destination directly after Calendar with no floating launcher',()=>{
 const html=read('index.html');
 const nav=html.match(/<nav class="bottom-tabs"[\s\S]*?<\/nav>/)[0];
 assert.deepEqual([...nav.matchAll(/data-tab="([^"]+)"/g)].map(match=>match[1]),['library','collection','calendar','search','settings']);
 assert.doesNotMatch(html,/id="(?:add-btn|search-input|close-title-search)"/);
 assert.match(html,/data-tab="search" aria-controls="discovery-view"/);
 assert.match(html,/id="discovery-view"[^>]*role="region"/);
});
test('Verified fixes are committed in source, not injected during deployment',()=>{
 const html=read('index.html'),editor=read('assets/js/editor.js'),sync=read('assets/js/sync.js'),css=read('assets/css/app.css'),workflow=read('.github/workflows/pages.yml');
 assert.match(html,/<meta name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover" \/>/);
 assert.match(editor,/available\.length\?Math\.max\(0,\.\.\.available\.filter\(episode=>episode<=requested\)\):requested/);
 assert.match(sync,/toMillis\(raw\.updatedAt\|\|raw\.date\)>toMillis\(prev\.updatedAt\|\|prev\.date\)/);
 assert.match(css,/max-height:90vh;max-height:90dvh/);
 assert.doesNotMatch(workflow,/apply_fixes\.py/);
});
