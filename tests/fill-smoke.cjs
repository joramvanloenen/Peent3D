const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
const fixture=require('./fill-fixture.cjs');
(async()=>{
 let app,server;const errors=[];
 try{
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4177','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4177')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960}});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4177/?smoke=1');
  const waitStatus=async pattern=>page.waitForFunction(p=>new RegExp(p,'i').test(document.getElementById('status')?.textContent||'')&&document.getElementById('operation-progress').hidden,pattern,{timeout:180000});
  await waitForSuccessfulBake(page);
  const canvas=page.locator('#viewport canvas').first();
  const read=(point,effect=false)=>page.evaluate(([u,v,e])=>window.__peentReadPaintPixel(u,v,e),[...point,effect]);
  // 3D raycast selects the same triangle ID as the baked atlas.
  await page.locator('#tool-fill').click();
  await page.locator('#btn-color-paint').click();
  const b=await canvas.boundingBox(),x=b.x+b.width*.5,y=b.y+b.height*.5;
  const hit=await page.evaluate(([x,y])=>window.__peentPick3D(x,y),[x,y]);
  assert.ok(hit,'Default cube should be pickable in 3D');
  await page.mouse.click(x,y);await waitStatus('Triangle fill');
  assert.equal((await read(hit))[0],255);
  await page.locator('#btn-undo-paint').click();assert.equal((await read(hit))[0],0);
  console.log('3D triangle fill and undo passed');
  // Import explicit n-gons and split UV edges.
  await page.locator('#mesh-file').setInputFiles({name:'fill-fixture.obj',mimeType:'text/plain',buffer:Buffer.from(fixture.obj)});
  await page.locator('#uv-unwrap-dialog').waitFor({state:'visible',timeout:30000});
  await page.locator('#uv-keep').click();await waitStatus('Mesh imported');
  await page.locator('#btn-mesh-maps').click();await page.locator('#btn-bake').click();await waitForSuccessfulBake(page);
  await page.locator('#tab-uv').click();
  await page.locator('#tool-fill').click();await page.locator('#btn-color-paint').click();
  assert.equal(await page.locator('#tool-fill').getAttribute('aria-pressed'),'true');
  await page.locator('#channel-view').selectOption('paintMask');
  async function clickUV([u,v]){
    const rect=await canvas.boundingBox(),size=Math.min(rect.width,rect.height);
    await page.mouse.click(rect.x+rect.width/2+(u-.5)*size,rect.y+rect.height/2+(.5-v)*size);
  }
  async function check(count,value=255,effect=false){
   for(let i=0;i<fixture.points.length;i++){
    const expected=i<count?value:0,p=await read(fixture.points[i],effect);
    assert.equal(p[0],expected,'Unexpected region pixel at triangle '+i+': '+p);
    if(effect)assert.equal(p[3],i<count?255:0,'Unexpected correction coverage at triangle '+i);
   }
  }
  for(const [mode,count] of [['triangle',1],['polygon',2],['uv',4],['mesh',6]]){
   await page.locator('#fill-mode-'+mode).click();
   await clickUV(fixture.points[0]);await waitStatus((mode==='uv'?'UV chunk':mode)+' fill');
   await check(count);
   await page.locator('#btn-undo-paint').click();await check(0);
   await page.locator('#btn-redo-paint').click();await check(count);
   await page.locator('#btn-undo-paint').click();await check(0);
   console.log(mode+' fill and undo/redo passed');
  }
  // White mesh fill followed by black polygon fill affects only that polygon.
  await page.locator('#fill-mode-mesh').click();await clickUV(fixture.points[0]);await waitStatus('Mesh fill');
  await page.locator('#fill-mode-polygon').click();await page.locator('#fill-invert').click();
  await clickUV(fixture.points[0]);await waitStatus('Polygon fill');
  for(let i=0;i<8;i++)assert.equal((await read(fixture.points[i]))[0],i>=2&&i<6?255:0);
  // Fill a procedural mask non-destructively with an explicit gray override.
  await page.locator('#context-generator').click();
  await page.locator('#mask-add-type').selectOption('14');await page.locator('#btn-add-smart-mask').click();
  await page.locator('#context-paint').click();await page.locator('#paint-target-effect').click();
  await page.locator('#tool-fill').click();await page.locator('#fill-mode-uv').click();
  const value=page.locator('#quick-fill-value');
  await value.fill('0.4');await value.press('Tab');
  await clickUV(fixture.points[0]);await waitStatus('UV chunk fill');
  await check(4,102,true);
  await page.locator('#btn-undo-paint').click();await check(0,0,true);
  await page.locator('#btn-redo-paint').click();await check(4,102,true);
  assert.deepEqual(errors,[]);
  console.log('All GPU fill modes passed on color layers and smart mask correction textures.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
