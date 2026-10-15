import test from 'node:test';
import assert from 'node:assert/strict';
import {mensajeLimiteCaptura,erroresTextosCaptura,longitudTexto} from '../shared/captura-textos.mjs';
import {orderBody,parse} from '../apps/api/src/contracts.js';
import {cuerpoBorradorCaptura} from '../apps/api/src/dominio/captura-ordenes-contrato.js';
const id='00000000-0000-4000-8000-000000000001';
const base={header:{patient_reference:'Paciente EJEMPLO',requesting_dentist_id:id},works:[{client_work_key:id,category:'fija',catalog_item_id:id,catalog_item_version:'1',quantity:'1',unit:'pieza',details_schema_version:'sin-detalles-v1',details:{}}]};
test('V030/031/032/354: límites inclusivos, mensajes exactos y ausencia de truncamiento',()=>{
 for(const [path,max,esperado] of [
  [['header','patient_reference'],300,'El nombre del paciente admite hasta 300 caracteres; lleva 301. Acórtelo para guardar.'],
  [['header','instructions'],10000,'Las instrucciones admiten hasta 10,000 caracteres; llevan 10001. Acórtelas para guardar.'],
  [['works',0,'instructions'],10000,'Las instrucciones del trabajo 1 admiten hasta 10,000 caracteres; llevan 10001.'],
  [['works',0,'description'],10000,'La descripción del trabajo 1 admite hasta 10,000 caracteres; lleva 10001.']]) {
  assert.equal(mensajeLimiteCaptura(path,'X'.repeat(max)),null);
  assert.equal(mensajeLimiteCaptura(path,'X'.repeat(max+1)),esperado);
  const value=structuredClone(base),parent=path.length===2?value.header:value.works[0];
  parent[path.at(-1)]='X'.repeat(max+1);
  assert.throws(()=>parse(orderBody,value),e=>e.status===400&&e.code==='DATOS_INVALIDOS'&&e.subcode==='TEXTO_DEMASIADO_LARGO'&&e.message===esperado);
  assert.equal(parent[path.at(-1)].length,max+1);
  parent[path.at(-1)]='X'.repeat(max);assert.ok(orderBody.safeParse(value).success);
 }
});
test('R220: astrales cuentan uno, marcas combinantes cuentan dos y se recortan bordes Unicode',()=>{
 assert.equal(longitudTexto('😀'),1);assert.equal(longitudTexto('e\u0301'),2);
 assert.equal(longitudTexto('\u00a0😀\u3000'),1);
 assert.ok(orderBody.safeParse({...base,header:{...base.header,patient_reference:'😀'.repeat(300)}}).success);
 assert.equal(mensajeLimiteCaptura(['header','patient_reference'],'😀'.repeat(301)),'El nombre del paciente admite hasta 300 caracteres; lleva 301. Acórtelo para guardar.');
 assert.equal(mensajeLimiteCaptura(['header','patient_reference'],'\u00a0'+'😀'.repeat(300)+'\u3000'),null);
 assert.throws(()=>parse(orderBody,{...base,header:{...base.header,patient_reference:'😀'.repeat(301)}}),e=>e.status===400&&e.subcode==='TEXTO_DEMASIADO_LARGO'&&e.message.includes('lleva 301'));
 for(const key of ['instructions','description']){
  const value=structuredClone(base);
  value.works[0][key]='😀'.repeat(10000);
  assert.ok(orderBody.safeParse(value).success,key);
  value.works[0][key]+='😀';
  assert.equal(orderBody.safeParse(value).error.issues[0].code,'too_big');
 }
});
test('formulario no recorta texto y distingue instrucciones de cada trabajo',()=>{
 const datos={patient:'  Paciente EJEMPLO  ',instructions:'',works:[{description:'',instructions:'I'.repeat(10001)}]};
 assert.deepEqual(erroresTextosCaptura(datos),['Las instrucciones del trabajo 1 admiten hasta 10,000 caracteres; llevan 10001.']);
 assert.equal(datos.works[0].instructions.length,10001);
 assert.equal(mensajeLimiteCaptura(['header','origin_reference'],'X'.repeat(10001)),null);
});

test('F3: contratos de borrador usan puntos de código para paciente e instrucciones',()=>{
 const h=cuerpoBorradorCaptura.shape.header.shape;
 const w=cuerpoBorradorCaptura.shape.works.element.shape;
 for(const [schema,max] of [[h.patient_reference,300],[h.instructions,10000],[w.description,10000],[w.instructions,10000]]){
  assert.equal(schema.safeParse('😀'.repeat(max)).success,true);
  assert.equal(schema.safeParse('😀'.repeat(max+1)).error.issues[0].code,'too_big');
 }
});


test('R221: bordes antes del límite; vacío explícito se conserva sin alterar espacios internos',()=>{
 const value=structuredClone(base);
 value.header.instructions='  '+'I'.repeat(10000)+'  ';
 value.works[0].instructions='   ';
 value.works[0].description='  Dos   palabras  ';
 const parsed=parse(orderBody,value);
 assert.equal(parsed.header.instructions,'I'.repeat(10000));
 assert.equal(parsed.works[0].instructions,'');
 assert.equal(parsed.works[0].description,'Dos   palabras');
 assert.equal(mensajeLimiteCaptura(['header','instructions'],value.header.instructions),null);
 assert.equal(longitudTexto(value.header.instructions),10000);
});

test('F3: Otro y motivos de 100/500 admiten puntos de código completos',()=>{
 const shape=cuerpoBorradorCaptura.shape;
 const work=shape.works.element.shape;
 const line=work.lines.element.shape;
 const inner=s=>{while(!s.element&&!s.options&&!s.shape)s=s.unwrap();return s;};
 const tooth=inner(line.teeth).element.shape;
 const cases=[
  [inner(shape.sent_items).element.options[1].shape.other_text,100],
  [inner(work.planned_proofs).element.options[1].shape.other_text,100],
  [(o=>(o.shape??o.in.shape).other)(inner(line.clinical_data).shape.esquema_oclusal.unwrap()),100],
  [tooth.shade_other,100],
  [tooth.mark_text,500],
  [inner(shape.motivos).element.shape.motivo,500],
  [inner(work.cancelled_proofs).element.shape.reason,500],
 ];
 for(const [schema,max] of cases){
  assert.equal(schema.safeParse('  '+'😀'.repeat(max)+'  ').success,true);
  assert.equal(schema.safeParse('😀'.repeat(max+1)).success,false);
 }
});
