const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 let app,server;const errors=[];
 try{
  server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4176','--strictPort'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:4176')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
  const page=await app.newPage({viewport:{width:1550,height:960}});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:4176/?smoke=1');
  const waitStatus=async pattern=>page.waitForFunction(p=>new RegExp(p,'i').test(document.getElementById('status')?.textContent||''),pattern,{timeout:180000});
  await waitForSuccessfulBake(page);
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
  const read=(name,u,v,threshold=null)=>page.evaluate(([map,x,y,t])=>window.__peentReadBakedPixel(map,x,y,t),[name,u,v,threshold]);
  const near=[[.25,.105],[.75,.555]];
  await importAndBake(0);
  for(const [u,v] of [...near,[.08,.12],[.57,.57],[.21,.2],[.6,.72]]){
   const edges=await read('edges',u,v),curv=await read('curvature',u,v),cavity=await read('cavity',u,v),ao=await read('ao',u,v);
   assert.deepEqual(edges,[32,32,0,0],'Flat surface cannot generate edge angles at any UV cut');
   assert.ok(Math.abs(curv[0]-.5)<.004,'Flat curvature must remain neutral at the UV cut');
   assert.equal(cavity[0],0,'UV seam must not become a cavity');
   assert.ok(ao[0]>.98,'Unoccluded plane must remain unoccluded at the UV seam: '+ao);
  }
  for(const sign of [-1,1]){
   await importAndBake(sign);
   for(const [u,v] of near){
    const edges=await read('edges',u,v);
    const dist=sign<0?edges[0]:edges[1],angle=sign<0?edges[2]:edges[3];
    assert.ok(dist<.07,'True edge distances must remain valid even though the other angle channel is zero: '+edges);
    assert.ok(Math.abs(angle-90)<.05,'True edge angle must be 90 degrees: '+edges);
    assert.equal(sign<0?edges[3]:edges[2],0,'No invented opposite feature');
    const excluded=await read('edges',u,v,100);
    assert.deepEqual(excluded,[32,32,0,0],'Angle threshold above 90 rejects the physical hinge');
    const preview=await read('edgeAngles',u,v);
    assert.ok(preview[sign<0?0:1]>0,'Angle preview should contain the real crease');
    const cavity=await read('cavity',u,v);
    if(sign>0)assert.ok(cavity[0]>0,'Actual concave crease must appear in cavity map');
    else assert.equal(cavity[0],0,'Convex edge must not become a cavity');
   }
  }
  await importAndBake(1,false);
  // Move the second face into the same UV chart, without touching any 3D
  // position or normal. The angle must remain the same on both sides.
  for(const [u,v] of [[.25,.105],[.25,.095]]){
   const edges=await read('edges',u,v);
   assert.ok(Math.abs(edges[3]-90)<.05,'Concave angle must survive UV repacking: '+edges);
   assert.equal(edges[2],0);
  }
  assert.deepEqual(errors,[]);
  console.log('GPU geometric maps passed: no UV seam edges, neutral plane curvature/AO, real signed 90° creases and angle threshold.');
 }catch(e){console.error(e);console.error(errors);process.exitCode=1;}
 finally{await app?.close();server?.kill();}
})();
