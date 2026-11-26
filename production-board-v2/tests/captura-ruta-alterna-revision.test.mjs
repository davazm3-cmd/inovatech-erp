// Ruta alterna elegida en la revisión de Captura (decisión de David, 2026-11-12, hallazgo 10): el cuerpo de la acción
// «Pasar a producción» lleva `rutas` solo si hay ajustes, y las pantallas montan el selector compartido con el tablero.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepararAccionEstadoCaptura} from '../apps/web/src/components/captura/estadoOrdenFormulario.mjs';

const metadata={order_id:'o1',context_id:'c1',admin_revision:'3',revision:'4',capabilities:{incorporar:{allowed:true}},incorporation:{mode:'orden_completa',quote_revision:'2',pending_works:[]}};
test('la incorporación de Captura envía rutas solo si hay ajustes y rechaza motivos incompletos',()=>{
 const rutas=[{work_id:'w1',route_id:'r2',reason:'Pedido del dentista'}];
 assert.deepEqual(prepararAccionEstadoCaptura({metadata,action:'incorporar',rutas}).body.rutas,rutas);
 assert.equal('rutas' in prepararAccionEstadoCaptura({metadata,action:'incorporar',rutas:[]}).body,false);
 assert.equal('rutas' in prepararAccionEstadoCaptura({metadata,action:'incorporar'}).body,false);
 assert.match(prepararAccionEstadoCaptura({metadata,action:'incorporar',rutas:false}).error,/motivo/);
});
test('las dos pantallas de Captura montan el selector de rutas y bloquean si falta el motivo',()=>{
 for(const f of['RevisionOrdenPanel','EstadoOrdenPanel']){
  const s=readFileSync(new URL(`../apps/web/src/components/captura/${f}.jsx`,import.meta.url),'utf8');
  assert.match(s,/<RutasTrabajos /,f);assert.match(s,/ajustesValidos\(/,f);assert.match(s,/rutasAjustadas\(/,f);assert.match(s,/\/tablero\/ordenes\/.*\/rutas/,f);
 }
});
test('una orden ya aceptada muestra un solo selector de ruta: el de «Producción, cancelar o reabrir»',()=>{
 const s=readFileSync(new URL('../apps/web/src/components/captura/RevisionOrdenPanel.jsx',import.meta.url),'utf8');
 assert.match(s,/\{actionable&&rutasWorks&&tieneAlternas\(rutasWorks\)&&<RutasTrabajos [^>]*disabled=\{disabled\}/);
 assert.match(s,/useApiQuery\(canReview&&order\?\.order_id&&revisable\(order\)\?/);
 const r=readFileSync(new URL('../apps/web/src/components/ordenes/RutasTrabajos.jsx',import.meta.url),'utf8');
 assert.match(r,/<Select disabled=\{disabled\}/);assert.match(r,/<Input disabled=\{disabled\}/);
});
