// Web Awesome: cherry-pick only the workspace primitives. Lit controls use
// native inputs for keyboard accessibility and reliable high-rate scrubbing.
import '@awesome.me/webawesome/dist/styles/themes/default.css';
import '@awesome.me/webawesome/dist/components/button/button.js';
import '@awesome.me/webawesome/dist/components/tooltip/tooltip.js';
import '@awesome.me/webawesome/dist/components/split-panel/split-panel.js';
import '@awesome.me/webawesome/dist/components/details/details.js';
import {LitElement,html,nothing} from 'lit';
import {unsafeSVG} from 'lit/directives/unsafe-svg.js';
import {live} from 'lit/directives/live.js';
import box from 'lucide-static/icons/box.svg?raw';
import hand from 'lucide-static/icons/hand.svg?raw';
import fill from 'lucide-static/icons/paint-bucket.svg?raw';
import brush from 'lucide-static/icons/paintbrush.svg?raw';
import eraser from 'lucide-static/icons/eraser.svg?raw';
import restore from 'lucide-static/icons/rotate-ccw.svg?raw';
import pipette from 'lucide-static/icons/pipette.svg?raw';
import frame from 'lucide-static/icons/scan.svg?raw';
import open from 'lucide-static/icons/folder-open.svg?raw';
import save from 'lucide-static/icons/save.svg?raw';
import download from 'lucide-static/icons/download.svg?raw';
import upload from 'lucide-static/icons/upload.svg?raw';
import layers from 'lucide-static/icons/layers.svg?raw';
import plus from 'lucide-static/icons/plus.svg?raw';
import copy from 'lucide-static/icons/copy.svg?raw';
import trash from 'lucide-static/icons/trash-2.svg?raw';
import down from 'lucide-static/icons/chevron-down.svg?raw';
import right from 'lucide-static/icons/chevron-right.svg?raw';
import eye from 'lucide-static/icons/eye.svg?raw';
import eyeOff from 'lucide-static/icons/eye-off.svg?raw';
import upArrow from 'lucide-static/icons/arrow-up.svg?raw';
import downArrow from 'lucide-static/icons/arrow-down.svg?raw';
import mask from 'lucide-static/icons/square-dashed.svg?raw';
import grid from 'lucide-static/icons/grid-2x2.svg?raw';
import unwrap from 'lucide-static/icons/scan-line.svg?raw';
import undo from 'lucide-static/icons/undo-2.svg?raw';
import redo from 'lucide-static/icons/redo-2.svg?raw';
import settings from 'lucide-static/icons/sliders-horizontal.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';
import image from 'lucide-static/icons/image.svg?raw';
import grip from 'lucide-static/icons/grip-vertical.svg?raw';
import panel from 'lucide-static/icons/panels-top-left.svg?raw';
import check from 'lucide-static/icons/check.svg?raw';

const icons={box,hand,brush,fill,eraser,restore,pipette,frame,open,save,download,upload,layers,plus,copy,trash,down,right,eye,eyeOff,upArrow,downArrow,mask,grid,unwrap,undo,redo,settings,x,image,grip,panel,check};
class PeentIcon extends LitElement {
 static properties={name:{type:String}};
 createRenderRoot(){return this;}
 render(){return unsafeSVG(icons[this.name]||box);}
 connectedCallback(){super.connectedCallback();this.setAttribute('aria-hidden','true');}
}
customElements.define('peent-icon',PeentIcon);
export function icon(name){
 const el=document.createElement('peent-icon');el.name=name;return el;
}
import {normalizeNumber} from './ui-number.js';

class PeentScrub extends LitElement {
 static properties={config:{attribute:false},value:{state:true}};
 constructor(){super();this.dragging=false;}
 createRenderRoot(){return this;}
 setConfig(config){
  this.config=config;this.value=config.value;
  this.className=config.compact?'quick-slider scrub-control':'number-control scrub-control';
 }
 disconnectedCallback(){this.finish();super.disconnectedCallback();}
 setValue(input){
  const c=this.config;if(!c)return;
  const v=normalizeNumber(input,c.min,c.max,c.step);
  if(v===null){const n=this.querySelector('input[type=number]');if(n)n.value=this.value;return;}
  if(v!==this.value){this.value=v;c.onChange(v);}
  // Ensure direct-edit and synthetic input handlers always see synced values,
  // even before Lit's batched render.
  const range=this.querySelector('input[type=range]'),number=this.querySelector('input[type=number]');
  if(range)range.value=v;if(number)number.value=v;
  this.style.setProperty('--fill',100*(v-c.min)/(c.max-c.min)+'%');
 }
 start(e){
  if(e.button!==0||this.dragging)return;
  this.dragging=true;this.config.onStart?.();
  // Pointer capture makes releasing outside the field safe.
  try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}
 }
 finish(){
  if(!this.dragging)return;
  this.dragging=false;this.config?.onFinish?.();
 }
 render(){
  const c=this.config;if(!c)return nothing;
  const v=this.value;
  this.style.setProperty('--fill',100*(v-c.min)/(c.max-c.min)+'%');
  return html`<label class="scrub-label" title=${c.name} @dblclick=${()=>this.setValue(c.defaultValue??c.value)}>${c.name}</label>
   <div class="scrub-field">
    <input type="range" min=${c.min} max=${c.max} step=${c.step} .value=${live(String(v))}
      aria-label=${c.name} title=${c.name+' · drag to adjust'} @input=${e=>this.setValue(e.target.value)}
      @pointerdown=${this.start} @pointerup=${this.finish} @pointercancel=${this.finish} @lostpointercapture=${this.finish}>
    <input type="number" id=${c.id||nothing} min=${c.min} max=${c.max} step=${c.step} .value=${live(String(v))}
      aria-label=${c.name+(c.compact?' quick value':' numeric value')} title="Type an exact value"
      @change=${e=>this.setValue(e.target.value)}
      @keydown=${e=>{if(e.key==='Enter'){e.preventDefault();this.setValue(e.target.value);e.target.blur();}}}>
   </div>
   ${c.compact?nothing:html`<button class="reset" title=${'Reset '+c.name} aria-label=${'Reset '+c.name} @click=${()=>this.setValue(c.defaultValue)}><peent-icon name="restore"></peent-icon></button>`}`;
 }
}
customElements.define('peent-scrub',PeentScrub);
export function createScrub(config){
 const el=document.createElement('peent-scrub');el.setConfig(config);return el;
}

// Panel widths are maintained by the accessible Web Awesome splitter.
// Avoid reflowing the inspector and viewport on every slider/brush update.
export async function initializeWorkspace(){
 const main=document.getElementById('workspace-split'),right=document.getElementById('inspector-split');
 if(!main||!right)return;
 await Promise.all([main.updateComplete,right.updateComplete]);
 let savedWidth=350,savedHeight=355;
 try{
  savedWidth=Number(localStorage.getItem('peent3d.inspector-width')||350);
  savedHeight=Number(localStorage.getItem('peent3d.layer-height')||355);
 }catch{}
 // The inner panel is slotted into the outer component; wait until both
 // have a real size rather than deriving a percentage from a zero-sized slot.
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 main.positionInPixels=Math.max(280,Math.min(500,Number.isFinite(savedWidth)?savedWidth:350));
 await new Promise(resolve=>requestAnimationFrame(resolve));
 const h=right.getBoundingClientRect().height||650;
 right.position=Math.max(150,Math.min(h*.70,Number.isFinite(savedHeight)?savedHeight:355))/h*100;
 for(const [split,key] of [[main,'peent3d.inspector-width'],[right,'peent3d.layer-height']]){
  let timer;
  split.addEventListener('wa-reposition',()=>{
   clearTimeout(timer);
   timer=setTimeout(()=>{try{localStorage.setItem(key,String(Math.round(split.positionInPixels)));}catch{}},220);
  });
 }
}
