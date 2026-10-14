// R138-140: solo la prueba elegida cambia, sin dependencia de otros pasos.
import {longitudTexto} from './captura-textos.mjs';
export function siguienteEventoPrueba({state='creada',revision='0',attempt=1},{kind,expected_revision,note}){
 if(revision!==expected_revision)return {error:'REVISION_CAMBIO'};
 if(['requiere_ajuste','cancelada'].includes(kind)&&(!note||!note.trim()||longitudTexto(note)>500))return {error:'MOTIVO_REQUERIDO'};
 const valid=kind==='enviada'&&['creada','requiere_ajuste'].includes(state)||kind==='de_regreso'&&state==='enviada'||['aprobada','requiere_ajuste'].includes(kind)&&state==='enviada'||kind==='cancelada'&&!['aprobada','cancelada','cerrada_por_cancelacion'].includes(state);
 if(!valid)return {error:'TRANSICION_INVALIDA'};
 return {revision:String(BigInt(revision)+1n),attempt:kind==='enviada'&&state==='requiere_ajuste'?attempt+1:attempt,state:kind};
}
