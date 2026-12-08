import {fechaLargaCaptura} from './captura-formato.mjs';
import {fechaDiaTexto} from './fechas-texto.js';
// SPEC R-121 a R-127: fechas civiles sin hora y calendario explícito. La zona del
// laboratorio se aplica al convertir instantes en el backend, no con Date local.
import {longitudTexto,mensajeMotivoLargo} from './captura-textos.mjs';
export const MENSAJE_SIN_CALENDARIO='El laboratorio no tiene calendario laboral configurado; no se puede proponer la fecha compromiso.';
const error=(code,status=422,message=code)=>{const e=new Error(message);e.code=code;e.status=status;throw e;};
export function fechaCivilCaptura(v) {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000')) error('FORMATO_INVALIDO');
  const d=new Date(`${v}T00:00:00.000Z`);
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v) error('FORMATO_INVALIDO');
  return v;
}
export function validarCalendarioCaptura(c) {
  if(!c||!Array.isArray(c.dias_laborables)||!Array.isArray(c.dias_no_laborables)||!Array.isArray(c.dias_abiertos_extraordinarios)) error('CONFIGURACION_PENDIENTE',409,MENSAJE_SIN_CALENDARIO);
  fechaCivilCaptura(c.vigente_desde);
  if(c.dias_laborables.some(d=>!Number.isInteger(d)||d<1||d>7)||new Set(c.dias_laborables).size!==c.dias_laborables.length) error('DATOS_INVALIDOS');
  const closed=new Set(),opened=new Set();
  for(const [items,set] of [[c.dias_no_laborables,closed],[c.dias_abiertos_extraordinarios,opened]]) {
    for(const i of items){fechaCivilCaptura(i.fecha);if(typeof i.descripcion!=='string'||!i.descripcion.trim()||i.descripcion.trim().length>120||set.has(i.fecha))error('DATOS_INVALIDOS');set.add(i.fecha);}
  }
  if([...closed].some(d=>opened.has(d)))error('DATOS_INVALIDOS');
  if(!c.dias_laborables.length&&!opened.size)error('CONFIGURACION_PENDIENTE',409,MENSAJE_SIN_CALENDARIO);
  // DV-1201-10: el horario de trabajo es opcional (un calendario sin horario sigue valiendo para Captura, que solo usa días), pero va completo.
  if(c.horario_inicio!=null||c.horario_fin!=null){
    if(!HORA_CALENDARIO.test(c.horario_inicio??'')||!HORA_CALENDARIO.test(c.horario_fin??'')||c.horario_inicio>=c.horario_fin)error('DATOS_INVALIDOS');
  }
  return c;
}
const HORA_CALENDARIO=/^([01][0-9]|2[0-3]):[0-5][0-9]$/;
/** Horario de trabajo del calendario ({inicio,fin} en «HH:MM», hora del laboratorio) o null si el calendario no lo trae. */
export const horarioDeCalendario=c=>c&&HORA_CALENDARIO.test(c.horario_inicio??'')&&HORA_CALENDARIO.test(c.horario_fin??'')&&c.horario_inicio<c.horario_fin?{inicio:c.horario_inicio,fin:c.horario_fin}:null;
function nextDay(v) {
  const d=new Date(`${v}T00:00:00.000Z`);d.setUTCDate(d.getUTCDate()+1);
  const out=d.toISOString().slice(0,10);if(out.length!==10||!/^\d{4}-/.test(out))error('DATOS_INVALIDOS');return out;
}
export function proponerFechaCaptura({received_date,business_days,calendar}) {
  validarCalendarioCaptura(calendar);
  if(received_date==null)return null;
  fechaCivilCaptura(received_date);
  if(!Number.isInteger(business_days)||business_days<0)error('CONFIGURACION_PENDIENTE',409);
  const closed=new Set(calendar.dias_no_laborables.map(i=>i.fecha)),opened=new Set(calendar.dias_abiertos_extraordinarios.map(i=>i.fecha));
  const isOpen=d=>opened.has(d)||(!closed.has(d)&&calendar.dias_laborables.includes(new Date(`${d}T00:00:00.000Z`).getUTCDay()||7));
  // Sin semana recurrente, solo existen las aperturas extraordinarias declaradas.
  if(!calendar.dias_laborables.length){const candidates=[...opened].filter(d=>business_days===0?d>=received_date:d>received_date).sort();
    const result=candidates[business_days===0?0:business_days-1];if(!result)error('CONFIGURACION_PENDIENTE',409);return result;}
  let date=received_date,left=business_days;
  if(left===0){while(!isOpen(date))date=nextDay(date);return date;}
  while(left>0){date=nextDay(date);if(isOpen(date))left--;}
  return date;
}
// Respuesta 18 del cuestionario (David 2026-10-22): el atraso se cuenta en días hábiles del calendario del laboratorio.
// Cuenta los días abiertos en (vencimiento, hoy]: una orden que vence el viernes y se mira el sábado lleva 0 (no está atrasada).
export function diasHabilesAtrasoCaptura({vencimiento,hoy,calendar}) {
  validarCalendarioCaptura(calendar);fechaCivilCaptura(vencimiento);fechaCivilCaptura(hoy);
  const closed=new Set(calendar.dias_no_laborables.map(i=>i.fecha)),opened=new Set(calendar.dias_abiertos_extraordinarios.map(i=>i.fecha));
  const abierto=d=>opened.has(d)||(!closed.has(d)&&calendar.dias_laborables.includes(new Date(`${d}T00:00:00.000Z`).getUTCDay()||7));
  let n=0;for(let d=nextDay(vencimiento);d<=hoy;d=nextDay(d))if(abierto(d))n++;
  return n;
}
// Textos literales de la SPEC (§8.3): V-054, V-055, V-056, V-057, V-061, V-325, V-326, V-327 y V-034.
export const mensajeCompromisoPasado=hoy=>`La fecha compromiso no puede ser anterior a hoy (${fechaDiaTexto(hoy)}).`;
export const mensajeCompromisoAntesDeRecepcion=(fecha,recepcion)=>`La fecha compromiso (${fechaDiaTexto(fecha)}) es anterior a la recepción (${fechaDiaTexto(recepcion)}). Revisa las dos fechas.`;
export const mensajeCompromisoMasCorto=(fecha,propuesta,dias,concepto)=>`La fecha compromiso (${fechaDiaTexto(fecha)}) es más corta que la propuesta (${fechaDiaTexto(propuesta)}: ${dias} días hábiles de «${concepto}» desde la recepción). Elige el motivo.`;
export const mensajeCompromisoPosterior=(fecha,propuesta)=>`La fecha compromiso (${fechaDiaTexto(fecha)}) es posterior a la propuesta (${fechaDiaTexto(propuesta)}). Elige el motivo.`;
export const MENSAJE_CAMBIO_COMPROMISO_SIN_MOTIVO='Elige el motivo del cambio de fecha compromiso.';
export const MENSAJE_CAMBIO_RECEPCION_SIN_MOTIVO='Escribe el motivo del cambio de la fecha de recepción. La fecha compromiso no cambia sola: revísala.';
export const mensajeCompromisoSinPropuesta=n=>`Aún no hay propuesta para el trabajo ${n}: falta registrar la recepción. Elige el motivo de la fecha compromiso que escribió.`;
export const MENSAJE_MOTIVO_FUERA_DE_LISTA='Ese motivo no está en la lista. Elige uno de la lista o «Otro».';
export const MENSAJE_OTRO_SIN_TEXTO='Eligió «Otro»: escribe el motivo (hasta 500 caracteres).';
export const mensajeMotivoDemasiadoLargo=mensajeMotivoLargo;
// contexto (opcional): n = número del trabajo (V-327); dias y concepto = plazo y concepto más lento de la propuesta (V-056).
export function validarCompromisoCaptura({hoy,received_date,propuesta,nueva,anterior=null,motivo=null,motivos,contexto={}}) {
  fechaCivilCaptura(hoy);fechaCivilCaptura(nueva);
  const fail=(code,message,status=422)=>{const e=new Error(message);e.code=code;e.status=status;throw e;};
  if(received_date!=null){fechaCivilCaptura(received_date);if(nueva<received_date)fail('COMPROMISO_ANTES_DE_RECEPCION',mensajeCompromisoAntesDeRecepcion(nueva,received_date));}
  if(nueva<hoy)fail('FECHA_COMPROMISO_PASADA',mensajeCompromisoPasado(hoy));
  if(propuesta!=null)fechaCivilCaptura(propuesta);
  const needsReason=(anterior!=null&&anterior!==nueva)||propuesta==null||nueva!==propuesta;
  if(needsReason){
    if(!motivo||typeof motivo.code!=='string'||!motivo.code){
      if(anterior!=null)fail('MOTIVO_REQUERIDO',MENSAJE_CAMBIO_COMPROMISO_SIN_MOTIVO);
      if(propuesta==null)fail('MOTIVO_REQUERIDO',mensajeCompromisoSinPropuesta(contexto.n??'?'));
      fail('AVISO_SIN_MOTIVO',nueva<propuesta?mensajeCompromisoMasCorto(nueva,propuesta,contexto.dias??'?',contexto.concepto??'?'):mensajeCompromisoPosterior(nueva,propuesta));
    }
    // Lista suministrada por el sistema: no inventar aquí el contenido propuesto [I].
    if(!Array.isArray(motivos)||!motivos.includes(motivo.code))fail('MOTIVO_FUERA_DE_LISTA',MENSAJE_MOTIVO_FUERA_DE_LISTA);
    if(motivo.text!=null&&typeof motivo.text!=='string')fail('DATOS_INVALIDOS','DATOS_INVALIDOS');
    const actual=longitudTexto(motivo.text??'');
    if(actual>500)fail('TEXTO_DEMASIADO_LARGO',mensajeMotivoDemasiadoLargo(actual),400);
    if(motivo.code==='otro'&&!(motivo.text??'').trim())fail('MOTIVO_REQUERIDO',MENSAJE_OTRO_SIN_TEXTO);
  }
  return {fecha:nueva,propuesta:propuesta??null,motivo:needsReason?{code:motivo.code,text:motivo.text?.trim()||null}:null};
}
export function resolverFechasDeseadasCaptura({fecha_orden,trabajos}) {
  if(fecha_orden!=null)fechaCivilCaptura(fecha_orden);
  if(!Array.isArray(trabajos)||!trabajos.length)error('DATOS_INVALIDOS');
  if(trabajos.length===1&&trabajos[0].requested_due_date!=null)error('CAMPO_NO_PERMITIDO',400);
  return trabajos.map(w=>({work_id:w.id,requested_due_date:w.requested_due_date==null?fecha_orden??null:fechaCivilCaptura(w.requested_due_date)}));
}
export function fechaCompromisoOrdenCaptura(trabajos) {
  if(!Array.isArray(trabajos)||!trabajos.length||trabajos.some(w=>w.committed_due_date==null))error('COMPROMISO_REQUERIDO');
  return trabajos.map(w=>fechaCivilCaptura(w.committed_due_date)).sort().at(-1);
}
// SPEC R-121: tres fechas con nombre fijo; la que falta se dice «Sin fecha» (nunca «URGENTE»).
export const ETIQUETAS_FECHAS_CAPTURA=Object.freeze({deseada:'Fecha deseada',recepcion:'Fecha de recepción',compromiso:'Fecha compromiso'});
export const TEXTO_SIN_FECHA_CAPTURA='Sin fecha';
export const VENTANA_FECHA_DESEADA_TRABAJO='Fecha deseada por trabajo';
// En pantalla y en la hoja, como en los mensajes (decisión 16 de David, 2026-10-21, extendida por las observaciones de
// Captura del 2026-11-12): «20 nov 2026» (formato único B1, David 2026-12-05). Solo fechas civiles AAAA-MM-DD: un instante (con hora) se pasa antes
// a su día en la zona del laboratorio en el servidor; aquí se devuelve tal cual para no adelantar ni atrasar el día.
export const textoFechaCaptura=v=>v==null||v===''?TEXTO_SIN_FECHA_CAPTURA:/^\d{4}-\d{2}-\d{2}$/.test(String(v))?fechaLargaCaptura(v):String(v);
// V-050 (422 FECHA_DESEADA_PASADA), V-328 (400 FORMATO_INVALIDO) y V-329 (400 CAMPO_NO_PERMITIDO): textos literales de la SPEC.
export const mensajeFechaDeseadaPasada=fecha=>`La fecha deseada (${fechaDiaTexto(fecha)}) ya pasó. Elige hoy o una fecha posterior.`;
export const mensajeFechaConHora=nombre=>`La ${nombre} lleva solo el día, sin hora.`;
export const MENSAJE_FECHA_TRABAJO_UNICO='La orden tiene un solo trabajo: su fecha deseada es la de la orden.';
export const traeHoraFechaCaptura=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}[T ]\d/.test(v);
