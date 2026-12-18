import * as THREE from 'three';

// Address every texel linearly, using the device's actual 2D texture limit.
// Offsets are split into two exact 16-bit components (float32 alone loses
// integer precision past 2^24); texture rows may be crossed by any record.
export function atlasDimensions(texels,maxTextureSize=16384){
  if(!Number.isSafeInteger(texels)||texels<0||!Number.isInteger(maxTextureSize)||maxTextureSize<1 ||
    texels>maxTextureSize*maxTextureSize||texels>0x7fffffff)
    throw Error('Mesh data needs '+texels.toLocaleString()+' texels, exceeding the GPU atlas capacity ('+maxTextureSize+' × '+maxTextureSize+').');
  const width=Math.min(maxTextureSize,Math.max(1,Math.ceil(Math.sqrt(texels))));
  return {width,height:Math.max(1,Math.ceil(texels/width))};
}
export function floatAtlas(texels,maxTextureSize){
  const {width,height}=atlasDimensions(texels,maxTextureSize);
  const data=new Float32Array(width*height*4);
  const texture=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.FloatType);
  texture.minFilter=texture.magFilter=THREE.NearestFilter;
  texture.generateMipmaps=false;texture.needsUpdate=true;
  return {texture,width,height,dispose(){this.texture.dispose();}};
}
export function writeHeader(data,triangle,count,start){
  const i=triangle*4;
  data[i]=count;data[i+1]=start%65536;data[i+2]=Math.floor(start/65536);
}
export function readHeader(data,triangle){
  const i=triangle*4;
  return {count:data[i],start:data[i+1]+65536*data[i+2]};
}
