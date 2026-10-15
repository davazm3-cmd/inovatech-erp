// Memoria de la API en las puertas (D-A3 a, decisión de David del 2026-10-15): se acredita con VmHWM del proceso en un
// contenedor Linux (--api-contenedor) o con VmRSS de Linux en Railway, con umbral de 1,25 GiB (tope del host ≥ 1,5 GiB).
// La sonda RSS de macOS no cuenta la memoria comprimida y no acredita memoria (ERP-P7-D-A3-INFORME.md).
export const MEMORIA_API_MAX_BYTES=1.25*1024**3;
const numero=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
export function fallosMemoriaApi(api,prefijo=''){
  const hwm=api?.linux?.vmhwm_bytes;
  if(!numero(hwm))return [`${prefijo}Memoria API sin VmHWM de Linux (la sonda RSS del Mac no acredita memoria)`];
  return hwm>MEMORIA_API_MAX_BYTES?[`${prefijo}VmHWM API >1,25 GiB`]:[];
}
