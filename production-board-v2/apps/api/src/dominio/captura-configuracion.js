import {ApiError} from '../security.js';
import {currentSettings} from '../comun.js';
import {textoConfiguracionPendiente,queAmbitoCaptura} from '../../../../shared/captura-textos-configuracion.mjs';
// 409 CONFIGURACION_PENDIENTE con el texto V-007 ([L] laboratorio, [C] clínica). No sustituye a requireSettings de otros módulos.
export const configuracionPendienteCaptura=(que,laboratorio=true)=>new ApiError(409,'CONFIGURACION_PENDIENTE',textoConfiguracionPendiente({que,laboratorio}));
export async function requireSettingsCaptura(c,config,scope,{laboratorio=true,que=queAmbitoCaptura(scope)}={}) {
 const s=await currentSettings(c,config,scope);
 if(!s)throw configuracionPendienteCaptura(que,laboratorio);
 return s;
}
