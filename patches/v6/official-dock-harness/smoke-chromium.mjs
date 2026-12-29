/** Isolated browser smoke of actual single-file bundle; no real user data/provider/network. */
import assert from "node:assert/strict";
import {access,readFile} from "node:fs/promises";
import {constants} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
const upstream=resolve(process.argv[2]);
const file=resolve(process.argv[3]);
const candidates=[process.argv[4],process.env.CHROME_BIN,"/usr/bin/google-chrome","/usr/bin/google-chrome-stable","/usr/bin/chromium","/usr/bin/chromium-browser"].filter(Boolean);
let executable;
for(const possible of candidates){try{await access(possible,constants.X_OK);executable=possible;break;}catch{}}
if(!executable){console.log("SKIP: no installed Chromium test browser; APK remains compile-only.");process.exit(77);}
const source=await readFile(file,"utf8");
assert.match(source,/Content-Security-Policy/);
assert.match(source,/connect-src data: blob:/);
assert.match(source,/OpenBotDockHost/);
const {chromium}=await import(pathToFileURL(join(upstream,"node_modules/playwright-core/index.mjs")).href);
const browser=await chromium.launch({executablePath:executable,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader"]});
const errors=[],requests=[];
async function page(mode){
  const context=await browser.newContext({viewport:{width:96,height:380},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push((error.stack??error.message).slice(0,650)));
  page.on("request",request=>{if(/^https?:/i.test(request.url()))requests.push(request.url().split("?")[0].slice(0,150));});
  await page.route("**/*",route=>/^https?:/i.test(route.request().url())?route.abort():route.continue());
  await page.addInitScript(()=>{window.fixtureEvents=[];window.OpenBotNativeDock={postMessage:s=>window.fixtureEvents.push(JSON.parse(s))};});
  await page.goto(pathToFileURL(file).href,{waitUntil:"load",timeout:60000});
  await page.waitForFunction(()=>Boolean(window.OpenBotDockHost)&&window.fixtureEvents.some(e=>e.type==="ready"),{},{timeout:30000});
  assert.equal(await page.evaluate(()=>window.fixtureEvents.filter(e=>e.type==="seats").length),0);
  await page.evaluate(mode=>{
    window.fixtureSnapshot={mode,connected:true,observedAtMs:Date.now(),
      agents:[{id:"fixture-a",name:"Fixture Agent",state:"working",avatarSeed:"fixture-a",avatarHue:100},
        {id:"fixture-b",name:"Fixture Second",state:"idle",avatarSeed:"fixture-b",avatarHue:30}],
      channels:[{id:"fixture-group",name:"Fixture Group",state:"idle",memberAgentIds:["fixture-a"]}],
      seats:[{kind:"agent",id:"fixture-a"},{kind:"channel",id:"fixture-group"}],
      chats:[{kind:"agent",id:"fixture-a",working:false,messages:[{id:"fixture-msg",author:"agent",body:"Local browser fixture only",time:"12:00"}]}]};
    window.OpenBotDockHost.applySnapshot(window.fixtureSnapshot);
  },mode);
  await page.waitForFunction(()=>document.querySelectorAll(".agent-dock-seat-list .agent-dock-seat").length===2,{},{timeout:15000});
  assert.equal(await page.locator(".agent-dock-seat-list .agent-dock-seat").count(),2);
  assert.equal(await page.locator(".agent-dock-add").count(),1);
  const bounds=await page.locator(".agent-dock-seat-list .agent-dock-seat-button").first().boundingBox();
  assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=96&&bounds.y>=0&&bounds.y+bounds.height<=380,"whole seat lies inside narrow phone viewport");
  console.log("Rendered original rail in 96dp cursor-local viewport:",mode);
  // Simulate the same expansion native WebView host performs.
  await page.setViewportSize({width:478,height:640});
  if(process.env.DOCK_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.DOCK_SCREENSHOT_DIR,mode+"-rail.png")});
  await page.getByRole("button",{name:"Chat with Fixture Agent",exact:true}).click({timeout:10000});
  await page.waitForFunction(()=>window.fixtureEvents.some(e=>e.type==="openChanged"&&e.seat?.id==="fixture-a"),{},{timeout:10000});
  await page.waitForSelector(".agent-dock-panel[data-open]",{timeout:10000});
  if(process.env.DOCK_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.DOCK_SCREENSHOT_DIR,mode+"-panel.png")});
  if(mode==="overlay") {
    assert.equal(await page.getByText("Local browser fixture only",{exact:true}).count(),0);
    await page.evaluate(()=>window.OpenBotDockHost.close());
    await page.waitForFunction(()=>!document.querySelector(".agent-dock-panel[data-open]"),{},{timeout:10000});
    await page.setViewportSize({width:96,height:380});
    await page.locator(".agent-dock-add").click({timeout:10000});
    await page.waitForFunction(()=>window.fixtureEvents.some(e=>e.type==="menu"&&e.open),{},{timeout:10000});
    await page.setViewportSize({width:400,height:640});
    await page.getByText("Fixture Second",{exact:true}).click({timeout:10000});
    await page.waitForFunction(()=>document.querySelectorAll(".agent-dock-seat-list .agent-dock-seat").length===3,{},{timeout:10000});
    assert.ok(await page.evaluate(()=>window.fixtureEvents.some(e=>e.type==="seats"&&e.seats.some(s=>s.id==="fixture-b"))));
    assert.equal(await page.evaluate(()=>window.fixtureEvents.filter(e=>e.type==="send").length),0);
    // A temporary empty disconnected snapshot must never erase a pinned local seat.
    const eventCount=await page.evaluate(()=>window.fixtureEvents.filter(e=>e.type==="seats").length);
    await page.evaluate(()=>window.OpenBotDockHost.applySnapshot({mode:"overlay",connected:false,observedAtMs:Date.now(),agents:[],channels:[]}));
    await page.waitForFunction(()=>document.querySelectorAll(".agent-dock-seat-list .agent-dock-seat").length===0,{},{timeout:10000});
    assert.equal(await page.evaluate(()=>window.fixtureEvents.filter(e=>e.type==="seats").length),eventCount);
    await page.evaluate(()=>window.OpenBotDockHost.applySnapshot({...window.fixtureSnapshot,observedAtMs:Date.now()}));
    await page.waitForFunction(()=>document.querySelectorAll(".agent-dock-seat-list .agent-dock-seat").length===3,{},{timeout:10000});
    console.log("Reconnect restored the original three local seats");
  } else {
    await page.getByText("Local browser fixture only",{exact:true}).waitFor({timeout:10000});
    await page.evaluate(()=>window.OpenBotDockHost.applySnapshot({...window.fixtureSnapshot,observedAtMs:Date.now(),
      chats:[{...window.fixtureSnapshot.chats[0],messages:[{...window.fixtureSnapshot.chats[0].messages[0],body:"Streamed new bot text"}]}]}));
    await page.getByText("Streamed new bot text",{exact:true}).waitFor({timeout:10000});
    await page.setViewportSize({width:360,height:480});
    const panel=await page.locator(".agent-dock-panel[data-open]").boundingBox();
    assert.ok(panel&&panel.x>=-2&&panel.x+panel.width<=362&&panel.y>=-2&&panel.y+panel.height<=482,"open panel fits small phone");
    await page.setViewportSize({width:478,height:640});
    // Only a trusted UI click on the real official composer may reach the mock host.
    await page.locator(".agent-dock-panel [contenteditable=true]").fill("Fixture explicit send");
    await page.locator(".agent-dock-panel button[type=submit]").click({timeout:10000});
    await page.waitForFunction(()=>window.fixtureEvents.some(e=>e.type==="send"),{},{timeout:10000});
    const event=await page.evaluate(()=>window.fixtureEvents.find(e=>e.type==="send"));
    assert.equal(event.text,"Fixture explicit send");
    assert.deepEqual(event.seat,{kind:"agent",id:"fixture-a"});
    assert.equal(await page.evaluate(id=>window.OpenBotDockHost.replySend(id,{messageId:"fixture-receipt"}),event.requestId),true);
    assert.equal(await page.evaluate(id=>window.OpenBotDockHost.replySend(id,{messageId:"duplicate"}),event.requestId),false);
  }
  await context.close();
}
try{
  await page("overlay");
  await page("in-app");
  assert.deepEqual(requests,[],"Dock must not initiate any remote HTTP(S) request");
  assert.deepEqual(errors,[],"Browser page errors");
  console.log("PASS: original AgentDock seats+open+add in file:// Chromium, overlay no chat preview/send, explicit in-app composer send receipt once, no remote requests");
}finally{
  if(errors.length)console.error("Browser errors:",errors);
  await browser.close();
}
