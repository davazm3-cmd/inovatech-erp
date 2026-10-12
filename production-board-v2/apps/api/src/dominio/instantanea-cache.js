// PostgreSQL 18: pg_snapshot es xmin:xmax:xip (xid8 de transacciones principales).
// https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-TXID-SNAPSHOT
// No consulta commit status: como pg_visible_in_snapshot, "visible" significa
// completada, pudiendo estar abortada. SQL comprueba las marcas de commits tardíos.
const MAX_XID=(1n<<64n)-1n,MAX_TEXT=65536;
const FALLBACK=Object.freeze({incluye:null,necesitaConsulta:true});
function xid(text){
 if(typeof text!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(text))return null;
 const value=BigInt(text);return value<=MAX_XID?value:null;
}
function snapshot(text){
 if(typeof text!=='string'||text.length>MAX_TEXT)return null;
 const parts=text.split(':');if(parts.length!==3)return null;
 const xmin=xid(parts[0]),xmax=xid(parts[1]);
 if(xmin===null||xmax===null||xmin>xmax)return null;
 const active=[],set=new Set();let previous=null;
 for(const token of parts[2]===''?[]:parts[2].split(',')){
  const value=xid(token);
  if(value===null||value<xmin||value>=xmax||previous!==null&&value<=previous)return null;
  active.push(value);set.add(value);previous=value;
 }
 return {xmin,xmax,active,set};
}
const visible=(value,s)=>value<s.xmin||value<s.xmax&&!s.set.has(value);

// Solo para una entrada cuya clave YA incluye la misma base, instancia,
// catálogo, dependencias y horizonte health_changes, con cobertura completa.
// El productor no puede mutar datos de negocio después de leer ese horizonte.
// null en incluye obliga al llamador a usar su comprobación SQL canónica.
export function evaluarInstantaneasCache({actual,anterior,ultimaActual,ultimaAnterior}){
 const current=snapshot(actual),entry=snapshot(anterior);
 if(!current||!entry)return FALLBACK;
 // NULL explícito es el resultado de max/SELECT vacío. Una propiedad ausente
 // no demuestra ausencia de marcas: conservar entonces el control SQL completo.
 if(ultimaActual===undefined||ultimaAnterior===undefined)return FALLBACK;
 const a=ultimaActual===null?null:xid(ultimaActual);
 const b=ultimaAnterior===null?null:xid(ultimaAnterior);
 if(ultimaActual!==null&&a===null||ultimaAnterior!==null&&b===null||a!==b)return FALLBACK;
 if(a===null){
  // Sin marcas visibles de esta instancia no hay ningún commit de negocio
  // que comprobar. La inclusión sigue siendo la conservadora SQL original.
  const incluye=current.xmax>=entry.xmax&&!current.active.some(x=>x<entry.xmax&&visible(x,entry));
  return {incluye,necesitaConsulta:false};
 }
 // La primera rama de EXISTS (xid >= entry.xmax) es imposible si el mismo
 // máximo visible M es menor que entry.xmax. No aceptar una prueba incoherente.
 if(a>=entry.xmax||!visible(a,entry))return FALLBACK;
 const incluye=a<current.xmax&&!current.active.some(x=>x<=a&&visible(x,entry));
 if(!incluye)return {incluye:false,necesitaConsulta:false};
 // Un xid que era activo puede terminar sin tocar datos de este laboratorio,
 // o abortar. Solo SQL puede distinguirlo; no reemplazarlo por TTL ni suponer
 // que completada equivale a una marca health_changes.
 const necesitaConsulta=entry.active.some(x=>x<=a&&visible(x,current));
 return {incluye:true,necesitaConsulta};
}
