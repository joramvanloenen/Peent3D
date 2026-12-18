import {unwrapPackedModel} from './uv-unwrap.js';

self.onmessage=async({data:{payload}})=>{
  try{
    const result=await unwrapPackedModel(payload.model,payload.options,
      (message,fraction)=>self.postMessage({type:'progress',message,fraction}));
    self.postMessage({type:'result',result},[...Object.values(result.geometry.attributes).map(a=>a.array.buffer),result.geometry.index.array.buffer]);
  }catch(error){self.postMessage({type:'error',message:error?.message||String(error)});}
};
