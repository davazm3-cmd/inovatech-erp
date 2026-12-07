import {ApiError} from '../security.js';
import {faltantesBarraCaptura} from '../../../../shared/captura-barras.mjs';
import {leerOrdenCaptura} from './captura-ordenes.js';
// BAR-11 (laboratorio 2026-11-27; propuesta aprobada por David el 2026-12-06): al enviar, registrar o aceptar, cada trabajo de
// Barras lleva sistema, conexión, altura y diámetro del pilar en cada implante, y el color. Recibe la orden leída
// (leerOrdenCaptura): valida lo guardado, no lo que diga el navegador.
export function problemasBarraCaptura(order){return faltantesBarraCaptura({works:order?.works??[],tooth_states:order?.tooth_states??[]});}
export function exigirDatosBarraCaptura(order){
 const faltan=problemasBarraCaptura(order);if(!faltan.length)return;
 const error=new ApiError(422,'DATOS_BARRA_INCOMPLETOS',faltan.map(f=>f.mensaje).join(' '));
 Object.assign(error,{field_errors:[],work_errors:faltan.map(f=>({campo:`works[${f.trabajo-1}]`,codigo:f.codigo,mensaje:f.mensaje,trabajo:f.trabajo,...(f.diente?{diente:f.diente}:{})}))});
 throw error;
}
// Misma regla leyendo la orden guardada: rutas que envían sin tener la orden en mano (convertir presupuesto).
export async function exigirDatosBarraGuardadosCaptura(c,config,auth,{orderId,contextId}){exigirDatosBarraCaptura(await leerOrdenCaptura(c,config,auth,orderId,contextId));}
