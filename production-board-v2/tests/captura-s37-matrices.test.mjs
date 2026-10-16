import test from 'node:test';
import assert from 'node:assert/strict';
import {errorCancelacionCaptura} from '../shared/captura-cancelacion.mjs';
import {derivarEstadoOrdenCaptura} from '../shared/captura-estados.mjs';

// S37-T5 · CA-187: las filas Cancelar, Descancelar, Reabrir revisión y Anular devolución de §9.6, contra la función pura.
const T0='2026-01-01T00:00:00Z';
const ORDEN={
  borrador:{review_status:'borrador'},
  presupuesto:{review_status:'borrador',published_at:T0},
  por_aceptar:{review_status:'en_revision'},
  devuelta:{review_status:'requiere_correccion'},
  aceptada:{review_status:'revisada_conforme',approved_at:T0},
  produccion:{review_status:'revisada_conforme',approved_at:T0,in_production:true},
  terminada:{review_status:'revisada_conforme',approved_at:T0,in_production:true,ever_terminated:true},
  entregada:{review_status:'revisada_conforme',approved_at:T0,in_production:true,ever_terminated:true,delivered_at:T0},
  cancelada:{review_status:'en_revision',cancelled_at:T0},
};
const ESTADOS=Object.keys(ORDEN);
const T='TRANSICION_INVALIDA',TERM='ORDEN_TERMINADA';
const soloEn=e=>Object.fromEntries(ESTADOS.map(s=>[s,s===e?null:(['terminada','entregada'].includes(s)?TERM:T)]));
// Código esperado por estado (null = permitido), copiado de §9.6.
const LAB={
  cancelar:{borrador:T,presupuesto:null,por_aceptar:null,devuelta:null,aceptada:null,produccion:null,terminada:TERM,entregada:T,cancelada:'ORDEN_CANCELADA'},
  descancelar:soloEn('cancelada'),reabrir:soloEn('aceptada'),anular_devolucion:soloEn('devuelta'),
};
const CLINICA_CANCELAR={borrador:T,presupuesto:T,por_aceptar:null,devuelta:null,aceptada:T,produccion:T,terminada:TERM,entregada:T,cancelada:'ORDEN_CANCELADA'};

for(const[action,tabla]of Object.entries(LAB))for(const estado of ESTADOS)test(`laboratorio con administración · ${action} en ${estado}`,()=>{
  const error=errorCancelacionCaptura({action,order:ORDEN[estado],portal:false,canAdminister:true});
  assert.equal(error?.code??null,tabla[estado]);
});
for(const estado of ESTADOS)test(`clínica · cancelar en ${estado}`,()=>{
  const error=errorCancelacionCaptura({action:'cancelar',order:ORDEN[estado],portal:true,canAdminister:false});
  assert.equal(error?.code??null,CLINICA_CANCELAR[estado]);
});
for(const action of['descancelar','reabrir','anular_devolucion'])for(const estado of ESTADOS)test(`la clínica no ejecuta ${action} en ${estado}`,()=>{
  assert.equal(errorCancelacionCaptura({action,order:ORDEN[estado],portal:true,canAdminister:false}).code,'NO_AUTORIZADO');
});
for(const action of['descancelar','reabrir','anular_devolucion'])test(`sin ordenes.administrar ${action} da NO_AUTORIZADO`,()=>{
  assert.equal(errorCancelacionCaptura({action,order:ORDEN.cancelada,portal:false,canAdminister:false}).code,'NO_AUTORIZADO');
});
test('los estados que dependen solo de la orden se derivan como en la tabla (producción y terminada dependen de las unidades)',()=>{
  const esperado={borrador:'borrador',presupuesto:'presupuesto',por_aceptar:'en_revision',devuelta:'devuelta',aceptada:'aceptada',entregada:'entregada',cancelada:'cancelada'};
  for(const[estado,codigo]of Object.entries(esperado))assert.equal(derivarEstadoOrdenCaptura(ORDEN[estado]),codigo,estado);
});
