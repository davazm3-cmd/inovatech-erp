import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{owner,config,USERS}from'./helpers.js';
import{proponerFechasCaptura,leerCalendarioCaptura}from'../src/dominio/captura-fechas.js';
const calendar=()=>({dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[],vigente_desde:'2026-01-01'});
let revision=0,item;
before(async()=>{item=(await owner.query('SELECT item_id,version::text FROM catalog_item_versions WHERE laboratory_id=$1 LIMIT 1',[config.labId])).rows[0];});
after(()=>owner.end());
async function save(payload){
 const c=await owner.connect(),op=randomUUID();revision++;
 try{await c.query('BEGIN');await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
  VALUES($1,$2,$3,'guardarConfiguracion','sintetico-calendario','confirmed',200,'{}')`,[config.labId,USERS.admin,op]);
  await c.query(`INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)
   VALUES($1,'laboratorio.calendario',$2,$3,$4,$5,'Ensayo SINTÉTICO')`,[config.labId,revision,JSON.stringify(payload),USERS.admin,op]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');revision--;throw e;}finally{c.release();}
}
const works=()=>[{id:randomUUID(),conceptos:[{item_id:item.item_id,item_version:item.version,business_days:5,item_name:'Concepto rápido SINTÉTICO'}]}];
test('R124: sin calendario no se supone semana,409',async()=>{
 await assert.rejects(leerCalendarioCaptura(owner,config),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE');
});
test('Calendario realSQL coincide R126 sin urgencia/pruebas ni hora de corte',async()=>{
 const c=calendar();await save(c);
 const r=await owner.query('SELECT captura_dia_habil($1,$2,$3)::text AS fecha',['2026-08-07',5,JSON.stringify(c)]);
 assert.equal(r.rows[0].fecha,'2026-08-14');
 c.dias_no_laborables.push({fecha:'2026-08-12',descripcion:'Cierre SINTÉTICO'});await save(c);
 assert.equal((await owner.query('SELECT captura_dia_habil($1,$2,$3)::text AS fecha',['2026-08-07',5,JSON.stringify(c)])).rows[0].fecha,'2026-08-17');
});
test('R124: última versión futura no sustituye calendario actualmente vigente',async()=>{
 const future=calendar();future.vigente_desde='2999-01-01';future.dias_laborables=[6];await save(future);
 assert.equal((await leerCalendarioCaptura(owner,config)).revision,'2');
});
test('R126: backend convierte instante a zona laboratorio y usa concepto más lento',async()=>{
 const w=works();w[0].conceptos.push({...w[0].conceptos[0],business_days:7,item_name:'Concepto lento SINTÉTICO'});
 const input='2026-08-08T01:00:00Z';
 const date=(await owner.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d',[input,config.laboratoryTimezone])).rows[0].d;
 const r=await proponerFechasCaptura(owner,config,{received_at:input,trabajos:w});
 assert.equal(r[0].proposal_base_date,date);assert.equal(r[0].proposal_business_days,7);assert.equal(r[0].proposal_item_name,'Concepto lento SINTÉTICO');assert.equal(r[0].proposal_calendar_revision,'2');
 const nullBase=await proponerFechasCaptura(owner,config,{received_at:null,trabajos:w});
 assert.equal(nullBase[0].proposed_due_date,null);assert.equal(nullBase[0].aviso,'Falta registrar la recepción');
});
test('R125: plazo ausente no equivale cero',async()=>{
 const w=works();w[0].conceptos[0].business_days=null;
 await assert.rejects(proponerFechasCaptura(owner,config,{received_at:null,trabajos:w}),e=>e.code==='CONFIGURACION_PENDIENTE');
});
test('Disparador DB rechaza calendario ambiguo, semana inválida y fechas falsas',async()=>{
 for(const patch of [{dias_laborables:[0]},{dias_laborables:[1,1]},{vigente_desde:'2026-02-30'},
  {dias_no_laborables:[{fecha:'2026-02-30',descripcion:'SINTÉTICO'}]}]) {
  await assert.rejects(save({...calendar(),...patch}),e=>e.constraint==='captura_calendario_invalido');
 }
});
