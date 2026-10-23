import {ApiError} from '../security.js';
import {labScope,audit,guarded} from '../comun.js';
import {autorizarCotizacionCaptura,construirEntradaCotizacionCaptura,guardarCotizacionCaptura} from './captura-cotizacion-registro.js';
import {cotizarCaptura} from './captura-cotizacion.js';
import {avisarCambioCaptura} from './captura-avisos-cambio.js';
import {textoAjusteSinMotivo,textoDescuentoDoble,textoDescuentoSinMotivo,textoMotivoFueraDeLista,textoOtroSinTexto,textoUrgenciaNoMarcada} from '../../../../shared/captura-textos-cotizacion.mjs';
// Punto 28 (decisión de David, 2026-10-21): los montos aceptan hasta 2 decimales y se guardan con 2.
const dosDecimales=v=>{if(v==null)return v;const [e,d='']=String(v).split('.');return `${e}.${d.padEnd(2,'0')}`;};
const fail=(code,status=422,message=code)=>{throw new ApiError(status,code,message);};
export function permisosComerciales(auth){
 if(!labScope(auth,'ordenes.revisar')||!(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer')))fail('NO_AUTORIZADO',403);
}
const errors=Object.fromEntries(['NO_AUTORIZADO','NO_ENCONTRADO','PRECIO_CONGELADO','ORDEN_CERRADA','REVISION_CAMBIO','LINEA_INEXISTENTE','DATOS_INVALIDOS','MOTIVO_INVALIDO','URGENCIA_NO_MARCADA']
 .map(code=>[code,[code==='NO_AUTORIZADO'?403:code==='NO_ENCONTRADO'?404:['PRECIO_CONGELADO','ORDEN_CERRADA','REVISION_CAMBIO'].includes(code)?409:422,code,code]]));
export async function leerEstadoComercial(c,config,orderId){
 const revision=(await c.query('SELECT revision::text FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]?.revision??'0';
 const lines=(await c.query(`SELECT DISTINCT ON(work_line_key,line_kind,price_key) * FROM capture_commercial_versions
  WHERE laboratory_id=$1 AND order_id=$2 ORDER BY work_line_key,line_kind,price_key,revision DESC`,[config.labId,orderId])).rows;
 return {revision,lines};
}
export async function guardarComercial(c,config,{auth,key,orderId,contextId,body}){
 permisosComerciales(auth);await autorizarCotizacionCaptura(c,config,auth,{orderId,contextId,write:true});
 const built=await construirEntradaCotizacionCaptura(c,config,orderId);
 const metadata=[...built.metadata.values()].find(m=>m.work_line_key===body.work_line_key&&m.line_kind===body.line_kind&&m.price_key===body.price_key);
 if(!metadata)fail('LINEA_INEXISTENTE');
 const entry=built.input.trabajos.flatMap(w=>w.lineas).find(l=>l.id===`${body.work_line_key}:${body.line_kind}:${body.price_key}`);
 const state=await leerEstadoComercial(c,config,orderId);
 const previous=state.lines.find(l=>l.work_line_key===body.work_line_key&&l.line_kind===body.line_kind&&l.price_key===body.price_key);
 let discount=previous?.discount??entry.descuento_heredado??null,adjustments=previous?.adjustments??entry.ajustes??[];
 const oldIdentity=previous?.identity??entry.descuento_heredado?.objetivo;
 if(oldIdentity&&['id','concepto_id','material_id','celda_id'].some(k=>(oldIdentity[k]??null)!==(entry[k]??null)))discount=null;
 if(body.action==='descuento'){
  // V-082, decisión de David (2026-10-21): porcentaje y monto a la vez es 422 DESCUENTO_DOBLE antes de tocar la base.
  if(body.pct!=null&&body.amount!=null)fail('DESCUENTO_DOBLE',422,textoDescuentoDoble());
  // R-236 (V-324 a V-326): el código sale de la lista del sistema; el texto es opcional salvo con «Otro».
  const text=body.reason?.trim()||null;
  if(!body.reason_code)fail('MOTIVO_REQUERIDO',422,textoDescuentoSinMotivo({concepto:metadata.display_name??'la línea'}));
  const motif=(await c.query("SELECT code,label FROM capture_system_reasons WHERE kind='descuento' AND code=$1",[body.reason_code])).rows[0];
  if(!motif)fail('MOTIVO_FUERA_DE_LISTA',422,textoMotivoFueraDeLista());
  if(motif.code==='otro'&&!text)fail('MOTIVO_REQUERIDO',422,textoOtroSinTexto());
  discount={pct:body.pct,monto:dosDecimales(body.amount),motivo_codigo:motif.code,motivo_etiqueta:motif.label,motivo:text,
   actor_id:auth.user_id,registrado_en:new Date().toISOString()};
 }else if(body.action==='retirar_descuento')discount=null;
 else if(body.action==='ajuste'){
  if(!body.reason?.trim())fail('MOTIVO_REQUERIDO',422,textoAjusteSinMotivo());
  const monto=dosDecimales(body.amount);
  adjustments=[{monto,signo:body.sign==='+'?'mas':'menos',motivo:body.reason,actor_id:auth.user_id,registrado_en:new Date().toISOString()}];
 }else if(body.action==='retirar_ajuste')adjustments=[];
 else fail('DATOS_INVALIDOS');
 const identity={id:entry.id,concepto_id:entry.concepto_id,material_id:entry.material_id??null,celda_id:entry.celda_id??null};
 entry.descuento=discount;delete entry.descuento_heredado;entry.ajustes=adjustments;
 // Validate the candidate through the same numeric engine before recording it;
 // an inherited excessive amount remains a rejection, never a floor at zero.
 await cotizarCaptura(c,built.input);
 const result=await guarded(errors,()=>c.query('SELECT capture_guardar_comercial($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)::text AS revision',
  [config.labId,auth.user_id,key,orderId,body.expected_revision,body.work_line_key,body.line_kind,body.price_key,JSON.stringify(identity),discount?JSON.stringify(discount):null,JSON.stringify(adjustments)]));
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'comercial_modificado',
  data:{revision:result.rows[0].revision,work_line_key:body.work_line_key,line_kind:body.line_kind,price_key:body.price_key,action:body.action,discount,adjustments}});
 return {operation_id:key,revision:result.rows[0].revision};
}
export async function guardarUrgencia(c,config,{auth,key,orderId,contextId,body}){
 permisosComerciales(auth);await autorizarCotizacionCaptura(c,config,auth,{orderId,contextId,write:true});
 // R-130 (V-088): un % en un trabajo que no es urgente se rechaza con el número del trabajo, antes de escribir.
 const built=await construirEntradaCotizacionCaptura(c,config,orderId);
 const idx=built.input.trabajos.findIndex(w=>w.id===body.work_id);
 if(idx>=0&&!built.input.trabajos[idx].urgente)fail('URGENCIA_NO_MARCADA',422,textoUrgenciaNoMarcada({n:idx+1}));
 const result=await guarded(errors,()=>c.query('SELECT capture_guardar_urgencia($1,$2,$3,$4,$5,$6,$7::numeric,$8)::text AS revision',
  [config.labId,auth.user_id,key,orderId,body.work_id,body.expected_revision,body.pct,body.reason]));
 const change=(await c.query('SELECT previous_pct::text,new_pct::text FROM capture_urgency_changes WHERE laboratory_id=$1 AND operation_id=$2 AND work_id=$3',[config.labId,key,body.work_id])).rows[0];
 const antes={pct:change?.previous_pct??null},despues={pct:change?.new_pct??body.pct};
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'trabajo',entityId:body.work_id,action:'urgencia_porcentaje_modificado',data:{order_id:orderId,pct:body.pct,reason:body.reason,revision:result.rows[0].revision,antes,despues}});
 await c.query(`INSERT INTO order_events(laboratory_id,id,order_id,actor_id,type,title,detail,data) VALUES($1,gen_random_uuid(),$2,$3,'urgencia_fijada','Porcentaje de urgencia fijado',$4,$5)`,
  [config.labId,orderId,auth.user_id,body.reason,JSON.stringify({work_id:body.work_id,antes,despues})]);
 // Decisión de David (2026-10-21), punto 22: fijar el % de urgencia guarda una cotización nueva (misma transacción y misma operación).
 await guardarCotizacionCaptura(c,config,{orderId,auth,key,contextId,kind:'guardada',reason:body.reason});
 // R-130: avisa a quien ve importes en la clínica, con el total real guardado (una orden sin enviar no llega aquí: 404).
 await avisarCambioCaptura(c,config,{auth,key,orderId,urgencia:{n:idx+1,antes:antes.pct,despues:despues.pct}});
 return {operation_id:key,revision:result.rows[0].revision};
}
