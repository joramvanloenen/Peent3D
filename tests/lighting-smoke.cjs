const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
function makeHDR(){
 const width=64,height=32,header=Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y '+height+' +X '+width+'\n');
 const pixels=Buffer.alloc(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;pixels.set(x<width/2?[200,32,24,132]:[24,64,200,132],i);}
 return Buffer.concat([header,pixels]);
}
(async()=>{
 let app,server;const errors=[];
 try{
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4181','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4181')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960}});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4181/?smoke=1');await waitForSuccessfulBake(page);
  const state=()=>page.evaluate(()=>window.__peentLightingState()),render=()=>page.evaluate(()=>window.__peentViewportPixels());
  const ao=()=>page.evaluate(()=>window.__peentReadBakedPixel('ao',.2,.2));
  const before=await ao();assert.equal((await state()).source,'studio');assert.equal((await state()).environment,true);assert.equal((await state()).classic,false);
  await page.locator('#btn-lighting').click();
  await page.locator('#lighting-file').setInputFiles({name:'Test dome.hdr',mimeType:'application/octet-stream',buffer:makeHDR()});
  await page.waitForFunction(()=>window.__peentLightingState().source.startsWith('custom-')&&document.querySelector('#lighting-source').value.startsWith('custom-'));
  const id=(await state()).source;
  assert.equal((await state()).environment,true);
  async function set(k,v){await page.locator('#lighting-'+k).evaluate((el,val)=>{el.value=String(val);el.dispatchEvent(new Event('input',{bubbles:true}));},v);}
  const illuminated=await render();await set('intensity',0);const dark=await render();
  assert.ok(illuminated.reduce((n,x,i)=>n+(i%4===3?0:x),0)>dark.reduce((n,x,i)=>n+(i%4===3?0:x),0)+100,'Lighting intensity changes actual viewport pixels: '+illuminated+' vs '+dark);
  await set('intensity',1);await set('rotation',180);
  assert.ok(Math.abs((await state()).rotation-Math.PI)<.001);
  assert.notDeepEqual(await render(),illuminated,'Rotating asymmetric dome changes actual lighting');
  await page.locator('#lighting-visible').check();assert.equal((await state()).background,true);await set('blur',.4);
  await page.locator('#lighting-file').setInputFiles({name:'broken.hdr',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')});
  await page.waitForFunction(()=>document.querySelector('#lighting-message').textContent.includes('HDRI failed'));
  assert.equal((await state()).source,id,'Invalid file preserves active dome');
  assert.deepEqual(await ao(),before,'Lighting changes never rebake or alter geometry maps');
  await page.screenshot({path:path.join(__dirname,'smoke-lighting.png')});
  await page.locator('#lighting-close').click();await page.reload();await waitForSuccessfulBake(page);
  assert.equal((await state()).source,id,'Persisted HDRI automatically restored');assert.equal((await state()).background,true);
  await page.locator('#btn-lighting').click();assert.equal(await page.locator('#lighting-source').inputValue(),id);
  await page.locator('#lighting-remove').click();assert.equal((await state()).source,'studio');
  await page.locator('#lighting-source').selectOption('classic');assert.equal((await state()).environment,false);assert.equal((await state()).classic,true);
  assert.deepEqual(errors,[]);
  console.log('HDRI worker decode, actual PBR lighting, intensity and rotation, dome, persistence, invalid file recovery and unchanged mesh maps passed.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
