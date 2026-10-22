import {labScope} from '../comun.js';
import {authorizeOrder} from '../order-access.js';
import {contextOrder} from '../customer-access.js';
import {errorCancelacionCaptura} from '../../../../shared/captura-cancelacion.mjs';
import {errorArchivoVistaCaptura} from '../../../../shared/captura-casos.mjs';

// Punto 37 (decisión de David, 2026-10-21): R-187 / SPEC §9.6. Lista cerrada de acciones que el servidor entrega con cada orden.
// La lista NO autoriza nada: cada comando vuelve a autorizar por su cuenta. Aquí solo se reutilizan sus mismos predicados
// (errorCancelacionCaptura, errorArchivoVistaCaptura, los permisos de laboratorio de cada ruta y editing_access/commercialAccess).
export const ACCIONES_PERMITIDAS_CAPTURA=Object.freeze(['leer','imprimir','ver_historia','editar_borrador','descartar_borrador','editar_contenido','guardar_cotizacion','recotizar','devolver','aceptar','pasar_a_produccion','aprobar_pedido_clinica','solicitar_cambio','solicitar_cancelacion','responder_solicitud','cambiar_fecha_compromiso','cancelar','descancelar','reabrir','anular_devolucion','archivar_en_mi_vista','restaurar_en_mi_vista','subir_archivo','retirar_archivo','enviar_prueba','escribir_chat','exportar_exocad','crear_repeticion','agrupar_en_caso']);
const kindLab=ctx=>['lab_staff','lab_admin','technician'].includes(ctx.kind);
const EN_VIDA=['aceptada','en_produccion','terminada'];

// estado: derivado de captura-estados (borrador, presupuesto, en_revision, devuelta, aceptada, en_produccion, terminada, entregada, cancelada).
export function accionesPermitidasCaptura({order,context,auth,estado,works=[],editingAccess,commercialAccess,hasUnits,everTerminated,archived}){
 const lab=kindLab(context),portal=!lab,create=context.permissions.includes('orders.create'),cerrada=estado==='cancelada'||estado==='entregada';
 const scope=p=>lab&&labScope(auth,p),autor=order.captured_by===auth.user_id,out=new Set(['leer','imprimir','ver_historia']);
 const add=(name,ok)=>{if(ok)out.add(name);};
 if(order.discarded_at)return [...out];
 if(order.clinic_approval_pending){add('aprobar_pedido_clinica',context.kind==='clinic_admin');return ACCIONES_PERMITIDAS_CAPTURA.filter(a=>out.has(a));}
 const aprobada=Boolean(order.approved_at),revisor=scope('ordenes.revisar'),gestor=scope('ordenes.gestionar');
 add('editar_borrador',estado==='borrador'&&autor&&create);
 add('descartar_borrador',estado==='borrador'&&autor&&create);
 add('editar_contenido',editingAccess?.can_edit===true);
 add('guardar_cotizacion',commercialAccess?.canQuote===true);
 add('recotizar',commercialAccess?.canRequote===true);
 add('devolver',revisor&&estado==='en_revision');
 add('aceptar',revisor&&estado==='en_revision');
 add('pasar_a_produccion',revisor&&(estado==='en_revision'||estado==='aceptada'||estado==='en_produccion'&&works.some(w=>w.status==='aceptado')));
 add('solicitar_cambio',portal&&create&&aprobada&&!cerrada);
 add('solicitar_cancelacion',portal&&create&&aprobada&&!cerrada&&estado!=='terminada'); // R-192, V-348
 add('responder_solicitud',context.kind==='lab_staff'&&revisor&&aprobada&&!cerrada);
 add('cambiar_fecha_compromiso',lab&&(gestor||revisor)&&EN_VIDA.includes(estado));
 const o={...order,in_production:Boolean(hasUnits),ever_terminated:Boolean(everTerminated)},admin=scope('ordenes.administrar');
 add('cancelar',!errorCancelacionCaptura({action:'cancelar',order:o,portal,canAdminister:admin})&&(portal?create:scope('ordenes.cancelar')));
 for(const a of['descancelar','reabrir','anular_devolucion'])add(a,!errorCancelacionCaptura({action:a,order:o,portal,canAdminister:admin}));
 add('archivar_en_mi_vista',!archived&&!errorArchivoVistaCaptura({portal,accepted:aprobada,action:'archivar'}));
 add('restaurar_en_mi_vista',archived===true&&!errorArchivoVistaCaptura({portal,accepted:aprobada,action:'restaurar'}));
 if(lab)add('subir_archivo',gestor&&!cerrada&&(estado!=='borrador'||autor));
 else add('subir_archivo',create&&(estado==='borrador'?autor:['presupuesto','en_revision','devuelta'].includes(estado)));
 add('retirar_archivo',lab?gestor&&!cerrada&&(estado!=='borrador'||autor):create&&['en_revision','devuelta'].includes(estado)||create&&estado==='borrador'&&autor);
 add('enviar_prueba',gestor&&EN_VIDA.includes(estado));
 add('escribir_chat',!['borrador','entregada','cancelada'].includes(estado)&&(lab?scope('ordenes.leer'):true));
 add('exportar_exocad',lab&&labScope(auth,'ordenes.exportar')&&EN_VIDA.includes(estado));
 add('crear_repeticion',context.kind==='lab_staff'&&labScope(auth,'ordenes.crear')&&estado==='entregada');
 add('agrupar_en_caso',gestor&&scope('ordenes.leer')&&estado!=='borrador');
 return ACCIONES_PERMITIDAS_CAPTURA.filter(a=>out.has(a));
}

// Punto 42 (decisión de David, 2026-10-21): referencia a la orden original junto al folio del encabezado. Solo el dato de
// vínculo (sin motivo ni trato, que son comerciales); sin folio ni id si el actor no puede abrir la original.
export async function leerOrigenRepeticionEncabezado(c,config,resolved,auth,orderId){
 const link=(await c.query('SELECT original_order_id FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 if(!link)return null;
 const ocultar={original_order_id:null,original_folio:null,can_open:false};
 const o=(await c.query(`SELECT o.*,cu.kind AS customer_kind,a.folio,a.review_status,a.published_at,a.discarded_at,h.requesting_dentist_id,h.customer_branch_id FROM orders o JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,link.original_order_id])).rows[0];
 if(!o)return ocultar;
 const model=contextOrder(resolved,{...o,header:{requesting_dentist_id:o.requesting_dentist_id,customer_branch_id:o.customer_branch_id}});
 if(!authorizeOrder(resolved.context,'orders.read',model).allowed)return ocultar;
 if((o.review_status==='borrador'&&!o.published_at||o.discarded_at)&&o.captured_by!==auth.user_id)return ocultar;
 return{original_order_id:o.id,original_folio:o.folio??null,can_open:true};
}
