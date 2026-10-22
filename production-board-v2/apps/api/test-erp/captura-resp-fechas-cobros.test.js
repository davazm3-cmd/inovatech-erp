import {randomUUID} from 'node:crypto';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,USERS} from './helpers.js';
import {instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {proponerFechasCaptura} from '../src/dominio/captura-fechas.js';
import {TIPOS_CAPTURA} from '../../../shared/captura-catalogo.mjs';
// Respuestas 5 y 16 del cuestionario (David 2026-10-22), con datos SINTÉTICOS. 2026-10-23 es viernes (calendario lunes a viernes).
after(async()=>{await owner.end();});
const RECIBIDO='2026-10-23T18:00:00Z';
const trabajo=(tipo,dias,extra={})=>({id:randomUUID(),tipo,conceptos:[{item_id:randomUUID(),item_version:'1',item_name:'Concepto SINTÉTICO',business_days:dias,...extra}]});
async function guardarDiasPorTipo(payload){
  const op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','dias-tipo-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
  const rev=(await owner.query("SELECT coalesce(max(revision),0)+1 AS r FROM settings_versions WHERE laboratory_id=$1 AND scope='captura.dias_habiles_tipo'",[config.labId])).rows[0].r;
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'captura.dias_habiles_tipo',$2,$3::jsonb,$4,$5,'Días por tipo SINTÉTICOS')",[config.labId,rev,JSON.stringify(payload),USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'captura.dias_habiles_tipo',$2) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=EXCLUDED.revision",[config.labId,rev]);
}
const sinValor=Object.fromEntries(TIPOS_CAPTURA.map(t=>[t,null]));
test('R5: sin ajuste por tipo, un concepto sin días es CONFIGURACION_PENDIENTE (409)',async()=>{
  await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
  await assert.rejects(proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[trabajo('fija',null)]}),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE');
});
test('R5: el concepto sin días hereda los de su tipo; los del concepto mandan; un tipo sin valor sigue en 409',async()=>{
  await guardarDiasPorTipo({...sinValor,fija:3,removible:null});
  const [h]=await proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[trabajo('fija',null)]});
  assert.equal(h.proposed_due_date,'2026-10-28');assert.equal(h.proposal_business_days,3);
  const [p]=await proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[trabajo('fija',1)]});
  assert.equal(p.proposed_due_date,'2026-10-26');
  await assert.rejects(proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[trabajo('removible',null)]}),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE');
});
test('R16: la urgencia no acorta la fecha propuesta',async()=>{
  await guardarDiasPorTipo({...sinValor,fija:3});
  const normal=await proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[trabajo('fija',null)]});
  const urgente=await proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[{...trabajo('fija',null),urgente:true,priority:'urgente'}]});
  assert.equal(urgente[0].proposed_due_date,normal[0].proposed_due_date);
});
