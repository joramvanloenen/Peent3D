// HSV picker math is independent of the UI, and uses sRGB hex colors.
export function hexToHSV(hex){
 const [r,g,b]=hex.slice(1).match(/../g).map(c=>parseInt(c,16)/255);
 const v=Math.max(r,g,b),d=v-Math.min(r,g,b);
 let h=0;
 if(d)h=(v===r?(g-b)/d:v===g?(b-r)/d+2:(r-g)/d+4)*60;
 return [(h+360)%360,v?d/v:0,v];
}
export function hsvToHex(h,s,v){
 h=((h%360)+360)%360;s=Math.max(0,Math.min(1,s));v=Math.max(0,Math.min(1,v));
 const f=n=>{const k=(n+h/60)%6;return Math.round(255*(v-v*s*Math.max(0,Math.min(k,4-k,1)))).toString(16).padStart(2,'0');};
 return '#'+f(5)+f(3)+f(1);
}
export function wheelHue(x,y){return (Math.atan2(x,-y)*180/Math.PI+360)%360;}
export function createColorPicker({onChange,onFinish,onSample}){
 const defaults=['#e3ddd2','#7f898c','#bd7049','#9b3836','#596e46','#436f8f','#27282a','#f7f5ef'];
 let recent=[...defaults];
 try{const saved=JSON.parse(localStorage.getItem('peent3d.paint-colors')||'null');if(Array.isArray(saved))recent=[...new Set([...saved.filter(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)),...defaults])].slice(0,8);}catch{}
 let h=0,s=0,v=0,anchor=null,color='#888888',gesture=false;
 const panel=document.createElement('section');
 panel.className='color-popover';panel.id='color-popover';panel.hidden=true;
 panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Material color picker');
 panel.innerHTML=`<header><strong>Material color</strong><button class="color-close" title="Close">×</button></header>
 <div class="color-wheel" tabindex="0" role="slider" aria-label="Hue" aria-valuemin="0" aria-valuemax="359">
 <div class="hue-marker"></div><div class="color-sv" tabindex="0" role="group" aria-label="Saturation and value"><div class="sv-marker"></div></div></div>
 <div class="color-fields"><span class="current-color"></span><input id="color-hex" type="text" maxlength="7" aria-label="Hex color"><input id="native-color" type="color" aria-label="System color picker" title="Open system color picker"></div>
 <div class="color-rgb"></div><div class="color-recent" aria-label="Recent colors"></div>
 <button id="sample-surface-color" title="Sample unlit base color from the model (I)">⌾ Sample model color</button>`;
 document.body.append(panel);
 const q=selector=>panel.querySelector(selector);
 const wheel=q('.color-wheel'),square=q('.color-sv'),hex=q('#color-hex'),native=q('#native-color');
 function renderRecent(){
  q('.color-recent').replaceChildren(...recent.map(c=>{
    const b=document.createElement('button');b.style.background=c;b.title=c;b.setAttribute('aria-label','Recent color '+c);
    b.onclick=()=>{set(c);emit();finish();};return b;
  }));
 }
 function remember(){
  const at=recent.indexOf(color);if(at>=0)recent.splice(at,1);
  recent.unshift(color);recent.splice(8);try{localStorage.setItem('peent3d.paint-colors',JSON.stringify(recent));}catch{}renderRecent();
 }
 function draw(){
  color=hsvToHex(h,s,v);
  wheel.style.setProperty('--hue',h+'deg');
  const angle=h*Math.PI/180;
  Object.assign(q('.hue-marker').style,{left:(50+42*Math.sin(angle))+'%',top:(50-42*Math.cos(angle))+'%'});
  Object.assign(q('.sv-marker').style,{left:s*100+'%',top:(1-v)*100+'%'});
  hex.value=color;native.value=color;q('.current-color').style.background=color;
  q('.color-rgb').textContent='H '+Math.round(h)+'°  ·  S '+Math.round(s*100)+'%  ·  V '+Math.round(v*100)+'%';
  wheel.setAttribute('aria-valuenow',String(Math.round(h)%360));
 }
 function set(c){if(/^#[0-9a-f]{6}$/i.test(c)){const hsv=hexToHSV(c);if(hsv[1]>0)h=hsv[0];s=hsv[1];v=hsv[2];draw();}}
 function emit(){draw();onChange(color);}
 function finish(){remember();onFinish?.();}
 function drag(el,update){
  const move=e=>{const b=el.getBoundingClientRect();update(e.clientX-b.left,e.clientY-b.top,b.width,b.height);emit();};
  el.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.stopPropagation();e.preventDefault();gesture=true;el.setPointerCapture(e.pointerId);move(e);});
  el.addEventListener('pointermove',e=>{if(el.hasPointerCapture(e.pointerId))move(e);});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(name,()=>{if(gesture){gesture=false;finish();}});
 }
 const clamp=x=>Math.max(0,Math.min(1,x));
 drag(wheel,(x,y,w,ht)=>h=wheelHue(x-w/2,y-ht/2));
 drag(square,(x,y,w,ht)=>{s=clamp(x/w);v=clamp(1-y/ht);});
 wheel.addEventListener('keydown',e=>{if(e.target!==wheel||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();h=(h+(['ArrowLeft','ArrowDown'].includes(e.key)?-1:1)*(e.shiftKey?10:1)+360)%360;emit();finish();});
 square.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.stopPropagation();e.preventDefault();const step=e.shiftKey?.1:.01;if(e.key==='ArrowLeft')s=clamp(s-step);if(e.key==='ArrowRight')s=clamp(s+step);if(e.key==='ArrowDown')v=clamp(v-step);if(e.key==='ArrowUp')v=clamp(v+step);emit();finish();});
 hex.addEventListener('change',()=>{let c=hex.value.trim();if(!c.startsWith('#'))c='#'+c;if(/^#[0-9a-f]{6}$/i.test(c)){set(c);emit();finish();}else draw();});
 hex.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();hex.blur();}});
 native.addEventListener('input',()=>{set(native.value);emit();});native.addEventListener('change',finish);
 function close(){if(panel.hidden)return;panel.hidden=true;anchor?.setAttribute('aria-expanded','false');anchor=null;}
 q('.color-close').onclick=close;
 q('#sample-surface-color').onclick=()=>{close();onSample?.();};
 document.addEventListener('pointerdown',e=>{if(!panel.hidden&&!panel.contains(e.target)&&!anchor?.contains(e.target))close();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.stopPropagation();close();}},true);
 function open(el,c,title='Material color'){
  if(el===anchor&&!panel.hidden){close();return;}
  close();anchor=el;anchor.setAttribute('aria-expanded','true');q('header strong').textContent=title;panel.setAttribute('aria-label',title+' picker');set(c);renderRecent();panel.hidden=false;
  const b=el.getBoundingClientRect(),p=panel.getBoundingClientRect();
  panel.style.left=Math.max(6,Math.min(b.left,innerWidth-p.width-6))+'px';
  panel.style.top=Math.max(6,b.bottom+p.height<=innerHeight-6?b.bottom+4:b.top-p.height-4)+'px';
 }
 return {open,close,remember(c){set(c);remember();},get isOpen(){return !panel.hidden;}};
}
