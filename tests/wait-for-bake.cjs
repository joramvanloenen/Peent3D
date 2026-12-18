const assert=require('node:assert/strict');

// Passed directly to Playwright, so this function must be self-contained.
// Progress labels are free-form and may include "baked"; only the explicit
// terminal status plus idle UI can indicate that map generation is finished.
function bakeStateInPage(){
  const initializationError=document.getElementById('viewport')?.textContent?.trim()||'';
  if(initializationError.startsWith('GPU initialization failed:'))
    return {ok:false,status:initializationError};
  const progress=document.getElementById('operation-progress');
  const status=document.getElementById('status')?.textContent?.trim()||'';
  const bakeButton=document.getElementById('btn-bake');
  if(!progress?.hidden||bakeButton?.disabled)return false;
  if(/^Mesh maps baked(?:\s*·|$)|^Baked · triangle-atlas fallback UVs\./.test(status))
    return {ok:true,status};
  if(/^Bake error:/.test(status))return {ok:false,status};
  return false;
}
async function waitForSuccessfulBake(page,{timeout=180000}={}){
  const result=await page.waitForFunction(bakeStateInPage,null,{timeout});
  let terminal;
  try{terminal=await result.jsonValue();}finally{await result.dispose();}
  assert.ok(terminal.ok,'Baking did not succeed: '+terminal.status);
  return terminal.status;
}
module.exports={bakeStateInPage,waitForSuccessfulBake};
