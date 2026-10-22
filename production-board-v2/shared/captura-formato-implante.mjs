// Formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22). Una sola fuente de los campos clínicos
// que un concepto puede pedir además de los de la SPEC §5: el servidor (zod y disparador 203), el editor, la lectura y la hoja
// impresa la importan de aquí. Ningún concepto los pide de fábrica: el laboratorio los elige en Configuración.
import {longitudTexto} from './captura-textos.mjs';

export const GUIAS_COLOR=Object.freeze(['Chromascop','Vita','Vita 3D']);
export const ANGULACIONES_PILAR=Object.freeze([0,17,30]);
export const LIMITE_TEXTO_FORMATO_IMPLANTE=100;
// Milímetros como texto (igual que `grosor`): mayor que cero y hasta 2 decimales; evita los redondeos de coma flotante.
export const PATRON_MM=/^(?!0+(?:\.0+)?$)(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/;

export const CAMPOS_FORMATO_IMPLANTE=Object.freeze({
 guia_color:{etiqueta:'Guía de color',tipo:'guia'},
 dimension_cervical:{etiqueta:'Dimensión cervical',tipo:'texto'},
 altura_pilar:{etiqueta:'Altura del pilar del implante (mm)',tipo:'mm'},
 diametro_pilar:{etiqueta:'Diámetro del pilar del implante (mm)',tipo:'mm'},
 altura_gingival:{etiqueta:'Altura gingival (mm)',tipo:'mm'},
 angulacion_pilar:{etiqueta:'Angulación del pilar del implante (grados)',tipo:'angulo'},
 manchas_blancas:{etiqueta:'Manchas blancas',tipo:'si_no'},
 caracterizacion_cervical:{etiqueta:'Caracterización cervical',tipo:'si_no'},
 envia_fotos:{etiqueta:'Envía fotos',tipo:'si_no'},
 requiere_diseno_digital:{etiqueta:'Requiere diseño digital',tipo:'si_no'},
 diseno_digital_folio:{etiqueta:'Folio del diseño digital previo',tipo:'texto'},
 envio_en_ruta:{etiqueta:'Envío en ruta',tipo:'si_no'},
});
export const CLAVES_FORMATO_IMPLANTE=Object.freeze(Object.keys(CAMPOS_FORMATO_IMPLANTE));
export const ETIQUETAS_FORMATO_IMPLANTE=Object.freeze(Object.fromEntries(Object.entries(CAMPOS_FORMATO_IMPLANTE).map(([k,v])=>[k,v.etiqueta])));
export const esCampoFormatoImplante=key=>Object.hasOwn(CAMPOS_FORMATO_IMPLANTE,key);

export function valorFormatoImplanteValido(key,v){
 const tipo=CAMPOS_FORMATO_IMPLANTE[key]?.tipo;
 if(tipo==='guia')return GUIAS_COLOR.includes(v);
 if(tipo==='texto'){const n=longitudTexto(v);return typeof v==='string'&&n>=1&&n<=LIMITE_TEXTO_FORMATO_IMPLANTE;}
 if(tipo==='mm')return typeof v==='string'&&PATRON_MM.test(v);
 if(tipo==='angulo')return ANGULACIONES_PILAR.includes(v);
 if(tipo==='si_no')return typeof v==='boolean';
 return false;
}
// Texto para leer o imprimir; null si el valor no es de este formato.
export function textoFormatoImplante(key,v){
 const tipo=CAMPOS_FORMATO_IMPLANTE[key]?.tipo;
 if(!tipo||v==null)return null;
 if(tipo==='si_no')return v===true?'Sí':v===false?'No':null;
 if(tipo==='angulo')return `${v}°`;
 if(tipo==='mm')return `${v} mm`;
 return String(v);
}
