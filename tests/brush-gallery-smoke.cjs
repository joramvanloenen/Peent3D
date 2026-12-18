const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 let app,server;const errors=[];
 try{
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4179','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4179')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960},acceptDownloads:true});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4179/?smoke=1');await waitForSuccessfulBake(page);
  await page.locator('#btn-brush-library').click();await page.locator('#brush-workshop').waitFor({state:'visible'});
  assert.ok(await page.locator('.brush-gallery-card').count()>=9);
  const preview=()=>page.locator('#brush-preview').evaluate(c=>c.toDataURL());
  await page.waitForTimeout(100);const initial=await preview();
  async function set(k,v){const field=page.locator('#brush-edit-'+k);await field.fill(String(v));await field.press('Enter');}
  await page.locator('#brush-edit-shape').selectOption('3');await set('screenSize',94);await set('roundness',30);await set('angle',45);await set('hardness',90);
  await page.locator('#brush-tab-dynamics').click();await set('sizeJitter',65);await set('angleJitter',80);await set('roundnessJitter',40);
  await page.locator('#brush-tab-scatter').click();await set('scatter',68);await set('count',4);await set('countJitter',20);
  await page.locator('#brush-tab-texture').click();await set('grain',65);await page.locator('#brush-edit-textureType').selectOption('3');
  await page.locator('#brush-tab-dual').click();await page.locator('#brush-edit-dual').check();await set('dualSize',95);await page.locator('#brush-edit-dualMode').selectOption('subtract');
  await page.locator('#brush-tab-transfer').click();await set('flowJitter',55);await set('smoothing',30);
  await page.waitForTimeout(200);assert.notEqual(await preview(),initial,'Authored settings must alter the preview');
  const pad=page.locator('#brush-test-canvas'),padBefore=await pad.evaluate(c=>c.toDataURL()),pb=await pad.boundingBox();
  await page.mouse.move(pb.x+pb.width*.25,pb.y+pb.height*.5);await page.mouse.down();await page.mouse.move(pb.x+pb.width*.75,pb.y+pb.height*.5,{steps:10});await page.mouse.up();
  assert.notEqual(await pad.evaluate(c=>c.toDataURL()),padBefore,'Interactive test pad should render the authored brush');
  await page.locator('#brush-name').fill('Weathered bristle');await page.locator('#brush-save-new').click();
  assert.equal(await page.locator('.brush-gallery-card').count(),1);
  let custom=await page.evaluate(()=>JSON.parse(localStorage.getItem('peent3d.brush-library.v1')).brushes);
  assert.equal(custom[0].name,'Weathered bristle');assert.equal(custom[0].count,4);assert.equal(custom[0].dual,true);assert.equal(custom[0].angle,45);assert.equal(custom[0].scatter,.68);
  await page.screenshot({path:path.join(__dirname,'smoke-brush-workshop.png')});
  await page.locator('#brush-use').click();
  assert.equal(await page.locator('#brush-preset').inputValue(),custom[0].id);
  await page.reload();await waitForSuccessfulBake(page);await page.locator('#btn-brush-library').click();await page.locator('#brush-filter-custom').click();
  assert.equal(await page.locator('.brush-gallery-card').count(),1,'Gallery persists across reload');
  await page.locator('.brush-gallery-card').first().click();await page.locator('#brush-tab-transfer').click();assert.equal(await page.locator('#brush-edit-flowJitter').inputValue(),'55');
  await set('flowJitter',25);await page.locator('#brush-save-update').click();
  assert.equal(await page.locator('.brush-gallery-card').count(),1,'Updating a custom brush must not duplicate it');
  // Import a perfectly asymmetric monochrome tip and prove the GPU paints
  // its left side, not a generic round brush or just a changed preview.
  await page.locator('#brush-filter-all').click();await page.locator('[data-brush-id="hard"]').click();
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');x.fillStyle='black';x.fillRect(0,0,128,128);x.fillStyle='white';x.fillRect(0,0,64,128);return c.toDataURL('image/png').split(',')[1];});
  await page.locator('#brush-tab-tip').click();
  await page.locator('#brush-tip-file').setInputFiles({name:'half-tip.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.waitForFunction(()=>document.querySelector('#brush-edit-shape').value==='6');
  await set('screenSize',120);await set('roundness',100);await set('angle',0);
  await page.locator('#brush-tab-transfer').click();await set('strength',100);
  await page.locator('#brush-name').fill('Half stamp');await page.locator('#brush-save-new').click();
  const half=await page.evaluate(()=>JSON.parse(localStorage.getItem('peent3d.brush-library.v1')).brushes.find(b=>b.name==='Half stamp'));
  assert.ok(half?.tipImage?.length>20000,'Image alpha data must be saved with the preset');
  const download=page.waitForEvent('download');await page.locator('#brush-library-export').click();assert.equal((await download).suggestedFilename(),'Peent3D_Brushes.json');
  await page.locator('#brush-use').click();await page.locator('#btn-color-paint').click();
  await page.evaluate(()=>window.__peentTestCamera([0,0,5]));
  const canvas=await page.locator('#viewport canvas').first().boundingBox();const x=canvas.x+canvas.width/2,y=canvas.y+canvas.height/2;
  const [left,right]=await page.evaluate(([x,y])=>[window.__peentPick3D(x-24,y),window.__peentPick3D(x+24,y)],[x,y]);
  assert.ok(left&&right,'Both stamp samples must hit the model');
  await page.mouse.click(x,y);
  const pixels=await page.evaluate(([l,r])=>[window.__peentReadPaintPixel(...l)[0],window.__peentReadPaintPixel(...r)[0]],[left,right]);
  assert.ok(pixels[0]>245&&pixels[1]<5,'GPU must use saved asymmetric tip rather than the round fallback: '+pixels);
  await page.locator('#btn-brush-library').click();await page.locator('#brush-filter-custom').click();
  await page.locator('[data-brush-id="'+half.id+'"]').click();await page.locator('#brush-delete').click();
  assert.equal(await page.locator('.brush-gallery-card').count(),1,'Delete custom preset');
  const library={format:'peent3d-brush-library',version:1,brushes:[half]};
  await page.locator('#brush-library-import-file').setInputFiles({name:'brushes.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(library))});
  await page.waitForFunction(()=>document.querySelectorAll('.brush-gallery-card').length===2);
  assert.deepEqual(errors,[]);
  console.log('Brush authoring, live stroke preview, persistent gallery, update/delete, image-tip GPU painting, JSON import/export passed.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
