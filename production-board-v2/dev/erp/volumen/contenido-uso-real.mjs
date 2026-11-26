// Validación de contenido de la prueba de uso real (David, 2026-11-19, punto 6). Una respuesta 2xx con contenido mal cuenta
// como error del sistema (meta), pero una respuesta correcta y no instantánea no: la frescura permitida y las escrituras
// simultáneas se toleran.
// · Forma: en cada respuesta 2xx, en el generador y sin tocar la base; campos obligatorios, listas, páginas de ≤ 50 y
//   coherencia interna (p. ej., kpis.ups = total). La copia tiene datos: las listas principales no pueden venir vacías.
// · Contraste con la base: uno por minuto, de solo lectura y fuera de las rutas medidas, alternando las dos marcas de
//   órdenes: counts.all de la página del corte (exacta a su `corte`) y counts.all del resumen de órdenes (foto con hasta
//   60 s de atraso, exacta a su `calculado_en`). La consulta cuenta las órdenes «a la hora de la foto» (enviadas hasta
//   esa hora y no salidas de la ventana de 60 días a esa hora), así que el atraso permitido no cuenta como diferencia.
//   Solo tolera las capturas lanzadas en los 60 s anteriores a la foto o en vuelo: pudieron confirmarse justo después.
export const DIAS_VENTANA_ORDENES=60;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const num=x=>typeof x==='number'&&Number.isFinite(x);
const fecha=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const corte=b=>[!(typeof b?.consulta_id==='string')&&'consulta_id',!fecha(b?.corte)&&'corte',!fecha(b?.expires_at)&&'expires_at'];
const pagina=b=>[...corte(b),!Array.isArray(b?.items)&&'items',Array.isArray(b?.items)&&b.items.length>50&&'items > 50',
  !num(b?.total)&&'total',num(b?.total)&&Array.isArray(b?.items)&&b.items.length>b.total&&'items > total'];
const FORMAS={
  '/api/v1/produccion/resumen':b=>[!fecha(b?.calculado_en)&&'calculado_en',!obj(b?.model)&&'model',!Array.isArray(b?.model?.stations)&&'model.stations',
    !Array.isArray(b?.model?.kpis)&&'model.kpis',b?.hayOrdenes!==true&&'hayOrdenes (la copia tiene órdenes)'],
  '/api/v1/produccion/tablero/consultas':corte,
  '/api/v1/produccion/tablero':b=>[...pagina(b),num(b?.total)&&b.total===0&&'total 0 (la copia tiene unidades)'],
  '/api/v1/tablero/ordenes/consultas':corte,
  '/api/v1/tablero/ordenes':b=>[...pagina(b),!num(b?.counts?.all)&&'counts.all',num(b?.counts?.all)&&b.counts.all===0&&'counts.all 0 (la copia tiene órdenes)',
    num(b?.counts?.all)&&num(b?.total)&&b.total>b.counts.all&&'total > counts.all'],
  '/api/v1/inteligencia/salud':b=>[!fecha(b?.calculado_en)&&'calculado_en',!Array.isArray(b?.kpis)&&'kpis'],
  '/api/v1/inventario/diferencias':b=>[!Array.isArray(b?.items)&&'items',!obj(b?.counts)&&'counts'],
  '/api/v1/finanzas/rentabilidad/ordenes':b=>[!fecha(b?.calculado_en)&&'calculado_en',!Array.isArray(b?.items)&&'items',!obj(b?.totales)&&'totales'],
  '/api/v1/inventario/consumo-up/lista/consultas':corte,
  '/api/v1/inventario/consumo-up/lista':b=>[...pagina(b),!obj(b?.kpis)&&'kpis',num(b?.kpis?.ups)&&num(b?.total)&&b.kpis.ups!==b.total&&'kpis.ups ≠ total'],
  '/api/v1/tablero/ordenes/resumen':b=>[!fecha(b?.calculado_en)&&'calculado_en',!num(b?.counts?.all)&&'counts.all',
    num(b?.counts?.all)&&b.counts.all===0&&'counts.all 0 (la copia tiene órdenes)'],
  '/api/v1/avisos':b=>[!Array.isArray(b?.items)&&'items',Array.isArray(b?.items)&&b.items.length>50&&'items > 50',b?.counts?.total===undefined&&'counts.total'],
};
// Devuelve la lista de problemas de forma (vacía si está bien). Solo respuestas 2xx; rutas sin oráculo: sin problemas.
export function validarForma(ruta,status,body){
  if(!(status>=200&&status<300))return [];
  const f=FORMAS[ruta.split('?')[0]];if(!f)return [];
  if(!obj(body))return ['cuerpo no es un objeto JSON'];
  return f(body).filter(Boolean);
}
export const rutasConForma=()=>Object.keys(FORMAS);
// Órdenes del conjunto operativo a la hora `asof` (ISO): enviadas hasta esa hora y, si ya salieron, salidas dentro de la
// ventana anterior a esa hora. Solo lectura, en una transacción READ ONLY propia.
export const SQL_ORDENES_A_LA_HORA=`SELECT count(*)::int AS n FROM order_admin a JOIN orders o ON (o.laboratory_id,o.id)=(a.laboratory_id,a.order_id)
  WHERE a.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND o.submitted_at<=$2::timestamptz AND (
    (coalesce(a.delivered_at,a.cancelled_at) IS NULL OR coalesce(a.delivered_at,a.cancelled_at)>$2::timestamptz)
    OR coalesce(a.delivered_at,a.cancelled_at)>$2::timestamptz-make_interval(days=>$3))`;
// Capturas que pudieron confirmarse alrededor de la foto: lanzadas entre 60 s antes y 5 s después, o aún en vuelo a esa hora.
export function toleranciaCapturas({asofEpoch,inicioEpoch,resultados=[],lanzadas=[]}){
  const desde=asofEpoch-60_000,hasta=asofEpoch+5_000;
  const terminadas=new Set(resultados.filter(r=>r.clase==='captura').map(r=>r.offset_ms));
  return lanzadas.filter(t=>t.clase==='captura').filter(t=>{const lanz=inicioEpoch+t.offset_ms;
    return lanz>=desde&&lanz<=hasta||lanz<desde&&!terminadas.has(t.offset_ms);}).length;
}
export function evaluarContraste({api,base,tolerancia}){
  const diferencia=base-api;
  // Simétrica: una captura confirmada entre el inicio de la transacción del corte y su foto puede quedar de cualquier lado.
  return {api,base,diferencia,tolerancia,ok:Math.abs(diferencia)<=tolerancia};
}
