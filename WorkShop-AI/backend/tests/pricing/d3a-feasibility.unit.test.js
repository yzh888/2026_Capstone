'use strict';
const {fixture}=require('./d1-fixture');
const {row}=require('./slice-b-helpers');
const {canonicalStringify}=require('../../src/pricing/primitives');
const bytes=value=>Buffer.byteLength(canonicalStringify(value),'utf8');
describe('D3-A original capture storage feasibility',()=>{
  test('small exact original capture plus envelope fits; full 256 cohort does not',async()=>{
    const small=await fixture(),smallEnvelope=await small.complete();
    const large=await fixture({rows:Array.from({length:256},(_,i)=>row(i))}),largeEnvelope=await large.complete();
    const smallBytes=bytes({envelope:smallEnvelope,original_capture:small.captures.get(small.eventId)});
    const largeBytes=bytes({envelope:largeEnvelope,original_capture:large.captures.get(large.eventId)});
    expect(smallBytes).toBeLessThan(60000);expect(largeBytes).toBeGreaterThan(65536);
    process.stderr.write(JSON.stringify({measurement:'original-capture-plus-envelope',small:smallBytes,services256:largeBytes})+'\n');
  });
});
