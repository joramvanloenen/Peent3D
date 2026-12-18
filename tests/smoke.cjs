const { chromium } = require('playwright-core');
const {spawn}=require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  let app, page, server;
  const errors = [];
  try {
    server=spawn(process.execPath,[path.join(__dirname,'../node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'ignore'});
    for(let i=0;i<100;i++){
      try{if((await fetch('http://127.0.0.1:4173')).ok)break;}catch{}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    app=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,
      headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],timeout:60000});
    page=await app.newPage({viewport:{width:1550,height:960}});
    page.on('pageerror', e=>errors.push('pageerror: '+e.message));
    page.on('console', msg=>{
      if(msg.type()==='error')errors.push('console: '+msg.text());
    });
    await page.goto('http://127.0.0.1:4173/?smoke=1');
    await page.locator('#gpu-info').waitFor({state:'visible',timeout:45000});
    const gpuInfo=await page.locator('#gpu-info').innerText();
    assert.match(gpuInfo,/GPU/);
    await page.locator('#layer-list .layer').first().waitFor({timeout:15000});
    await page.waitForFunction(()=>{
      const s=document.getElementById('status')?.textContent||'';
      return /baked|Bake error|initialization failed/i.test(s);
    },null,{timeout:180000});
    const status=await page.locator('#status').innerText();
    assert.match(await page.locator('#mesh-info').innerText(),/Default cube/i);
    assert.equal(await page.evaluate(()=>document.querySelector('#resolution option[value="2048"]').defaultSelected),true,
      '2048 px must be the actual default for production meshes');
    await page.locator('#btn-mesh-maps').click();
    const dialog=page.locator('#mesh-bake-dialog');
    await dialog.waitFor({state:'visible'});
    assert.equal(await dialog.locator('#btn-bake').count(),1,'Bake is located inside the popup');
    assert.equal(await page.locator('.inspector #btn-bake').count(),0,'Mesh bake controls should not occupy the inspector');
    assert.match(await dialog.locator('#map-bake-status').innerText(),/baked/i);
    await dialog.locator('#mesh-bake-cancel').click();
    await dialog.waitFor({state:'hidden'});

    // The actual Web Awesome panel and action components are installed; the
    // inspector uses independently resizable panes, not a document scroll.
    assert.equal(await page.locator('#workspace-split').evaluate(el=>el.localName),'wa-split-panel');
    assert.equal(await page.locator('#btn-export').evaluate(el=>el.localName),'wa-button');
    const beforeWidth=await page.locator('.inspector').boundingBox();
    const divider=page.locator('#workspace-split').locator('[part=divider]').first();
    const dividerBox=await divider.boundingBox();
    await page.mouse.move(dividerBox.x+dividerBox.width/2,dividerBox.y+dividerBox.height/2);
    await page.mouse.down();await page.mouse.move(dividerBox.x-40,dividerBox.y+dividerBox.height/2,{steps:5});await page.mouse.up();
    const afterWidth=await page.locator('.inspector').boundingBox();
    assert.ok(afterWidth.width>beforeWidth.width+20,'Inspector divider must resize the dock');
    await page.locator('#workspace-split').evaluate(el=>el.positionInPixels=350);
    const topLayer=page.locator('#layer-list .layer').first();
    const stableRow=await topLayer.elementHandle();
    const topId=await topLayer.getAttribute('data-layer-id');
    await topLayer.locator('.eye').click();await topLayer.locator('.eye').click();
    assert.equal(await stableRow.evaluate(el=>el.isConnected),true,'Keyed layer rendering must retain existing DOM nodes');
    const nextLayer=page.locator('#layer-list .layer').nth(1);
    const nextBox=await nextLayer.boundingBox();
    await topLayer.locator('.layer-grip').dragTo(nextLayer,{targetPosition:{x:nextBox.width/2,y:nextBox.height-3}});
    assert.notEqual(await page.locator('#layer-list .layer').first().getAttribute('data-layer-id'),topId,'Drag handle should reorder the layers');
    await page.locator('#btn-layer-up').click();
    assert.equal(await page.locator('#layer-list .layer').first().getAttribute('data-layer-id'),topId,'Move up should restore the original ordering');
    // The workspace initially shows material properties only.
    assert.equal(await page.locator('#context-material').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#mask-add-type').count(),0);
    assert.equal(await page.locator('#brush-preset').count(),0);
    await page.locator('#quick-material .color-button').click();
    await page.locator('#color-popover').waitFor({state:'visible'});
    const originalColor=await page.locator('#color-hex').inputValue();
    const materialColor=await page.locator('#layer-properties .material-color-hex').innerText();
    await page.locator('#color-hex').fill('#cc5533');
    await page.locator('#color-hex').press('Enter');
    assert.equal(await page.locator('#quick-material .material-color-hex').innerText(),'#CC5533');
    assert.equal(await page.locator('#layer-properties .material-color-hex').innerText(),materialColor,'Next paint color must not recolor the active material');
    await page.locator('#color-hex').fill(originalColor);
    await page.locator('#color-hex').press('Enter');
    await page.screenshot({path:path.join(__dirname,'smoke-color-wheel.png'),timeout:20000});
    await page.locator('.color-close').click();
    await page.locator('#context-generator').click();
    assert.equal(await page.locator('#context-generator').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.color-row').count(),0);

    // Directly inspect the half-res AO bake and then the AO smart generator.
    // Both must render without WebGL feedback-loop or shader errors at UV seams.
    await page.locator('#channel-view').selectOption('ao');
    await page.waitForTimeout(280);
    await page.screenshot({path:path.join(__dirname,'smoke-baked-ao-seams.png'),timeout:20000});
    await page.locator('#channel-view').selectOption('smartMask');
    const aoGenerator=page.locator('.row:has(label:text-is("Generator")) select');
    await aoGenerator.selectOption('3');
    await page.waitForTimeout(380);
    await page.screenshot({path:path.join(__dirname,'smoke-ao-generator-seams.png'),timeout:20000});
    await page.locator('#channel-view').selectOption('material');
    // Exercise live GPU shaders for the repaired low-poly edge baker and weathering generators.
    const generator=page.locator('.row:has(label:text-is("Generator")) select');
    await generator.selectOption('1');
    const edgeInput=page.locator('.number-control:has(label:text-is("Edge distance")) input[type=number]');
    await edgeInput.fill('0.07');
    await edgeInput.press('Tab');
    await page.waitForTimeout(350);
    assert.equal(await edgeInput.inputValue(),'0.07');
    // Smart mask UV seam fixing is enabled by default, remains configurable,
    // and must not trigger shader/feedback-loop errors while recompositing.
    await page.locator('#generator-advanced').evaluate(el=>el.open=true);
    const seamToggle=page.locator('#seam-fix-enabled');
    await seamToggle.waitFor({state:'visible'});
    assert.equal(await seamToggle.isChecked(),true);
    const seamRadius=page.locator('.number-control:has(label:text-is("Seam blend width (px)")) input[type=number]');
    assert.equal(await seamRadius.inputValue(),'3.5');
    await seamRadius.fill('5');
    await seamRadius.press('Tab');
    assert.equal(await seamRadius.inputValue(),'5');
    await seamToggle.uncheck();
    await page.waitForTimeout(180);
    await seamToggle.check();
    await seamRadius.fill('3.5');
    await seamRadius.press('Tab');
    await page.waitForTimeout(400);
    // Every generator exposes an Angle Threshold. Check per-effect isolation and
    // multiple masks/blend modes on one material, not just an extra material layer.
    const activeMaskRows=page.locator('.layer-block.focused-layer .smart-mask-row');
    const initialCount=await activeMaskRows.count();
    assert.equal(initialCount,1);
    await page.locator('#mask-add-type').selectOption('11');
    await page.locator('#btn-add-smart-mask').click();
    assert.equal(await activeMaskRows.count(),2);
    await page.locator('.row:has(label:text-is("Combine")) select').selectOption('add');
    const angleField=page.locator('.number-control:has(label:text-is("Angle threshold")) input[type=number]');
    await angleField.fill('80');
    await angleField.press('Tab');
    assert.equal(await angleField.inputValue(),'80');
    await activeMaskRows.first().locator('.mask-row-name').click();
    assert.equal(await page.locator('.row:has(label:text-is("Generator")) select').inputValue(),'1');
    await activeMaskRows.last().locator('.mask-row-name').click();
    assert.equal(await page.locator('.row:has(label:text-is("Generator")) select').inputValue(),'11');
    // Return to convex wear for the remainder of the original screenshot checks.
    await activeMaskRows.first().locator('.mask-row-name').click();
    const controls={
      'Breakup intensity':'0.73',
      'Breakup hardness':'0.92',
      'Breakup position':'0.61',
      'Breakup band width':'0.46'
    };
    for(const [name,value] of Object.entries(controls)){
      const field=page.locator('.number-control').filter({has:page.locator('label',{hasText:name})});
      const input=field.locator('input[type=number]');
      await input.fill(value);
      await input.press('Tab');
      assert.equal(await input.inputValue(),value,'Control not retained: '+name);
    }
    // Regression: previous max 0.95 and a hard shader cutoff at 0.975 meant
    // users could never carry wear breakup all the way into the edge core.
    const edgePosition=page.locator('.number-control:has(label:text-is("Breakup position")) input[type=number]');
    const edgeBand=page.locator('.number-control:has(label:text-is("Breakup band width")) input[type=number]');
    await edgePosition.fill('1');
    await edgePosition.press('Tab');
    await edgeBand.fill('2');
    await edgeBand.press('Tab');
    assert.equal(await edgePosition.inputValue(),'1');
    assert.equal(await edgeBand.inputValue(),'2');
    await page.waitForTimeout(300);
    await page.screenshot({path:path.join(__dirname,'smoke-edge-full-breakup.png'),timeout:20000});
    // Final contrast must sharpen the combined soft distance+noise mask.
    await page.locator('#channel-view').selectOption('smartMask');
    const maskContrast=page.locator('.number-control:has(label:text-is("Contrast")) input[type=number]');
    await maskContrast.fill('1');
    await maskContrast.press('Tab');
    await page.waitForTimeout(380);
    await page.screenshot({path:path.join(__dirname,'smoke-edge-soft-combined.png'),timeout:20000});
    await maskContrast.fill('4.5');
    await maskContrast.press('Tab');
    await page.waitForTimeout(380);
    await page.screenshot({path:path.join(__dirname,'smoke-edge-final-contrast.png'),timeout:20000});
    await maskContrast.fill('1.6');
    await maskContrast.press('Tab');
    await page.locator('#channel-view').selectOption('material');
    // Existing control behavior (including defaults and resets) stays intact.
    await edgePosition.fill('0.61');await edgePosition.press('Tab');
    await edgeBand.fill('0.46');await edgeBand.press('Tab');
    // Exercise a burst of changes without requiring costly work for every input.
    const burstStart=Date.now();
    await page.evaluate(()=>{
      const field=[...document.querySelectorAll('.number-control')].find(el=>el.querySelector('label')?.textContent==='Breakup position');
      const slider=field.querySelector('input[type=range]');
      for(let i=0;i<25;i++){
        slider.value=String(.35+i*.01);
        slider.dispatchEvent(new Event('input',{bubbles:true}));
      }
    });
    assert.ok(Date.now()-burstStart<12000,'Slider event handling must not synchronously bake every change');
    await page.waitForTimeout(900);
    const position=page.locator('.number-control').filter({has:page.locator('label',{hasText:'Breakup position'})});
    assert.equal(await position.locator('input[type=number]').inputValue(),'0.59');
    await position.locator('button.reset').click();
    assert.equal(await position.locator('input[type=number]').inputValue(),'0.53');
    await page.waitForTimeout(450);
    await page.screenshot({path:path.join(__dirname,'smoke-edge.png'),timeout:20000});
    await page.locator('#channel-view').selectOption('smartMask');
    for(const mask of ['8','9','10','11','12']){
      await generator.selectOption(mask);
      const allAngles=page.locator('.number-control:has(label:text-is("Angle threshold")) input[type=number]');
      assert.equal(await allAngles.count(),1);
      await page.waitForTimeout(350);
      await page.screenshot({path:path.join(__dirname,'smoke-mask-'+mask+'.png'),timeout:20000});
    }
    // Signed mean curvature is an additional independent mask, not a
    // replacement for existing curvature/edge generators.
    await page.locator('#mask-add-type').selectOption('13');
    await page.locator('#btn-add-smart-mask').click();
    assert.equal(await activeMaskRows.count(),3);
    assert.equal(await page.locator('.row:has(label:text-is("Generator")) select').inputValue(),'13');
    await page.locator('.row:has(label:text-is("Curvature region")) select').selectOption('1');
    for(const [name,value] of [
      ['Curvature smoothing','0.75'],
      ['Curvature cutoff','0.19'],
      ['Curvature intensity','3.2']
    ]){
      const control=page.locator('.number-control').filter({has:page.locator('label',{hasText:name})});
      const input=control.locator('input[type=number]');
      await input.fill(value);await input.press('Tab');
      assert.equal(await input.inputValue(),value,'Curvature property failed: '+name);
    }
    await page.locator('#channel-view').selectOption('signedMeanCurvature');
    await page.waitForTimeout(350);
    await page.screenshot({path:path.join(__dirname,'smoke-signed-curvature-map.png'),timeout:20000});
    await page.locator('#channel-view').selectOption('smartMask');
    await page.waitForTimeout(350);
    await page.screenshot({path:path.join(__dirname,'smoke-signed-curvature-mask.png'),timeout:20000});
    await page.locator('#channel-view').selectOption('material');
    // Browse curated presets, filter/search and apply a multi-mask recipe.
    await page.locator('#btn-browse-masks').click();
    await page.locator('#mask-preset-browser').waitFor({state:'visible'});
    const gallery=page.locator('#mask-preset-grid .preset-card');
    assert.ok(await gallery.count()>=18,'Expected curated, visually browsable mask recipes');
    const presetSearch=page.locator('#mask-preset-search');
    await presetSearch.fill('Aged Painted Metal');
    assert.equal(await gallery.count(),1,'Preset search should filter names/tags');
    await gallery.first().click();
    assert.match(await page.locator('#mask-preset-detail').innerText(),/Chipped|oxidation|Aged/i);
    const beforePreset=await activeMaskRows.count();
    await page.locator('#mask-preset-add').click();
    assert.equal(await activeMaskRows.count(),beforePreset+3);
    await page.waitForTimeout(650);
    // Save a custom stack with the live editable mask parameters.
    await page.locator('#btn-browse-masks').click();
    await page.locator('.preset-save-trigger').click();
    await page.locator('#mask-preset-name').fill('Smoke saved recipe');
    await page.locator('#mask-preset-save-stack').click();
    await page.locator('.preset-category').filter({hasText:'My presets'}).click();
    assert.ok((await page.locator('#mask-preset-grid .preset-card').count())>=1,'Saved stack should appear in My presets');
    await page.locator('#mask-preset-grid .preset-card').filter({hasText:'Smoke saved recipe'}).click();
    assert.match(await page.locator('#mask-preset-detail').innerText(),/Smoke saved recipe/);
    await page.screenshot({path:path.join(__dirname,'smoke-preset-browser.png'),timeout:20000});
    const savedCount=await activeMaskRows.count();
    await page.locator('#mask-preset-replace').click();
    assert.equal(await activeMaskRows.count(),savedCount,
      'Replacing a stack with its own saved preset must preserve mask count');
    await page.locator('#btn-browse-masks').click();
    await page.locator('.preset-category').filter({hasText:'My presets'}).click();
    await page.locator('#mask-preset-grid .preset-card').filter({hasText:'Smoke saved recipe'}).click();
    await page.locator('#mask-preset-delete').click();
    assert.equal(await page.locator('#mask-preset-grid .preset-card').count(),0,'Custom preset deletion should persist');
    await page.locator('.preset-close').click();

    // Material library: persist one editable material and a complete material
    // stack, search them, apply without rebaking mesh maps, and delete them.
    const savedLayers=await page.locator('#layer-list .layer').count();
    await page.locator('#btn-material-browser').click();
    const materialOverlay=page.locator('#material-browser');
    await materialOverlay.waitFor({state:'visible'});
    assert.ok(await page.locator('#material-browser-grid .material-card').count()>=9,'Built-in materials should be visible');
    await page.locator('#material-browser-search').fill('Base iron');
    assert.equal(await page.locator('#material-browser-grid .material-card').count(),1);
    await page.locator('#material-browser-search').fill('');
    await page.locator('#btn-save-material').click();
    await page.locator('#material-save-name').fill('GPU smoke custom material');
    await page.locator('#material-save-selected').click();
    await page.locator('.material-category').filter({hasText:'My materials'}).click();
    await page.locator('#material-browser-grid .material-card').filter({hasText:'GPU smoke custom material'}).click();
    assert.match(await page.locator('#material-browser-details').innerText(),/GPU smoke custom material/);
    await page.locator('#material-apply-add').click();
    assert.equal(await page.locator('#layer-list .layer').count(),savedLayers+1);
    await page.locator('#btn-material-browser').click();
    await page.locator('#btn-save-material').click();
    await page.locator('#material-save-name').fill('GPU smoke entire stack');
    await page.locator('#material-save-stack').click();
    await page.locator('.material-category').filter({hasText:'My materials'}).click();
    await page.locator('#material-browser-grid .material-card').filter({hasText:'GPU smoke entire stack'}).click();
    await page.screenshot({path:path.join(__dirname,'smoke-material-browser.png'),timeout:20000});
    await page.locator('#material-apply-replace').click();
    assert.equal(await page.locator('#layer-list .layer').count(),savedLayers+1,
      'Restoring a saved material stack must recreate its editable layers');
    assert.match(await page.locator('#status').innerText(),/material/i);
    await page.locator('#btn-material-browser').click();
    await page.locator('.material-category').filter({hasText:'My materials'}).click();
    await page.locator('#material-browser-grid .material-card').filter({hasText:'GPU smoke entire stack'}).click();
    await page.locator('#material-delete').click();
    await page.waitForFunction(()=>document.querySelectorAll('#material-browser-grid .material-card').length===1);
    await page.locator('#material-browser-grid .material-card').filter({hasText:'GPU smoke custom material'}).click();
    await page.locator('#material-delete').click();
    await page.waitForFunction(()=>document.querySelectorAll('#material-browser-grid .material-card').length===0);
    assert.equal(await page.locator('#material-browser-grid .material-card').count(),0,'Custom materials should be deletable');
    await page.locator('.material-browser-close').click();
    await materialOverlay.waitFor({state:'hidden'});
    // New hierarchical layer stack and paintable procedural submasks.
    const allLayers=page.locator('#layer-list .layer');
    assert.ok(await allLayers.count()>=1);
    const maskRows=page.locator('#layer-list .smart-mask-row');
    assert.ok(await maskRows.count()>=1,'Generator masks must be visible below material layers');
    await maskRows.first().click();
    assert.equal(await page.locator('#context-generator').getAttribute('aria-pressed'),'true');
    await page.locator('#context-paint').click();
    assert.equal(await page.locator('#mask-add-type').count(),0);
    assert.equal(await page.locator('#paint-target-effect').count(),1);
    assert.ok(await page.locator('#paint-target-effect').evaluate(el=>el.classList.contains('selected')));
    await page.locator('#brush-preset').selectOption('chalk');
    assert.equal(await page.locator('#brush-preset').inputValue(),'chalk');
    await page.locator('#brush-preset').selectOption('hard');
    assert.equal(await page.locator('#quick-hardness').inputValue(),'0.9');
    await page.locator('#quick-value').fill('0.5');
    await page.locator('#quick-value').press('Enter');
    assert.equal(await page.locator('#quick-value').inputValue(),'0.5');
    await page.locator('#quick-value').fill('1');await page.locator('#quick-value').press('Enter');
    const layerBlend=page.locator('#layer-composite-bar .layer-blend');
    await layerBlend.selectOption('multiply');
    assert.equal(await layerBlend.inputValue(),'multiply');
    await layerBlend.selectOption('normal');
    await page.locator('#channel-view').selectOption('selectedEffect');
    await page.locator('#tool-paint').click();
    const canvas=page.locator('#viewport canvas').first();
    const box=await canvas.boundingBox();
    assert.ok(box);
    const x=box.x+box.width*.50,y=box.y+box.height*.50;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+18,y+12,{steps:5});
    await page.mouse.up();
    await page.waitForTimeout(380);
    await page.screenshot({path:path.join(__dirname,'smoke-painted-smart-mask.png'),timeout:20000});
    await page.locator('#btn-undo-paint').click();
    await page.locator('#btn-redo-paint').click();
    await page.locator('#tool-restore').click();
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x-15,y-11,{steps:4});
    await page.mouse.up();
    await page.waitForTimeout(250);
    await page.locator('#tool-orbit').click();
    await page.locator('#channel-view').selectOption('material');
    const accent=await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
    assert.equal(accent,'#f28c40');
    const scroll=await page.locator('#layer-properties').evaluate(el=>{
      el.scrollTop=el.scrollHeight;
      return {top:el.scrollTop,scrollable:el.scrollHeight>el.clientHeight};
    });
    assert.ok(!scroll.scrollable||scroll.top>0,'Inspector must scroll when its contextual controls overflow');
    await page.screenshot({path:path.join(__dirname,'smoke.png'),timeout:20000});
    assert.match(status,/baked/i,'Baking did not succeed: '+status);
    assert.ok((await page.locator('#layer-list .layer').count())>=4);
    await page.locator('#context-material').click();
    await page.locator('#tool-sample').click();
    const sampleBox=await page.locator('#viewport canvas').first().boundingBox();
    await page.mouse.click(sampleBox.x+sampleBox.width*.5,sampleBox.y+sampleBox.height*.5);
    assert.match(await page.locator('#status').innerText(),/^Sampled #[0-9A-F]{6}$/);
    await page.locator('#quick-material .color-button').click();
    await page.locator('#color-hex').fill('#cc5533');await page.locator('#color-hex').press('Enter');
    await page.locator('.color-close').click();
    const beforePaintLayer=await page.locator('#layer-list .layer').count();
    await page.locator('#btn-color-paint').click();
    assert.equal(await page.locator('#layer-list .layer').count(),beforePaintLayer+1);
    assert.equal(await page.locator('#context-paint').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#paint-target-layer').evaluate(el=>el.classList.contains('selected')),true);
    assert.match(await page.locator('#layer-list .layer.focused-layer .label').innerText(),/#CC5533/);
    await page.locator('#brush-preset').selectOption('hard');
    for(const [id,value] of [['quick-flow','1'],['quick-size','0.25'],['quick-hardness','0.99']]){
      await page.locator('#'+id).fill(value);await page.locator('#'+id).press('Enter');
    }
    const paintBox=await page.locator('#viewport canvas').first().boundingBox();
    await page.mouse.click(paintBox.x+paintBox.width*.5,paintBox.y+paintBox.height*.5);
    await page.waitForTimeout(500);
    await page.locator('#tool-sample').click();
    const verifyBox=await page.locator('#viewport canvas').first().boundingBox();
    await page.mouse.click(verifyBox.x+verifyBox.width*.5,verifyBox.y+verifyBox.height*.5);
    assert.match(await page.locator('#status').innerText(),/^Sampled #CC5533$/,'GPU mask stroke reveals the chosen color');
    await page.screenshot({path:path.join(__dirname,'smoke-quick-paint.png'),timeout:20000});
    // Make sure real import workers and the UI's independent animation loop
    // are running, not just a label updated before a synchronous parser.
    let createdWorkers=0;
    page.on('worker',()=>createdWorkers++);
    await page.evaluate(()=>{
      window.importBusyFrames=0;
      function frame(){
        if(!document.getElementById('operation-progress').hidden)window.importBusyFrames++;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
    let obj='o smoke-grid\n';
    const n=48;
    for(let y=0;y<=n;y++)for(let x=0;x<=n;x++)obj+='v '+x+' 0 '+y+'\nvt '+x/n+' '+y/n+'\n';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const a=y*(n+1)+x+1,b=a+n+1;
      obj+='f '+a+'/'+a+' '+b+'/'+b+' '+(b+1)+'/'+(b+1)+' '+(a+1)+'/'+(a+1)+'\n';
    }
    await page.locator('#mesh-file').setInputFiles({name:'smoke-grid.obj',mimeType:'text/plain',buffer:Buffer.from(obj)});
    await page.locator('#uv-keep').click({timeout:180000});
    await page.waitForFunction(()=>document.getElementById('operation-progress').hidden&&
      /^Mesh imported|^Import failed/.test(document.getElementById('status').textContent),null,{timeout:30000});
    assert.match(await page.locator('#status').innerText(),/^Mesh imported/);
    assert.match(await page.locator('#mesh-info').innerText(),/smoke-grid.obj · 4,608 tris · 2,401 vertices/);
    assert.ok(createdWorkers>=1,'Import must run in a worker');
    assert.ok(await page.evaluate(()=>window.importBusyFrames)>=2,'UI animation loop must run during import');
    assert.equal(await page.locator('#operation-progress').isVisible(),false);
    assert.equal(await page.locator('.workspace').evaluate(el=>el.inert),false);
    assert.equal(errors.length,0,errors.join('\n'));
    console.log('GPU UI smoke passed:',gpuInfo,status);
  } catch(error) {
    console.error('GUI smoke failed:',error.message);
    if(errors.length)console.error(errors.join('\n'));
    if(page){try{await page.screenshot({path:path.join(__dirname,'smoke.png'),timeout:10000});}catch{}}
    process.exitCode=1;
  } finally {
    if(app)await app.close().catch(()=>{});
    if(server)server.kill();
  }
})();
