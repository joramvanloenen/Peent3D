const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');

(async()=>{
 const {createServer}=await import('vite');
 const server=await createServer({server:{host:'127.0.0.1',port:4192,strictPort:true}});
 let browser;
 try{
  await server.listen();
  browser=await chromium.launch({executablePath:process.env.PEENT_CHROMIUM||undefined,headless:true,
   args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage(),errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('**/probe.html',r=>r.fulfill({contentType:'text/html',body:'<html></html>'}));
  await page.goto('http://127.0.0.1:4192/probe.html');
  const result=await page.evaluate(async()=>{
   const {PeentGPU}=await import('/src/gpu.js');
   const {DataUtils}=await import('/node_modules/three/build/three.module.js');
   const g=new PeentGPU(document.body),size=g.size=256;
   const geo=g.quad.geometry.clone(),{position,uv}=geo.attributes;
   // A small UV patch near x=1 with the texel pitch of a 2K atlas.
   for(let i=0;i<position.count;i++){
    const u=uv.getX(i),v=uv.getY(i);
    position.setXYZ(i,1+u*.16+v*.035,1.3-u*.07-v*.127,.9-u*.076+v*.109);
   }
   geo.computeVertexNormals();g._installBakeGeometry(geo);
   const target=(s=size)=>g.weather.allocate(s);
   const draw=(dst,body,mesh=false,src=null)=>{
    const mat=g.weather.mat.clone();
    mat.uniforms={src:{value:src}};
    if(mesh)mat.vertexShader='precision highp float;in vec3 position,normal;in vec2 uv;out vec3 p,n;void main(){p=position;n=normal;gl_Position=vec4(uv*2.-1.,0.,1.);}';
    mat.fragmentShader='precision highp float;uniform highp sampler2D src;out vec4 frag;'+(mesh?'in vec3 p,n;':'in vec2 vUv;')+'void main(){frag='+body+';}';
    g._draw(mat,dst,mesh?g.uvScene:null);mat.dispose();
   };
   const read=(rt,x,y,w)=>{
    const pixels=new Uint16Array(w*w*4);
    g.renderer.readRenderTargetPixels(rt,x,y,w,w,pixels);
    return Array.from(pixels,v=>DataUtils.fromHalfFloat(v));
   };
   const empty=target(),normal=target();
   g.maps.position=target();
   draw(g.maps.position,'vec4(p,1.)',true);draw(normal,'vec4(.5+.5*n,1.)',true);
   g.uvSeams={texture:empty.texture,width:size};
   const pair={damage:empty,climate:empty,deposits:empty};
   g.weather.flow.update(pair,{Position:g.weather.positions(),Normal:normal.texture,
    Edges:empty.texture,Triangle:empty.texture,Mask:g.whiteTexture,Paint:g.whiteTexture,Point:[[0,0,0]],
    Face:[[0,1,0]],Start:[0,0,0],Kind:5,Wash:1,Dose:1,Radius:1});
   const links=read(g.weather.flow.links,96,96,64),directions=new Set(),areas=[];
   for(let i=0;i<4096;i++){
    directions.add([links[4*i]-96-i%64,links[4*i+1]-96-Math.floor(i/64)].join());
    areas.push(links[4*i+3]);
   }
   // Fresh paint with no impacts can oxidize at isolated pores only.
   Object.assign(g.maps,{geometricNormal:normal,edges:empty,ao:empty,triangleIndex:empty});
   g.runoff=empty;
   const layer={id:1,name:'Enamel paint',paintMaskEnabled:false};
   g.weather.step(layer,5,null);
   const spots=read(g.weather.states.get(1).climate,32,32,192)
    .filter((v,i)=>i%4===1&&v>.0001).length;
   const checker=target(),small=target(32);
   draw(checker,'vec4(vec3(mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)),1.)');
   g._padFinal('baseColor',checker);
   draw(small,'texture(src,vUv+vec2(.5/256.))',false,g.padded.baseColor.texture);
   return {spots,directions:directions.size,areaRatio:Math.max(...areas)/Math.min(...areas),
    reduced:read(small,16,16,1)[0],original:read(g.padded.baseColor,16,16,2).filter((_,i)=>i%4===0)};
  });
  console.log(result,errors);
  assert.deepEqual(errors,[]);
  assert.ok(result.spots>0&&result.spots<192*192*.05,'Corrosion starts at sparse coating flaws');
  assert.equal(result.directions,1);
  assert.ok(result.areaRatio<1.01);
  assert.ok(Math.abs(result.reduced-.5)<.02);
  assert.deepEqual(result.original,[0,1,1,0]);
 }finally{await browser?.close();await server.close();}
})().catch(err=>{console.error(err);process.exit(1);});
