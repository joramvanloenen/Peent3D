import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeNumber} from '../src/ui-number.js';
test('scrub controls clamp and quantize numeric input',()=>{
 assert.equal(normalizeNumber(0.587,0,1,.01),.59);
 assert.equal(normalizeNumber(2,0,1,.01),1);
 assert.equal(normalizeNumber(-2,0,1,.01),0);
 assert.equal(normalizeNumber(-.213,-.45,.45,.005),-.215);
 assert.equal(normalizeNumber('0.075',.005,.6,.005),.075);
 assert.equal(normalizeNumber('invalid',0,1,.01),null);
 assert.equal(normalizeNumber('',0,1,.01),null);
});
test('scrub controls quantize relative to range minimum',()=>{
 assert.equal(normalizeNumber(1.3,1.1,2.1,.2),1.3);
 assert.equal(normalizeNumber(1.41,1.1,2.1,.2),1.5);
});
