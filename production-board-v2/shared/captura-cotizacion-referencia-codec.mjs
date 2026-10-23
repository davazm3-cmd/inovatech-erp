import {createHash} from 'node:crypto';
function canonical(value){
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
export const hashCanonical=value=>createHash('sha256').update(canonical(JSON.parse(JSON.stringify(value)))).digest('hex');
// Generated work UUIDs change between the rolled-back preview and real edit.
// Client work keys supplied in the validated clinical DTO are the stable seam.
export function snapshotFinancieroCotizacion({built,quote,mapping}){
 const ids=new Map(mapping.map(m=>[m.work_id,m.client_work_key]));
 if(ids.size!==mapping.length||new Set(mapping.map(m=>m.client_work_key)).size!==mapping.length||built.input.trabajos.some(w=>!ids.has(w.id)))throw new TypeError('Missing or ambiguous server work mapping');
 const normalize=value=>{
  if(typeof value==='string')return ids.get(value)??value;
  if(Array.isArray(value))return value.map(normalize);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,normalize(v)]));
  return value;
 };
 return JSON.parse(JSON.stringify(normalize({input:built.input,commercial_revision:built.commercialRevision,quote})));
}
export function diferenciasCotizacionVista(previous,current){
 const old=new Map(previous.quote.trabajos.flatMap(w=>w.lineas.map(l=>[l.id,l]))),differences=[];
 for(const work of current.quote.trabajos)for(const line of work.lineas){
  const prior=old.get(line.id);if(!prior||hashCanonical(prior)!==hashCanonical(line))differences.push({linea_id:line.id,anterior:prior??null,actual:line});old.delete(line.id);
 }
 for(const line of old.values())differences.push({linea_id:line.id,anterior:line,actual:null});
 return {lineas:differences,total_anterior:previous.quote.total,total_actual:current.quote.total,pendientes:current.quote.pendientes};
}
