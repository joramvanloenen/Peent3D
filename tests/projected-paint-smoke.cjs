const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 let app,server;const errors=[];
 try{
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4178','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4178')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960}});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4178/?smoke=1');
  const waitStatus=async pattern=>page.waitForFunction(p=>new RegExp(p,'i').test(document.getElementById('status')?.textContent||'')&&document.getElementById('operation-progress').hidden,pattern,{timeout:180000});
  await waitForSuccessfulBake(page);
  // Two visible steeply folded faces with separate UV islands and a
  // physically separate rear plane whose projection overlaps the fold.
  // The normals on the two front faces have a negative dot product.
  const obj=[
   'o Fold','v -1 -1 0','v 0 -1 1.3','v 0 1 1.3','v -1 1 0','v 1 -1 0','v 1 1 0',
   'vt .05 .05','vt .40 .05','vt .40 .45','vt .05 .45',
   'vt .55 .05','vt .90 .05','vt .90 .45','vt .55 .45',
   'f 1/1 2/2 3/3 4/4','f 2/5 5/6 6/7 3/8',
   'o Back','v -1 -1 -.35','v 1 -1 -.35','v 1 1 -.35','v -1 1 -.35',
   'vt .15 .55','vt .85 .55','vt .85 .95','vt .15 .95',
   'f 7/9 8/10 9/11 10/12'
  ].join('\n');
  await page.locator('#mesh-file').setInputFiles({name:'projection-fold.obj',mimeType:'text/plain',buffer:Buffer.from(obj)});
  await page.locator('#uv-unwrap-dialog').waitFor({state:'visible',timeout:30000});
  await page.locator('#uv-keep').click();await waitStatus('Mesh imported');
  await page.locator('#btn-mesh-maps').click();await page.locator('#btn-bake').click();await waitForSuccessfulBake(page);
  await page.evaluate(()=>window.__peentTestCamera([0,0,4.5]));
  await page.locator('#tool-paint').click();await page.locator('#btn-color-paint').click();
  assert.equal(await page.locator('#brush-projection').inputValue(),'screen','Screen is the default 3D brush');
  await page.locator('#brush-preset').selectOption('hard');
  await page.locator('#channel-view').selectOption('paintMask');
  async function set(id,value){const input=page.locator('#'+id);await input.fill(String(value));await input.press('Enter');}
  await set('quick-flow',1);await set('quick-hardness',.99);
  const read=(point,effect=false)=>page.evaluate(([u,v,e])=>window.__peentReadPaintPixel(u,v,e),[...point,effect]);
  const baked=(name,uv)=>page.evaluate(([n,u,v])=>window.__peentReadBakedPixel(n,u,v),[name,...uv]);
  async function screen(uv){
    const world=(await baked('position',uv)).slice(0,3);
    return page.evaluate(p=>window.__peentProjectPoint(p),world);
  }
  const left=[.37,.25],right=[.58,.25],back=[.50,.75],far=[.08,.25];
  const normalA=(await baked('geometricNormal',left)).slice(0,3).map(n=>n*2-1);
  const normalB=(await baked('geometricNormal',right)).slice(0,3).map(n=>n*2-1);
  const dot=normalA.reduce((v,n,i)=>v+n*normalB[i],0);
  assert.ok(dot<0,'Fixture must have a crease greater than 90 degrees: '+dot);
  const a=await screen(left),b=await screen(right),c=await screen(back),f=await screen(far);
  const center=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
  const radius=Math.ceil(Math.max(distance(a,center),distance(b,center),distance(c,center))+8);
  assert.ok(distance(f,center)>radius,'Far texel must be outside brush');
  await set('quick-size',radius*2);
  await page.mouse.move(...center);
  const cursor=await page.locator('#brush-cursor').boundingBox();
  assert.ok(cursor&&Math.abs(cursor.width-radius*2)<3,'Cursor corresponds to actual brush diameter');
  await page.mouse.click(...center);
  for(const p of [left,right])assert.ok((await read(p))[0]>245,'Both visible sides must paint at the crease');
  assert.equal((await read(back))[0],0,'Projection may not paint through to occluded geometry');
  assert.equal((await read(far))[0],0,'Projection must stop at the edge of the screen brush');
  await page.locator('#btn-undo-paint').click();assert.equal((await read(left))[0],0);assert.equal((await read(right))[0],0);
  await page.locator('#btn-redo-paint').click();assert.ok((await read(right))[0]>245);
  await page.locator('#tool-erase').click();await page.mouse.click(...center);
  assert.equal((await read(left))[0],0);assert.equal((await read(right))[0],0);
  console.log('Depth-tested screen brush paints across >90° UV-split crease, without bleeding through; undo, redo, erase passed.');

  await page.locator('#tool-paint').click();await set('quick-size',26);
  const points=[[.26,.25],[.30,.25],[.34,.25],[.38,.25],[.57,.25],[.61,.25],[.65,.25],[.69,.25]];
  const start=await screen(points[0]),end=await screen(points.at(-1));
  await page.mouse.move(...start);await page.mouse.down();await page.mouse.move(...end,{steps:2});await page.mouse.up();
  for(const p of points)assert.ok((await read(p))[0]>225,'Interpolated stroke must stay continuous across crease: '+p);
  assert.equal((await read(back))[0],0);
  // A new viewpoint must invalidate the cached visibility pass: the rear
  // plane is now frontmost, and the old visible fold is occluded.
  await page.locator('#btn-color-paint').click();
  await page.evaluate(()=>window.__peentTestCamera([0,0,-4.5]));
  await set('quick-size',160);
  const rear=await screen(back);await page.mouse.click(...rear);
  assert.ok((await read(back))[0]>245,'Orbit must refresh cached visibility');
  assert.equal((await read(left))[0],0,'Fold now hidden behind the rear plane');
  // Smart-mask corrections use the same screen projection and restoration.
  await page.locator('#context-generator').click();
  await page.locator('#mask-add-type').selectOption('14');await page.locator('#btn-add-smart-mask').click();
  await page.locator('#context-paint').click();await page.locator('#paint-target-effect').click();
  await page.locator('#tool-paint').click();await set('quick-value',.4);
  await page.mouse.click(...rear);
  const override=await read(back,true);
  assert.ok(Math.abs(override[0]-102)<=1&&override[3]>245,'Screen projection supports grayscale smart-mask override: '+override);
  assert.equal((await read(left,true))[3],0,'Hidden smart-mask texel must remain unmodified');
  await page.locator('#tool-restore').click();await page.mouse.click(...rear);
  assert.equal((await read(back,true))[3],0,'Restore clears projected override');
  await page.locator('#tab-uv').click();
  assert.equal(await page.locator('#brush-projection').count(),0,'Projection control is not applicable in UV view');
  await page.locator('#tab-3d').click();await page.locator('#brush-projection').selectOption('surface');
  assert.equal(await page.locator('#brush-projection').inputValue(),'surface','Original surface brush remains available');
  assert.deepEqual(errors,[]);
  console.log('Continuous screen strokes, camera invalidation, smart-mask override/restore and surface-mode switch passed.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
