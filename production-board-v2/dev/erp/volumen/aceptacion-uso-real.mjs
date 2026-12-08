// Evaluador de la prueba de uso real (docs/ERP-P7-USO-REAL-PLAN.md). Separa la validez de la corrida (el arnés hizo lo
// previsto; meta del sprint 0) de la meta dura del sistema (sprint 1; regla fijada antes de medir). Lo que depende de la
// API (5xx, tiempos agotados, escrituras saturadas, lecturas que no terminan en su minuto) es del sistema; lo que
// depende del arnés (4xx, sin candidato, excepción del escritor, reloj atrasado) invalida la corrida.
import {ESCRITURAS_MAX_EN_VUELO,ESCRITURAS_POR_HORA,HORARIO_COPIA,factorHorario,horaLocal} from './uso-real.mjs';

export const VENTANA_MS=300_000;
export const LAG_ARNES_MAX_MS=100;
export const PROPORCION_MINIMA=0.9;
export const TOLERANCIA_RITMO=0.1;
const p95=xs=>xs.length?[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1]:null;
// David, 2026-11-19: todo p95 con menos de 20 muestras se marca «muestra insuficiente» en el informe (solo marca; no cambia
// la regla de aprobado escrita antes de correr).
export const MUESTRA_MINIMA=20;
function marcarMuestras(o){
  if(Array.isArray(o)){o.forEach(marcarMuestras);return o;}
  if(!o||typeof o!=='object')return o;
  if('p95_ms' in o){const n=Number.isFinite(o.n)?o.n:Number.isFinite(o.ok)?o.ok:null;if(n!==null)o.muestra_insuficiente=n<MUESTRA_MINIMA;}
  for(const v of Object.values(o))marcarMuestras(v);
  return o;}
const delSistema=status=>!status||status>=500;
const restar=(a,b)=>Object.fromEntries(Object.entries(a??{}).map(([k,v])=>[k,typeof v==='number'?v-(b?.[k]??0)
  :v&&typeof v==='object'&&!Array.isArray(v)?restar(v,b?.[k]):v]));

export function evaluarUsoReal({duracionMs,epochInicio,zona,muestras=[],presupuestos={},plan=[],resultados=[],eventosEscritura=[],
  navegacion=[],minutosApi=[],lagArnes=[],guarda,porHora=ESCRITURAS_POR_HORA,horario=HORARIO_COPIA,contenido=null,desfaseMs=0}){
  const validez=[],meta=[];
  if(!Number.isFinite(duracionMs)||duracionMs<=0||!Number.isFinite(epochInicio)||!zona)return {validez:['Uso real: duración, inicio o zona inválidos'],meta,resumen:null};
  // Horario activo en el reloj ficticio de la copia (desfaseMs, reanclar.mjs --al-reloj), no en el reloj real: la hora y el
  // día reales no importan. Si cabe en él, toda la fase dentro (8:00–16:00, u 8:00–20:00 estirada); si no, desde las 8.
  const hIni=horaLocal(epochInicio,zona,desfaseMs),hFin=horaLocal(epochInicio+duracionMs-1,zona,desfaseMs),{inicio,fin}=horario;
  if(duracionMs<=(fin-inicio)*3_600_000?(hIni<inicio||hFin>=fin||hFin<hIni):hIni!==inicio)
    validez.push(`Uso real fuera de horario activo de la copia (${hIni}:00–${hFin}:59 en su reloj ficticio): reanclar.mjs --al-reloj justo antes de medir`);
  // Guarda de la copia: la hora que sale de la ventana de 30 días debe tener al menos la mitad de la actividad de régimen.
  if(!guarda||!Number.isFinite(guarda.mediana)||guarda.mediana<=0)validez.push('Uso real sin guarda de fronteras');
  else if(guarda.franja<guarda.mediana*0.5)validez.push(guarda.dia_semana_frontera>5
    ?`Uso real sin fronteras: hace 30 días, en el reloj ficticio de la copia, fue fin de semana (${guarda.franja} movimientos frente a ${guarda.mediana}); reanclar.mjs --al-reloj`
    :`Copia envejecida: ${guarda.franja} movimientos en la hora que sale de la ventana frente a ${guarda.mediana} de régimen; reanclar.mjs`);

  // Lecturas por ruta: p95 de la fase completa (meta) y peor ventana de 5 min (informativo).
  const rutas={};
  for(const ruta of [...new Set(muestras.map(m=>m.ruta))]){
    const xs=muestras.filter(m=>m.ruta===ruta),presupuesto=presupuestos[ruta]??2000;
    const ok=xs.filter(m=>m.status>=200&&m.status<300).map(m=>m.ms);
    const ventanas=Array.from({length:Math.ceil(duracionMs/VENTANA_MS)},(_,k)=>{const ys=xs.filter(m=>m.inicio_ms>=k*VENTANA_MS&&m.inicio_ms<(k+1)*VENTANA_MS).map(m=>m.ms);
      return {inicio_ms:k*VENTANA_MS,n:ys.length,p95_ms:p95(ys)};});
    const peor=ventanas.filter(v=>v.n).sort((a,b)=>b.p95_ms-a.p95_ms)[0]??null;
    const sistema=xs.filter(m=>(m.status<200||m.status>=300)&&delSistema(m.status)).length,arnes=xs.filter(m=>m.status>=400&&m.status<500).length;
    rutas[ruta]={n:xs.length,p95_ms:p95(xs.map(m=>m.ms)),max_ms:xs.length?Math.max(...xs.map(m=>m.ms)):null,presupuesto_ms:presupuesto,
      errores_sistema:sistema,errores_arnes:arnes,ok:ok.length,peor_ventana:peor,ventanas,
      por_origen:Object.fromEntries([...new Set(xs.map(m=>m.origen))].map(o=>{const ys=xs.filter(m=>m.origen===o).map(m=>m.ms);return [o,{n:ys.length,p95_ms:p95(ys)}];}))};
    if(rutas[ruta].p95_ms>presupuesto)meta.push(`Uso real ${ruta}: p95 ${Math.round(rutas[ruta].p95_ms)} ms > ${presupuesto}`);
    if(sistema)meta.push(`Uso real ${ruta}: ${sistema} errores 5xx o sin respuesta`);
    if(arnes)validez.push(`Uso real ${ruta}: ${arnes} respuestas 4xx (permisos o protocolo del arnés)`);
  }
  if(!Object.keys(rutas).length)validez.push('Uso real sin lecturas');
  const omitidas=navegacion.filter(e=>e.tipo==='omitido');
  const porTrabajo=omitidas.filter(e=>e.motivo==='trabajo_anterior').length,porReloj=omitidas.length-porTrabajo;
  if(porTrabajo)meta.push(`Uso real: ${porTrabajo} lecturas de navegación omitidas porque la anterior no terminó en su minuto`);
  if(porReloj)validez.push(`Uso real: ${porReloj} lecturas de navegación omitidas por atraso del reloj del arnés`);

  // Escrituras: previstas por el plan, lanzadas, resultado por tipo y por hora.
  const clases=[...new Set(plan.map(t=>t.clase))],escrituras={};
  for(const clase of clases){
    const rs=resultados.filter(r=>r.clase===clase),saturadas=eventosEscritura.filter(e=>e.tipo==='omitido'&&e.clase===clase).length;
    const cuenta=estado=>rs.filter(r=>r.estado===estado).length;
    escrituras[clase]={previstas:plan.filter(t=>t.clase===clase).length,lanzadas:rs.length,ok:cuenta('ok'),conflicto_final:cuenta('conflicto'),
      sin_candidato:cuenta('sin_candidato'),errores_sistema:rs.filter(r=>r.estado==='error'&&delSistema(r.http)).length,
      errores_arnes:rs.filter(r=>r.estado==='excepcion'||r.estado==='error'&&!delSistema(r.http)).length,saturadas,
      conflictos_reintentados:rs.reduce((n,r)=>n+(r.conflictos??0),0),
      p95_ms:p95(rs.filter(r=>r.estado==='ok').map(r=>r.ms)),p95_comando_ms:p95(rs.filter(r=>r.estado==='ok'&&Number.isFinite(r.ms_comando)).map(r=>r.ms_comando)),
      codigos:Object.fromEntries(Object.entries(Object.groupBy(rs.filter(r=>r.estado==='error'||r.estado==='excepcion'),r=>`${r.paso}:${r.http}:${r.codigo}`)).map(([k,v])=>[k,v.length]))};
  }
  // Una escritura cuenta como sostenida por el arnés si se hizo, o si no se hizo por la API (5xx, sin respuesta o 20 en
  // vuelo); las que fallan por el arnés (sin candidato, 4xx, excepción, conflicto tras tres candidatos) no cuentan.
  const total=k=>Object.values(escrituras).reduce((n,e)=>n+e[k],0);
  const previstas=plan.length,sostenidas=total('ok')+total('saturadas')+total('errores_sistema');
  // Ritmo nominal de §1 minuto a minuto según la hora local: el plan debe quedar a ±10 %.
  const nominal=Array.from({length:Math.ceil(duracionMs/60_000)},(_,m)=>Math.min(60_000,duracionMs-m*60_000)/3_600_000
    *Object.values(porHora).reduce((a,b)=>a+b,0)*factorHorario(horaLocal(epochInicio+m*60_000,zona,desfaseMs),horario)).reduce((a,b)=>a+b,0);
  if(!previstas)validez.push('Uso real sin plan de escrituras');
  else{
    if(Math.abs(previstas-nominal)>nominal*TOLERANCIA_RITMO)validez.push(`Uso real: plan de ${previstas} escrituras frente a ${Math.round(nominal)} del ritmo nominal (±${TOLERANCIA_RITMO*100} %)`);
    if(sostenidas<previstas*PROPORCION_MINIMA)validez.push(`Uso real: ${sostenidas}/${previstas} escrituras sostenidas (< ${PROPORCION_MINIMA*100} %)`);
  }
  const horas=Array.from({length:Math.ceil(duracionMs/3_600_000)},(_,h)=>{const dentro=x=>x.offset_ms>=h*3_600_000&&x.offset_ms<(h+1)*3_600_000;
    const rs=resultados.filter(dentro),cuenta=f=>rs.filter(f).length;
    return {hora:h+1,previstas:plan.filter(dentro).length,ok:cuenta(r=>r.estado==='ok'),errores_sistema:cuenta(r=>r.estado==='error'&&delSistema(r.http)),
      saturadas:eventosEscritura.filter(e=>e.tipo==='omitido'&&dentro(e)).length};});
  for(const h of horas)if(h.previstas&&h.ok+h.saturadas+h.errores_sistema<h.previstas*PROPORCION_MINIMA)
    validez.push(`Uso real hora ${h.hora}: ${h.ok+h.saturadas+h.errores_sistema}/${h.previstas} escrituras sostenidas`);
  if(total('errores_arnes'))validez.push(`Uso real: ${total('errores_arnes')} escrituras rechazadas por el protocolo del arnés (4xx o excepción del escritor)`);
  if(total('errores_sistema'))meta.push(`Uso real: ${total('errores_sistema')} escrituras con 5xx o sin respuesta`);
  if(total('saturadas'))meta.push(`Uso real: ${total('saturadas')} escrituras omitidas con ${ESCRITURAS_MAX_EN_VUELO} en vuelo (API saturada)`);

  // El cliente no debe ser el cuello de botella.
  const lagMax=lagArnes.length?Math.max(...lagArnes.map(l=>l.p99_ms)):null;
  if(lagMax===null)validez.push('Uso real sin retraso medido del arnés');else if(lagMax>=LAG_ARNES_MAX_MS)validez.push(`Uso real: retraso del arnés p99 ${Math.round(lagMax)} ms ≥ ${LAG_ARNES_MAX_MS}`);
  // Reconstrucciones por motivo: diferencia entre el primer y el último contador de la API.
  const minutos=Math.floor(duracionMs/60_000);
  if(minutosApi.filter(m=>m.cache).length<minutos)validez.push(`Uso real: contadores de la API en ${minutosApi.filter(m=>m.cache).length}/${minutos} minutos`);
  const primero=minutosApi.find(m=>m.cache),ultimo=minutosApi.findLast(m=>m.cache);
  const reconstrucciones=primero&&ultimo?{cache:restar(ultimo.cache,primero.cache),refrescador:restar(ultimo.refrescador,primero.refrescador),
    refrescador_lecturas:restar(ultimo.refrescador_lecturas,primero.refrescador_lecturas),desde_ms:primero.offset_ms,hasta_ms:ultimo.offset_ms}:null;
  // Puerta 3 (David, 2026-11-19): con el certificado válido, unidades e historial no reconstruyen por «coverage»; una sola
  // reconstrucción así durante la hora es modo degradado y la corrida no vale.
  for(const nombre of ['unidades','historial']){const n=reconstrucciones?.cache?.[nombre]?.fallback?.coverage??0;
    if(n>0)validez.push(`Uso real: ${nombre} reconstruyó ${n} veces por coverage (modo degradado; certificado inválido)`);}
  // Punto 6: contenido. Forma mal en una respuesta 2xx o contraste con la base fuera de tolerancia = error del sistema (meta).
  // Sin contenido evaluado o con menos de 5 de cada 6 contrastes por minuto, la corrida no vale.
  let resumenContenido=null;
  if(contenido){const malos=(contenido.contrastes??[]).filter(c=>!c.ok);
    for(const [ruta,n] of Object.entries(contenido.forma??{}))if(n)meta.push(`Uso real ${ruta}: ${n} respuestas 2xx con contenido mal formado`);
    if(malos.length)meta.push(`Uso real: ${malos.length} contrastes con la base fuera de tolerancia`);
    if((contenido.contrastes??[]).length<Math.floor(minutos*5/6))validez.push(`Uso real: ${(contenido.contrastes??[]).length}/${minutos} contrastes con la base`);
    const ms=(contenido.contrastes??[]).map(c=>c.ms);
    resumenContenido={forma:contenido.forma??{},contrastes:(contenido.contrastes??[]).length,fuera_de_tolerancia:malos.length,
      contraste_ms_total:ms.reduce((a,b)=>a+b,0),contraste_p95_ms:p95(ms)};}
  else validez.push('Uso real sin validación de contenido');
  marcarMuestras(rutas);marcarMuestras(escrituras);
  return {validez,meta,resumen:{contenido:resumenContenido,rutas,escrituras,horas,lag_arnes_p99_max_ms:lagMax,reconstrucciones,guarda:guarda??null,
    escrituras_previstas:previstas,escrituras_nominales:nominal,escrituras_por_hora:total('ok')/(duracionMs/3_600_000)}};
}
