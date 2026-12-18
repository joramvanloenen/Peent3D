import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {atlasDimensions,writeHeader,readHeader} from '../src/atlas.js';
import {buildEdgeNeighborhood} from '../src/edge.js';
import {buildBVH} from '../src/geometry.js';
import {BAKE_TASKS,packGeometry,executeMeshJob} from '../src/mesh-jobs.js';

test('atlas addressing crosses rows and preserves offsets above float32 integer precision',()=>{
  const header=new Float32Array(4);writeHeader(header,0,24,16777217);
  assert.deepEqual(readHeader(header,0),{count:24,start:16777217});
  assert.deepEqual(atlasDimensions(4096*4096,4096),{width:4096,height:4096});
  assert.throws(()=>atlasDimensions(4096*4096+1,4096),/GPU atlas capacity/);
});

test('feature slots refer to shared signed segments rather than repeated records',()=>{
  const g=new THREE.BoxGeometry(1,1,1).toNonIndexed(),atlas=buildEdgeNeighborhood(g);
  const data=atlas.texture.image.data;
  for(let t=0;t<12;t++){
    const {count,start}=readHeader(data,t);
    assert.ok(count>0);
    for(let i=0;i<count;i++){
      const id=data[start*4+i],segment=atlas.segments[id],base=(atlas.segmentStart+id*2)*4;
      assert.ok(segment);
      assert.ok(Math.abs(data[base+3]-segment.angle)<1e-4);
    }
  }
  assert.ok(atlas.width*atlas.height<12*49);
  atlas.dispose();
});

test('all five bake analyses retain a 500,000-triangle mesh above the previous GPU cap',{timeout:240000},async()=>{
  const g=new THREE.PlaneGeometry(2.5,2.5,500,500).toNonIndexed();
  const triangles=g.getAttribute('position').count/3,maxTextureSize=4096;
  assert.equal(triangles,500000);
  for(const task of BAKE_TASKS){
    const result=await executeMeshJob(task.id,{geometry:packGeometry(g,task.attributes),missingUVs:false,maxTextureSize});
    if(task.id==='analysis'){
      assert.equal(result.attributes.aSignedMeanCurvature.array.length,triangles*9);
      assert.equal(result.attributes.aCurvature.array.length,triangles*3);
    }else if(task.id==='bvh'){
      assert.equal(result.triangleCount,triangles);
      assert.ok(result.triangles.width>1024);
      assert.ok(result.nodes.width<=maxTextureSize&&result.nodes.height<=maxTextureSize);
      // The leaves cover each original triangle exactly once.
      let count=0;for(let i=0;i<result.nodeCount;i++){
        const d=result.nodes.data;if(d[i*12+3]<0)count+=d[i*12+9];
      }
      assert.equal(count,triangles);
    }else{
      assert.ok(result.width<=maxTextureSize&&result.height<=maxTextureSize);
      // A continuous coplanar grid needs only one header per triangle,
      // not 49 reserved texels for every edge or runoff record.
      assert.ok(result.width*result.height<triangles+3000,task.id);
      assert.equal(readHeader(result.data,triangles-1).count,0);
    }
  }
  g.dispose();
});
