import {isTauri,invoke} from '@tauri-apps/api/core';
import {save} from '@tauri-apps/plugin-dialog';
import {writeFile} from '@tauri-apps/plugin-fs';

// The desktop writes raw bytes through Tauri's scoped filesystem plugin.
// The native dialog grants access to the precise file selected by the user.
export const desktop=isTauri()?{
  async saveFile(name,bytes){
    try{
      if(!(bytes instanceof Uint8Array)||bytes.byteLength>1024*1024*1024)throw Error('Invalid export or file exceeds 1 GiB');
      const ext=name.split('.').pop().toLowerCase();
      const filters=ext==='peent'||ext==='json'
        ?[{name:'Peent3D project',extensions:['peent','json']}]
        :ext==='zip'?[{name:'ZIP archive',extensions:['zip']}]:[{name:'PNG images',extensions:['png']}];
      const path=await save({defaultPath:name,filters});
      if(!path)return {canceled:true};
      await writeFile(path,bytes);
      return {path};
    }catch(error){return {error:String(error?.message||error)};}
  },
  async readMaterialLibrary(){
    try{return {raw:await invoke('read_material_library')};}
    catch(error){return {error:String(error?.message||error)};}
  },
  async writeMaterialLibrary(raw){
    try{await invoke('write_material_library',{raw});return {saved:true};}
    catch(error){return {error:String(error?.message||error)};}
  }
}:null;
