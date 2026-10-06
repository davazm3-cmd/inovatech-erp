// Validación estricta del snapshot de demanda, de las resoluciones autorizadas y construcción de
// la demanda efectiva. Sin acceso a base de datos, sin Number/parseFloat sobre cantidades: las
// magnitudes se validan como texto y la igualdad final la decide PostgreSQL en numeric(14,4).
export const CRITICAL_CATEGORIES=new Set(['fija','removible','implante']);
export const CATEGORIES=new Set(['fija','removible','implante','ortodoncia','guardas','servicios']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Máximo diez enteros y cuatro decimales (numeric(14,4)); sin signo, exponente ni ceros a la
// izquierda salvo el "0" de "0.5"; el exceso de precisión se rechaza, nunca se redondea.
export const QUANTITY=/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/;

export class DemandError extends Error {
 constructor(code,detail) {super(`${code}: ${detail}`);this.code=code;this.detail=detail;}
}
const fail=(code,detail)=>{throw new DemandError(code,detail);};

export function validateQuantity(value,where) {
 if(typeof value!=='string'||!QUANTITY.test(value)) fail('RESOLUCION_INCONSISTENTE',`cantidad inválida "${value}" (${where}); formato: hasta 10 enteros y 4 decimales, sin exponente ni signo`);
 if(!/[1-9]/.test(value)) fail('RESOLUCION_INCONSISTENTE',`cantidad no positiva "${value}" (${where})`);
 return value;
}
const onlyKeys=(obj,allowed,code,where)=>{
 if(!obj||typeof obj!=='object'||Array.isArray(obj)) fail(code,`${where} debe ser un objeto`);
 const extra=Object.keys(obj).filter(k=>!allowed.includes(k));
 if(extra.length) fail(code,`${where} contiene campos no admitidos: ${extra.join(', ')}`);
};

// Snapshot congelado del evento orden_enviada (schema 2). Devuelve la demanda normalizada.
export function validateSnapshot(content) {
 const code='SNAPSHOT_INCONSISTENTE';
 if(!content||typeof content!=='object') fail(code,'contenido ausente');
 if(typeof content.warehouse_id!=='string'||!UUID.test(content.warehouse_id)) fail(code,'warehouse_id ausente o inválido en el evento');
 if(!Array.isArray(content.work_ids)||!Array.isArray(content.demand)) fail(code,'work_ids o demand ausentes');
 const ids=new Set();
 for(const id of content.work_ids) {if(typeof id!=='string'||!UUID.test(id)) fail(code,`work_id inválido en work_ids: ${id}`);if(ids.has(id)) fail(code,`work_id repetido en work_ids: ${id}`);ids.add(id);}
 const seen=new Set();
 const demand=content.demand.map(w=>{
  if(!w||typeof w!=='object'||typeof w.work_id!=='string'||!UUID.test(w.work_id)) fail(code,'trabajo sin work_id válido en demand');
  if(seen.has(w.work_id)) fail(code,`trabajo repetido en demand: ${w.work_id}`);
  seen.add(w.work_id);
  if(!ids.has(w.work_id)) fail(code,`trabajo ${w.work_id} en demand pero no en work_ids`);
  if(!CATEGORIES.has(w.category)) fail(code,`categoría no admitida "${w.category}" en trabajo ${w.work_id}`);
  if(!Array.isArray(w.lines)) fail(code,`lines ausente en trabajo ${w.work_id}`);
  const skus=new Set();
  const lines=w.lines.map(l=>{
   // Mismo contrato que validate_demand_line(strict=false) en SQL: solo las claves del evento schema 2.
   onlyKeys(l,['sku_id','sku_code','quantity','unit','per_unit','route_node'],code,`línea del trabajo ${w.work_id}`);
   if(typeof l.sku_id!=='string'||!UUID.test(l.sku_id)) fail(code,`sku_id inválido en trabajo ${w.work_id}`);
   if(skus.has(l.sku_id)) fail(code,`SKU ${l.sku_id} repetido en trabajo ${w.work_id}`);
   skus.add(l.sku_id);
   if(typeof l.unit!=='string'||!l.unit.trim()) fail(code,`unidad ausente en trabajo ${w.work_id} SKU ${l.sku_id}`);
   try {validateQuantity(l.quantity,`snapshot trabajo ${w.work_id} SKU ${l.sku_id}`);} catch(e) {fail(code,e.detail);}
   return {sku_id:l.sku_id,quantity:l.quantity,unit:l.unit};
  });
  return {work_id:w.work_id,category:w.category,lines};
 });
 if(seen.size!==ids.size) fail(code,`work_ids declara ${ids.size} trabajos y demand ${seen.size}`);
 return {warehouse_id:content.warehouse_id,work_ids:[...ids],demand};
}

// Resolución parcial por trabajo. La pertenencia y la categoría vienen del snapshot validado.
export function validateResolutionDemand(raw,snapshot) {
 const code='RESOLUCION_INCONSISTENTE';
 if(!Array.isArray(raw)||!raw.length) fail(code,'la demanda autorizada debe ser una lista no vacía');
 const byId=new Map(snapshot.demand.map(w=>[w.work_id,w]));
 const seen=new Set();
 const works=raw.map(w=>{
  onlyKeys(w,['work_id','lines'],code,'trabajo');
  if(typeof w.work_id!=='string'||!UUID.test(w.work_id)) fail(code,`work_id inválido ${w.work_id}`);
  if(seen.has(w.work_id)) fail(code,`work_id repetido ${w.work_id}`);
  seen.add(w.work_id);
  const snap=byId.get(w.work_id);
  if(!snap) fail(code,`trabajo ${w.work_id} ajeno al evento`);
  if(!Array.isArray(w.lines)) fail(code,`lines debe ser una lista (trabajo ${w.work_id})`);
  if(CRITICAL_CATEGORIES.has(snap.category)&&!w.lines.length) fail(code,`trabajo crítico ${w.work_id} (${snap.category}) quedaría sin líneas`);
  const skus=new Set();
  const lines=w.lines.map(l=>{
   onlyKeys(l,['sku_id','quantity','unit'],code,`línea del trabajo ${w.work_id}`);
   if(typeof l.sku_id!=='string'||!UUID.test(l.sku_id)) fail(code,`sku_id inválido ${l.sku_id} (trabajo ${w.work_id})`);
   if(skus.has(l.sku_id)) fail(code,`SKU ${l.sku_id} repetido en trabajo ${w.work_id}`);
   skus.add(l.sku_id);
   if(typeof l.unit!=='string'||!l.unit.trim()) fail(code,`unidad ausente (trabajo ${w.work_id}, SKU ${l.sku_id})`);
   validateQuantity(l.quantity,`trabajo ${w.work_id}, SKU ${l.sku_id}`);
   return {sku_id:l.sku_id,quantity:l.quantity,unit:l.unit};
  });
  return {work_id:w.work_id,lines};
 });
 return works;
}

// Demanda efectiva: todos los trabajos del snapshot; los incluidos en la resolución sustituyen
// sus líneas por completo; nada se añade ni se elimina. Un trabajo crítico sin líneas falla.
export function effectiveDemand(snapshot,resolution) {
 const replaced=new Map((resolution||[]).map(w=>[w.work_id,w.lines]));
 return snapshot.demand.map(w=>{
  const lines=replaced.has(w.work_id)?replaced.get(w.work_id):w.lines;
  if(CRITICAL_CATEGORIES.has(w.category)&&!lines.length) fail('DEMANDA_CRITICA_VACIA',`trabajo ${w.work_id} (${w.category}) sin demanda efectiva; requiere resolución autorizada`);
  return {work_id:w.work_id,category:w.category,replaced:replaced.has(w.work_id),lines};
 });
}

// Comprueba SKUs y unidades contra el catálogo de inventario (filas ya leídas de skus).
export function checkCatalog(demand,skus,code='RESOLUCION_INCONSISTENTE') {
 const units=new Map(skus.map(s=>[s.id,s.unit]));
 for(const w of demand) for(const l of w.lines) {
  if(!units.has(l.sku_id)) fail(code,`SKU ${l.sku_id} inexistente o inactivo (trabajo ${w.work_id})`);
  if(units.get(l.sku_id)!==l.unit) fail(code,`unidad "${l.unit}" incompatible con SKU ${l.sku_id} (${units.get(l.sku_id)})`);
 }
}
