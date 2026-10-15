// Puerta independiente del arnés local. Los p95 usan nearest rank, igual que la aceptación local.
import {MEMORIA_API_MAX_BYTES} from './memoria-api.mjs';
export const RUTAS_RAILWAY = Object.freeze([
  {path:'/api/v1/produccion/resumen',budget:2000},
  {path:'/api/v1/produccion/tablero/consultas',budget:2000,create:true,page:'/api/v1/produccion/tablero'},
  {path:'/api/v1/produccion/tablero',budget:2000},
  {path:'/api/v1/tablero/ordenes/consultas',budget:600,create:true,page:'/api/v1/tablero/ordenes'},
  {path:'/api/v1/tablero/ordenes',budget:2000},
  {path:'/api/v1/inteligencia/salud',budget:2000},
  {path:'/api/v1/inventario/diferencias',budget:4000},
  {path:'/api/v1/finanzas/rentabilidad/ordenes',budget:1500},
  {path:'/api/v1/inventario/consumo-up/lista/consultas',budget:1000,create:true,page:'/api/v1/inventario/consumo-up/lista'},
  {path:'/api/v1/inventario/consumo-up/lista',budget:2000},
]);
const cubreCincoMinutos = samples => [0,1,2,3,4].every(minuto=>samples.some(s=>
  Number.isFinite(s.offset_ms)&&s.offset_ms>=minuto*60_000&&s.offset_ms<(minuto+1)*60_000));
export function percentil95(values) {
  if(!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.ceil(sorted.length*.95)-1];
}
export function evaluarRailwayCincoMinutos(report) {
  const failures=[];
  if(report?.protocolo?.duracion_s!==300||report?.protocolo?.actores!==20||
    report?.protocolo?.pausa_ms!==60_000||report?.protocolo?.https!==true||
    report?.protocolo?.db!=='innovatech_erp_railway_perf_p7'||
    report?.protocolo?.marca_db!=='entorno-prueba'||report?.protocolo?.laboratorio_sintetico!==true||
    report?.protocolo?.identidad_produccion!==true||
    report?.protocolo?.railway_scope_validado!==true) failures.push('Protocolo Railway inválido');
  if(!/^[0-9a-f]{40}$/.test(report?.despliegue?.source_sha??'')||
    !/^[0-9a-f]{64}$/.test(report?.despliegue?.artifact_sha256??'')||
    report?.despliegue?.status!=='SUCCESS'||!report?.despliegue?.id||
    !report?.despliegue?.instance_id) failures.push('Artefacto o despliegue sin identidad exacta');
  if(!Number.isInteger(report?.volumen?.ordenes)||report.volumen.ordenes<26_000||
    !Number.isInteger(report?.volumen?.trabajos)||report.volumen.trabajos<report.volumen.ordenes||
    !Number.isInteger(report?.volumen?.ups)||report.volumen.ups<1||
    !Number.isInteger(report?.volumen?.eventos_up)||report.volumen.eventos_up<1||
    !Number.isInteger(report?.volumen?.movimientos)||report.volumen.movimientos<1||
    !report.volumen.primera_orden||!report.volumen.ultima_orden||
    report.volumen.almacenamiento?.mount!=='/var/lib/postgresql/data'||
    !Number.isSafeInteger(report.volumen.almacenamiento?.available_bytes)||
    report.volumen.almacenamiento.available_bytes<256*1024*1024)
    failures.push('Volumen anual sintético sin sonda completa');
  if(!Array.isArray(report?.sesiones)||report.sesiones.length!==20||
    new Set(report.sesiones.map(s=>s.user_id)).size!==20||
    report.sesiones.some(s=>s.segundo_factor!==true)||
    ['admin','coordinador','direccion','calidad','tecnico'].some(p=>
      report.sesiones.filter(s=>s.perfil===p).length!==4))
    failures.push('Faltan 20 identidades y sesiones sintéticas distintas en cinco perfiles');
  for(const ruta of RUTAS_RAILWAY) {
    const samples=report?.muestras?.filter(s=>s.ruta===ruta.path)??[];
    if(!samples.length) {failures.push(`Sin muestras: ${ruta.path}`);continue;}
    if(samples.some(s=>s.status!==(ruta.create?201:200)||s.error||!Number.isFinite(s.ms)||s.ms<0))
      failures.push(`Error HTTP: ${ruta.path}`);
    if(RUTAS_RAILWAY.some(r=>r.page===ruta.path)&&samples.some(s=>
      !Number.isInteger(s.items)||s.items<0||s.items>50))
      failures.push(`Página inválida: ${ruta.path}`);
    const p95=percentil95(samples.map(s=>s.ms));
    if(!Number.isFinite(p95)||p95>ruta.budget) failures.push(`p95 fuera de SLA: ${ruta.path}`);
    const first=samples.filter(s=>s.slot===0);
    if(!first.length) failures.push(`Sin primera lectura: ${ruta.path}`);
    else if(percentil95(first.map(s=>s.ms))>ruta.budget)
      failures.push(`Primera lectura fuera de SLA: ${ruta.path}`);
  }
  if(!Array.isArray(report?.sondeos_db)||!cubreCincoMinutos(report.sondeos_db)||
    report.sondeos_db.some(s=>['conexiones','activas','idle_en_transaccion','esperando_bloqueo']
      .some(k=>!Number.isInteger(s[k])||s[k]<0))) failures.push('Sondeos PostgreSQL incompletos');
  if(!Array.isArray(report?.rss_api)||!cubreCincoMinutos(report.rss_api)||
    report.rss_api.some(s=>!Number.isInteger(s.rss_bytes)||s.rss_bytes<=0||
      s.service_id!==report?.protocolo?.service_id||
      s.instance_id!==report?.despliegue?.instance_id))
    failures.push('RSS API sin medición completa');
  else if(Math.max(...report.rss_api.map(s=>s.rss_bytes))>MEMORIA_API_MAX_BYTES)
    failures.push('RSS API >1,25 GiB');
  if(!Array.isArray(report?.escrituras)||!report.escrituras.some(s=>
    s.captura===201&&s.correccion===200&&s.cancelacion===200&&s.visible===true))
    failures.push('Sin ciclo captura/corrección/cancelación visible');
  if(report?.errores_medicion?.length) failures.push('Errores de medición');
  return failures;
}
