// Portable texture-set descriptors. Each image is embedded in the project
// or material recipe, so moving either file never breaks external paths.
export const TEXTURE_CHANNELS=[
 ['baseColor','Base color / diffuse'],['normal','Normal'],['roughness','Roughness'],
 ['metalness','Metallic'],['height','Height / displacement'],['materialAO','Ambient occlusion']
];
export const TEXTURE_FILE_LIMIT=16*1024*1024;
export const TEXTURE_SOURCES=['r','g','b','a','luma','rgb','gloss'];
export const defaultComponent=channel=>['baseColor','normal'].includes(channel)?'rgb':'r';
export function validTextureData(data){
 return typeof data==='string'&&data.length<=Math.ceil(TEXTURE_FILE_LIMIT/3)*4+64&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data);
}
export function normalizeTextureMaps(input){
 if(input==null)return {};
 if(typeof input!=='object'||Array.isArray(input))return null;
 const result={};
 for(const [key] of TEXTURE_CHANNELS){
  const entry=input[key];if(entry==null)continue;
  if(!entry||!validTextureData(entry.data))return null;
  let component=entry.component||defaultComponent(key);
  if(['baseColor','normal'].includes(key))component='rgb';
  else if(!TEXTURE_SOURCES.includes(component)||component==='rgb'||(component==='gloss'&&key!=='roughness'))return null;
  result[key]={name:String(entry.name||'Texture').slice(0,200),data:entry.data,component};
 }
 return result;
}
export function layerTextureMaps(layer){
 const maps=normalizeTextureMaps(layer.textureMaps)||{};
 if(!maps.baseColor&&validTextureData(layer.imageData))maps.baseColor={name:'Base color image',data:layer.imageData,component:'rgb'};
 return maps;
}
export function inferTextureSlots(filename){
 const name=filename.toLowerCase().replace(/\.[^.]+$/,'').replace(/([a-z])([0-9])/g,'$1 $2').replace(/[^a-z0-9]+/g,' ');
 const words=new Set(name.split(/\s+/));
 const matches=(...keys)=>keys.some(key=>words.has(key));
 // Conventional glTF/Unreal channel packing; no guess for generic RGB maps.
 if(matches('orm','arm','occlusionroughnessmetallic','ambientocclusionroughnessmetallic'))return [['materialAO','r'],['roughness','g'],['metalness','b']];
 if(matches('metallicroughness','metalrough','roughnessmetallic'))return [['roughness','g'],['metalness','b']];
 if(matches('normal','normals','normalgl','normaldx','nrm','nor'))return [['normal','rgb']];
 if(matches('basecolor','basecolour','albedo','diffuse','diff','color','colour','col'))return [['baseColor','rgb']];
 if(matches('roughness','rough','rgh'))return [['roughness','r']];
 if(matches('gloss','glossiness','smoothness'))return [['roughness','gloss']];
 if(matches('metalness','metallic','metal','mtl'))return [['metalness','r']];
 if(matches('height','displacement','disp','bump','hgt'))return [['height','r']];
 if(matches('ao','occlusion','ambientocclusion'))return [['materialAO','r']];
 return [];
}
export function textureSetName(filename){
 return filename.replace(/\.[^.]+$/,'').replace(/[-_ ]+(?:base[-_ ]?colou?r|albedo|diffuse|colou?r|normal(?:[-_ ]?(?:gl|dx))?|roughness|metallic|metalness|height|displacement|orm|arm|ao|glossiness|smoothness)(?:[-_ ]+\d+k)?$/i,'').trim()||'Imported textures';
}
export const textureComponentIndex=component=>({r:0,g:1,b:2,a:3,luma:4,gloss:5,rgb:0}[component]??0);
