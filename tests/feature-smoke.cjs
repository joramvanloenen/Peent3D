const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 let app,server;
 const errors=[];
 try{
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4175','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4175')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4175/?smoke=1');
  const waitStatus=async pattern=>page.waitForFunction(p=>new RegExp(p,'i').test(document.getElementById('status')?.textContent||''),pattern,{timeout:180000});
  await waitForSuccessfulBake(page);
  const obj={name:'unwrap-test.obj',mimeType:'text/plain',buffer:Buffer.from('o Plane\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3\nf 1 3 4\n')};
  await page.locator('#mesh-file').setInputFiles(obj);
  await page.locator('#uv-unwrap-dialog').waitFor({state:'visible',timeout:30000});
  await page.locator('#uv-cancel').click();
  await waitStatus('Import canceled');
  assert.match(await page.locator('#mesh-info').innerText(),/Default cube/);
  await page.locator('#mesh-file').setInputFiles(obj);
  await page.locator('#uv-unwrap-dialog').waitFor({state:'visible',timeout:30000});
  await page.locator('#uv-generate').click();
  await waitStatus('Mesh imported.*UV island');
  assert.equal(await page.locator('#channel-view').inputValue(),'uvLayout');
  assert.match(await page.locator('#mesh-info').innerText(),/unwrap-test/);
  const bake=async()=>{await page.locator('#btn-mesh-maps').click();await page.locator('#btn-bake').click();await waitForSuccessfulBake(page);};
  await bake();
  await page.locator('#btn-auto-uv').click();
  await page.locator('#uv-dialog-warning').waitFor({state:'visible'});
  await page.locator('#uv-cancel').click();
  await waitStatus('UV unwrap canceled');
  const layerCount=await page.locator('#layer-list .layer').count();
  await page.locator('#btn-auto-uv').click();await page.locator('#uv-generate').click();await waitStatus('Auto UV complete');
  assert.equal(await page.locator('#layer-list .layer').count(),layerCount);
  await bake();
  // Use only the new noise on this layer: the default dirt/edge masks
  // can be entirely black on a planar test mesh.
  const old=page.locator('.layer-block.focused-layer .smart-mask-row');
  while(await old.count())await old.first().getByRole('button',{name:'Remove generator',exact:true}).click();
  await page.locator('#context-generator').click();
  await page.locator('#mask-add-type').selectOption('14');
  await page.locator('#btn-add-smart-mask').click();
  const generator=page.locator('.row:has(label:text-is("Generator")) select');
  await page.locator('#tab-uv').click();
  await page.locator('#channel-view').selectOption('selectedEffect');
  const canvas=page.locator('#viewport canvas').first();
  const frames=[];
  for(const id of ['14','15','16','17','18','19']){
    await generator.selectOption(id);await page.waitForTimeout(600);
    frames.push(await canvas.screenshot({timeout:30000}));
  }
  assert.ok(frames.every((f,i)=>i===0||!f.equals(frames[i-1])),'Noise patterns must render distinct results');
  await page.locator('#mask-add-type').selectOption('20');await page.locator('#btn-add-smart-mask').click();
  assert.equal(await page.locator('.row:has(label:text-is("Combine")) select').count(),0);
  await page.locator('#channel-view').selectOption('selectedEffect');
  await page.waitForTimeout(1200);const before=await canvas.screenshot({timeout:30000});
  const min=page.locator('.number-control:has(label:text-is("Level min")) input[type=number]');
  const max=page.locator('.number-control:has(label:text-is("Level max")) input[type=number]');
  await min.fill('.9');await min.press('Tab');await max.fill('1');await max.press('Tab');
  await page.waitForTimeout(1200);assert.ok(!before.equals(await canvas.screenshot({timeout:30000})),'Levels must change the accumulated rendered mask');
  await page.locator('.focused-layer .smart-mask-row').getByRole('button',{name:'Remove Levels',exact:true}).click();
  const focused=page.locator('.layer-block.focused-layer');
  await focused.locator('.smart-mask-row').first().click();
  await page.locator('#context-paint').click();
  await page.getByRole('button',{name:'Mask black',exact:true}).click();
  await focused.getByRole('button',{name:'Remove paint corrections',exact:true}).click();
  assert.equal(await focused.getByRole('button',{name:'Remove paint corrections',exact:true}).count(),0);
  await focused.locator('.smart-mask-row').first().getByRole('button',{name:'Remove generator',exact:true}).click();
  assert.equal(await focused.locator('.smart-mask-row').count(),0);
  await focused.getByRole('button',{name:'Remove paint mask',exact:true}).click();
  assert.equal(await focused.getByRole('button',{name:'Remove paint mask',exact:true}).count(),0);
  await focused.getByRole('button',{name:'Paint mask',exact:true}).click();
  assert.equal(await focused.getByRole('button',{name:'Remove paint mask',exact:true}).count(),1);
  while(await page.locator('#layer-list .layer').count()){await page.locator('#btn-remove-layer').click();await page.waitForTimeout(250);}
  assert.equal(await page.locator('#btn-remove-layer').evaluate(el=>el.disabled),true);
  await page.locator('#btn-add-layer').click();
  assert.equal(await page.locator('#layer-list .layer').count(),1);
  await page.waitForTimeout(600);
  assert.deepEqual(errors,[]);
  console.log('Auto UV import/cancel/reunwrap/bake, six organic GPU masks, Levels, optional paint mask and empty stack passed.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
