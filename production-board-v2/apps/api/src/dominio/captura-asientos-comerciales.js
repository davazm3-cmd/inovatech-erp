import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {audit,guarded} from '../comun.js';
import {autorizarCotizacionCaptura,cotizarAutomaticaCaptura,construirEntradaCotizacionCaptura} from './captura-cotizacion-registro.js';
import {permisosComerciales} from './captura-comercial.js';
import {textoAjusteSinMotivo} from '../../../../shared/captura-textos-cotizacion.mjs';
// David, 2026-12-07: dos asientos comerciales de la orden (migración 261), ambos de solo-agregar y con la misma revisión comercial:
//  · «cargo_manual»: renglón libre de la orden (monto y motivo, sin línea ni operación) que se suma a la cotización;
//  · «precio_rubro»: precio que el revisor escribe al aceptar para un rubro sin precio en la lista; vale solo en esa orden.
const MOTIVO_PRECIO_AL_ACEPTAR='Precio capturado al aceptar',MOTIVO_CARGO_QUITADO='Cargo quitado',MOTIVO_PRECIO_QUITADO='Precio quitado';
const dosDecimales=v=>{const [e,d='']=String(v).split('.');return `${e}.${d.padEnd(2,'0')}`;};
const errors=Object.fromEntries(['NO_AUTORIZADO','NO_ENCONTRADO','PRECIO_CONGELADO','ORDEN_CERRADA','REVISION_CAMBIO','LINEA_INEXISTENTE','DATOS_INVALIDOS','ASIENTO_INEXISTENTE','PRECIO_DE_LISTA','ORDEN_EN_PRODUCCION']
 .map(code=>[code,[code==='NO_AUTORIZADO'?403:['NO_ENCONTRADO','ASIENTO_INEXISTENTE'].includes(code)?404:['PRECIO_CONGELADO','ORDEN_CERRADA','REVISION_CAMBIO','ORDEN_EN_PRODUCCION'].includes(code)?409:422,code,
  code==='PRECIO_DE_LISTA'?'Este rubro ya tiene precio en la lista: el precio de la orden solo se escribe cuando no lo tiene.':code==='ORDEN_EN_PRODUCCION'?'La orden ya está en producción: su precio ya no se cambia.':code]]));
// Asientos vigentes: el último de cada entry_id, si no es una baja.
export async function leerAsientosComerciales(c,config,orderId){
 const rows=(await c.query(`SELECT * FROM(SELECT DISTINCT ON(entry_id) entry_id,kind,removed,amount::text AS amount,reason,work_line_key,line_kind,price_key,actor_id,at
   FROM capture_order_commercial_entries WHERE laboratory_id=$1 AND order_id=$2 ORDER BY entry_id,revision DESC)x WHERE NOT removed ORDER BY at,entry_id`,[config.labId,orderId])).rows;
 return {cargos:rows.filter(r=>r.kind==='cargo_manual'),precios:rows.filter(r=>r.kind==='precio_rubro')};
}
async function escribir(c,config,{auth,key,orderId,command,kind,expected,entry,remove,amount,reason,line}){
 const result=await guarded(errors,()=>c.query('SELECT capture_guardar_asiento_comercial($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)::text AS revision',
  [config.labId,auth.user_id,key,command,orderId,expected,kind,entry,remove,amount??null,reason??null,line?.work_line_key??null,line?.line_kind??null,line?.price_key??null]));
 return result.rows[0].revision;
}
// La orden queda cotizada con el cambio: el sistema vuelve a guardar la cotización (R-113) con la misma operación.
async function recotizar(c,config,{auth,key,orderId,contextId}){
 return cotizarAutomaticaCaptura(c,config,{orderId,auth,key,contextId,exigirConfiguracion:false});
}
export async function guardarCargoManual(c,config,{auth,key,orderId,contextId,body}){
 permisosComerciales(auth);await autorizarCotizacionCaptura(c,config,auth,{orderId,contextId,write:true});
 const remove=body.action==='quitar';
 if(!remove&&!body.reason?.trim())throw new ApiError(422,'MOTIVO_REQUERIDO',textoAjusteSinMotivo());
 // El cargo se suma al total, así que la orden necesita al menos un renglón cotizable donde llevarlo: nunca se pierde en silencio.
 if(!remove&&!(await construirEntradaCotizacionCaptura(c,config,orderId)).input.trabajos.some(w=>w.lineas.length))
  throw new ApiError(422,'CARGO_SIN_RENGLON','La orden no tiene renglones cotizables: el cargo manual no tendría dónde sumarse.');
 const entry=remove?body.entry_id:randomUUID();
 const revision=await escribir(c,config,{auth,key,orderId,command:'guardarCargoManualCaptura',kind:'cargo_manual',expected:body.expected_revision,entry,remove,
  amount:remove?null:dosDecimales(body.amount),reason:remove?MOTIVO_CARGO_QUITADO:body.reason});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:remove?'cargo_manual_quitado':'cargo_manual_agregado',
  data:{revision,entry_id:entry,amount:remove?null:dosDecimales(body.amount),reason:remove?MOTIVO_CARGO_QUITADO:body.reason.trim()}});
 const quote=await recotizar(c,config,{auth,key,orderId,contextId});
 return {operation_id:key,revision,entry_id:entry,quote_revision:quote.quote_revision};
}
// Precio al aceptar: lo escribe quien ve la economía; queda en la bitácora con su motivo (automático si no escribe uno).
// Solo para un rubro SIN precio de lista (C5: no es una rebaja por línea). «quitar» retira el precio escrito mientras la orden no esté aceptada.
export async function guardarPrecioRubro(c,config,{auth,key,orderId,contextId,body}){
 permisosComerciales(auth);await autorizarCotizacionCaptura(c,config,auth,{orderId,contextId,write:true});
 const remove=body.action==='quitar';
 const previous=(await leerAsientosComerciales(c,config,orderId)).precios.find(p=>p.work_line_key===body.work_line_key&&p.line_kind===body.line_kind&&p.price_key===body.price_key);
 if(remove&&!previous)throw new ApiError(404,'ASIENTO_INEXISTENTE','Ese rubro no tiene un precio escrito en la orden.');
 if(!remove){
  const linea=(await construirEntradaCotizacionCaptura(c,config,orderId)).input.trabajos.flatMap(w=>w.lineas).find(l=>l.id===`${body.work_line_key}:${body.line_kind}:${body.price_key}`);
  if(!linea)throw new ApiError(422,'LINEA_INEXISTENTE','Ese rubro no está en la orden.');
  if(linea.precio_lista!=null||linea.precio_especial!=null||linea.precio_conservado)throw new ApiError(422,'PRECIO_DE_LISTA',errors.PRECIO_DE_LISTA[2]);
 }
 const entry=previous?.entry_id??randomUUID(),reason=remove?MOTIVO_PRECIO_QUITADO:body.reason?.trim()||MOTIVO_PRECIO_AL_ACEPTAR;
 const revision=await escribir(c,config,{auth,key,orderId,command:'guardarPrecioRubroCaptura',kind:'precio_rubro',expected:body.expected_revision,entry,remove,
  amount:remove?null:dosDecimales(body.amount),reason,line:body});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:remove?'precio_rubro_quitado':'precio_rubro_capturado',
  data:{revision,entry_id:entry,work_line_key:body.work_line_key,line_kind:body.line_kind,price_key:body.price_key,amount:remove?null:dosDecimales(body.amount),reason,
   previous_amount:previous?.amount??null}});
 const quote=await recotizar(c,config,{auth,key,orderId,contextId});
 return {operation_id:key,revision,entry_id:entry,quote_revision:quote.quote_revision};
}
