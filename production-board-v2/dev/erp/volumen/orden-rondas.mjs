// Solo el protocolo de primera ronda cambia; no altera perfiles ni recursos.
export function ordenarRecursosRonda(recursos,ronda,primeroCorte=false){
  if(ronda!==0||!primeroCorte)return recursos;
  const path='/api/v1/produccion/tablero/consultas';
  return [...recursos.filter(r=>r.path===path),...recursos.filter(r=>r.path!==path)];
}
