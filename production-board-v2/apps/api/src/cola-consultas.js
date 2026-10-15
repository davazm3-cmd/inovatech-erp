// Serializar en la aplicación: node-postgres no debe recibir otra query mientras
// ejecuta la anterior. Cada rechazo se conserva para su llamador; la cola sigue
// para drenar las lecturas pendientes antes de ROLLBACK/release.
export function crearColaConsultas(client) {
 let fin=Promise.resolve();
 return {
  query(...args){
   const resultado=fin.then(()=>client.query(...args));
   fin=resultado.then(()=>{},()=>{});
   return resultado;
  },
  queryMeasured(sql,params,onTiming){
   const encolada=process.hrtime.bigint();
   const resultado=fin.then(async()=>{
    const iniciada=process.hrtime.bigint();
    try{return await client.query(sql,params);}
    finally {
     const terminada=process.hrtime.bigint();
     try{onTiming({queue_wait_ms:Math.round(Number(iniciada-encolada)/1e3)/1e3,
      client_roundtrip_ms:Math.round(Number(terminada-iniciada)/1e3)/1e3});}
     catch{/* Una sonda no altera ni el resultado ni el drenaje de la cola. */}
    }
   });
   fin=resultado.then(()=>{},()=>{});
   return resultado;
  },
 };
}
