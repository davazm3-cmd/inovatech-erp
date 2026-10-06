import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderBody} from '../src/contracts.js';
import {emptyDental,newPosition} from '../../../shared/dental-model.mjs';
import {guides} from '../../../shared/dental-catalog.mjs';
const id='11111111-1111-4111-8111-111111111111';
function body(){const d=emptyDental('mixed');d.arch='upper';d.positions=[newPosition(11,'mixed'),{...newPosition(21,'mixed'),support:'implant',absent:true,component:'component-ti'}];d.colors.work={guide:'vita-classical',tone:'A2'};d.colors.substrate={guide:'ips-natural-die',tone:'ND2'};return {header:{patient_reference:'SINTÉTICO',requesting_dentist_id:id},works:[{client_work_key:id,category:'fija',catalog_item_id:id,catalog_item_version:'1',quantity:'1',unit:'conjunto_sintetico',details_schema_version:'dental-v1/mixed',details:d}]};}
test('dental details roundtrip and absent implant valid',()=>{const b=body();assert.deepEqual(orderBody.parse(b).works[0].details,b.works[0].details);});
test('independent absence, duplicate/foreign positions, invalid support and tone rejected',()=>{
 for(const mutate of [d=>d.positions[0].absent=true,d=>d.positions.push({...d.positions[0]}),d=>d.positions[0].tooth=99,d=>d.positions[0].support='none',d=>d.colors.work.tone='ND2',d=>d.colors.work.guide='ceramic-a',d=>d.positions[0].material='inventado',d=>d.positions[0].treatments=['inventado'],d=>d.positions[1].component='inventado',d=>d.positions[0].price=100]){const b=body();mutate(b.works[0].details);assert.equal(orderBody.safeParse(b).success,false);}
});
test('strict schema/category/version and historical synthetic-v1',()=>{const b=body();b.works[0].category='implante';assert.equal(orderBody.safeParse(b).success,false);b.works[0].category='fija';b.works[0].details_schema_version='synthetic-v1';assert.equal(orderBody.safeParse(b).success,false);b.works[0].details={};assert.equal(orderBody.safeParse(b).success,true);});
test('total conventional rejects stump; empty clinical fields do not impose clinical minima',()=>{const b=body();const w=b.works[0];w.category='removible';w.details_schema_version='dental-v1/total';w.details=emptyDental('total');assert.equal(orderBody.safeParse(b).success,true);w.details.positions=[newPosition(11,'total')];assert.equal(orderBody.safeParse(b).success,true);w.details.positions[0].support='natural';assert.equal(orderBody.safeParse(b).success,false);});
test('catalog lists remain 16/29/9, no shared mutable work state',()=>{assert.deepEqual(guides.filter(g=>g.verified).map(g=>g.tones.length),[16,29,9]);const a=emptyDental('bridge'),b=emptyDental('bridge');a.colors.work.tone='A2';assert.equal(b.colors.work.tone,'');});
