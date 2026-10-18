import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';

test('CA-015/016 L3: alta rápida exige dentistas.gestionar y rechazo no crea ficha',async()=>{
 const app=await nuevaApp({dispatcher:false});
 try{
  const http=cliente(app),admin=await sesion('admin'),reception=await sesion('recepcion'),tech=await sesion('tecnico');
  const customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",
   [config.labId])).rows[0].customer_id;
  for(const [label,actor] of [['Administración',admin],['Recepción',reception]]){
   const name=`Dentista ${label} L3 SINTÉTICO ${randomUUID().slice(0,8)}`;
   const result=await http.post(actor,'/api/v1/dentistas/doctores',{nombre:name,clinicas:[customer]});
   assert.equal(result.status,201,`${label}: ${JSON.stringify(result.body)}`);
   assert.ok(result.body.dentist_id);
   const row=(await owner.query(`SELECT d.display_name,cd.customer_id FROM dentists d JOIN customer_dentists cd
    ON(cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND d.id=$2`,
    [config.labId,result.body.dentist_id])).rows[0];
   assert.deepEqual(row,{display_name:name,customer_id:customer});
   assert.equal((await owner.query('SELECT count(*)::int AS n FROM user_dentist_links WHERE laboratory_id=$1 AND dentist_id=$2',
    [config.labId,result.body.dentist_id])).rows[0].n,0,'alta rápida sin usuario');
  }
  for(const [label,actor] of [['Técnico',tech],['Recepción revocada',reception]]){
   if(label==='Recepción revocada'){
    await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
     AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
     AND rp.permission='dentistas.gestionar'`,[config.labId,USERS.recepcion]);
    await owner.query("DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission='dentistas.gestionar'",
     [config.labId,USERS.recepcion]);
   }
   const name=`Dentista denegado L3 SINTÉTICO ${randomUUID().slice(0,8)}`;
   const denied=await http.post(actor,'/api/v1/dentistas/doctores',{nombre:name,clinicas:[customer]});
   assert.equal(denied.status,403,`${label}: ${JSON.stringify(denied.body)}`);
   assert.ok(!('dentist_id' in denied.body),`${label}: sin ficha en rechazo`);
   assert.equal((await owner.query('SELECT count(*)::int AS n FROM dentists WHERE laboratory_id=$1 AND display_name=$2',
    [config.labId,name])).rows[0].n,0,`${label}: sin escritura`);
  }
 }finally{await app.close();await owner.end();}
});
