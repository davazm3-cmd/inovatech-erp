// Serializar en la aplicación: node-postgres no debe recibir otra query mientras
// ejecuta la anterior. Cada rechazo se conserva para su llamador; la cola sigue
// para drenar las lecturas pendientes antes de ROLLBACK/release.
export function crearColaConsultas(client) {
 let fin=Promise.resolve();
 return {query(...args){
  const resultado=fin.then(()=>client.query(...args));
  fin=resultado.then(()=>{},()=>{});
  return resultado;
 }};
}
