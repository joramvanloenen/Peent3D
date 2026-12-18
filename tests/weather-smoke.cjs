const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {unzipSync}=require('fflate');
const near=(actual,expected,tol=.035)=>assert.ok(Math.abs(actual-expected)<tol,'Expected '+expected+' got '+actual);
(async()=>{
 let app,server;const errors=[];
 try{
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4183','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4183')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960},acceptDownloads:true});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4183/?smoke=1');await waitForSuccessfulBake(page);

  const click=id=>page.locator('#'+id).click(),select=(id,v)=>page.locator('#'+id).selectOption(String(v));
  await select('new-layer-preset',1);await click('btn-add-layer');await click('context-weather');
  await page.evaluate(()=>window.__peentTestCamera([5,0,0]));
  const box=await page.locator('#viewport canvas').first().boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  const uv=await page.evaluate(([x,y])=>window.__peentPick3D(x,y),[x,y]);
  const read=(key='damage')=>page.evaluate(([k,p])=>window.__peentWeatherPixel(k,...p),[key,uv]);
  const hit=()=>page.mouse.click(x,y);
  await hit();const first=await read();console.log({uv,first});assert.ok(first[0]>0&&first[3]<.1);
  for(let i=0;i<5;i++)await hit();
  const worn=await read();console.log({worn});assert.ok(worn[3]>.65&&worn[0]>first[0]);
  await click('weather-reset');await select('weather-profile',1);
  const force=page.locator('.number-control:has(label:text-is("Force")) input[type=number]');
  await force.fill('1.5');await force.press('Tab');await hit();
  const dent=await read();console.log({dent});assert.ok(dent[2]>.1&&dent[3]===0);
  await select('weather-kind',2);await hit();assert.ok((await read('climate'))[0]>.4);
  await select('weather-kind',3);await hit();assert.ok((await read('climate'))[2]>.1);
  await click('weather-age');await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  const climate=await read('climate');console.log({climate});assert.ok(climate[1]>0);
  await page.screenshot({path:path.join(__dirname,'smoke-weather.png')});
  const exp=page.waitForEvent('download');await click('btn-export');
  const files=unzipSync(new Uint8Array(await fs.readFile(await (await exp).path())));
  assert.equal(Object.keys(files).filter(name=>name.startsWith('Weather_')).length,8);
  const save=page.waitForEvent('download');await click('btn-project');const bytes=await fs.readFile(await (await save).path());
  await page.locator('#project-file').setInputFiles({name:'weather.peent',mimeType:'application/octet-stream',buffer:bytes});
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Project loaded',null,{timeout:60000});
  assert.deepEqual(await read('climate'),climate);
  await click('btn-duplicate-layer');await page.waitForFunction(()=>document.querySelectorAll('#layer-list .layer').length===6);
  assert.deepEqual(await read('climate'),climate);
  await click('context-weather');await click('weather-reset');await select('weather-profile',2);await click('weather-storm');
  await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  assert.equal((await read('climate'))[1],0);
  const waitStatus=async pattern=>page.waitForFunction(p=>new RegExp(p,'i').test(document.getElementById('status')?.textContent||''),pattern,{timeout:180000});
  async function importAndBake(height,split=true){
   const obj=['o Hinge','v 0 0 0','v 1 0 0','v 0 1 0',height?'v 0 0 '+height:'v 0 -1 0',
   'vt .05 .1','vt .45 .1','vt .05 .45',
   ...(split?['vt .95 .55','vt .55 .55','vt .55 .9']:['vt .45 .1','vt .05 .1','vt .05 .01']),
   'vn 0 0 1','vn 0 1 0','f 1/1/1 2/2/1 3/3/1','f 2/4/2 1/5/2 4/6/2'].join('\n');
   await page.locator('#mesh-file').setInputFiles({name:'hinge.obj',mimeType:'text/plain',buffer:Buffer.from(obj)});
   await page.locator('#uv-unwrap-dialog').waitFor({state:'visible',timeout:30000});
   await page.locator('#uv-keep').click();await waitStatus('Mesh imported');
   await page.locator('#btn-mesh-maps').click();await page.locator('#btn-bake').click();await waitForSuccessfulBake(page);
  }
  await importAndBake(1);
  await click('context-weather');await select('weather-profile',1);await click('weather-age');
  await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  const [crease,flat]=await page.evaluate(()=>[.105,.21].map(v=>window.__peentWeatherPixel('climate',.20,v)));
  console.log({crease,flat});
  assert.ok(crease[0]>flat[0]&&crease[1]>flat[1],'Real recess retains more water and oxidizes faster');
  assert.deepEqual(errors,[]);console.log('Weather state and project restore passed.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
