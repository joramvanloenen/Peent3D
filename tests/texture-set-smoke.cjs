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
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4182','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4182')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960},acceptDownloads:true});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4182/?smoke=1');await waitForSuccessfulBake(page);
  const uv=[1/6,1/4],read=(name,point=uv)=>page.evaluate(([n,p])=>window.__peentReadMaterialPixel(n,...p),[name,point]);
  const baked=()=>page.evaluate(([u,v])=>window.__peentReadBakedPixel('ao',u,v),uv);
  const bakedBefore=await baked();
  const file=async(name,rgb,split=false)=>{
   const data=await page.evaluate(([rgb,split])=>{const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');ctx.fillStyle='rgb('+rgb.join(',')+')';ctx.fillRect(0,0,64,64);if(split){ctx.fillStyle='#00ff00';ctx.fillRect(32,0,32,64);}return c.toDataURL('image/png').split(',')[1];},[rgb,split]);
   return {name,mimeType:'image/png',buffer:Buffer.from(data,'base64')};
  };
  await page.locator('#btn-texture-set').click();
  await page.locator('#texture-set-files').setInputFiles([
   await file('Stone_BaseColor.png',[128,64,255]),await file('Stone_ORM.png',[64,128,192]),await file('Stone_Normal.png',[178,178,235]),await file('Stone_Height.png',[128,128,128])
  ]);
  await page.waitForFunction(()=>document.querySelector('#texture-set-status').textContent.includes('6 map slots assigned'));
  assert.equal(await page.locator('#texture-set-component-roughness').inputValue(),'g');
  assert.equal(await page.locator('#texture-set-component-metalness').inputValue(),'b');
  assert.equal(await page.locator('#texture-set-name').inputValue(),'Stone');
  await page.screenshot({path:path.join(__dirname,'smoke-texture-import.png')});
  await page.locator('#texture-set-apply').click();await page.locator('#texture-set-dialog').waitFor({state:'hidden'});await page.waitForTimeout(1000);
  const color=await read('baseColor');near(color[0],.216);near(color[1],.051);near(color[2],1);
  near((await read('roughness'))[0],128/255);near((await read('metalness'))[0],192/255);near((await read('materialAO'))[0],64/255);near((await read('height'))[0],128/255);
  const normal=await read('normal');assert.ok(normal[0]>.65&&normal[1]>.65&&normal[2]>.85,'UV normal decoded in tangent space: '+normal);
  assert.deepEqual(await baked(),bakedBefore,'Authored AO must not modify baked AO');
  await page.locator('#btn-edit-texture-set').click();await page.locator('#texture-set-normal-y').check();
  await page.locator('#texture-set-apply').click();await page.locator('#texture-set-dialog').waitFor({state:'hidden'});await page.waitForTimeout(700);
  assert.ok((await read('normal'))[1]<.35,'DirectX Y flip affects actual map');
  await page.locator('#btn-edit-texture-set').click();await page.locator('#texture-set-normal-y').uncheck();
  await page.locator('#texture-set-projection').selectOption('triplanar');
  await page.locator('#texture-set-apply').click();await page.locator('#texture-set-dialog').waitFor({state:'hidden'});await page.waitForTimeout(800);
  const triNormal=await read('normal');assert.ok(triNormal[0]<.35&&triNormal[1]>.65,'Triplanar converts X-face normal into its UV tangent frame: '+triNormal);
  // New roughness-only layer leaves color/normal/height/metal/AO intact.
  await page.locator('#btn-texture-set').click();
  await page.locator('#texture-set-file-roughness').setInputFiles(await file('custom.png',[32,32,32]));
  await page.waitForFunction(()=>document.querySelector('#texture-set-pick-roughness').textContent.includes('custom.png'));
  await page.locator('#texture-set-apply').click();await page.locator('#texture-set-dialog').waitFor({state:'hidden'});await page.waitForTimeout(800);
  near((await read('roughness'))[0],32/255);near((await read('metalness'))[0],192/255);
  assert.deepEqual(await read('baseColor'),color);
  // Apply black mesh fill to the imported layer's existing paint mask.
  await page.locator('#tool-fill').click();await page.locator('#fill-mode-mesh').click();
  await page.keyboard.press('x'); // default white -> black
  await page.evaluate(()=>window.__peentTestCamera([5,0,0]));
  const canvas=await page.locator('#viewport canvas').first().boundingBox();
  await page.mouse.click(canvas.x+canvas.width/2,canvas.y+canvas.height/2);
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Mesh fill · 0%'));await page.waitForTimeout(700);
  near((await read('roughness'))[0],128/255);
  // Capture exact UVs and signed/float/ID map data before save. The
  // next open must not invoke the baker, and maps must survive bit-for-bit.
  const snapshot=()=>page.evaluate(()=>{
    const state=window.__peentProjectState();
    const pixels=Object.fromEntries(state.bakedMaps.map(name=>[name,[[.12,.21],[.5,.75],[.82,.35]].map(uv=>window.__peentReadBakedPixel(name,...uv))]));
    return {...state,pixels};
  });
  const savedState=await snapshot();
  // Save the embedded textures and reopen the project.
  const download=page.waitForEvent('download');await page.locator('#btn-project').click();const saved=await download;
  const bytes=await fs.readFile(await saved.path());assert.equal(bytes.subarray(0,2).toString(),'PK','New project is a binary archive');
  await page.locator('#project-file').setInputFiles({name:'textures.peent',mimeType:'application/octet-stream',buffer:bytes});
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Project loaded',{},{timeout:180000});
  const reopened=await snapshot();assert.deepEqual(reopened,savedState,'UV streams and all baked maps survive reopening without another bake');
  assert.match(await page.locator('#map-bake-status').textContent(),/Saved mesh maps restored/);
  near((await read('roughness'))[0],128/255);near((await read('materialAO'))[0],64/255);near((await read('metalness'))[0],192/255);
  assert.deepEqual(await baked(),bakedBefore);
  const exportPromise=page.waitForEvent('download');await page.locator('#btn-export').click();const exported=await exportPromise;
  const zip=unzipSync(new Uint8Array(await fs.readFile(await exported.path())));
  for(const name of ['BaseColor','Normal','Roughness','Metallic','Height','AO','MaterialAO'])assert.ok(zip[name+'.png']?.length>20,'Missing exported '+name);
  assert.deepEqual(errors,[]);
  console.log('Texture-set UI, packed scalar channels, sRGB color, normal handedness, UV/triplanar, mask and exact cached project round trip (zero rebakes) passed.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
