// 262: renueva el certificado de Demanda original solo cuando lo único que falla es la huella (la 261 redefinió
// health_record_change). Se aplica el SQL de la migración dentro de una transacción que se deshace al final.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {owner,config} from './helpers.js';

const SQL=readFileSync(new URL('../migrations/262_renovar_certificado_demanda.sql',import.meta.url),'utf8');
const lab=config.labId;
after(async()=>{await owner.end();});
const valida=async c=>(await c.query('SELECT inventory_demand_original_valid($1) AS v',[lab])).rows[0].v;
// Las tablas de la proyección solo las escribe su productor (guarda de la 099): la prueba se presenta como él para preparar el
// caso y vuelve a quitar la marca antes de aplicar la migración.
const comoProductor=async(c,sql,args)=>{await c.query("SELECT set_config('innovatech.demanda_original','refresco',true)");
 try{return await c.query(sql,args);}finally{await c.query("SELECT set_config('innovatech.demanda_original','',true)");}};
async function enTransaccion(fn){
 const c=await owner.connect();
 try{await c.query('BEGIN');await fn(c);}finally{await c.query('ROLLBACK');c.release();}
}

test('262 · con huella vieja y la proyección al día, renueva el certificado y queda válido', async()=>{
 await enTransaccion(async c=>{
  assert.equal(await valida(c),true,'de partida, válido');
  await comoProductor(c,"UPDATE inventory_demand_original_state SET fingerprint='huella-anterior' WHERE laboratory_id=$1 AND id='original'",[lab]);
  assert.equal(await valida(c),false,'la huella vieja lo invalida, como tras la 261');
  await c.query(SQL);
  assert.equal(await valida(c),true,'renovado');
 });
});

test('262 · si la proyección está mal por otra causa, no la certifica', async()=>{
 await enTransaccion(async c=>{
  await comoProductor(c,"UPDATE inventory_demand_original_state SET fingerprint='huella-anterior' WHERE laboratory_id=$1 AND id='original'",[lab]);
  const r=await comoProductor(c,'UPDATE inventory_demand_original_headers SET valid=false WHERE laboratory_id=$1 AND work_id=(SELECT work_id FROM inventory_demand_original_headers WHERE laboratory_id=$1 LIMIT 1)',[lab]);
  assert.equal(r.rowCount,1,'la semilla trae al menos un encabezado');
  await c.query(SQL);
  assert.equal((await c.query("SELECT fingerprint FROM inventory_demand_original_state WHERE laboratory_id=$1 AND id='original'",[lab])).rows[0].fingerprint,'huella-anterior','no se tocó');
  assert.equal(await valida(c),false);
 });
});

test('262 · si un trabajo perdió su demanda vigente, tampoco la certifica', async()=>{
 await enTransaccion(async c=>{
  await comoProductor(c,"UPDATE inventory_demand_original_state SET fingerprint='huella-anterior' WHERE laboratory_id=$1 AND id='original'",[lab]);
  // Una demanda vigente sin su encabezado (y sin sus pares): la proyección no cuadra con los punteros.
  const w=(await c.query('SELECT work_id FROM inventory_demand_original_headers WHERE laboratory_id=$1 LIMIT 1',[lab])).rows[0].work_id;
  await comoProductor(c,'DELETE FROM inventory_demand_original_pairs WHERE laboratory_id=$1 AND work_id=$2',[lab,w]);
  const r=await comoProductor(c,'DELETE FROM inventory_demand_original_headers WHERE laboratory_id=$1 AND work_id=$2',[lab,w]);
  assert.equal(r.rowCount,1);
  await c.query(SQL);
  assert.equal((await c.query("SELECT fingerprint FROM inventory_demand_original_state WHERE laboratory_id=$1 AND id='original'",[lab])).rows[0].fingerprint,'huella-anterior');
  assert.equal(await valida(c),false);
 });
});

test('262 · con el certificado ya válido no hace nada', async()=>{
 await enTransaccion(async c=>{
  const antes=(await c.query("SELECT fingerprint,ctid::text FROM inventory_demand_original_state WHERE laboratory_id=$1 AND id='original'",[lab])).rows[0];
  await c.query(SQL);
  const despues=(await c.query("SELECT fingerprint,ctid::text FROM inventory_demand_original_state WHERE laboratory_id=$1 AND id='original'",[lab])).rows[0];
  assert.deepEqual(despues,antes,'sin reconstruir');
 });
});
