// R138-140: solo la prueba elegida cambia, sin dependencia de otros pasos.
import {longitudTexto} from './captura-textos.mjs';
export function siguienteEventoPrueba({state='creada',revision='0',attempt=1},{kind,expected_revision,note}){
 if(revision!==expected_revision)return {error:'REVISION_CAMBIO'};
 if(['requiere_ajuste','cancelada'].includes(kind)&&(!note||!note.trim()||longitudTexto(note)>500))return {error:'MOTIVO_REQUERIDO'};
 const valid=kind==='enviada'&&['creada','requiere_ajuste'].includes(state)||kind==='de_regreso'&&state==='enviada'||['aprobada','requiere_ajuste'].includes(kind)&&state==='enviada'||kind==='cancelada'&&!['aprobada','cancelada','cerrada_por_cancelacion'].includes(state);
 if(!valid)return {error:'TRANSICION_INVALIDA'};
 return {revision:String(BigInt(revision)+1n),attempt:kind==='enviada'&&state==='requiere_ajuste'?attempt+1:attempt,state:kind};
}

// CA-139 / R-139 (H-85): con los eventos se mide aparte el tiempo con el dentista y el tiempo en el laboratorio, por intento.
// Pura y sin tabla nueva. La SPEC no fija unidad ni formato: se devuelven segundos enteros y las fechas tal como llegan.
// Quién tiene la prueba: nace en el laboratorio; `enviada` la pasa al dentista; `de_regreso` y `requiere_ajuste` la devuelven
// al laboratorio; `aprobada`, `cancelada` y `cerrada_por_cancelacion` la cierran. Cada tramo cuenta para el intento del
// evento que lo abre (la creación, intento 1). Un tramo sin cerrar queda `abierto` y suma solo si se da `ahora`.
const TITULAR={enviada:'dentista',de_regreso:'laboratorio',requiere_ajuste:'laboratorio'};
const ms=v=>v instanceof Date?v.getTime():Date.parse(v);
export function tiemposPrueba({creada,events=[]},{ahora=null}={}){
 const puntos=[{holder:'laboratorio',attempt:1,at:creada},...events.map(e=>({holder:TITULAR[e.kind]??null,attempt:e.attempt,at:e.at}))];
 const intentos=new Map(),totales={con_dentista_segundos:0,en_laboratorio_segundos:0};
 puntos.forEach((p,i)=>{
  if(!p.holder)return;
  const sig=puntos[i+1],hasta=sig?.at??null,abierto=!sig,fin=hasta??ahora;
  const segundos=fin==null?null:Math.max(0,Math.floor((ms(fin)-ms(p.at))/1000));
  const row=intentos.get(p.attempt)??{attempt:p.attempt,con_dentista:{segundos:0,tramos:[]},en_laboratorio:{segundos:0,tramos:[]}};
  const lado=p.holder==='dentista'?row.con_dentista:row.en_laboratorio;
  lado.tramos.push({desde:p.at,hasta,abierto,segundos});
  if(segundos!=null){lado.segundos+=segundos;totales[p.holder==='dentista'?'con_dentista_segundos':'en_laboratorio_segundos']+=segundos;}
  intentos.set(p.attempt,row);
 });
 return {intentos:[...intentos.values()].sort((a,b)=>a.attempt-b.attempt),...totales};
}

// (decisión de David, 2026-10-21 · decisión 27) Rótulo de la pantalla: «Con el dentista: 3 días · En el laboratorio: 2 días».
// Días completos (86 400 s, hacia abajo); singular «1 día». La API sigue entregando segundos.
const dias = segundos => { const n = Math.floor(Math.max(0, Number(segundos) || 0) / 86400); return `${n} ${n === 1 ? 'día' : 'días'}`; };
export const rotuloTiemposPrueba = ({con_dentista_segundos = 0, en_laboratorio_segundos = 0} = {}) =>
  `Con el dentista: ${dias(con_dentista_segundos)} · En el laboratorio: ${dias(en_laboratorio_segundos)}`;
