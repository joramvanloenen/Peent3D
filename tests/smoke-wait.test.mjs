import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {bakeStateInPage} from './wait-for-bake.cjs';

// Run the actual browser callback in an isolated JS context, as Playwright
// does, with a tiny DOM double to cover the race found on Windows CI.
function state(status,{busy=false,disabled=false,viewport=''}={}){
 const elements={
   status:{textContent:status},
   'operation-progress':{hidden:!busy},
   'btn-bake':{disabled},
   viewport:{textContent:viewport}
 };
 const result=vm.runInNewContext('('+bakeStateInPage.toString()+')()',{
   document:{getElementById:id=>elements[id]}
 });
 return result===false?false:JSON.parse(JSON.stringify(result));
}
test('intermediate Baked edgeAngles label never completes the smoke wait',()=>{
 for(const status of ['GPU · Baked edgeAngles','GPU · Baked cavity','GPU · Ray tracing ao…','Baked edgeAngles','Baked cavity']){
  assert.equal(state(status,{busy:true}),false);
  assert.equal(state(status),false);
 }
});
test('success requires the operation to be idle and the bake button enabled',()=>{
 const status='Mesh maps baked · 256px';
 assert.equal(state(status,{busy:true}),false);
 assert.equal(state(status,{disabled:true}),false);
 assert.deepEqual(state(status),{ok:true,status});
 const fallback='Baked · triangle-atlas fallback UVs. Author UVs for best results.';
 assert.deepEqual(state(fallback),{ok:true,status:fallback});
});
test('terminal bake failures are reported without waiting for a timeout',()=>{
 const status='Bake error: GPU device lost';
 assert.deepEqual(state(status),{ok:false,status});
 const viewport='GPU initialization failed: WebGL unavailable';
 assert.deepEqual(state('Ready',{viewport}),{ok:false,status:viewport});
});
