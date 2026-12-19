// Inline Vite workers work in the packaged Tauri application too,
// without weakening the application CSP or sharing the live renderer context.
import MeshWorker from './mesh-worker.js?worker&inline';
import UVWorker from './uv-worker.js?worker&inline';
import {BAKE_TASKS,packGeometry,unpackGeometry,unpackModel,transferBuffers,workerLimit} from './mesh-jobs.js';

export function runMeshJob(task,payload,{onProgress=()=>{},signal,WorkerClass=MeshWorker}={}){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(Error('Mesh operation aborted'));return;}
    const worker=new WorkerClass();
    let settled=false;
    const finish=(error,result)=>{
      if(settled)return;
      settled=true;worker.terminate();
      signal?.removeEventListener('abort',abort);
      if(error)reject(error);else resolve(result);
    };
    const abort=()=>finish(Error('Mesh operation aborted'));
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{
      if(data.type==='progress')onProgress(data.message,data.fraction);
      else if(data.type==='result')finish(null,data.result);
      else if(data.type==='error')finish(Error(data.message));
    };
    worker.onerror=e=>finish(Error(e.message||'Mesh worker failed'));
    worker.onmessageerror=()=>finish(Error('Could not receive mesh worker result'));
    try{worker.postMessage({task,payload},transferBuffers(payload));}
    catch(error){finish(error);}
  });
}
export async function importMesh(file,onProgress){
  return unpackModel(await runMeshJob('import',{file},{onProgress}));
}
export async function unwrapMesh(model,options,{onProgress,signal}={}){
  const names=['position','normal','aId','aMeshId'];
  const source={...model,polygonIds:model.polygonIds?.slice()??null,geometry:packGeometry(model.geometry,names,true)};
  const result=await runMeshJob('unwrap',{model:source,options},{onProgress,signal,WorkerClass:UVWorker});
  return unpackModel(result);
}
export function encodeProject(project,onProgress){return runMeshJob('saveProject',{project},{onProgress});}
export async function importProject(file,onProgress){
  const data=await runMeshJob('project',{file},{onProgress});
  return {model:unpackModel(data.model),project:data.project};
}
export async function expandBakeMesh(model,onProgress){
  if(!model.compact)return model.geometry;
  // Copy just the compact source streams into the expansion worker. The
  // viewport continues using the original indexed buffers.
  const source={...model,polygonIds:null,geometry:packGeometry(model.geometry,undefined,true)};
  const result=await runMeshJob('expand',{model:source},{onProgress});
  return unpackGeometry(result);
}
export function prepareFillTopology(geometry,onProgress){
  return runMeshJob('fillTopology',{geometry:packGeometry(geometry,['position','uv','aMeshId'],true)},{onProgress});
}
export async function runBakeAnalysis(model,needed,onProgress=()=>{},{maxTextureSize=16384}={}){
  const queue=BAKE_TASKS.filter(job=>needed.includes(job.id));
  const total=queue.length;
  if(!total)return {};
  const maxWorkers=Math.min(total,workerLimit(model.triangleCount,navigator.hardwareConcurrency,navigator.deviceMemory));
  const controller=new AbortController(),active=new Map(),results={};
  let next=0,done=0,firstError;
  const report=()=>onProgress('CPU '+done+'/'+total+' · '+([...active.values()].join(' / ')||'Mesh analysis ready'),done/total);
  async function run(){
    while(!controller.signal.aborted&&next<total){
      const job=queue[next++];
      active.set(job.id,job.label);report();
      try{
        // Only copy attributes needed by this job, one job at a time; the
        // live geometry is never transferred/detached from the viewport.
        const geometry=packGeometry(model.geometry,job.attributes,true);
        results[job.id]=await runMeshJob(job.id,{geometry,missingUVs:model.missingUVs,maxTextureSize,flowLinks:true},{signal:controller.signal});
        done++;
      }catch(error){
        if(!firstError)firstError=error;
        controller.abort();
      }finally{active.delete(job.id);report();}
    }
  }
  await Promise.all(Array.from({length:maxWorkers},run));
  if(firstError)throw firstError;
  return results;
}
