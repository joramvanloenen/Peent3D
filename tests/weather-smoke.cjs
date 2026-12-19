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
  assert.equal(worn[1],0,'An impact must not stamp a scratch');
  const material=()=>page.evaluate(p=>['baseColor','height','normal'].map(name=>window.__peentReadMaterialPixel(name,...p)),uv);
  await select('weather-kind',2);await hit();
  await page.waitForTimeout(500);
  const fresh=await material();
  assert.ok(fresh[1][0]<.46,'Exposed substrate is below the coating');
  assert.ok((await page.evaluate(p=>window.__peentReadMaterialPixel('metalness',...p),uv))[0]>.7,'Chipped coating exposes base metal');
  await click('weather-age');await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  const aged=await material();
  console.log({fresh,aged,paintClimate:await read('climate')});
  assert.ok((await read('climate'))[1]>.1,'Wet broken paint should oxidize');
  for(const [i,name] of ['color','height','normal'].entries())assert.notDeepEqual(fresh[i],aged[i],name+' must change during aging');
  const oxide=(await read('climate'))[1];
  const trail=()=>page.evaluate(p=>Array.from({length:14},(_,i)=>
   window.__peentWeatherPixel('climate',p[0],p[1]-(i+1)/256)[3]),uv);
  const before=await trail();
  await click('weather-wash');await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  assert.equal((await read('climate'))[1],oxide,'Rinse preserves attached oxide');
  const after=await trail();
  assert.ok(after[7]>before[7]+.05,'Rinse carries pigment eight texels downhill');
  const downhill=await page.evaluate(p=>window.__peentWeatherPixel('damage',p[0],p[1]-8/256),uv);
  assert.ok(downhill[3]<.1,'The stain reaches intact paint');
  const size=page.locator('.number-control:has(label:text-is("Size")) input[type=number]');
  const radius=page.locator('.number-control:has(label:text-is("Contact radius")) input[type=number]');
  const originalRadius=await radius.inputValue(),originalDamage=await read(),originalColor=(await material())[0];
  await size.fill('3');await size.press('Tab');
  await page.waitForFunction(([p,c])=>window.__peentReadMaterialPixel('baseColor',...p).some((v,i)=>v!==c[i]),[uv,originalColor]);
  assert.equal(await radius.inputValue(),originalRadius);
  assert.deepEqual(await read(),originalDamage);
  assert.deepEqual(await trail(),after);
  await size.fill('1');await size.press('Tab');
  assert.ok((await read())[3]>=worn[3],'Rinsing cannot restore paint');
  await click('weather-reset');await select('weather-profile',1);
  await select('weather-kind',3);await hit();
  await select('weather-kind',2);await hit();
  const dirt=async offset=>page.evaluate(([p,d])=>window.__peentWeatherPixel('climate',p[0],p[1]+d/256)[2],[uv,offset]);
  const startDirt=await dirt(0),below=await dirt(-8);
  await click('weather-wash');await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  assert.ok(await dirt(0)<startDirt*.5&&await dirt(-8)>below+.01,'Dirt moves downhill on the vertical test face');
  await click('weather-reset');await select('weather-kind',0);
  const force=page.locator('.number-control:has(label:text-is("Force")) input[type=number]');
  await force.fill('1.5');await force.press('Tab');await hit();
  const dent=await read();console.log({dent});assert.ok(dent[2]>.1&&dent[3]===0);
  const second=await page.evaluate(([x,y])=>window.__peentPick3D(x,y),[x+105,y]);
  const sample=(p,channel)=>page.evaluate(([p,c])=>[-2,-1,0,1,2].map(i=>window.__peentWeatherPixel('damage',p[0],p[1]+i/256)[c]),[p,channel]);
  await page.mouse.click(x+105,y);
  assert.notDeepEqual(await sample(uv,2),await sample(second,2),'Dents vary by contact');
  await select('weather-kind',1);await hit();await page.mouse.click(x+105,y);
  const cuts=await sample(uv,1);
  assert.ok(Math.max(...cuts)>0);
  assert.notDeepEqual(cuts,await sample(second,1),'Scratch profiles vary by contact');
  await select('weather-kind',2);await hit();assert.ok((await read('climate'))[0]>.4);
  await select('weather-kind',3);await hit();assert.ok((await read('climate'))[2]>.1);
  await click('weather-age');await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  const climate=await read('climate');console.log({climate});assert.ok(climate[1]>0);
  await page.screenshot({path:path.join(__dirname,'smoke-weather.png')});
  const exp=page.waitForEvent('download');await click('btn-export');
  const files=unzipSync(new Uint8Array(await fs.readFile(await (await exp).path())));
  assert.equal(Object.keys(files).filter(name=>name.startsWith('Weather_')).length,11);
  const rendered=await material();
  for(const [i,name] of ['BaseColor','Height','Normal'].entries()){
    const rgb=await page.evaluate(async ([encoded,p])=>{
      const img=await createImageBitmap(await (await fetch('data:image/png;base64,'+encoded)).blob());
      const ctx=new OffscreenCanvas(img.width,img.height).getContext('2d');
      ctx.drawImage(img,0,0);
      return Array.from(ctx.getImageData(Math.floor(p[0]*img.width),img.height-1-Math.floor(p[1]*img.height),1,1).data);
    },[Buffer.from(files[name+'.png']).toString('base64'),uv]);
    const srgb=v=>v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;
    for(let j=0;j<(i===1?1:3);j++)near(rgb[j]/255,i===0?srgb(rendered[i][j]):rendered[i][j],.01);
  }
  const savedDeposits=await read('deposits');
  const save=page.waitForEvent('download');await click('btn-project');const bytes=await fs.readFile(await (await save).path());
  await page.locator('#project-file').setInputFiles({name:'weather.peent',mimeType:'application/octet-stream',buffer:bytes});
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Project loaded',null,{timeout:60000});
  assert.deepEqual(await read('climate'),climate);
  assert.deepEqual(await read('deposits'),savedDeposits);
  await click('btn-duplicate-layer');await page.waitForFunction(()=>document.querySelectorAll('#layer-list .layer').length===6);
  assert.deepEqual(await read('climate'),climate);
  assert.deepEqual(await read('deposits'),savedDeposits);
  await click('context-weather');await click('weather-reset');await select('weather-profile',2);
  await click('weather-bombard');await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  assert.match(await page.locator('#status').textContent(),/48 metal hits/);
  await click('weather-storm');
  await page.waitForFunction(()=>document.querySelector('#operation-progress').hidden);
  assert.equal((await read('climate'))[1],0);
  assert.equal((await read('climate'))[3],0,'Clean water alone cannot supply iron pigment');
  // Add an unmasked weather pass above the existing materials. Check live
  // color before pointerup, sweep the brush and verify isolation on release.
  await click('weather-stack');
  await page.evaluate(()=>window.__peentTestCamera([5,0,0]));
  assert.equal(await page.inputValue('#weather-kind'),'6');
  const speed=page.locator('.number-control:has(label:text-is("Aging speed / s")) input[type=number]');
  await speed.fill('45');await speed.press('Tab');
  const initial=await material();
  await page.mouse.move(x,y);await page.mouse.down();
  await page.waitForFunction(p=>window.__peentWeatherPixel('deposits',...p)?.[3]>5,uv);
  const local=await read('deposits');
  assert.ok(local.every(v=>v>0),'Deposit channels should grow during a hold');
  assert.notDeepEqual((await material())[0],initial[0],'Live color must change before release');
  const remote=await page.evaluate(([x,y])=>window.__peentPick3D(x,y),[x-120,y]);
  const end=await page.evaluate(([x,y])=>window.__peentPick3D(x,y),[x+65,y]);
  await page.mouse.move(x+65,y,{steps:4});
  await page.waitForFunction(p=>window.__peentWeatherPixel('deposits',...p)?.[3]>1,end);
  await page.mouse.up();
  for(const key of ['climate','damage','deposits']){
   assert.deepEqual(await page.evaluate(([k,p])=>window.__peentWeatherPixel(k,...p),[key,remote]),[0,0,0,0]);
  }
  const stopped=await read('deposits');await page.waitForTimeout(250);
  assert.deepEqual(await read('deposits'),stopped);
  await page.locator('.focused-layer > .mask-children .weather-row .eye').click();
  await page.waitForFunction(([p,c])=>window.__peentReadMaterialPixel('baseColor',...p)[0]===c,[uv,initial[0][0]]);
  await page.locator('.focused-layer > .mask-children .weather-row .eye').click();
  console.log('Live local aging, deposit retention and layer bypass passed',local);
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
  const [pocket,open]=await page.evaluate(()=>[.105,.21].map(v=>window.__peentWeatherPixel('deposits',.20,v)));
  assert.ok(pocket.slice(0,3).every((v,i)=>v>open[i]),'Creases retain more mud, sand and leaf litter');
  assert.ok(crease[0]>flat[0]&&crease[1]>flat[1],'Real recess retains more water and oxidizes faster');
  assert.deepEqual(errors,[]);console.log('Weather state and project restore passed.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
