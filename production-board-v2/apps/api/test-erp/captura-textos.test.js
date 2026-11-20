import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, sesion, nuevaApp, cliente} from './helpers.js';
import {customerOrderBody, parse} from '../src/contracts.js';

let app, http, recepcion, base;
before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  recepcion = await sesion('recepcion');
  const ctx = (await owner.query(`SELECT oc.id,cp.customer_id FROM order_contexts oc
    JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`,
  [config.labId, USERS.recepcion])).rows[0];
  const dentist = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',
    [config.labId, ctx.customer_id])).rows[0].dentist_id;
  const item = (await owner.query(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version
    FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO'`, [config.labId])).rows[0];
  base = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.id,
    header: {patient_reference: 'Paciente SINTÉTICO', requesting_dentist_id: dentist},
    works: [{client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id,
      catalog_item_version: String(item.current_version), quantity: '1', unit: item.unit,
      details_schema_version: item.details_schema_version, details: {}}]};
});
after(async () => {await app?.close(); await owner.end();});
const enviar = body => http.post(recepcion, '/api/v1/orders', body, {extraHeaders: {'x-order-context': base.context_id}});
const conteos = async () => (await owner.query(`SELECT
  (SELECT count(*) FROM orders WHERE laboratory_id=$1)::text AS orders,
  (SELECT count(*) FROM operations WHERE laboratory_id=$1)::text AS operations,
  (SELECT count(*) FROM business_events WHERE laboratory_id=$1)::text AS events`, [config.labId])).rows[0];

test('V031/032/354: límite API exacto, sin altas ni recorte',async()=>{
 const antes=await conteos();
 for(const [tipo,mensaje] of [
  ['general','Las instrucciones admiten hasta 10,000 caracteres; llevan 10001. Acórtalas para guardar.'],
  ['trabajo','Las instrucciones del trabajo 1 admiten hasta 10,000 caracteres; llevan 10001.'],
  ['descripcion','La descripción del trabajo 1 admite hasta 10,000 caracteres; lleva 10001.']]) {
  const body=structuredClone(base),texto='X'.repeat(10001);
  if(tipo==='general')body.header.instructions=texto;
  else body.works[0][tipo==='trabajo'?'instructions':'description']=texto;
  const r=await enviar(body);assert.equal(r.status,400);assert.equal(r.body.code,'DATOS_INVALIDOS');assert.equal(r.body.message,mensaje);assert.equal(r.body.subcode,'TEXTO_DEMASIADO_LARGO');
  assert.deepEqual(await conteos(),antes);
 }
});
test('CA034: llave calculada por la base sin cambiar nombre y sin padrón',async()=>{
 for(const nombre of ['Jorge Santiago Cortés','  jorge   santiago cortes  ','JORGE SANTIAGO CORTE\u0301S','Jorge\u00a0Santiago\u2003Cortés']){
  const r=await enviar({...base,header:{...base.header,patient_reference:nombre}});assert.equal(r.status,201,JSON.stringify(r.body));
  const h=(await owner.query('SELECT patient_reference,patient_comparison_key FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,r.body.order_id])).rows[0];
  assert.equal(h.patient_reference,nombre.trim());assert.equal(h.patient_comparison_key,'jorge santiago cortes');
 }
});
test('CA036/V354: 10000 caracteres se guardan íntegros, incluso cadenas vacías',async()=>{
 for(const texto of ['I'.repeat(10000),'']){
  const r=await enviar({...base,header:{...base.header,instructions:texto},works:[{...base.works[0],instructions:texto,description:texto}]});
  assert.equal(r.status,201,JSON.stringify(r.body));
  const row=(await owner.query(`SELECT h.instructions AS comunes,v.instructions AS trabajo,v.description FROM orders o
   JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   JOIN works w ON (w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
   JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,r.body.order_id])).rows[0];
  assert.deepEqual(row,{comunes:texto,trabajo:texto,description:texto});
 }
});
test('CHECK de base cuenta puntos de código y bloquea el exceso sin truncar',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  const ejemplo=(await c.query('SELECT * FROM order_header_versions WHERE laboratory_id=$1 LIMIT 1',[config.labId])).rows[0];
  for(const [col,texto,restriccion] of [['patient_reference','P'.repeat(301),'capture_patient_reference_length'],['patient_reference','😀'.repeat(301),'capture_patient_reference_length'],['instructions','I'.repeat(10001),'capture_header_instructions_length'],['instructions','😀'.repeat(10001),'capture_header_instructions_length']]){
   await c.query('SAVEPOINT texto');
   const values=[ejemplo.patient_reference,ejemplo.instructions];values[col==='patient_reference'?0:1]=texto;
   await assert.rejects(c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,instructions)
    VALUES($1,$2,999999,$3,$4,$5)`,[config.labId,ejemplo.order_id,values[0],ejemplo.requesting_dentist_id,values[1]]),e=>e.code==='23514'&&e.constraint===restriccion);
   await c.query('ROLLBACK TO SAVEPOINT texto');
  }
  for(const [col,texto] of [['patient_reference','😀'.repeat(300)],['instructions','😀'.repeat(10000)]]){
   await c.query('SAVEPOINT aceptado');
   const values=[ejemplo.patient_reference,ejemplo.instructions];values[col==='patient_reference'?0:1]=texto;
   await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,instructions)
    VALUES($1,$2,999999,$3,$4,$5)`,[config.labId,ejemplo.order_id,values[0],ejemplo.requesting_dentist_id,values[1]]);
   await c.query('ROLLBACK TO SAVEPOINT aceptado');
  }
  const work=(await c.query('SELECT * FROM work_versions WHERE laboratory_id=$1 LIMIT 1',[config.labId])).rows[0];
  for(const field of ['instructions','description']){
   await c.query('SAVEPOINT trabajo');
   await assert.rejects(c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
    VALUES($1,$2,999999,$3,$4,$5,$6,$7,$8,$9,$10)`,[config.labId,work.work_id,work.catalog_item_id,work.catalog_item_version,field==='description'?'X'.repeat(10001):'',work.quantity,work.unit,field==='instructions'?'X'.repeat(10001):'',work.details_schema_version,work.details]),e=>e.code==='23514'&&e.constraint===`capture_work_${field}_length`);
   await c.query('ROLLBACK TO SAVEPOINT trabajo');
  }
 }finally{await c.query('ROLLBACK');c.release();}
});


test('R221: servidor recorta solo extremos antes de guardar y respeta vacío explícito',async()=>{
 const r=await enviar({...base,header:{...base.header,instructions:'  '+'I'.repeat(10000)+'  '},
  works:[{...base.works[0],instructions:'   ',description:'  Dos   palabras  '}]});
 assert.equal(r.status,201,JSON.stringify(r.body));
 const row=(await owner.query(`SELECT h.instructions AS comunes,v.instructions AS trabajo,v.description FROM orders o
  JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN works w ON (w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
  JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,r.body.order_id])).rows[0];
 assert.deepEqual(row,{comunes:'I'.repeat(10000),trabajo:'',description:'Dos   palabras'});
});
