import {decodeDome,MAX_DOME_BYTES} from './environment-data.js';
self.onmessage=async({data:{file}})=>{
 try{
  if(file.size>MAX_DOME_BYTES)throw Error('Choose an HDR or EXR file under 256 MB.');
  const result=decodeDome(await file.arrayBuffer(),file.name);
  self.postMessage({result},[result.data.buffer]);
 }catch(error){self.postMessage({error:error.message||String(error)});}
};
