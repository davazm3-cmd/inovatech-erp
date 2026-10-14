import test from 'node:test';
import assert from 'node:assert/strict';
import {admiteAtajoAmbasArcadas,expandirAmbasArcadasGuardas} from '../apps/web/src/components/captura/ambasArcadasGuardas.mjs';

const concept={id:'concepto',definition:{category:'guardas',concept_class:'principal',charge_unit:'arcada',double_arch:false,allowed_arches:['superior','inferior']}};
const make=()=>({works:[{id:'trabajo',revision:'1',category:'guardas',catalog_item_id:'concepto',quantity:'1',urgent:true,requested_due_date:'2026-11-01',lines:[{line_no:1,line_key:'linea',arch:'ambas',material_item_id:'material',teeth:[{tooth:16},{tooth:36}],connectors:[]}]}]});

test('CA-081: atajo crea dos guardas independientes y separa sus dientes por arcada',()=>{
 const form=make(),ids=['nueva-linea-superior','nuevo-trabajo','nueva-linea-inferior'];
 const result=expandirAmbasArcadasGuardas(form,'trabajo',concept,{uuid:()=>ids.shift()});
 assert.equal(form.works.length,1);
 assert.equal(result.works.length,2);
 const[upper,lower]=result.works;
 assert.notEqual(upper.id,lower.id);assert.notEqual(upper.lines[0].line_key,lower.lines[0].line_key);
 assert.deepEqual([upper.lines[0].arch,lower.lines[0].arch],['superior','inferior']);
 assert.deepEqual([upper.lines[0].teeth.map(t=>t.tooth),lower.lines[0].teeth.map(t=>t.tooth)],[[16],[36]]);
 assert.equal(upper.lines[0].material_item_id,'material');assert.equal(lower.lines[0].material_item_id,'material');
 lower.urgent=false;lower.requested_due_date='2026-11-02';lower.lines[0].material_item_id='otro';
 assert.equal(upper.urgent,true);assert.equal(upper.requested_due_date,'2026-11-01');assert.equal(upper.lines[0].material_item_id,'material');
});

test('CA-081: no ofrece el atajo a concepto de una sola arcada ni a trabajo ya guardado',()=>{
 const form=make(),single={...concept,definition:{...concept.definition,allowed_arches:['superior']}};
 assert.equal(admiteAtajoAmbasArcadas(form.works[0],single),false);
 assert.equal(expandirAmbasArcadasGuardas(form,'trabajo',single),form);
 assert.equal(admiteAtajoAmbasArcadas({...form.works[0],work_id:'persistido'},concept),false);
});
