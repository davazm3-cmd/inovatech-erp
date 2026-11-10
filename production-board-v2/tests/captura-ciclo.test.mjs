import test from 'node:test';
import assert from 'node:assert/strict';
import {validarAccionCiclo,validarVisibilidadPresupuesto} from '../apps/api/src/dominio/captura-ciclo.js';
const draft={capture_schema:'captura-v1',captured_by:'author',review_status:'borrador',published_at:null,discarded_at:null,cancelled_at:null,delivered_at:null};
const options={userId:'author',side:'laboratorio',today:'2026-10-11'};
test('R163: papelera solo del autor y solo borrador; restaurar exige descartado',()=>{
 assert.doesNotThrow(()=>validarAccionCiclo(draft,'descartar',options));
 assert.throws(()=>validarAccionCiclo(draft,'descartar',{...options,userId:'otro'}),e=>e.status===403);
 assert.throws(()=>validarAccionCiclo({...draft,review_status:'en_revision'},'descartar',options),e=>e.status===409);
 assert.throws(()=>validarAccionCiclo(draft,'restaurar',options),e=>e.status===409);
 assert.doesNotThrow(()=>validarAccionCiclo({...draft,discarded_at:'2026-10-11'},'restaurar',options));
 assert.throws(()=>validarAccionCiclo({...draft,discarded_at:'2026-10-11'},'enviar',options),e=>e.status===409);
});
test('R165/166: publicación laboratorio, envío no regresa a borrador ni convierte vencido',()=>{
 assert.doesNotThrow(()=>validarAccionCiclo(draft,'publicar',options));
 assert.throws(()=>validarAccionCiclo(draft,'publicar',{...options,side:'clinica'}),e=>e.status===403);
 assert.throws(()=>validarAccionCiclo({...draft,published_at:'2026-10-01',quote_valid_until:'2026-10-10'},'enviar',options),e=>e.status===409&&e.code==='TRANSICION_INVALIDA'&&/venció el 10 de octubre de 2026:/.test(e.message));
 assert.doesNotThrow(()=>validarAccionCiclo({...draft,published_at:'2026-10-01',quote_valid_until:'2026-10-11'},'enviar',options));
 assert.throws(()=>validarAccionCiclo({...draft,review_status:'en_revision'},'enviar',options),e=>e.status===409);
});
test('R-231: el personal y los dentistas de la clínica convierten el presupuesto solo con la casilla de precios; sin políticas confirmadas no',()=>{
 const item={...draft,published_at:'2026-10-01'},context={kind:'clinic_staff',user_id:'assistant'},politica={capture_confirmed_at:'2026-10-01'};
 assert.throws(()=>validarVisibilidadPresupuesto({...context,prices_visible:true},item,null),e=>e.status===403);
 assert.throws(()=>validarVisibilidadPresupuesto({...context,prices_visible:false},item,politica),e=>e.status===403);
 assert.doesNotThrow(()=>validarVisibilidadPresupuesto({...context,prices_visible:true},item,politica));
 assert.doesNotThrow(()=>validarVisibilidadPresupuesto({kind:'clinic_admin'},item,null));
 assert.doesNotThrow(()=>validarVisibilidadPresupuesto({kind:'independent_dentist'},item,null));
});
