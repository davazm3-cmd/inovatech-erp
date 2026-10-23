import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diasHabilesAtrasoCaptura,fechaCompromisoOrdenCaptura} from '../shared/captura-fechas.mjs';
import {plazosOrden} from '../apps/api/src/dominio/ordenes-hechos.js';
import {marcaPlazo} from '../apps/web/src/components/ordenes/plazos.js';
// Respuesta 18 del cuestionario (David 2026-10-22): atraso en días hábiles del calendario; con varios trabajos manda el compromiso más tardío.
// Calendario SINTÉTICO lunes a viernes. 2026-10-23 es viernes.
const cal={dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[],vigente_desde:'2026-01-01'};
const orden=(extra={})=>({estado_general:'en-produccion',committed_due_date:'2026-10-23',cancelled_at:null,delivered_at:null,...extra});
test('R18: vence el viernes y se mira el sábado o el domingo: 0 días hábiles, no está atrasada',()=>{
  assert.equal(diasHabilesAtrasoCaptura({vencimiento:'2026-10-23',hoy:'2026-10-24',calendar:cal}),0);
  assert.equal(plazosOrden(orden(),'2026-10-25','UTC',cal).dias_atraso,null);
});
test('R18: el lunes lleva 1 día hábil; un feriado declarado no cuenta; una apertura extraordinaria sí',()=>{
  assert.equal(diasHabilesAtrasoCaptura({vencimiento:'2026-10-23',hoy:'2026-10-26',calendar:cal}),1);
  const feriado={...cal,dias_no_laborables:[{fecha:'2026-10-26',descripcion:'Feriado SINTÉTICO'}]};
  assert.equal(diasHabilesAtrasoCaptura({vencimiento:'2026-10-23',hoy:'2026-10-27',calendar:feriado}),1);
  const sabado={...cal,dias_abiertos_extraordinarios:[{fecha:'2026-10-24',descripcion:'Sábado SINTÉTICO'}]};
  assert.equal(diasHabilesAtrasoCaptura({vencimiento:'2026-10-23',hoy:'2026-10-24',calendar:sabado}),1);
});
test('R18: plazosOrden marca atraso_habiles; sin calendario conserva los días naturales',()=>{
  const p=plazosOrden(orden(),'2026-10-27','UTC',cal);
  assert.equal(p.dias_atraso,2);assert.equal(p.atraso_habiles,true);
  const n=plazosOrden(orden(),'2026-10-27','UTC');
  assert.equal(n.dias_atraso,4);assert.equal(n.atraso_habiles,undefined);
});
test('R18: con varios trabajos manda la fecha compromiso más tardía',()=>{
  assert.equal(fechaCompromisoOrdenCaptura([{committed_due_date:'2026-10-23'},{committed_due_date:'2026-10-30'}]),'2026-10-30');
});
test('R18: la marca de la lista dice «hábiles» solo cuando el atraso se contó en días hábiles',()=>{
  assert.equal(marcaPlazo({diasAtraso:2,atrasoHabiles:true}).texto,'2 días hábiles de atraso');
  assert.equal(marcaPlazo({diasAtraso:3}).texto,'3 días de atraso');
});
test('R18: la columna «Días de atraso» de Hoy cambia a «hábiles» cuando el servidor lo marca',async()=>{
  const {etiquetaDiasAtraso}=await import('../apps/web/src/components/ordenes/plazos.js');
  assert.equal(etiquetaDiasAtraso(true),'Días hábiles de atraso');assert.equal(etiquetaDiasAtraso(false),'Días de atraso');
});
