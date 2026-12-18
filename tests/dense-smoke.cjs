const {waitForSuccessfulBake}=require('./wait-for-bake.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawn}=require('node:child_process');
(async()=>{
  let browser,page,server;const errors=[];
  try{
    server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4174','--strictPort'],{stdio:'ignore'});
    for(let i=0;i<100;i++){
      try{if((await fetch('http://127.0.0.1:4174')).ok)break;}catch{}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    browser=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,
      headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
    page=await browser.newPage({viewport:{width:1550,height:960}});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto('http://127.0.0.1:4174/?smoke=1');
    await waitForSuccessfulBake(page);
    const n=450,lines=['o dense-grid'];
    for(let y=0;y<=n;y++)for(let x=0;x<=n;x++)lines.push('v '+x+' 0 '+y,'vt '+x/n+' '+y/n);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const a=y*(n+1)+x+1,b=a+n+1;
      lines.push('f '+a+'/'+a+' '+b+'/'+b+' '+(b+1)+'/'+(b+1)+' '+(a+1)+'/'+(a+1));
    }
    await page.locator('#mesh-file').setInputFiles({name:'dense-grid.obj',mimeType:'text/plain',buffer:Buffer.from(lines.join('\n'))});
    await page.locator('#uv-keep').click({timeout:180000});
    await page.waitForFunction(()=>document.getElementById('operation-progress').hidden&&/^Mesh imported|^Import failed/.test(document.getElementById('status').textContent),null,{timeout:180000});
    assert.match(await page.locator('#status').innerText(),/^Mesh imported/);
    assert.match(await page.locator('#mesh-info').innerText(),/405,000 tris/);
    await page.evaluate(()=>{
      window.bakeBusyFrames=0;
      function frame(){if(!document.getElementById('operation-progress').hidden)window.bakeBusyFrames++;requestAnimationFrame(frame);}
      requestAnimationFrame(frame);
    });
    let workerCount=0;page.on('worker',()=>workerCount++);
    await page.locator('#btn-mesh-maps').click();
    await page.locator('#resolution').selectOption('256');
    await page.locator('#samples').selectOption('8');
    await page.locator('#btn-bake').click();
    await waitForSuccessfulBake(page,{timeout:420000});
    assert.match(await page.locator('#status').innerText(),/^Mesh maps baked/);
    assert.match(await page.locator('#mesh-info').innerText(),/405,000 tris/);
    assert.ok(workerCount>=5,'All five full-resolution analyses use workers');
    assert.ok(await page.evaluate(()=>window.bakeBusyFrames)>10,'The UI keeps rendering during the bake');
    // Exercise projected painting against hundreds of thousands of actual
    // triangles; the visibility atlas must keep full 24-bit IDs.
    await page.evaluate(()=>window.__peentTestCamera([0,4.5,.1]));
    await page.locator('#tool-paint').click();await page.locator('#btn-color-paint').click();
    assert.equal(await page.locator('#brush-projection').inputValue(),'screen');
    await page.locator('#brush-preset').selectOption('hard');
    for(const [id,value] of [['quick-flow','1'],['quick-size','60'],['quick-hardness','.99']]){
      await page.locator('#'+id).fill(value);await page.locator('#'+id).press('Enter');
    }
    const coords=await page.evaluate(()=>{
      const sample=[.78,.78],encoded=window.__peentReadBakedPixel('triangleIndex',...sample);
      const triangle=encoded[0]+encoded[1]*256+encoded[2]*65536;
      const pos=window.__peentReadBakedPixel('position',...sample).slice(0,3);
      return {triangle,point:window.__peentProjectPoint(pos)};
    });
    assert.ok(coords.triangle>65535,'Dense fixture must exercise high triangle IDs');
    await page.mouse.click(...coords.point);
    const pixels=await page.evaluate(()=>[window.__peentReadPaintPixel(.78,.78)[0],window.__peentReadPaintPixel(.2,.2)[0]]);
    assert.ok(pixels[0]>245&&pixels[1]===0,'Projected paint must stay inside the high-ID brush region: '+pixels);
    assert.equal(errors.length,0,errors.join('\n'));
    await page.screenshot({path:path.join(__dirname,'smoke-dense-bake.png')});
    console.log('Dense WebGL bake and projected paint passed: 405,000 triangles, no decimation.');
  }catch(e){console.error(e,errors);process.exitCode=1;}
  finally{if(browser)await browser.close();if(server)server.kill();}
})();
