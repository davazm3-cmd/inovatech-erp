import test from 'node:test';
import assert from 'node:assert/strict';
import {admiteAtajoAmbasArcadas,admiteAtajoAmbasProtesis,dientesAjenosAtajoAmbasProtesis,expandirAmbasArcadasGuardas} from '../apps/web/src/components/captura/ambasArcadasGuardas.mjs';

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

const protesis={id:'total',definition:{category:'removible',concept_class:'principal',charge_unit:'arcada'}};
const makeProtesis=()=>({works:[{id:'trabajo',revision:'1',category:'removible',catalog_item_id:'total',catalog_item_version:'1',quantity:'1',urgent:true,requested_due_date:'2026-11-01',planned_proofs:[{code:'x'}],plan_edited:true,lines:[
 {line_no:1,line_key:'base',catalog_item_id:'total',catalog_item_version:'1',arch:null,teeth:[{tooth:16,role:'diente_repuesto'},{tooth:26,role:'pilar_removible'},{tooth:36,role:'diente_repuesto'}],connectors:[{tooth_a:16,tooth_b:26},{tooth_a:16,tooth_b:36}],clinical_data:{x:1}},
 {line_no:2,line_key:'extra',catalog_item_id:'placa',catalog_item_version:'1',teeth:[],connectors:[]}]}]});

test('CA-071/R-71: «Ambas» en removible crea la superior con sus dientes y la inferior vacía, sin copiar tipo, variante, conector ni extras',()=>{
 const form=makeProtesis(),ids=['segunda'];
 assert.equal(admiteAtajoAmbasProtesis(form.works[0],protesis),true);
 assert.deepEqual(dientesAjenosAtajoAmbasProtesis(form.works[0]),[36]);
 const result=expandirAmbasArcadasGuardas(form,'trabajo',protesis,{uuid:()=>ids.shift()});
 assert.equal(form.works.length,1);assert.equal(result.works.length,2);
 const[upper,lower]=result.works;
 assert.equal(upper.id,'trabajo');assert.equal(lower.id,'segunda');
 assert.equal(upper.lines[0].arch,'superior');assert.deepEqual(upper.lines[0].teeth.map(t=>t.tooth),[16,26]);assert.deepEqual(upper.lines[0].connectors,[{tooth_a:16,tooth_b:26}]);assert.equal(upper.lines.length,2);
 assert.equal(lower.category,'removible');assert.equal(lower.catalog_item_id,'');assert.equal(lower.catalog_item_version,'');assert.deepEqual(lower.lines,[]);assert.deepEqual(lower.planned_proofs,[]);assert.equal(lower.work_id,undefined);
 assert.equal(lower.urgent,true);
});

test('R-71: el atajo de removible no se ofrece a otro tipo, a un extra ni a un trabajo ya guardado',()=>{
 const form=makeProtesis();
 assert.equal(admiteAtajoAmbasProtesis({...form.works[0],work_id:'persistido'},protesis),false);
 assert.equal(admiteAtajoAmbasProtesis({...form.works[0],category:'fija'},protesis),false);
 assert.equal(admiteAtajoAmbasProtesis(form.works[0],{...protesis,definition:{...protesis.definition,concept_class:'extra'}}),false);
 assert.equal(admiteAtajoAmbasArcadas(form.works[0],protesis),false,'guardas no cambia');
});
