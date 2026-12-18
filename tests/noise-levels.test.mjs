import test from 'node:test';
import assert from 'node:assert/strict';
import {MASK_TYPES,GRUNGE_TYPES,remapLevels,isModifier,isOrganicNoise} from '../src/mask-types.js';
import {captureMaskPreset,instantiateMaskPreset} from '../src/mask-presets.js';
import {createMaterialRecipe,instantiateMaterialRecipe} from '../src/material-library.js';
test('Levels maps the selected input interval onto 0–1 including collapsed and crossed handles',()=>{
 assert.equal(remapLevels(.1,.2,.8),0);
 assert.ok(Math.abs(remapLevels(.5,.2,.8)-.5)<1e-8);
 assert.equal(remapLevels(.9,.2,.8),1);
 assert.equal(remapLevels(.5,.5,.5),1);
 assert.equal(remapLevels(.49,.5,.5),0);
 assert.equal(remapLevels(.5,.8,.2),remapLevels(.5,.2,.8));
});
test('all six organic generators and the ordered modifier have stable IDs and grunge options',()=>{
 assert.equal(MASK_TYPES.filter(([,id])=>isOrganicNoise(id)).length,6);
 assert.equal(GRUNGE_TYPES.length,7);
 assert.equal(MASK_TYPES.filter(([,id])=>isModifier(id)).length,1);
});
test('noise and Levels settings survive preset and material recipe round-trips',()=>{
 const masks=[{mask:14,noiseDetail:.7,noiseWarp:.32,levelMin:.16,levelMax:.81,noiseType:4,noiseMin:.2,noiseMax:.72},{mask:20,levelMin:.4,levelMax:.95,opacity:.8}];
 const preset=captureMaskPreset('Noise stack',masks);
 const effects=instantiateMaskPreset(preset,(mask,opts)=>({mask,...opts}));
 for(let i=0;i<masks.length;i++)for(const key of Object.keys(masks[i]))assert.equal(effects[i][key],masks[i][key]);
 const material=createMaterialRecipe('Noise material',[{color:'#887766',name:'test',paintMaskEnabled:false,masks}]);
 const [layer]=instantiateMaterialRecipe(material,x=>x);
 assert.equal(layer.paintMaskEnabled,false);
 for(let i=0;i<masks.length;i++)for(const key of Object.keys(masks[i]))assert.equal(layer.masks[i][key],masks[i][key]);
});
