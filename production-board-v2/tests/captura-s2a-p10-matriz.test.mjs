import test from 'node:test';
import assert from 'node:assert/strict';
import {autoridadPresupuestoCaptura} from '../apps/api/src/dominio/captura-presupuesto-policy.js';
import {contextoMonetarioPortal} from '../apps/web/src/components/captura/portal-cotizacion-ui.mjs';
import {GUIAS_CAPTURA} from '../shared/captura-ayuda.mjs';

const order={capture_schema:'captura-v1',review_status:'borrador',published_at:'2026-10-13T12:00:00Z',discarded_at:null,customer_kind:'clinic'};
const visible={capture_confirmed_at:'2026-10-13T12:00:00Z'};
const context=(kind,permissions=['orders.read','orders.economy.read'])=>({kind,active:true,permissions,prices_visible:true});// 27c: casilla de la administración encendida
const allowed=(kind,policy=visible,permissions)=>autoridadPresupuestoCaptura({order,context:context(kind,permissions),userId:'staff-user',policy,orderReadAllowed:true});

test('P10: presupuesto publicado usa política actual y no convierte una excepción en permiso económico general',()=>{
 for(const kind of ['clinic_admin','clinic_staff','clinic_dentist']){
  assert.equal(allowed(kind).canReadAmounts,true,kind);
  assert.equal(allowed(kind,visible,['orders.read']).canReadAmounts,true,`${kind}: presupuesto sin economía`);
 }
 // CAP-12 (R-231): sin la casilla «Mis dentistas ven los precios» el personal y los dentistas no ven el presupuesto.
 const apagada=(kind,permissions=['orders.read'])=>autoridadPresupuestoCaptura({order,context:{...context(kind,permissions),prices_visible:false},userId:'staff-user',policy:visible,orderReadAllowed:true});
 for(const kind of ['clinic_staff','clinic_dentist']){
  assert.equal(apagada(kind).canViewBudget,false,kind);
  assert.equal(apagada(kind).canReadAmounts,false,kind);
 }
 assert.equal(apagada('clinic_admin').canReadAmounts,true,'administrador conserva presupuesto de su clínica');
 assert.equal(autoridadPresupuestoCaptura({order:{...order,customer_kind:'independent_dentist'},
  context:context('independent_dentist',['orders.read']),userId:'independent',policy:null,orderReadAllowed:true}).canReadAmounts,true);
});

test('P10: revocación de lectura o contexto inactivo cierra presupuesto; UI normal exige economía por rol',()=>{
 for(const kind of ['clinic_admin','clinic_staff','clinic_dentist']){
  const revoked=autoridadPresupuestoCaptura({order,context:context(kind,[]),userId:'staff-user',policy:visible,orderReadAllowed:false});
  assert.deepEqual([revoked.canViewBudget,revoked.canReadAmounts],[false,false],kind);
  const inactive=autoridadPresupuestoCaptura({order,context:{...context(kind),active:false},userId:'staff-user',policy:visible,orderReadAllowed:true});
  assert.equal(inactive.canReadAmounts,false,kind);
 }
 for(const kind of ['clinic_admin','clinic_staff','clinic_dentist','independent_dentist']){
  assert.equal(contextoMonetarioPortal(context(kind)),['clinic_admin','independent_dentist'].includes(kind),kind);
  assert.equal(contextoMonetarioPortal(context(kind,['orders.read'])),false,`${kind}: economía revocada`);
 }
 const guide=GUIAS_CAPTURA.find(row=>row.id==='captura.cotizacion');
 assert.ok(guide);
 assert.match(guide.text,/administrador de clínica y el dentista independiente pueden consultar el costo previo por renglón/);
 assert.match(guide.text,/personal y el dentista de clínica no reciben ese precio/);
});
