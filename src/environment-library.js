// Store original files, not a base64 string or GPU texture, so large domes
// do not fill localStorage and remain available offline.
let connection;
function database(){
 if(!connection)connection=new Promise((resolve,reject)=>{
  const req=indexedDB.open('peent3d-environments-v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('domes',{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('Dome library is unavailable.'));
 }).catch(e=>{connection=null;throw e;});
 return connection;
}
async function run(mode,action){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('domes',mode),req=action(tx.objectStore('domes'));
  tx.oncomplete=()=>resolve(req.result);
  tx.onabort=tx.onerror=()=>reject(tx.error||req.error||Error('Dome storage failed.'));
 });
}
export const listDomes=()=>run('readonly',store=>store.getAll());
export const saveDome=dome=>run('readwrite',store=>store.put(dome));
export const deleteDome=id=>run('readwrite',store=>store.delete(id));
