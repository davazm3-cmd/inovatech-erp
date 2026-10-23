import {deflateRaw,deflateRawSync,inflateRawSync} from 'node:zlib';

// Esquemas privados del corte: evitan repetir nombres de columnas por orden y trabajo.
export function compactarCorteOrdenes(items,summary){
  const columns=[],schemas=new Map(),values=[],references=new Map();
  const shared=['name','category','catalog_item_id','unit','line_code','dentist_id','dentist_name','customer_id',
    'customer_name','customer_kind','site_id','site_code','site_name','priority','review_status','incorporation_status',
    'estado_general','materials_status','payment_status','submitted_day','requested_due_date','committed_due_date','due_date'];
  const sharedFields=new Set(shared);
  const share=value=>{
    if(value===null)return null;
    let ref=references.get(value);
    // Acotar el metadato de cada página, sin limitar filas ni valores únicos:
    // los nombres que exceden el diccionario siguen íntegros en su propia fila.
    if(ref===undefined){if(values.length>=512)return value;ref=values.length;references.set(value,ref);values.push(value);}
    return ref;
  };
  const encode=item=>{
    const keys=Object.keys(item).filter(k=>item[k]!==undefined),key=JSON.stringify(keys);
    let schema=schemas.get(key);
    if(schema===undefined){schema=columns.length;columns.push(keys);schemas.set(key,schema);}
    return [schema,...keys.map(k=>k==='works'?item[k].map(encode):k==='economy'?encode(item[k]):sharedFields.has(k)?share(item[k]):item[k])];
  };
  return {items:items.map(encode),summary:{...summary,__orders_columns:columns,__orders_values:values,__orders_shared:shared}};
}

const MAX_BLOCK_BYTES=8*1024*1024;
export function compactarBloqueOrdenes(items){
  const text=JSON.stringify(items);
  // Una fila excepcionalmente grande conserva su contenido íntegro en JSON.
  if(Buffer.byteLength(text)>MAX_BLOCK_BYTES)return {__items:items};
  const compressed=deflateRawSync(text,{level:1}).toString('base64');
  return compressed.length<Buffer.byteLength(text)?{__deflate:compressed}:{__items:items};
}
// Producción prepara como máximo un bloque por petición a la vez. La compresión
// usa el pool acotado de Node y deja libre el event loop para otras sesiones.
export async function compactarBloqueOrdenesAsync(items){
  const text=JSON.stringify(items);
  if(Buffer.byteLength(text)>MAX_BLOCK_BYTES)return {__items:items};
  const bytes=await new Promise((resolve,reject)=>deflateRaw(text,{level:1},(e,result)=>e?reject(e):resolve(result)));
  const compressed=bytes.toString('base64');
  return compressed.length<Buffer.byteLength(text)?{__deflate:compressed}:{__items:items};
}
export function expandirBloqueOrdenes(payload){
  if(Array.isArray(payload.__items))return payload.__items;
  return JSON.parse(inflateRawSync(Buffer.from(payload.__deflate,'base64'),{maxOutputLength:MAX_BLOCK_BYTES}).toString());
}
export function expandirCorteOrdenes(result){
  const {__orders_columns:columns,__orders_values:values,__orders_shared:shared,...page}=result;
  if(!columns)return page;
  const sharedFields=new Set(shared);
  const decode=row=>Object.fromEntries(columns[Array.isArray(row)?row[0]:row.s].map((key,i)=>{
    const value=Array.isArray(row)?row[i+1]:row.v[i];
    return [key,key==='works'?value.map(decode):key==='economy' && values?decode(value):sharedFields.has(key) && typeof value==='number'?values[value]:value];
  }));
  return {...page,items:page.items.map(decode)};
}
