import test from 'node:test';
import assert from 'node:assert/strict';
import {hexToHSV,hsvToHex,wheelHue} from '../src/color-picker.js';
test('HSV round trip preserves sRGB hex values',()=>{
 for(const hex of ['#ff0000','#00ff00','#0000ff','#000000','#ffffff','#808080','#bd7049','#436f8f','#010203']){
   assert.equal(hsvToHex(...hexToHSV(hex)),hex);
 }
});
test('hue wheel orientation matches conic gradient',()=>{
 assert.equal(wheelHue(0,-1),0);
 assert.equal(wheelHue(1,0),90);
 assert.equal(wheelHue(0,1),180);
 assert.equal(wheelHue(-1,0),270);
});
test('HSV conversion wraps hue and clamps out-of-range values',()=>{
 assert.equal(hsvToHex(360,1,1),'#ff0000');
 assert.equal(hsvToHex(-120,2,2),'#0000ff');
 assert.equal(hsvToHex(40,.5,-1),'#000000');
});
