import test from 'node:test';
import assert from 'node:assert/strict';
import {inferTextureSlots,layerTextureMaps,normalizeTextureMaps,textureSetName} from '../src/texture-sets.js';
import {createMaterialRecipe,instantiateMaterialRecipe} from '../src/material-library.js';
const data='data:image/png;base64,AAAA';
test('Recognizes common PBR filenames and packed ORM/MR channels',()=>{
 assert.deepEqual(inferTextureSlots('Iron_Base_Color_4K.png'),[['baseColor','rgb']]);
 assert.deepEqual(inferTextureSlots('iron_Normal_DX.png'),[['normal','rgb']]);
 assert.deepEqual(inferTextureSlots('iron_ORM.png'),[['materialAO','r'],['roughness','g'],['metalness','b']]);
 assert.deepEqual(inferTextureSlots('iron_metallicRoughness.png'),[['roughness','g'],['metalness','b']]);
 assert.deepEqual(inferTextureSlots('Iron_Glossiness.jpg'),[['roughness','gloss']]);
 assert.deepEqual(inferTextureSlots('unlabeled.png'),[]);
 assert.equal(textureSetName('Iron_Roughness.png'),'Iron');
});
test('Legacy image and multichannel textures carry through material recipe',()=>{
 const layer={name:'Iron',color:'#ffffff',projection:'uv',scale:1,normalYFlip:true,normalStrength:.8,texturesOnly:true,imageData:data,
  textureMaps:{normal:{name:'Normal',data,component:'rgb'},roughness:{name:'ORM',data,component:'g'}},masks:[]};
 const recipe=createMaterialRecipe('Set',[layer]),[restored]=instantiateMaterialRecipe(recipe,x=>x);
 assert.equal(restored.normalStrength,.8);assert.equal(restored.normalYFlip,true);assert.equal(restored.texturesOnly,true);
 assert.equal(layerTextureMaps(restored).baseColor.data,data);assert.equal(restored.textureMaps.roughness.component,'g');
 assert.equal(normalizeTextureMaps({normal:{data:'https://example.com/n.png'}}),null);
 assert.equal(normalizeTextureMaps({metalness:{data,component:'gloss'}}),null);
});
