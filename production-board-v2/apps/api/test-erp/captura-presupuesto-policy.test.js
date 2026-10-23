import test,{after}from 'node:test';import assert from 'node:assert/strict';import {randomUUID}from 'node:crypto';
import {owner,config}from './helpers.js';import {leerAutoridadPresupuestoCaptura}from '../src/dominio/captura-presupuesto-policy.js';
after(async()=>owner.end());
// Real settings table, rolled-back synthetic customer. This is helper DB integration,
// not an HTTP route or end-to-end authorization claim.
test('R231: helper lee política actual y revocación sin economía global',async()=>{
 const c=await owner.connect();try{await c.query('BEGIN');const customer=(await c.query("SELECT cu.id FROM customers cu JOIN customer_portal_settings ps ON(ps.laboratory_id,ps.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.kind='clinic' LIMIT 1",[config.labId])).rows[0];assert.ok(customer,'semilla clínica requerida');
 const user=randomUUID();await c.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,user,'Policy presupuesto SINTÉTICO']);
 const order={capture_schema:'captura-v1',customer_id:customer.id,customer_kind:'clinic',review_status:'borrador',published_at:'2026-10-11',discarded_at:null},context={kind:'clinic_staff',permissions:['orders.read'],active:true,prices_visible:true};// 27c: la casilla de la administración de la clínica
 await c.query("UPDATE customer_portal_settings SET capture_confirmed_at=clock_timestamp(),budget_visibility='todos',budget_user_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2",[config.labId,customer.id]);
 const args={order,context,userId:user,orderReadAllowed:true};assert.equal((await leerAutoridadPresupuestoCaptura(c,config,args)).canReadAmounts,true);
 await c.query("UPDATE customer_portal_settings SET capture_confirmed_at=clock_timestamp(),budget_visibility='designada',budget_user_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2",[config.labId,customer.id,user]);assert.equal((await leerAutoridadPresupuestoCaptura(c,config,args)).canReadAmounts,true);
 assert.equal((await leerAutoridadPresupuestoCaptura(c,config,{...args,userId:randomUUID()})).canReadAmounts,false);
 const sinCasilla=await leerAutoridadPresupuestoCaptura(c,config,{...args,context:{...context,prices_visible:false}});assert.equal(sinCasilla.canViewBudget,true);assert.equal(sinCasilla.canReadAmounts,false);
 assert.equal((await leerAutoridadPresupuestoCaptura(c,config,{...args,userId:randomUUID(),context:{...context,kind:'clinic_admin'}})).canReadAmounts,true);
 assert.equal((await leerAutoridadPresupuestoCaptura(c,config,{...args,order:{...order,review_status:'pendiente_revision'}})).canReadAmounts,false);
 assert.equal((await leerAutoridadPresupuestoCaptura(c,config,{...args,orderReadAllowed:false})).canReadAmounts,false);
 }finally{await c.query('ROLLBACK');c.release();}
});
