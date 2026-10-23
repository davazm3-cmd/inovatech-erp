// R149: validar sin resolver DNS ni descargar; conservar exactamente el texto recibido.
import {longitudTexto} from './captura-textos.mjs';
const invisibles=/[\p{Cc}\p{Cf}\p{Z}\u034f\u115f\u1160\u17b4\u17b5\u3164\uffa0]/u;
export function errorEnlaceEscaneo(value){
 if(typeof value!=='string'||!value.length)return {status:422,code:'ENLACE_INVALIDO',message:'Escriba el enlace de escaneo.'};
 if(longitudTexto(value)>2048)return {status:400,code:'TEXTO_DEMASIADO_LARGO',message:`El enlace de escaneo admite hasta 2,048 caracteres; lleva ${longitudTexto(value)}.`};
 let decoded=value;try{decoded=decodeURIComponent(value);}catch{/* La forma se valida con URL; no se transforma la fuente. */}
 if(invisibles.test(value)||invisibles.test(decoded))return {status:422,code:'ENLACE_INVALIDO',message:'El enlace de escaneo no puede llevar espacios, caracteres de control ni invisibles.'};
 if(value.includes('\\')||decoded.includes('\\'))return {status:422,code:'ENLACE_INVALIDO',message:'El enlace de escaneo no puede llevar barras invertidas.'};
 const generic={status:422,code:'ENLACE_INVALIDO',message:'El enlace de escaneo debe empezar con https:// y no llevar usuario, contraseña ni puerto.'};
 // Examinar la autoridad ORIGINAL: WHATWG URL elimina :443 y otras diferencias al serializar.
 const authority=/^https:\/\/([^/?#]+)/i.exec(value)?.[1];if(!authority||authority.includes('@'))return generic;
 if(authority.startsWith('[')){if(!/^\[[0-9a-f:.]+\]$/i.test(authority))return generic;}else if(authority.includes(':'))return generic;
 try{const u=new URL(value);if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.port)return generic;}catch{return generic;}
 return null;
}
export const AVISO_REEMPLAZO_ESCANEO='La orden ya tiene un enlace de escaneo vigente. El nuevo lo reemplazará y el anterior quedará en el historial. Para conservar los dos, marque «Agregar como enlace adicional».';
export function elegirReemplazoEscaneo(current,{additional=false,replacesId=null}={}){
 if(additional&&replacesId)return {error:{status:422,code:'DATOS_INVALIDOS',message:'Agregar como adicional y reemplazar son opciones excluyentes.'}};
 if(replacesId&&!current.some(x=>x.id===replacesId))return {error:{status:409,code:'ENLACE_NO_VIGENTE',message:'El enlace que quiere reemplazar ya no está vigente. Revise los enlaces de la orden y vuelva a intentarlo.'}};
 if(additional||!current.length)return {replacesId:null};
 if(replacesId)return {replacesId};if(current.length===1)return {replacesId:current[0].id};
 return {error:{status:422,code:'ENLACE_REEMPLAZO_REQUERIDO',message:'Seleccione cuál de los enlaces vigentes quiere reemplazar o marque «Agregar como enlace adicional».'}};
}
