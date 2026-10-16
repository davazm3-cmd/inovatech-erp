import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {politicasPortalPendientes,textoPoliticasPortalPendientes,TEXTO_CONFIGURACION_PENDIENTE_C} from '../shared/captura-textos-configuracion.mjs';
import {validarPoliticaActor} from '../apps/api/src/dominio/captura-actores.js';
import {mensajeVisible} from '../apps/web/src/lib/mensajesError.js';
const completa={capture_confirmed_at:'2026-10-11',clinic_approves_orders:false,who_creates_orders:'ambos',budget_visibility:'todos'};
test('V-304 [L]: nombra la clínica y las políticas faltantes',()=>{
 assert.equal(textoPoliticasPortalPendientes({clinica:'Clínica Sol',politicas:politicasPortalPendientes({...completa,capture_confirmed_at:null,who_creates_orders:null}),laboratorio:true}),
  'Falta elegir en el portal de Clínica Sol: Quién pide, La clínica aprueba sus pedidos, Quién ve los presupuestos.');
 assert.deepEqual(politicasPortalPendientes(completa),[]);
 assert.deepEqual(politicasPortalPendientes({...completa,budget_visibility:null}),['Quién ve los presupuestos']);
});
test('V-304 [C]: es el texto de V-007 y la validación lo usa',()=>{
 assert.equal(textoPoliticasPortalPendientes({clinica:'X',politicas:['a']}),TEXTO_CONFIGURACION_PENDIENTE_C);
 assert.throws(()=>validarPoliticaActor({kind:'clinic_staff'},{kind:'clinic'},null),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE'&&e.message===TEXTO_CONFIGURACION_PENDIENTE_C);
});
test('V-002: literal de la SPEC para CSRF_INVALIDO',()=>{
 const src=readFileSync(new URL('../apps/web/src/lib/mensajesError.js',import.meta.url),'utf8');
 assert.equal(mensajeVisible(403,{code:'CSRF_INVALIDO'}),'La página quedó desactualizada. Recárguela y vuelva a intentarlo.');
 assert.ok(src.includes('La página quedó desactualizada. Recárguela y vuelva a intentarlo.'));
 assert.ok(!src.includes('La sesión cambió'));
});
