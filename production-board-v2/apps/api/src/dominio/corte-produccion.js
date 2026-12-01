// Representación privada del corte: rutas y nombres de campos se guardan una sola vez.
// El diccionario pertenece a la misma instantánea y autorización que sus filas.
export function compactarCorteProduccion(items,summary,{proyectarOrden=false}={}){
 const dictionary=[],refs=new Map(),columns=[],schemas=new Map(),values=[],valueRefs=new Map();
 let previousKeys=null,previousSchema=null;
 const fields=['calidad','destajo','ruta'];
 const compartir=(key,value)=>{
  if(!fields.includes(key) || value===null)return value;
  const encoded=JSON.stringify(value);let ref=valueRefs.get(encoded);
  if(ref===undefined){ref=values.length;valueRefs.set(encoded,ref);values.push(value);}
  return ref;
 };
 const rows=items.map(item=>{
  const shared=Array.isArray(item.nodes),keys=Object.keys(item).filter(k=>(k!=='nodes'||!shared) && item[k]!==undefined);
  let schema;
  if(previousKeys&&keys.length===previousKeys.length&&keys.every((k,i)=>k===previousKeys[i]))schema=previousSchema;
  else{const key=JSON.stringify(keys);schema=schemas.get(key);
   if(schema===undefined){schema=columns.length;schemas.set(key,schema);columns.push(keys);}
   previousKeys=keys;previousSchema=schema;
  }
  const row={__schema:schema,__values:keys.map(k=>{
   const value=k==='order'&&proyectarOrden ? item.order ? {id:item.order.id,code:item.order.code,patient:item.order.patient,
    doctor:item.order.doctor,customerName:item.order.customerName,clinicaId:item.order.clinicaId,independiente:item.order.independiente,today:item.order.today}:null : item[k];
   return compartir(k,value);
  })};
  if(shared){let ref=refs.get(item.nodes);
   if(ref===undefined){ref=dictionary.length;refs.set(item.nodes,ref);dictionary.push(item.nodes);}
   row.__nodes_ref=ref;
  }
  return row;
 });
 return {items:rows,summary:{...summary,__production_nodes:dictionary,__production_columns:columns,
  __production_values:values,__production_value_fields:fields}};
}

export function expandirCorteProduccion(result){
 const {__production_nodes:dictionary,__production_columns:columns,__production_values:values,__production_value_fields:fields,...page}=result;
 if(!dictionary)return page; // Cortes de la revisión anterior, todavía vigentes.
 return {...page,items:page.items.map(({__nodes_ref:ref,...stored})=>{
  const item=columns ? Object.fromEntries(columns[stored.__schema].map((key,i)=>{
   const value=stored.__values[i];return [key,values && fields.includes(key) && value!==null ? values[value] : value];
  })) : stored;
  return ref===undefined ? item : {...item,nodes:dictionary[ref]};
 })};
}
