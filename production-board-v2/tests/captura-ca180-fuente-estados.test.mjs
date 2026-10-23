import test from 'node:test';
import assert from 'node:assert/strict';
import {casosReferencia} from './captura-paridad-binding.mjs';
import {derivarEstadoOrdenCaptura,nombreEstadoOrdenCaptura,ESTADOS_ORDEN_CAPTURA} from '../shared/captura-estados.mjs';
import {GUIAS_CAPTURA,validarAyudaCaptura} from '../shared/captura-ayuda.mjs';

// Traducción de los estados finales originales de Vértice a §9.2.
// Las filas de aquí son lecturas sintéticas del contrato de estados; el recorrido
// real de cada orden por comandos se comprueba en la suite API por separado.
const estadosFuente={en_revision:'en_revision',pendiente:'aceptada',en_proceso:'en_produccion',terminada:'terminada',entregada:'entregada',cancelada:'cancelada'};
const conteoSpec={en_revision:6,aceptada:8,en_produccion:16,terminada:5,entregada:34,cancelada:1};
function registrosPara(estado){
 const order={cancelled_at:null,review_status:'revisada_conforme',published_at:null,approved_at:'2026-10-01',delivered_at:null};
 const work={retired_at:null,unit_status:null};
 if(estado==='en_revision')order.approved_at=null;
 if(estado==='en_produccion')work.unit_status='en_flujo';
 if(estado==='terminada')work.unit_status='lista';
 if(estado==='entregada')work.unit_status='entregada';
 if(estado==='cancelada')order.cancelled_at='2026-10-02';
 return {order,works:[work]};
}

test('CA180/AC-FLU-01: los 70 estados de la fuente se vinculan a la derivación y ayuda publicadas',()=>{
 assert.equal(casosReferencia.length,70);
 assert.equal(new Set(casosReferencia.map(c=>c.id)).size,70);
 assert.deepEqual(validarAyudaCaptura(),[]);
 const guia=GUIAS_CAPTURA.find(g=>g.id==='captura.estados');
 assert.ok(guia);
 const counts=Object.fromEntries(Object.keys(conteoSpec).map(k=>[k,0]));
 for(const caso of casosReferencia){
  const esperado=estadosFuente[caso.estado_final];
  assert.ok(esperado,`${caso.id}: estado original desconocido ${caso.estado_final}`);
  const {order,works}=registrosPara(esperado);
  const actual=derivarEstadoOrdenCaptura(order,works);
  assert.equal(actual,esperado,caso.id);
  for(const audience of ['lab','portal']){
   const label=nombreEstadoOrdenCaptura(actual,{lab:audience==='lab'});
   assert.equal(label,guia.state_labels[actual][audience],`${caso.id}: ${audience}`);
   assert.equal(label,ESTADOS_ORDEN_CAPTURA[actual][audience]);
   assert.doesNotMatch(label,/^(?:Aprobada|Pendiente)$/i,`${caso.id}: ${audience}`);
   assert.ok(guia.text.includes(`«${label}»`),`${caso.id}: falta en ayuda para ${audience}`);
  }
  counts[actual]++;
 }
 assert.deepEqual(counts,conteoSpec);
 assert.equal(nombreEstadoOrdenCaptura('devuelta'),'Devuelto · corrige y reenvía');
 assert.equal(nombreEstadoOrdenCaptura('aceptada'),'Aceptado por el laboratorio');
});
