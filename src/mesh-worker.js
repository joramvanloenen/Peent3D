import {executeMeshJob,transferBuffers} from './mesh-jobs.js';

self.onmessage=async({data:{task,payload}})=>{
  try{
    const result=await executeMeshJob(task,payload,message=>self.postMessage({type:'progress',message}));
    self.postMessage({type:'result',result},transferBuffers(result));
  }catch(error){
    self.postMessage({type:'error',message:error?.message||String(error)});
  }
};
