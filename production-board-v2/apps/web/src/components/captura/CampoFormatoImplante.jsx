import {CAMPOS_FORMATO_IMPLANTE,GUIAS_COLOR,ANGULACIONES_PILAR,LIMITE_TEXTO_FORMATO_IMPLANTE,valorFormatoImplanteValido} from '../../../../../shared/captura-formato-implante.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

// Campos del formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22). Los usan el editor del
// odontograma y el cambio productivo; el valor `undefined` quita el dato de la línea.
export default function CampoFormatoImplante({campo,valor,onChange}){
 const def=CAMPOS_FORMATO_IMPLANTE[campo];
 if(!def)return null;
 const invalido=valor!==undefined&&!valorFormatoImplanteValido(campo,valor);
 const etiqueta=def.etiqueta;
 if(def.tipo==='guia')return <div data-help-id="captura.trabajos"><label>{etiqueta}<select data-capture-id="captura.campo-formato-implante.campo-01" value={valor??''} aria-invalid={invalido} onChange={e=>onChange(e.target.value||undefined)}><option value="">Sin especificar</option>{GUIAS_COLOR.map(g=><option key={g} value={g}>{g}</option>)}</select></label></div>;
 if(def.tipo==='texto')return <div data-help-id="captura.trabajos"><label>{etiqueta}<input data-capture-id="captura.campo-formato-implante.campo-02" value={valor??''} aria-invalid={invalido||longitudTexto(valor)>LIMITE_TEXTO_FORMATO_IMPLANTE} onChange={e=>onChange(e.target.value||undefined)}/><small data-capture-id="captura.campo-formato-implante.mensaje-01" data-capture-kind="mensaje">{longitudTexto(valor)} / {LIMITE_TEXTO_FORMATO_IMPLANTE}</small></label></div>;
 if(def.tipo==='mm')return <div data-help-id="captura.trabajos"><label>{etiqueta}<input data-capture-id="captura.campo-formato-implante.campo-03" inputMode="decimal" value={valor??''} aria-invalid={invalido} onChange={e=>onChange(e.target.value||undefined)}/><small data-capture-id="captura.campo-formato-implante.mensaje-02" data-capture-kind="mensaje">Milímetros, mayor que cero y con hasta 2 decimales. Opcional.</small></label></div>;
 if(def.tipo==='angulo')return <div data-help-id="captura.trabajos"><label>{etiqueta}<select data-capture-id="captura.campo-formato-implante.campo-04" value={valor===undefined?'':String(valor)} aria-invalid={invalido} onChange={e=>onChange(e.target.value===''?undefined:Number(e.target.value))}><option value="">Sin especificar</option>{ANGULACIONES_PILAR.map(a=><option key={a} value={String(a)}>{a}°</option>)}</select></label></div>;
 return <div data-help-id="captura.trabajos"><label>{etiqueta}<select data-capture-id="captura.campo-formato-implante.campo-05" value={valor===undefined?'':String(valor)} aria-invalid={invalido} onChange={e=>onChange(e.target.value===''?undefined:e.target.value==='true')}><option value="">Sin especificar</option><option value="true">Sí</option><option value="false">No</option></select></label></div>;
}
