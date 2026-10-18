import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente} from './helpers.js';
import {LIMITES_CAPTURA} from '../../../shared/captura-limites.mjs';

// S38-T4 · CA-220 (R-220): mismo límite por campo en API (400 con el texto literal) y base (CHECK por puntos de código).
// Datos sintéticos. La base se prueba con una tabla temporal con la MISMA definición de columnas y CHECK que la real
// (LIKE ... INCLUDING CONSTRAINTS, sin NOT NULL): las llaves foráneas y disparadores de la real no intervienen.
const campos=LIMITES_CAPTURA.flatMap(l=>l.columnas.map(c=>({v:l.v,max:l.max,tabla:c.split('.')[0],columna:c.split('.')[1]})));
const largo=(max,astral)=>(astral?'😀':'X').repeat(max);
let c;
// Columnas que su CHECK de longitud exige junto con el texto (p. ej. un cero declarado).
const EXTRA={'price_list_items.zero_reason':{zero_declared:true,price:0},'order_reviews.update_reason':{outcome:'conforme',updates_review_id:'00000000-0000-4000-8000-000000000001'}};
before(async()=>{c=await owner.connect();});
after(async()=>{c?.release();await owner.end();});

for(const f of campos){
 test(`CA-220 base ${f.v} ${f.tabla}.${f.columna}: ${f.max} aceptado (también astrales), ${f.max+1} rechazado por CHECK`,async()=>{
  await c.query('BEGIN');
  try{
   await c.query(`CREATE TEMP TABLE pg_temp.lim_s38 (LIKE public.${f.tabla} INCLUDING CONSTRAINTS INCLUDING DEFAULTS) ON COMMIT DROP`);
   for(const r of (await c.query(`SELECT attname FROM pg_attribute WHERE attrelid='pg_temp.lim_s38'::regclass AND attnum>0 AND NOT attisdropped AND attnotnull`)).rows)
    await c.query(`ALTER TABLE pg_temp.lim_s38 ALTER COLUMN ${r.attname} DROP NOT NULL`);
   // Se conservan solo los CHECK que miden la columna: los de forma entre columnas (p. ej. «retirado implica motivo») no son el límite.
   for(const k of (await c.query(`SELECT conname,pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid='pg_temp.lim_s38'::regclass AND contype='c'`)).rows)
    if(k.conname==='attachments_check'||!(k.d.includes(f.columna)&&/length\(/.test(k.d)))await c.query(`ALTER TABLE pg_temp.lim_s38 DROP CONSTRAINT ${k.conname}`);
   const extra=EXTRA[`${f.tabla}.${f.columna}`]??{},cols=[f.columna,...Object.keys(extra)];
   const intentar=async valor=>{
    await c.query('SAVEPOINT p');
    try{await c.query(`INSERT INTO pg_temp.lim_s38(${cols.join(',')}) VALUES(${cols.map((_,i)=>'$'+(i+1)).join(',')})`,[valor,...Object.values(extra)]);await c.query('ROLLBACK TO SAVEPOINT p');return null;}
    catch(e){await c.query('ROLLBACK TO SAVEPOINT p');return e;}
   };
   for(const astral of [false,true]){
    assert.equal(await intentar(largo(f.max,astral)),null,`${f.max} ${astral?'astrales':'ASCII'} deben aceptarse`);
    const e=await intentar(largo(f.max+1,astral));
    assert.ok(e,`${f.max+1} ${astral?'astrales':'ASCII'} deben rechazarse`);
    assert.equal(e.code,'23514',e.message);
    const def=(await c.query(`SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid='pg_temp.lim_s38'::regclass AND conname=$1`,[e.constraint])).rows[0]?.d??'';
    assert.ok(def.includes(f.columna),`el CHECK ${e.constraint} habla de ${f.columna}`);
    assert.ok(def.includes(String(f.max)),`el CHECK ${e.constraint} declara ${f.max}`);
   }
  }finally{await c.query('ROLLBACK');}
 });
}

// API: los campos de la cabecera y el trabajo, por el contrato de /api/v1/orders.
let app,http,recepcion,cuerpo;
const PORCAMPO=[
 ['V-030','patient','El nombre del paciente admite hasta 300 caracteres; lleva {n}. Acórtelo para guardar.',300,(b,t)=>{b.header.patient_reference=t;}],
 ['V-031','instrucciones','Las instrucciones admiten hasta 10,000 caracteres; llevan {n}. Acórtelas para guardar.',10000,(b,t)=>{b.header.instructions=t;}],
 ['V-032','instrucciones del trabajo','Las instrucciones del trabajo 1 admiten hasta 10,000 caracteres; llevan {n}.',10000,(b,t)=>{b.works[0].instructions=t;}],
 ['V-354','descripción del trabajo','La descripción del trabajo 1 admite hasta 10,000 caracteres; lleva {n}.',10000,(b,t)=>{b.works[0].description=t;}]];
async function preparar(){
 app=await nuevaApp({dispatcher:false});http=cliente(app);recepcion=await sesion('recepcion');
 const ctx=(await owner.query(`SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`,[config.labId,USERS.recepcion])).rows[0];
 const dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 const item=(await owner.query(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO'`,[config.labId])).rows[0];
 cuerpo=()=>structuredClone({contract_version:'2',customer_id:ctx.customer_id,context_id:ctx.id,header:{patient_reference:'Paciente SINTÉTICO',requesting_dentist_id:dentist},
  works:[{client_work_key:randomUUID(),category:item.category,catalog_item_id:item.id,catalog_item_version:String(item.current_version),quantity:'1',unit:item.unit,details_schema_version:item.details_schema_version,details:{}}]});
}
const enviar=b=>http.post(recepcion,'/api/v1/orders',b,{extraHeaders:{'x-order-context':b.context_id}});
const ordenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;

for(const [v,nombre,plantilla,max,poner] of PORCAMPO){
 test(`CA-220 API ${v} ${nombre}: ${max} aceptado (ASCII y astrales), ${max+1} da 400 con el texto literal y no guarda`,async()=>{
  if(!app)await preparar();
  for(const astral of [false,true]){
   const ok=cuerpo();poner(ok,largo(max,astral));
   const aceptada=await enviar(ok);assert.equal(aceptada.status,201,`${astral?'astrales':'ASCII'}: ${JSON.stringify(aceptada.body)}`);
   const antes=await ordenes();
   const mal=cuerpo();poner(mal,largo(max+1,astral));
   const r=await enviar(mal);
   assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');assert.equal(r.body.subcode,'TEXTO_DEMASIADO_LARGO');
   assert.equal(r.body.message,plantilla.replace('{n}',String(max+1)));
   assert.equal(await ordenes(),antes,'no se guarda nada');
  }
 });
}
test('CA-220 API V-033 nota interna: 4000 aceptada, 4001 da 400 con el texto literal',async()=>{
 if(!app)await preparar();
 const admin=await sesion('admin');
 const orden=(await enviar(cuerpo())).body.order_id;
 const nota=body=>({body,category:'operativa',type:'aviso',priority:'normal'});
 for(const astral of [false,true]){
  const ok=await http.post(admin,`/api/v1/tablero/ordenes/${orden}/notas`,nota(largo(4000,astral)));
  assert.equal(ok.status,201,JSON.stringify(ok.body));
  const mal=await http.post(admin,`/api/v1/tablero/ordenes/${orden}/notas`,nota(largo(4001,astral)));
  assert.equal(mal.status,400,JSON.stringify(mal.body));assert.equal(mal.body.subcode,'TEXTO_DEMASIADO_LARGO');
  assert.equal(mal.body.message,'La nota interna admite hasta 4,000 caracteres; lleva 4001.');
 }
});
after(async()=>{await app?.close();});
