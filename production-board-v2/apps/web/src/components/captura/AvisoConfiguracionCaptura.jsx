import {textoAvisoConfiguracionCaptura} from '../../../../../shared/captura-textos-configuracion.mjs';

// CA-005 · R-05: al abrir la captura avisa qué falta configurar (calendario, duplicados, repetición y la lista de lo que
// envía la clínica por tipo). Lo trae /captura/referencias, que lee todo el que captura: recepción no necesita permiso
// para leer la configuración.
export default function AvisoConfiguracionCaptura({habilitado=false,pendiente=null}){
 const faltan=pendiente?.ambitos??[],tipos=(pendiente?.tipos_sin_elementos??[]).map(t=>t.label);
 if(!habilitado||!faltan.length&&!tipos.length)return null;
 return <p data-capture-id="captura.aviso-configuracion.mensaje-01" data-help-id="captura.editor" role="status" data-validation-code="V-007" className="rounded-lg border border-violet-200 bg-violet-50/70 px-3 py-2 text-sm leading-relaxed text-violet-900">{textoAvisoConfiguracionCaptura(faltan,tipos)}</p>;
}
