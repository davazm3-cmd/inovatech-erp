// Punto 37 (decisión de David, 2026-10-21): allowed_actions por actor y estado (SPEC §9.6, R-187). Datos SINTÉTICOS.
import test from 'node:test';import assert from 'node:assert/strict';
import {accionesPermitidasCaptura,ACCIONES_PERMITIDAS_CAPTURA} from '../apps/api/src/dominio/captura-acciones-orden.js';
const grants=(...p)=>({user_id:'u1',grants:p.map(permission=>({permission,scope:'laboratorio'}))});
const lab=grants('ordenes.leer','ordenes.gestionar','ordenes.revisar','ordenes.cancelar','ordenes.crear','ordenes.exportar');
const labAdmin=grants('ordenes.leer','ordenes.gestionar','ordenes.revisar','ordenes.cancelar','ordenes.administrar');
const sinPermiso=grants();
const ctxLab={kind:'lab_staff',permissions:['orders.read','orders.create']};
const ctxAdminClinica={kind:'clinic_admin',permissions:['orders.read','orders.create']};
const ctxDentista={kind:'independent_dentist',permissions:['orders.read','orders.create']};
const ctxSolo={kind:'clinic_staff',permissions:['orders.read']};
const base={captured_by:'otro',approved_at:null,cancelled_at:null,delivered_at:null,review_status:'en_revision',published_at:'2026-01-01'};
const ESTADOS={
 borrador:{review_status:'borrador',published_at:null,captured_by:'u1'},
 enviada:{},
 aceptada:{approved_at:'2026-01-02',review_status:'revisada_conforme'},
 en_produccion:{approved_at:'2026-01-02',review_status:'revisada_conforme'},
 cancelada:{cancelled_at:'2026-01-03'},
};
const calc=(estado,context,auth,extra={})=>accionesPermitidasCaptura({order:{...base,...ESTADOS[estado]},context,auth,estado:estado==='enviada'?'en_revision':estado,works:[],editingAccess:{can_edit:false},commercialAccess:{},hasUnits:estado==='en_produccion',everTerminated:false,archived:false,...extra});
test('la lista es cerrada: todo lo devuelto está en el catálogo',()=>{
 for(const e of Object.keys(ESTADOS))for(const [c,a] of [[ctxLab,lab],[ctxAdminClinica,sinPermiso],[ctxDentista,sinPermiso],[ctxSolo,sinPermiso]])for(const x of calc(e,c,a))assert.ok(ACCIONES_PERMITIDAS_CAPTURA.includes(x),x);
});
test('laboratorio por estado',()=>{
 const env=calc('enviada',ctxLab,lab);for(const a of['aceptar','devolver','pasar_a_produccion','cancelar','agrupar_en_caso','escribir_chat','subir_archivo'])assert.ok(env.includes(a),a);
 assert.ok(!env.includes('solicitar_cambio')&&!env.includes('descancelar'));
 const ace=calc('aceptada',ctxLab,lab);assert.ok(!ace.includes('aceptar')&&ace.includes('pasar_a_produccion')&&ace.includes('enviar_prueba')&&ace.includes('cambiar_fecha_compromiso')&&ace.includes('responder_solicitud')&&ace.includes('cancelar'));
 const prod=calc('en_produccion',ctxLab,lab);assert.ok(!prod.includes('pasar_a_produccion')&&!prod.includes('aceptar'));
 assert.ok(calc('en_produccion',ctxLab,lab,{works:[{status:'aceptado'}]}).includes('pasar_a_produccion'));
 const can=calc('cancelada',ctxLab,lab);for(const a of['aceptar','cancelar','escribir_chat','subir_archivo','enviar_prueba'])assert.ok(!can.includes(a),a);
 const borr=calc('borrador',ctxLab,lab);assert.ok(borr.includes('editar_borrador')&&borr.includes('descartar_borrador')&&!borr.includes('escribir_chat')&&!borr.includes('agrupar_en_caso'));
});
test('administrador del laboratorio: descancelar y reabrir',()=>{
 assert.ok(calc('cancelada',ctxLab,labAdmin).includes('descancelar'));
 assert.ok(calc('aceptada',ctxLab,labAdmin).includes('reabrir'));
 assert.ok(!calc('aceptada',ctxLab,lab).includes('reabrir'));assert.ok(!calc('en_produccion',ctxLab,labAdmin).includes('reabrir'));
});
test('clínica administradora y dentista: solicitan, no responden ni aceptan',()=>{
 for(const c of[ctxAdminClinica,ctxDentista]){
  const ace=calc('aceptada',c,sinPermiso);assert.ok(ace.includes('solicitar_cambio')&&ace.includes('solicitar_cancelacion'));
  for(const a of['aceptar','devolver','responder_solicitud','cancelar','exportar_exocad','cambiar_fecha_compromiso','pasar_a_produccion'])assert.ok(!ace.includes(a),a);
  const env=calc('enviada',c,sinPermiso);assert.ok(env.includes('cancelar')&&!env.includes('solicitar_cambio'));
  assert.ok(!calc('cancelada',c,sinPermiso).includes('solicitar_cambio'));
 }
});
test('dentista y clínica: borrador propio se edita y descarta; ajeno no',()=>{
 assert.ok(calc('borrador',ctxDentista,sinPermiso).includes('editar_borrador'));
 assert.ok(!calc('borrador',ctxDentista,sinPermiso,{}).includes('editar_borrador')===false);
 const ajeno=accionesPermitidasCaptura({order:{...base,...ESTADOS.borrador,captured_by:'otro'},context:ctxDentista,auth:sinPermiso,estado:'borrador',works:[],editingAccess:{},commercialAccess:{},hasUnits:false,everTerminated:false,archived:false});
 assert.ok(!ajeno.includes('editar_borrador')&&!ajeno.includes('descartar_borrador'));
});
test('sin permiso de captura ni de laboratorio: solo lectura, no solicita ni cancela',()=>{
 const a=calc('aceptada',ctxSolo,sinPermiso);assert.deepEqual(a.filter(x=>!['leer','imprimir','ver_historia','escribir_chat','archivar_en_mi_vista'].includes(x)),[]);
 const lab0=calc('enviada',ctxLab,sinPermiso);for(const x of['aceptar','devolver','cancelar','subir_archivo','agrupar_en_caso'])assert.ok(!lab0.includes(x),x);
});
test('pedido que espera aprobación de la clínica: solo el administrador de clínica aprueba',()=>{
 const order={...base,clinic_approval_pending:true};
 assert.ok(accionesPermitidasCaptura({order,context:ctxAdminClinica,auth:sinPermiso,estado:'borrador'}).includes('aprobar_pedido_clinica'));
 assert.ok(!accionesPermitidasCaptura({order,context:ctxDentista,auth:sinPermiso,estado:'borrador'}).includes('aprobar_pedido_clinica'));
});
test('la pantalla muestra solo las acciones de la lista y el encabezado de repetición',async()=>{
 const {accionPermitidaCaptura,referenciaRepeticionEncabezadoCaptura}=await import('../apps/web/src/components/captura/cotizacion-ui.mjs');
 const o={allowed_actions:['leer','cancelar']};
 assert.equal(accionPermitidaCaptura(o,'cancelar'),true);assert.equal(accionPermitidaCaptura(o,'aceptar'),false);assert.equal(accionPermitidaCaptura(o,'aceptar','cancelar'),true);
 assert.equal(accionPermitidaCaptura({},'aceptar'),true);// sin lista del servidor no se oculta nada
 assert.equal(referenciaRepeticionEncabezadoCaptura(null),null);
 assert.deepEqual(referenciaRepeticionEncabezadoCaptura({original_order_id:'o1',original_folio:'ORD-1',can_open:true}),{texto:'Repetición de #ORD-1',orderId:'o1'});
 assert.deepEqual(referenciaRepeticionEncabezadoCaptura({original_order_id:null,original_folio:null,can_open:false}),{texto:'Repetición de la orden original',orderId:null});
});
